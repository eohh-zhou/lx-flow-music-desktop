const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { DatabaseSync } = require('node:sqlite')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const vue = require('vue')

function load(file, mocks = {}, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  vm.runInNewContext(code, { module, exports: module.exports, console, Buffer, require(name) { if (Object.hasOwn(mocks, name)) return mocks[name]; throw new Error('Unmocked: ' + name) }, ...globals })
  return module.exports
}
const cacheTypes = load('src/common/types/cache.ts')
const plain = value => JSON.parse(JSON.stringify(value))

test('Cache inventory measures UTF-8 payloads, and scoped clearing preserves user data', () => {
  const db = new DatabaseSync(':memory:')
  db.transaction = fn => () => { db.exec('BEGIN'); try { const result = fn(); db.exec('COMMIT'); return result } catch (error) { db.exec('ROLLBACK'); throw error } }
  const tables = load('src/main/worker/dbService/tables.ts').default
  for (const sql of tables.values()) db.exec(sql)
  db.prepare('INSERT INTO music_url VALUES (?, ?)').run('u', '地址')
  db.prepare('INSERT INTO lyric VALUES (?, ?, ?, ?)').run('l', 'raw', 'lyric', '原词')
  db.prepare('INSERT INTO lyric VALUES (?, ?, ?, ?)').run('l', 'edited', 'lyric', 'adjusted')
  db.prepare('INSERT INTO music_info_other_source (source_id,id,source,name,singer,meta,"order") VALUES (?,?,?,?,?,?,?)').run('u', 'm', 'tx', '曲', '歌手', '{}', 0)
  db.prepare('INSERT INTO my_list (id,name,position) VALUES (?,?,?)').run('mine', 'Favorites', 0)
  db.prepare('INSERT INTO listening_session VALUES (?,?,?,?)').run('session', 1, 100, '{}')
  const subject = load('src/main/worker/dbService/modules/cache/index.ts', { '../../db': { getDB: () => db } })
  assert.deepEqual(plain(subject.cacheUsage()), { urls: { count: 1, bytes: 7 }, lyrics: { count: 1, bytes: 12 }, matches: { count: 1, bytes: 15 } })
  assert.throws(() => subject.clearManagedCache('listening'), /Unknown cache/)
  assert.throws(() => subject.clearManagedCache("urls; DROP TABLE my_list"), /Unknown cache/)
  subject.clearManagedCache('lyrics')
  assert.equal(subject.cacheUsage().lyrics.count, 0)
  assert.equal(subject.cacheUsage().urls.count, 1)
  assert.equal(db.prepare("SELECT text FROM lyric WHERE source = 'edited'").get().text, 'adjusted')
  subject.clearManagedCache('urls'); subject.clearManagedCache('matches')
  assert.deepEqual(plain(subject.cacheUsage()), { urls: { count: 0, bytes: 0 }, lyrics: { count: 0, bytes: 0 }, matches: { count: 0, bytes: 0 } })
  assert.equal(db.prepare('SELECT name FROM my_list').get().name, 'Favorites')
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM listening_session').get().count, 1)
  db.close()
})

function policyFixture(value, switches = {}, broken = false) {
  const appended = []
  const reads = []
  const subject = load('src/main/utils/resourceCachePolicy.ts', {
    'node:fs': { readFileSync: file => { reads.push(file); if (broken) throw new Error('Unreadable'); return JSON.stringify({ setting: { 'cache.resourceLimitMB': value } }) } },
    'node:path': { default: path },
    electron: { app: { commandLine: { hasSwitch: name => Object.hasOwn(switches, name), appendSwitch: (name, value) => appended.push([name, value]) } } },
    '@common/constants': { STORE_NAMES: { APP_SETTINGS: 'config_v2' } },
    '@common/types/cache': cacheTypes,
  }, { global: { lxDataPath: path.resolve('isolated-profile', 'LxDatas') } })
  subject.initResourceCachePolicy()
  return { ...subject, appended, reads }
}

test('Resource limits take effect at startup using the final profile and validated byte values', () => {
  const h = policyFixture(512)
  assert.deepEqual(h.appended, [['disk-cache-size', String(512 * 1024 * 1024)]])
  assert.equal(h.reads[0], path.resolve('isolated-profile', 'LxDatas', 'config_v2.json'))
  assert.deepEqual(plain(h.getResourceCachePolicy()), { activeLimitMB: 512, external: false })
  h.getResourceCachePolicy().activeLimitMB = 1024
  assert.equal(h.getResourceCachePolicy().activeLimitMB, 512, 'The active policy is immutable to callers')
})

test('Invalid or unreadable cache settings fall back to automatic management, and CLI choices take precedence', () => {
  for (const value of [undefined, -1, Infinity, '512', 1, 8192, null]) {
    const h = policyFixture(value)
    assert.equal(h.appended.length, 0)
    assert.equal(h.getResourceCachePolicy().activeLimitMB, 0)
  }
  assert.equal(policyFixture(512, {}, true).appended.length, 0)
  for (const switches of [{ 'disk-cache-size': '123' }, { 'disable-http-cache': '' }]) {
    const h = policyFixture(512, switches)
    assert.equal(h.reads.length, 0)
    assert.equal(h.appended.length, 0)
    assert.equal(h.getResourceCachePolicy().external, true)
  }
})

function recommendations() {
  const data = new Map()
  let fail = false
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { if (fail) throw new Error('Disk full'); data.set(key, value) } }
  const ai = load('src/renderer/utils/recommendation/session.ts', {
    '@common/utils/vueTools': vue,
    './ranking': { isRecommendationTrack: () => true, trackSignature: music => music.name },
  }, { localStorage: storage })
  const software = load('src/renderer/utils/recommendation/softwareSession.ts', {
    '@common/utils/vueTools': vue, './session': ai, './ranking': { isRecommendationTrack: () => true },
  }, { localStorage: storage })
  return { ai, software, data, fail: () => { fail = true } }
}

test('Clearing recommendation results preserves user preferences and blocked songs without a generation request', () => {
  const { ai, software, data } = recommendations()
  ai.recommendationPreferences.hint = 'keep this preference'
  ai.recommendationBlocked.push({ id: 'blocked', signature: 'artist/song' })
  ai.recommendationFeeds.tx.pool = [{ music: { name: 'cached' } }]
  ai.recommendationFeeds.tx.ids = ['cached']
  ai.recommendationFeeds.tx.updatedAt = 100
  software.softwarePreferences.lists = ['favorites']
  software.softwareFeeds.all.pool = [{ music: { name: 'cached' } }]
  assert.equal(ai.getRecommendationCacheUsage().count, 1)
  assert.equal(software.getSoftwareCacheUsage().count, 1)
  ai.clearRecommendationCache(); software.clearSoftwareCache()
  assert.equal(ai.recommendationFeeds.tx.pool.length, 0)
  assert.equal(ai.recommendationFeeds.tx.updatedAt, 0)
  assert.equal(software.softwareFeeds.all.pool.length, 0)
  const storedAi = JSON.parse(data.get('lx__track_recommendations_v1'))
  const storedSoftware = JSON.parse(data.get('lx__software_recommendations_v5'))
  assert.equal(storedAi.preferences.hint, 'keep this preference')
  assert.equal(storedAi.blocked[0].id, 'blocked')
  assert.deepEqual(storedSoftware.preferences.lists, ['favorites'])
  assert.equal(storedAi.feeds.tx.pool.length, 0)
  assert.equal(storedSoftware.feeds.all.pool.length, 0)
  assert.ok(ai.getRecommendationCacheUsage().bytes > 0, 'Preference storage remains visible in the usage figure')
})

test('Failed recommendation cache writes preserve the in-memory results and propagate the error', () => {
  const h = recommendations()
  h.ai.recommendationFeeds.wy.pool = [{ id: 'a' }]
  h.software.softwareFeeds.wy.pool = [{ id: 'b' }]
  h.fail()
  assert.throws(h.ai.clearRecommendationCache, /Disk full/)
  assert.throws(h.software.clearSoftwareCache, /Disk full/)
  assert.equal(h.ai.recommendationFeeds.wy.pool.length, 1)
  assert.equal(h.software.softwareFeeds.wy.pool.length, 1)
})

test('Cache IPC reports unavailable statistics as unknown and rejects destructive categories', async() => {
  const handlers = {}
  const clears = []
  const database = { urls: { count: 1, bytes: 3 } }
  const subject = load('src/main/modules/winMain/rendererEvent/cache.ts', {
    '@common/mainIpc': { mainHandle: (name, handler) => { handlers[name] = handler } },
    '@common/ipcNames': { WIN_MAIN_RENDERER_EVENT_NAME: { cache_overview: 'overview', cache_clear: 'clear' } },
    '@main/utils/resourceCachePolicy': { getResourceCachePolicy: () => ({ activeLimitMB: 0, external: false }) },
    '../main': { getCacheSize: async() => { throw new Error('Unavailable') }, clearCache: async() => { clears.push('resources') } },
  }, { global: { lx: { worker: { dbService: { cacheUsage: async() => database, clearManagedCache: async id => { clears.push(id) } } } } } })
  subject.default()
  const usage = await handlers.overview()
  assert.equal(usage.resources, null)
  assert.equal(usage.database, database)
  await handlers.clear({ params: 'resources' }); await handlers.clear({ params: 'lyrics' })
  await assert.rejects(handlers.clear({ params: 'edited' }), /Unknown cache/)
  await assert.rejects(handlers.clear({ params: 'all' }), /Unknown cache/)
  assert.deepEqual(clears, ['resources', 'lyrics'])
})
