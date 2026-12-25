const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const http = require('node:http')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
const plain = value => JSON.parse(JSON.stringify(value))

function loader(mocks = {}, extraGlobals = {}) {
  const cache = new Map()
  const load = file => {
    file = path.resolve(root, file)
    if (Object.hasOwn(mocks, file)) return mocks[file]
    if (cache.has(file)) return cache.get(file).exports
    const module = { exports: {} }
    cache.set(file, module)
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }).outputText
    vm.runInNewContext(code, {
      module,
      exports: module.exports,
      Buffer,
      console,
      process,
      URL,
      URLSearchParams,
      AbortController,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      ...extraGlobals,
      require(name) {
        if (Object.hasOwn(mocks, name)) return mocks[name]
        if (name.startsWith('node:')) return require(name)
        let target = name.startsWith('@common/')
          ? path.join(root, 'src/common', name.slice(8))
          : name.startsWith('@main/')
            ? path.join(root, 'src/main', name.slice(6))
            : name.startsWith('.')
              ? path.resolve(path.dirname(file), name)
              : null
        if (!target) throw new Error('Unexpected dependency: ' + name)
        if (Object.hasOwn(mocks, target)) return mocks[target]
        if (fs.existsSync(target + '.ts')) target += '.ts'
        else if (fs.existsSync(path.join(target, 'index.ts'))) target = path.join(target, 'index.ts')
        return load(target)
      },
    }, { filename: file })
    return module.exports
  }
  return load
}

const load = loader()
const utils = load('src/common/utils/webdavSync.ts')
const engineMod = load('src/main/modules/webdavSync/engine.ts')

const makeSong = (id = '1', extraMeta = {}) => ({
  id: 'tx_' + id,
  source: 'tx',
  name: '曲 ' + id,
  singer: '歌手 ' + id,
  interval: '03:20',
  meta: {
    songId: id,
    albumName: '专辑 ' + id,
    strMediaMid: id,
    qualitys: [{ type: '128k', size: '3.2MB' }],
    _qualitys: { '128k': { size: '3.2MB' } },
    ...extraMeta,
  },
})

const makeSnapshot = (id = '1', dislike = '') => ({
  lists: utils.normalizeWebDAVLists({
    defaultList: [makeSong(id)],
    loveList: [],
    userList: [{ id: 'pl_' + id, name: '歌单 ' + id, locationUpdateTime: null, list: [makeSong(id + '_u')] }],
  }),
  dislike: utils.normalizeDislikeRules(dislike),
})

function createMemoryTransport() {
  const files = new Map()
  return {
    files,
    writes: 0,
    reads: 0,
    listeningWrites: 0,
    listeningReads: 0,
    async testConnection() {},
    async readPlaylists(syncPath) {
      this.reads++
      const key = utils.getWebDAVPlaylistsPath(syncPath)
      if (!files.has(key)) return null
      return utils.parseWebDAVPlaylistsFile(files.get(key))
    },
    async writePlaylists(syncPath, content) {
      this.writes++
      files.set(utils.getWebDAVPlaylistsPath(syncPath), content)
    },
    async readListening(syncPath) {
      this.listeningReads++
      const key = utils.getWebDAVListeningPath(syncPath)
      if (!files.has(key)) return null
      return utils.parseWebDAVListeningFile(files.get(key))
    },
    async writeListening(syncPath, content) {
      this.listeningWrites++
      files.set(utils.getWebDAVListeningPath(syncPath), content)
    },
  }
}

function createHarness(transport, initial = makeSnapshot(), clockStart = 1700000000000, extraOpts = {}) {
  let now = clockStart
  const h = {
    value: plain(initial),
    backups: [],
    journal: { baseListsHash: '', baseDislikeHash: '', remoteLastModified: 0, lastSync: 0, extras: {} },
    blocked: false,
    tick(ms = 1000) { now += ms },
  }
  h.engine = new engineMod.WebDAVEngine({
    transport,
    journal: h.journal,
    persist: next => { h.saved = plain(next) },
    syncPath: () => '/LX_Music/',
    local: async() => plain(h.value),
    apply: async(next, expectedHash) => {
      if (engineMod.hashWebDAVSnapshot(h.value) != expectedHash) throw new Error('local_changed')
      h.value = {
        lists: plain(next.lists),
        dislike: typeof next.dislike == 'string' ? next.dislike : h.value.dislike,
      }
    },
    backup: current => { h.backups.push(plain(current)) },
    guard: () => { if (h.blocked) throw new Error('lan_enabled') },
    now: () => now,
    ...extraOpts,
  })
  return h
}

test('WebDAV URL and sync path normalization handles Nutstore, Chinese folders and rejects unsafe inputs', () => {
  assert.equal(utils.normalizeWebDAVUrl('https://dav.jianguoyun.com/dav'), 'https://dav.jianguoyun.com/dav/')
  assert.equal(utils.normalizeWebDAVUrl('http://192.168.1.10:5005/webdav/'), 'http://192.168.1.10:5005/webdav/')
  for (const bad of ['', 'ftp://example.com/dav', 'https://user:pass@dav.jianguoyun.com/dav/', 'https://dav.jianguoyun.com/dav/?a=1', 'https://dav.jianguoyun.com/dav/#x']) {
    assert.throws(() => utils.normalizeWebDAVUrl(bad), /invalid_url/)
  }
  assert.equal(utils.normalizeWebDAVPath(''), '/LX_Music/')
  assert.equal(utils.normalizeWebDAVPath('LX_Music'), '/LX_Music/')
  assert.equal(utils.normalizeWebDAVPath('\\音乐\\同步'), '/音乐/同步/')
  assert.equal(utils.getWebDAVPlaylistsPath('/LX_Music/'), '/LX_Music/playlists.json')
  assert.equal(
    utils.buildWebDAVTargetUrl('https://dav.jianguoyun.com/dav', '/音乐 同步/playlists.json'),
    'https://dav.jianguoyun.com/dav/%E9%9F%B3%E4%B9%90%20%E5%90%8C%E6%AD%A5/playlists.json',
  )
  assert.throws(() => utils.normalizeWebDAVPath('/LX_Music/../secret'), /invalid_path/)
})

test('Mobile playlists.json interoperability skips device-local items, deduplicates tracks and preserves mobile extras', () => {
  const mobilePayload = JSON.stringify({
    version: '2',
    lastModified: 1700001234567,
    data: {
      defaultList: [
        makeSong('m1', { picUrl: 'https://private.example/cover.jpg' }),
        makeSong('m1'), // duplicate id from mobile should be deduplicated
        { id: 'local_1', source: 'local', name: 'Local', singer: 'Me', meta: { filePath: '/storage/emulated/0/a.mp3' } },
      ],
      loveList: [],
      userList: [
        { id: 'u1', name: '手机歌单', locationUpdateTime: 99, list: [makeSong('m2')] },
      ],
      tempList: [{ id: 'temp_1', name: 'Temp' }],
    },
    playHistory: [{ id: 'tx_m1', playedAt: 1700001000000 }],
    downloadTasks: [{ id: 'dl_1', createdAt: 1700001000000 }],
  })

  const parsed = utils.parseWebDAVPlaylistsFile(mobilePayload)
  assert.equal(parsed.lastModified, 1700001234567)
  assert.equal(parsed.data.dislike, undefined)
  assert.equal(parsed.data.lists.defaultList.length, 1)
  assert.equal(parsed.data.lists.defaultList[0].id, 'tx_m1')
  assert.equal(parsed.data.lists.defaultList[0].meta.picUrl, undefined)
  assert.equal(parsed.extras.playHistory.length, 1)
  assert.equal(parsed.extras.downloadTasks.length, 1)
  assert.equal(parsed.extras.tempList.length, 1)

  const roundTrip = JSON.parse(utils.serializeWebDAVPlaylistsFile({ lists: parsed.data.lists, dislike: 'bad@singer' }, 1700009999999, parsed.extras))
  assert.equal(roundTrip.version, '2')
  assert.equal(roundTrip.lastModified, 1700009999999)
  assert.equal(roundTrip.playHistory[0].id, 'tx_m1')
  assert.equal(roundTrip.downloadTasks[0].id, 'dl_1')
  assert.equal(roundTrip.data.tempList[0].id, 'temp_1')
  assert.equal(roundTrip.dislike, 'bad@singer')
})

test('WebDAVClient works end-to-end against a real HTTP WebDAV server and maps Nutstore status codes safely', async() => {
  const dirs = new Set(['/dav', '/dav/'])
  const files = new Map()
  let forceStatus = 0
  let depthZeroReject = true
  const requests = []

  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, depth: req.headers.depth })
    const expectedAuth = 'Basic ' + Buffer.from('user@example.com:app-secret-123', 'utf8').toString('base64')
    if (req.headers.authorization != expectedAuth) {
      res.writeHead(401)
      res.end('Unauthorized')
      return
    }
    if (forceStatus) {
      const code = forceStatus
      forceStatus = 0
      res.writeHead(code)
      res.end('Forced error')
      return
    }
    const urlPath = decodeURIComponent(req.url)
    const chunks = []
    req.on('data', c => chunks.push(c))
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8')
      if (req.method == 'PROPFIND') {
        if (urlPath == '/dav/' && req.headers.depth == '0' && depthZeroReject) {
          depthZeroReject = false
          res.writeHead(400)
          res.end('Depth 0 not supported')
          return
        }
        if (dirs.has(urlPath) || dirs.has(urlPath.replace(/\/$/, ''))) {
          res.writeHead(207, { 'Content-Type': 'application/xml' })
          res.end('<multistatus/>')
        } else {
          res.writeHead(404)
          res.end('Not Found')
        }
        return
      }
      if (req.method == 'MKCOL') {
        const clean = urlPath.replace(/\/$/, '')
        if (dirs.has(clean)) {
          res.writeHead(405)
          res.end('Exists')
        } else {
          dirs.add(clean)
          dirs.add(clean + '/')
          res.writeHead(201)
          res.end('Created')
        }
        return
      }
      if (req.method == 'PUT') {
        files.set(urlPath, body)
        res.writeHead(201)
        res.end('Created')
        return
      }
      if (req.method == 'GET') {
        if (!files.has(urlPath)) {
          res.writeHead(404)
          res.end('Not Found')
          return
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(files.get(urlPath))
        return
      }
      res.writeHead(405)
      res.end()
    })
  })

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  const baseUrl = `http://127.0.0.1:${port}/dav/`

  try {
    const clientMod = loader({ electron: { net: { fetch } } })('src/main/modules/webdavSync/client.ts')
    let creds = { url: baseUrl, username: 'user@example.com', password: 'app-secret-123' }
    const client = new clientMod.WebDAVClient(() => creds)

    // Depth 0 -> 400 fallback to Depth 1 -> 207
    await client.testConnection()
    assert.ok(requests.some(r => r.method == 'PROPFIND' && r.depth == '1'))

    // Read missing file returns null
    assert.equal(await client.readPlaylists('/LX_Music/子目录/'), null)

    // Write creates nested directories and persists JSON
    const snap = makeSnapshot('web')
    await client.writePlaylists('/LX_Music/子目录/', utils.serializeWebDAVPlaylistsFile(snap, 1700005000000))
    assert.ok(dirs.has('/dav/LX_Music'))
    assert.ok(dirs.has('/dav/LX_Music/子目录'))

    const loaded = await client.readPlaylists('/LX_Music/子目录/')
    assert.equal(loaded.data.lists.defaultList[0].id, 'tx_web')

    // Error status code mapping
    for (const [status, expected] of [[403, /forbidden/], [423, /locked/], [503, /rate_limit/], [507, /quota_exceeded/]]) {
      forceStatus = status
      await assert.rejects(client.testConnection(), expected)
    }

    // Wrong password -> auth_failed
    creds = { url: baseUrl, username: 'user@example.com', password: 'wrong' }
    await assert.rejects(client.testConnection(), /auth_failed/)

    // Oversized response rejected without leaking auth
    const limited = loader({
      electron: {
        net: {
          fetch: async() => new Response('x'.repeat(64), { status: 200 }),
        },
      },
    })('src/main/modules/webdavSync/client.ts')
    await assert.rejects(limited.webdavRequest('https://dav.jianguoyun.com/dav/', {}, 16), /too_large/)

    const leakCheck = loader({
      electron: {
        net: {
          fetch: async() => { throw new Error('Authorization: Basic secret-password') },
        },
      },
    })('src/main/modules/webdavSync/client.ts')
    await assert.rejects(leakCheck.webdavRequest('https://dav.jianguoyun.com/dav/'), error => error.message == 'network')
  } finally {
    server.close()
  }
})

test('WebDAVEngine performs additive union sync across devices, merges playlists/tracks/dislikes without overwriting, and preserves mobile extras', async() => {
  const transport = createMemoryTransport()
  const desktopA = createHarness(transport, makeSnapshot('1', 'bad@artist'))

  // Empty remote -> upload directly
  await desktopA.engine.sync()
  assert.equal(transport.writes, 1)
  assert.equal(desktopA.engine.lastAction, 'uploaded')

  // Unchanged content -> skip upload (saves Nutstore monthly quota)
  await desktopA.engine.sync()
  assert.equal(transport.writes, 1)
  assert.equal(desktopA.engine.lastAction, 'up_to_date')

  // First sync on another device with different local lists -> additive merge (keeps BOTH sides, zero data loss!)
  const desktopB = createHarness(transport, makeSnapshot('2', 'other@artist'))
  await desktopB.engine.sync()
  assert.equal(desktopB.engine.conflict, null)
  assert.equal(desktopB.engine.lastAction, 'merged')
  assert.equal(desktopB.backups.length, 1)
  assert.deepEqual(desktopB.value.lists.defaultList.map(t => t.id).sort(), ['tx_1', 'tx_2'])
  assert.deepEqual(desktopB.value.lists.userList.map(l => l.id).sort(), ['pl_1', 'pl_2'])
  assert.equal(desktopB.value.dislike, 'bad@artist\nother@artist')

  // Syncing desktopB again immediately is idempotent -> up_to_date with zero extra writes
  const writesBefore = transport.writes
  await desktopB.engine.sync()
  assert.equal(desktopB.engine.lastAction, 'up_to_date')
  assert.equal(transport.writes, writesBefore)

  // Simulate mobile uploading a playlist with the SAME name ('歌单 1') and new track + playHistory WITHOUT dislike
  const mobileLists = utils.normalizeWebDAVLists({
    defaultList: [makeSong('mobile')],
    loveList: [makeSong('m_love')],
    userList: [
      { id: 'mobile_pl_same_name', name: '歌单 1', locationUpdateTime: null, list: [makeSong('m_inside_pl1')] },
      { id: 'mobile_only_pl', name: '手机专属歌单', locationUpdateTime: null, list: [makeSong('m_only')] },
    ],
  })
  transport.files.set('/LX_Music/playlists.json', JSON.stringify({
    version: '2',
    lastModified: 1700009999999,
    data: mobileLists,
    playHistory: [{ id: 'tx_mobile', playedAt: 1700009999000 }],
  }))

  // Desktop A syncs -> additively merges mobile tracks into desktop lists, merges same-name playlist, preserves dislikes and playHistory
  await desktopA.engine.sync()
  assert.equal(desktopA.engine.lastAction, 'merged')
  assert.deepEqual(desktopA.value.lists.defaultList.map(t => t.id).sort(), ['tx_1', 'tx_mobile'])
  assert.deepEqual(desktopA.value.lists.loveList.map(t => t.id), ['tx_m_love'])
  const pl1 = desktopA.value.lists.userList.find(l => l.name == '歌单 1')
  assert.ok(pl1)
  assert.deepEqual(pl1.list.map(t => t.id).sort(), ['tx_1_u', 'tx_m_inside_pl1'])
  assert.ok(desktopA.value.lists.userList.some(l => l.name == '手机专属歌单'))
  assert.equal(desktopA.value.dislike, 'bad@artist')

  const rawAfter = JSON.parse(transport.files.get('/LX_Music/playlists.json'))
  assert.ok(rawAfter.lastModified > 1700009999999)
  assert.equal(rawAfter.playHistory[0].id, 'tx_mobile')
  assert.equal(rawAfter.dislike, 'bad@artist')
})

test('Desktop SQLite listening archive and mobile ledger sync additively without double counting across repeated syncs', async() => {
  const tables = load('src/main/worker/dbService/tables.ts')
  const listeningTypes = load('src/common/types/listening.ts')
  const db = new DatabaseSync(':memory:')
  db.transaction = fn => () => { db.exec('BEGIN'); try { const v = fn(); db.exec('COMMIT'); return v } catch (e) { db.exec('ROLLBACK'); throw e } }
  for (const [name, sql] of tables.default) if (name.includes('listening_')) db.exec(sql)

  const baseDay = new Date(2026, 11, 14, 10, 0, 0).getTime() // 2026-12-14 10:00 local
  class FixedDate extends Date { static now() { return baseDay + 3600000 } }
  const reports = loader({ '@common/types/listening': listeningTypes }, { Date: FixedDate })('src/main/worker/dbService/modules/listening/reports.ts')
  const listeningDb = loader({
    [path.resolve(root, 'src/main/worker/dbService/db.ts')]: { getDB: () => db },
    '@common/types/listening': listeningTypes,
    [path.resolve(root, 'src/main/worker/dbService/modules/listening/reports.ts')]: reports,
  }, { Date: FixedDate })('src/main/worker/dbService/modules/listening/index.ts')

  // Desktop records 2 sessions on 2026-12-14: Eason 200s (1 play) + Jay 150s (1 play) = 350s
  listeningDb.listeningSave({
    sessionId: 'desk-s1',
    revision: 1,
    track: { id: 'tx_eason', source: 'tx', name: '富士山下', singer: '陈奕迅' },
    startedAt: baseDay,
    updatedAt: baseDay + 200000,
    duration: 240,
    listened: 200,
    coverage: 200,
    completed: false,
    skipped: false,
  })
  listeningDb.listeningSave({
    sessionId: 'desk-s2',
    revision: 1,
    track: { id: 'wy_jay', source: 'wy', name: '晴天', singer: '周杰伦' },
    startedAt: baseDay + 300000,
    updatedAt: baseDay + 450000,
    duration: 260,
    listened: 150,
    coverage: 150,
    completed: false,
    skipped: false,
  })

  // Mobile previously uploaded 2026-12-13 (300s) and 2026-12-14 (Eason 400s / 2 plays + Stefanie 180s / 1 play)
  const transport = createMemoryTransport()
  const mobileArchive = {
    version: 1,
    lastModified: baseDay + 500000,
    devices: {
      'mobile-phone-1': {
        deviceId: 'mobile-phone-1',
        platform: 'mobile',
        updatedAt: baseDay + 500000,
        days: {
          '2026-12-13': {
            seconds: 300,
            tracks: {
              'tx:tx_yanzi': { id: 'tx_yanzi', source: 'tx', name: '遇见', singer: '孙燕姿', seconds: 300, plays: 2, completed: 1, skipped: 0 },
            },
          },
          '2026-12-14': {
            seconds: 580,
            hours: Array.from({ length: 24 }, (_, h) => (h == 21 ? 580 : 0)),
            tracks: {
              'tx:tx_eason': { id: 'tx_eason', source: 'tx', name: '富士山下', singer: '陈奕迅', seconds: 400, plays: 2, completed: 1, skipped: 0 },
              'tx:tx_yanzi': { id: 'tx_yanzi', source: 'tx', name: '遇见', singer: '孙燕姿', seconds: 180, plays: 1, completed: 1, skipped: 0 },
            },
          },
        },
      },
    },
  }
  transport.files.set('/LX_Music/listening_archive.json', JSON.stringify(mobileArchive))

  const desktop = createHarness(transport, makeSnapshot('1'), baseDay + 600000, {
    localListening: async() => listeningDb.listeningSyncRead(),
    applyListening: async archive => { listeningDb.listeningSyncApply(archive) },
  })

  // First sync: merges desktop (350s) + mobile (300s + 580s) = 1230s
  await desktop.engine.sync()
  const report1 = listeningDb.listeningReport('2026-12')
  assert.equal(report1.seconds, 1230)
  assert.equal(report1.activeDays, 2)
  assert.equal(report1.streak, 2)
  const eason1 = report1.tracks.find(t => t.track.id == 'tx_eason')
  assert.equal(eason1.seconds, 600)
  assert.equal(eason1.plays, 3)
  assert.equal(report1.hours[10], 350)
  assert.equal(report1.hours[21], 580)

  // Cloud file carries BOTH desktop and mobile buckets cleanly
  const cloudArchive = JSON.parse(transport.files.get('/LX_Music/listening_archive.json'))
  assert.equal(Object.keys(cloudArchive.devices).length, 2)
  assert.ok(cloudArchive.devices['mobile-phone-1'])

  // Repeat sync 5 times -> totals NEVER inflate or double-count, and zero extra listening writes happen
  const lWrites = transport.listeningWrites
  for (let i = 0; i < 5; i++) {
    await desktop.engine.sync()
  }
  assert.equal(transport.listeningWrites, lWrites)
  const reportAfterRepeats = listeningDb.listeningReport('2026-12')
  assert.equal(reportAfterRepeats.seconds, 1230)
  assert.equal(reportAfterRepeats.tracks.find(t => t.track.id == 'tx_eason').plays, 3)

  // Mobile listens 120s more on 2026-12-14 -> desktop picks up exact +120s delta (1350s)
  cloudArchive.devices['mobile-phone-1'].days['2026-12-14'].seconds = 700
  cloudArchive.devices['mobile-phone-1'].days['2026-12-14'].tracks['tx:tx_eason'].seconds = 520
  cloudArchive.devices['mobile-phone-1'].days['2026-12-14'].tracks['tx:tx_eason'].plays = 3
  cloudArchive.lastModified += 5000
  transport.files.set('/LX_Music/listening_archive.json', JSON.stringify(cloudArchive))

  await desktop.engine.sync()
  const reportUpdated = listeningDb.listeningReport('2026-12')
  assert.equal(reportUpdated.seconds, 1350)
  assert.equal(reportUpdated.tracks.find(t => t.track.id == 'tx_eason').seconds, 720)
  assert.equal(reportUpdated.tracks.find(t => t.track.id == 'tx_eason').plays, 4)

  db.close()
})

test('Real SQLite webdavSyncApply preserves local tracks, temp queue and desktop dislikes when remote omits dislikes, and rolls back on concurrent edits', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE my_list (id TEXT NOT NULL, name TEXT NOT NULL, source TEXT, sourceListId TEXT, position INTEGER NOT NULL, locationUpdateTime INTEGER);
    CREATE TABLE my_list_music_info (id TEXT NOT NULL, listId TEXT NOT NULL, name TEXT NOT NULL, singer TEXT NOT NULL, source TEXT NOT NULL, "interval" TEXT, meta TEXT NOT NULL, "order" INTEGER NOT NULL);
    CREATE TABLE dislike_list (type TEXT NOT NULL, content TEXT NOT NULL);
  `)
  const wrapper = {
    prepare: sql => db.prepare(sql),
    transaction: fn => (...args) => {
      db.exec('BEGIN')
      try {
        const result = fn(...args)
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
  const localTrack = { id: 'local_file', source: 'local', name: '本地歌曲', singer: '本地', interval: '02:00', meta: { filePath: 'D:/a.mp3' } }
  const tempTrack = makeSong('temp')
  const insertMusic = db.prepare('INSERT INTO my_list_music_info VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  db.prepare('INSERT INTO my_list VALUES (?, ?, ?, ?, ?, ?)').run('only_local', '本地歌单', null, null, 0, null)
  insertMusic.run('tx_old', 'default', '旧歌', '歌手', 'tx', '03:00', JSON.stringify(makeSong('old').meta), 0)
  insertMusic.run(localTrack.id, 'default', localTrack.name, localTrack.singer, localTrack.source, localTrack.interval, JSON.stringify(localTrack.meta), 1)
  insertMusic.run(localTrack.id, 'only_local', localTrack.name, localTrack.singer, localTrack.source, localTrack.interval, JSON.stringify(localTrack.meta), 0)
  insertMusic.run(tempTrack.id, 'temp', tempTrack.name, tempTrack.singer, tempTrack.source, tempTrack.interval, JSON.stringify(tempTrack.meta), 0)
  db.prepare("INSERT INTO dislike_list VALUES ('music', ?)").run('keep_me@artist')

  const dbMod = loader({
    [path.resolve(root, 'src/main/worker/dbService/db.ts')]: { getDB: () => wrapper },
    [path.resolve(root, 'src/main/worker/dbService/modules/list/index.ts')]: {
      getAllUserList: () => db.prepare('SELECT id, name, source, sourceListId, locationUpdateTime FROM my_list ORDER BY position ASC').all(),
      getListMusics: id => db.prepare('SELECT id, name, singer, source, "interval", meta FROM my_list_music_info WHERE listId = ? ORDER BY "order" ASC').all(id).map(r => ({ ...r, meta: JSON.parse(r.meta) })),
      invalidateListCache: () => {},
    },
    [path.resolve(root, 'src/main/worker/dbService/modules/list/dbHelper.ts')]: {
      overwriteListData: (lists, musics) => {
        db.prepare('DELETE FROM my_list').run()
        db.prepare('DELETE FROM my_list_music_info').run()
        const il = db.prepare('INSERT INTO my_list VALUES (?, ?, ?, ?, ?, ?)')
        for (const l of lists) il.run(l.id, l.name, l.source ?? null, l.sourceListId ?? null, l.position, l.locationUpdateTime ?? null)
        const im = db.prepare('INSERT INTO my_list_music_info VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        for (const m of musics) im.run(m.id, m.listId, m.name, m.singer, m.source, m.interval ?? null, m.meta, m.order)
      },
    },
    [path.resolve(root, 'src/main/worker/dbService/modules/dislike_list/index.ts')]: {
      getDislikeListInfo: () => ({ rules: db.prepare("SELECT content FROM dislike_list WHERE type = 'music'").all().map(r => r.content).join('\n') }),
    },
  })('src/main/worker/dbService/modules/cloudSync/index.ts')

  const initial = dbMod.webdavSyncRead()
  const initialHash = engineMod.hashWebDAVSnapshot(initial)

  // Apply remote mobile payload (no dislike field)
  const mobileNext = { lists: makeSnapshot('from_mobile').lists }
  const applied = dbMod.webdavSyncApply(mobileNext, initialHash)
  assert.equal(applied.dislikeUpdated, false)
  assert.equal(applied.dislike, 'keep_me@artist')
  assert.equal(applied.lists.defaultList.map(t => t.id).join(','), 'tx_from_mobile,local_file')
  assert.ok(applied.lists.userList.some(l => l.id == 'only_local'))
  assert.equal(db.prepare("SELECT id FROM my_list_music_info WHERE listId = 'temp'").get().id, 'tx_temp')
  assert.equal(db.prepare("SELECT content FROM dislike_list WHERE type = 'music'").get().content, 'keep_me@artist')

  // Stale expectedHash must throw local_changed without mutating DB
  assert.throws(() => dbMod.webdavSyncApply({ lists: makeSnapshot('stale').lists, dislike: 'new@x' }, initialHash), /local_changed/)
  assert.equal(db.prepare("SELECT content FROM dislike_list WHERE type = 'music'").get().content, 'keep_me@artist')

  // Fresh hash with desktop dislike updates dislike_list atomically
  const freshHash = engineMod.hashWebDAVSnapshot(dbMod.webdavSyncRead())
  const appliedDesktop = dbMod.webdavSyncApply({ lists: makeSnapshot('from_desktop').lists, dislike: 'updated@artist' }, freshHash)
  assert.equal(appliedDesktop.dislikeUpdated, true)
  assert.equal(db.prepare("SELECT content FROM dislike_list WHERE type = 'music'").get().content, 'updated@artist')
})

test('WebDAV IPC module encrypts password via safeStorage, never leaks plaintext, and enforces sync mutual exclusion', async() => {
  const stores = {
    webdav_sync: new Map(),
    cloud_sync: new Map(),
  }
  const makeStore = name => ({
    get: key => stores[name].get(key),
    set: (key, val) => stores[name].set(key, val),
  })
  let handler = null
  const appSetting = { 'sync.enable': false }
  const listeners = { list: [], dislike: [] }
  const fakeGlobal = {
    lxDataPath: path.join(root, '.tmp-webdav-test-unused'),
    lx: {
      appSetting,
      worker: {
        dbService: {
          webdavSyncRead: async() => makeSnapshot('1'),
          webdavSyncApply: async data => ({ lists: data.lists, dislike: data.dislike ?? '', dislikeUpdated: false }),
        },
      },
      event_list: { on: (_, fn) => listeners.list.push(fn), notifyCloudListReplace: () => {} },
      event_dislike: { on: (_, fn) => listeners.dislike.push(fn), notifyCloudDislikeReplace: () => {} },
    },
  }

  const indexMod = loader({
    electron: {
      safeStorage: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'dpapi',
        encryptString: text => Buffer.from('enc:' + text, 'utf8'),
        decryptString: buf => {
          const s = buf.toString('utf8')
          if (!s.startsWith('enc:')) throw new Error('bad')
          return s.slice(4)
        },
      },
      net: { fetch: async() => new Response('', { status: 207 }) },
    },
    [path.resolve(root, 'src/common/mainIpc.ts')]: {
      mainHandle: (_name, fn) => { handler = fn },
    },
    [path.resolve(root, 'src/main/utils/store.ts')]: {
      __esModule: true,
      default: name => makeStore(name),
    },
  }, { global: fakeGlobal })('src/main/modules/webdavSync/index.ts')

  indexMod.default()
  assert.ok(handler)

  // Save credentials with Nutstore URL
  const configured = await handler({
    params: {
      action: 'configure',
      config: {
        url: 'https://dav.jianguoyun.com/dav',
        username: 'me@example.com',
        password: 'nutstore-app-password',
        path: '/LX_Music/',
        auto: false,
      },
    },
  })
  assert.equal(configured.ok, true)
  assert.equal(configured.status.configured, true)
  assert.equal(configured.status.hasPassword, true)
  assert.equal(configured.status.url, 'https://dav.jianguoyun.com/dav/')
  assert.doesNotMatch(JSON.stringify(configured.status), /nutstore-app-password/)
  assert.doesNotMatch(String(stores.webdav_sync.get('passwordVault')), /nutstore-app-password/)

  // Leaving password blank preserves encrypted password
  const kept = await handler({
    params: {
      action: 'configure',
      config: {
        url: 'https://dav.jianguoyun.com/dav/',
        username: 'me@example.com',
        path: '/LX_Music/',
        auto: true,
      },
    },
  })
  assert.equal(kept.ok, true)
  assert.equal(kept.status.hasPassword, true)
  assert.equal(kept.status.auto, true)

  // Mutual exclusion with LAN sync
  appSetting['sync.enable'] = true
  const lanBlocked = await handler({ params: { action: 'sync' } })
  assert.equal(lanBlocked.ok, false)
  assert.equal(lanBlocked.error, 'lan_enabled')
  appSetting['sync.enable'] = false

  // Mutual exclusion with Google Drive auto-sync
  stores.cloud_sync.set('auto', true)
  const googleBlocked = await handler({ params: { action: 'sync' } })
  assert.equal(googleBlocked.ok, false)
  assert.equal(googleBlocked.error, 'google_auto_enabled')
  stores.cloud_sync.set('auto', false)

  // Clear password disables configured & auto
  const cleared = await handler({
    params: {
      action: 'configure',
      config: {
        url: 'https://dav.jianguoyun.com/dav/',
        username: 'me@example.com',
        clearPassword: true,
        path: '/LX_Music/',
        auto: false,
      },
    },
  })
  assert.equal(cleared.ok, true)
  assert.equal(cleared.status.hasPassword, false)
  assert.equal(cleared.status.configured, false)
  assert.equal(cleared.status.auto, false)
})

test('End-to-end Desktop <-> Mobile alternating 6-round WebDAV sync converges in 1 round with zero ping-pong uploads and exact listening totals', async() => {
  // 1. Real Desktop SQLite listening DB + real Desktop WebDAVEngine
  const tables = load('src/main/worker/dbService/tables.ts')
  const listeningTypes = load('src/common/types/listening.ts')
  const db = new DatabaseSync(':memory:')
  db.transaction = fn => () => { db.exec('BEGIN'); try { const v = fn(); db.exec('COMMIT'); return v } catch (e) { db.exec('ROLLBACK'); throw e } }
  for (const [name, sql] of tables.default) if (name.includes('listening_')) db.exec(sql)

  const baseDay = new Date(2026, 11, 14, 15, 0, 0).getTime()
  class FixedDate extends Date { static now() { return baseDay + 3600000 } }
  const reports = loader({ '@common/types/listening': listeningTypes }, { Date: FixedDate })('src/main/worker/dbService/modules/listening/reports.ts')
  const listeningDb = loader({
    [path.resolve(root, 'src/main/worker/dbService/db.ts')]: { getDB: () => db },
    '@common/types/listening': listeningTypes,
    [path.resolve(root, 'src/main/worker/dbService/modules/listening/reports.ts')]: reports,
  }, { Date: FixedDate })('src/main/worker/dbService/modules/listening/index.ts')

  listeningDb.listeningSave({
    sessionId: 'd-e2e-1',
    revision: 1,
    track: { id: 'tx_shared', source: 'tx', name: '富士山下', singer: '陈奕迅' },
    startedAt: baseDay,
    updatedAt: baseDay + 240000,
    duration: 240,
    listened: 240,
    coverage: 240,
    completed: true,
    skipped: false,
  })

  const transport = createMemoryTransport()
  const desktop = createHarness(
    transport,
    {
      lists: utils.normalizeWebDAVLists({
        defaultList: [makeSong('d1')],
        loveList: [makeSong('d_love')],
        userList: [{ id: 'pl_d1', name: '共同歌单', locationUpdateTime: null, list: [makeSong('shared_d')] }],
      }),
      dislike: 'desktop_dislike@artist',
    },
    baseDay + 500000,
    {
      localListening: async() => listeningDb.listeningSyncRead(),
      applyListening: async archive => { listeningDb.listeningSyncApply(archive) },
    },
  )

  // 2. Connect real Mobile modules when the sibling mobile repo is present,
  //    otherwise use a protocol-equivalent mobile client for standalone desktop CI runs.
  const mobileRoot = path.join(root, 'mobile')
  const mobileHelperPath = path.join(mobileRoot, 'tests/helpers.cjs')
  let mobileLists = {
    defaultList: [
      makeSong('m1'),
      { id: 'local_phone_only', source: 'local', name: '手机录音', singer: '我', interval: '01:00', meta: { filePath: '/storage/emulated/0/a.mp3' } },
    ],
    loveList: [makeSong('m_love')],
    tempList: [],
    userList: [{ id: 'pl_m1', name: '共同歌单', locationUpdateTime: null, list: [makeSong('shared_m')] }],
  }
  let mobileOverwriteRemoteFlags = []
  let mobilePlaylistUploads = 0
  let mobileListeningUploads = 0
  let runMobileSync
  let getMobileListeningTotals

  if (!process.env.FORCE_STANDALONE_MOBILE_MOCK && fs.existsSync(mobileHelperPath)) {
    const { loadModules: loadMobile } = require(mobileHelperPath)
    const mobileStorage = new Map([
      ['@flow_listening_stats_v1', {
        '2026-12-14': {
          seconds: 360,
          tracks: { 'track:tx_shared': { name: '富士山下', singer: '陈奕迅', seconds: 360, source: 'tx', plays: 2 } },
        },
      }],
      ['@flow_listening_device_id_v1', 'mobile-e2e-1'],
    ])
    const mobileStorageMock = {
      getData: async k => (mobileStorage.has(k) ? plain(mobileStorage.get(k)) : null),
      saveData: async(k, v) => { mobileStorage.set(k, plain(v)) },
      saveDataAtomic: async entries => { for (const [k, v] of entries) mobileStorage.set(k, plain(v)) },
    }
    const mobileSetting = {
      setting: {
        'sync.webdav.enable': true,
        'sync.webdav.syncLists': true,
        'sync.webdav.url': 'https://dav.jianguoyun.com/dav/',
        'sync.webdav.path': '/LX_Music/',
        'sync.webdav.lastSyncTimeLists': 0,
      },
    }
    const mobileGlobals = {
      global: { state_event: { on: () => {} }, app_event: { on: () => {}, playHistoryUpdated: () => {}, download_list_changed: () => {} } },
      setInterval: () => 1,
    }
    const mobileListening = loadMobile({
      'react-native': { AppState: { addEventListener() {} } },
      'react-native-background-timer': { setInterval: () => 1 },
      '@/store/player/state': { isPlay: false, playRate: 1, musicInfo: { id: '' } },
      '@/plugins/player': { getPosition: async() => 0 },
      '@/plugins/storage': mobileStorageMock,
    }, mobileGlobals)('src/core/player/listeningStats.ts')
    const mobileMerge = loadMobile()('src/core/sync/webdavMerge.ts')
    const mobileArchive = loadMobile()('src/core/player/listeningArchive.ts')
    const mobileSync = loadMobile({
      '@/utils/webdav': {
        downloadFile: async p => (transport.files.has(p) ? transport.files.get(p) : null),
        uploadFile: async(p, content) => {
          if (p.endsWith('listening_archive.json')) mobileListeningUploads++
          else mobilePlaylistUploads++
          transport.files.set(p, content)
        },
      },
      '@/core/list': {
        overwriteListFull: async(next, isRemote) => {
          mobileOverwriteRemoteFlags.push(Boolean(isRemote))
          mobileLists = plain(next)
        },
      },
      './syncHelpers': {
        filterSensitiveSettingsForSync: s => s,
        getAllDataForSync: async() => ({
          lists: plain(mobileLists),
          playHistory: [],
          downloadTasks: [],
          settings: {},
          userApis: { list: [], scripts: {} },
        }),
      },
      '@/utils/tools': { confirmDialog: async() => { throw new Error('Should not prompt overwrite') }, toast: () => {} },
      '@/core/common': { updateSetting: patch => Object.assign(mobileSetting.setting, patch) },
      '@/store/setting/state': mobileSetting,
      '@/utils/log': { log: { info: () => {}, warn: () => {}, error: () => {} } },
      '@/utils/common': { debounce: fn => fn },
      './opQueue': { clearOperationQueue: async() => {}, loadOperationQueue: async() => {} },
      '@/core/userApi.ts': { overwriteUserApis: async() => {} },
      '@/utils/data': { getPlayHistory: async() => [], savePlayHistory: async() => {} },
      '@/plugins/storage': mobileStorageMock,
      '@/utils/data/download': { normalizeDownloadTasksForSync: t => t, normalizeRemoteSyncedDownloadTasks: t => t, saveDownloadTasks: async() => {} },
      '@/store/download/state': { tasks: [] },
      '@/core/player/listeningStats': mobileListening,
      './webdavMerge': mobileMerge,
    }, mobileGlobals)('src/core/sync/webdavSync.ts')

    runMobileSync = () => mobileSync.triggerWebDAVSync(false)
    getMobileListeningTotals = () => {
      const mobileReport = mobileArchive.buildListeningArchive(mobileListening.getListeningStats(), 'month', new Date(2026, 11, 14, 18, 0, 0))
      return {
        totalSeconds: mobileReport.totalSeconds,
        sharedSeconds: mobileReport.topTracks.find(t => t.id == 'tx_shared').seconds,
      }
    }
  } else {
    let mobileRemoteDevices = {}
    let mobileListsBase = null
    const mobileOwnLedger = {
      deviceId: 'mobile-e2e-1',
      platform: 'mobile',
      updatedAt: baseDay + 500000,
      days: {
        '2026-12-14': {
          seconds: 360,
          tracks: {
            'track:tx_shared': { id: 'tx_shared', source: 'tx', name: '富士山下', singer: '陈奕迅', seconds: 360, plays: 2, completed: 2, skipped: 0 },
          },
        },
      },
    }
    const stripLocalTracks = lists => ({
      defaultList: lists.defaultList.filter(t => t.source != 'local'),
      loveList: lists.loveList.filter(t => t.source != 'local'),
      userList: lists.userList.map(u => ({ ...u, list: u.list.filter(t => t.source != 'local') })),
    })
    runMobileSync = async() => {
      const plPath = '/LX_Music/playlists.json'
      const rawPl = transport.files.get(plPath)
      const remotePl = rawPl ? JSON.parse(rawPl) : null
      const remoteLists = remotePl ? utils.normalizeWebDAVLists(remotePl.data) : null
      const portableLocal = utils.normalizeWebDAVLists(stripLocalTracks(mobileLists))
      const localHash = engineMod.hashWebDAVLists(portableLocal)
      const remoteHash = remoteLists ? engineMod.hashWebDAVLists(remoteLists) : ''
      const mergeOut = remoteLists
        ? utils.mergeWebDAVListsWithBase(portableLocal, remoteLists, mobileListsBase, localHash, remoteHash, remotePl.tombstones)
        : { lists: portableLocal, tombstones: { playlists: {}, tracks: {} } }
      const mergedPortable = mergeOut.lists
      const mergedTombstones = mergeOut.tombstones
      const localOnlyDefault = mobileLists.defaultList.filter(t => t.source == 'local')
      const nextLocalLists = {
        defaultList: [...mergedPortable.defaultList, ...localOnlyDefault],
        loveList: [...mergedPortable.loveList],
        tempList: [...mobileLists.tempList],
        userList: plain(mergedPortable.userList),
      }
      if (JSON.stringify(nextLocalLists) != JSON.stringify(mobileLists)) {
        mobileOverwriteRemoteFlags.push(true)
        mobileLists = nextLocalLists
      }
      const nextRemoteCanonical = utils.canonicalWebDAVListsJSON(mergedPortable)
      const prevRemoteCanonical = remoteLists ? utils.canonicalWebDAVListsJSON(remoteLists) : ''
      const nextTombsCanonical = utils.canonicalWebDAVTombstonesJSON(mergedTombstones)
      const prevTombsCanonical = utils.canonicalWebDAVTombstonesJSON(remotePl?.tombstones)
      if (!remotePl || nextRemoteCanonical != prevRemoteCanonical || nextTombsCanonical != prevTombsCanonical) {
        const payload = {
          version: '2',
          lastModified: Date.now(),
          data: mergedPortable,
          ...(typeof remotePl?.dislike == 'string' ? { dislike: remotePl.dislike } : {}),
          ...(utils.hasAnyWebDAVTombstones(mergedTombstones) ? { tombstones: mergedTombstones } : {}),
        }
        mobilePlaylistUploads++
        transport.files.set(plPath, JSON.stringify(payload, null, 2))
      }
      mobileListsBase = utils.buildWebDAVListsBase(mergedPortable, engineMod.hashWebDAVLists(mergedPortable))

      const listPath = '/LX_Music/listening_archive.json'
      const rawList = transport.files.get(listPath)
      const remoteList = rawList ? utils.parseWebDAVListeningFile(rawList) : null
      const localArchive = {
        version: 1,
        updatedAt: baseDay + 500000,
        devices: { ...plain(mobileRemoteDevices), [mobileOwnLedger.deviceId]: plain(mobileOwnLedger) },
      }
      const mergedList = remoteList
        ? utils.mergeWebDAVListeningArchives(localArchive, remoteList)
        : localArchive
      mobileRemoteDevices = {}
      for (const [id, dev] of Object.entries(mergedList.devices)) {
        if (id != mobileOwnLedger.deviceId) mobileRemoteDevices[id] = plain(dev)
      }
      if (!remoteList || utils.canonicalWebDAVListeningJSON(mergedList) != utils.canonicalWebDAVListeningJSON(remoteList)) {
        mobileListeningUploads++
        transport.files.set(listPath, utils.serializeWebDAVListeningFile(mergedList))
      }
    }
    getMobileListeningTotals = () => {
      const devices = [mobileOwnLedger, ...Object.values(mobileRemoteDevices)]
      let totalSeconds = 0
      let sharedSeconds = 0
      for (const dev of devices) {
        for (const day of Object.values(dev.days || {})) {
          totalSeconds += Number(day.seconds) || 0
          for (const tr of Object.values(day.tracks || {})) {
            if (tr.id == 'tx_shared') sharedSeconds += Number(tr.seconds) || 0
          }
        }
      }
      return { totalSeconds, sharedSeconds }
    }
  }

  // Round 1: Desktop uploads initial -> Mobile merges & uploads combined
  await desktop.engine.sync()
  await runMobileSync()
  assert.ok(mobileOverwriteRemoteFlags.every(Boolean), 'Mobile sync must pass isRemote=true to avoid re-entrant auto-sync loops')

  // Cloud playlists must NEVER contain mobile device-local audio path, and MUST keep desktop dislike rules
  const cloudPl = JSON.parse(transport.files.get('/LX_Music/playlists.json'))
  assert.equal(cloudPl.dislike, 'desktop_dislike@artist')
  assert.equal(cloudPl.data.defaultList.some(t => t.source == 'local'), false)
  assert.ok(mobileLists.defaultList.some(t => t.id == 'local_phone_only'), 'Mobile must keep its own local audio file')

  // Round 2: Desktop pulls converged combined lists + listening archive (NO extra upload needed!)
  await desktop.engine.sync()
  assert.equal(desktop.value.lists.defaultList.map(t => t.id).join(','), 'tx_d1,tx_m1')
  assert.equal(desktop.value.lists.loveList.map(t => t.id).join(','), 'tx_d_love,tx_m_love')
  assert.equal(desktop.value.lists.userList.length, 1)
  assert.equal(desktop.value.lists.userList[0].list.map(t => t.id).join(','), 'tx_shared_d,tx_shared_m')
  assert.equal(desktop.value.dislike, 'desktop_dislike@artist')

  // Rounds 3..6: Alternating syncs between Desktop and Mobile MUST trigger ZERO uploads (no ping-pong!)
  const dPlWrites = transport.writes
  const dListWrites = transport.listeningWrites
  const mPlWrites = mobilePlaylistUploads
  const mListWrites = mobileListeningUploads
  for (let i = 0; i < 4; i++) {
    await runMobileSync()
    await desktop.engine.sync()
  }
  assert.equal(transport.writes, dPlWrites, 'Desktop must not ping-pong upload playlists')
  assert.equal(transport.listeningWrites, dListWrites, 'Desktop must not ping-pong upload listening archive')
  assert.equal(mobilePlaylistUploads, mPlWrites, 'Mobile must not ping-pong upload playlists')
  assert.equal(mobileListeningUploads, mListWrites, 'Mobile must not ping-pong upload listening archive')

  // Both Desktop and Mobile show the EXACT SAME combined listening total: 240s + 360s = 600s!
  const desktopReport = listeningDb.listeningReport('2026-12')
  const mobileTotals = getMobileListeningTotals()
  assert.equal(desktopReport.seconds, 600)
  assert.equal(mobileTotals.totalSeconds, 600)
  assert.equal(desktopReport.tracks.find(t => t.track.id == 'tx_shared').seconds, 600)
  assert.equal(mobileTotals.sharedSeconds, 600)

  // Round 7: Mobile reorders tracks inside userList[0] -> Desktop MUST adopt new order without reverting!
  mobileLists.userList[0].list.reverse()
  assert.equal(mobileLists.userList[0].list.map(t => t.id).join(','), 'tx_shared_m,tx_shared_d')
  await runMobileSync()
  await desktop.engine.sync()
  assert.equal(mobileLists.userList[0].list.map(t => t.id).join(','), 'tx_shared_m,tx_shared_d')
  assert.equal(desktop.value.lists.userList[0].list.map(t => t.id).join(','), 'tx_shared_m,tx_shared_d')

  // Round 8: Mobile deletes userList[0] -> Desktop MUST delete it too (NEVER resurrect deleted playlist!)
  mobileLists.userList = []
  await runMobileSync()
  assert.equal(mobileLists.userList.length, 0)
  await desktop.engine.sync()
  assert.equal(desktop.value.lists.userList.length, 0)
  await runMobileSync()
  assert.equal(mobileLists.userList.length, 0)

  // Round 9: Concurrent offline additions on both sides -> BOTH survive additively!
  mobileLists.defaultList.push(makeSong('m_after'))
  desktop.value.lists.defaultList.push(makeSong('d_after'))
  await runMobileSync()
  await desktop.engine.sync()
  await runMobileSync()
  assert.ok(desktop.value.lists.defaultList.some(t => t.id == 'tx_m_after'))
  assert.ok(desktop.value.lists.defaultList.some(t => t.id == 'tx_d_after'))
  assert.ok(mobileLists.defaultList.some(t => t.id == 'tx_m_after'))
  assert.ok(mobileLists.defaultList.some(t => t.id == 'tx_d_after'))

  db.close()
})

test('Desktop upgrade self-healing: legacy journal with baseListsHash but missing baseLists honors first post-upgrade deletion & reorder', async() => {
  const transport = createMemoryTransport()
  const baseLists = utils.normalizeWebDAVLists({
    defaultList: [makeSong('a'), makeSong('b')],
    loveList: [],
    userList: [{ id: 'pl_6', name: '6', locationUpdateTime: null, list: [makeSong('s1'), makeSong('s2')] }],
  })
  const baseHash = engineMod.hashWebDAVLists(baseLists)

  // Scenario 1: Desktop upgraded from v3.5.3 (has baseListsHash, no baseLists), local unchanged,
  //             while mobile deleted playlist 'pl_6' with tombstone -> Desktop MUST adopt deletion on first sync!
  const remoteAfterMobileDelete = utils.normalizeWebDAVLists({
    defaultList: [makeSong('b'), makeSong('a')],
    loveList: [],
    userList: [],
  })
  await transport.writePlaylists(
    '/LX_Music/',
    utils.serializeWebDAVPlaylistsFile(
      { lists: remoteAfterMobileDelete, dislike: '' },
      2000,
      { tombstones: { playlists: { pl_6: 2000 }, tracks: {} } },
    ),
  )

  let localState = { lists: plain(baseLists), dislike: '' }
  const journal1 = {
    baseListsHash: baseHash,
    baseDislikeHash: engineMod.hashWebDAVDislike(''),
    remoteLastModified: 1000,
    lastSync: 1000,
    extras: {},
  }
  const engine1 = new engineMod.WebDAVEngine({
    transport,
    journal: journal1,
    persist: next => Object.assign(journal1, plain(next)),
    syncPath: () => '/LX_Music/',
    local: async() => plain(localState),
    apply: async data => { localState = { lists: plain(data.lists), dislike: data.dislike ?? localState.dislike } },
    backup: () => {},
    guard: () => {},
    now: () => 3000,
  })
  await engine1.sync()
  assert.equal(localState.lists.userList.length, 0)
  assert.equal(localState.lists.defaultList.map(t => t.id).join(','), 'tx_b,tx_a')
  assert.ok(journal1.baseLists, 'Journal should now persist full baseLists')

  // Scenario 2: Legacy desktop deletes 'pl_6' locally before first sync while remote still matches baseHash ->
  //             Desktop MUST keep deletion and emit tombstone to cloud!
  const transport2 = createMemoryTransport()
  await transport2.writePlaylists(
    '/LX_Music/',
    utils.serializeWebDAVPlaylistsFile({ lists: baseLists, dislike: '' }, 1000, {}),
  )
  let localState2 = {
    lists: utils.normalizeWebDAVLists({
      defaultList: [makeSong('a'), makeSong('b')],
      loveList: [],
      userList: [],
    }),
    dislike: '',
  }
  const journal2 = {
    baseListsHash: baseHash,
    baseDislikeHash: engineMod.hashWebDAVDislike(''),
    remoteLastModified: 1000,
    lastSync: 1000,
    extras: {},
  }
  const engine2 = new engineMod.WebDAVEngine({
    transport: transport2,
    journal: journal2,
    persist: next => Object.assign(journal2, plain(next)),
    syncPath: () => '/LX_Music/',
    local: async() => plain(localState2),
    apply: async data => { localState2 = { lists: plain(data.lists), dislike: data.dislike ?? localState2.dislike } },
    backup: () => {},
    guard: () => {},
    now: () => 4000,
  })
  await engine2.sync()
  assert.equal(localState2.lists.userList.length, 0)
  const remote2 = await transport2.readPlaylists('/LX_Music/')
  assert.equal(remote2.data.lists.userList.length, 0)
  assert.ok(remote2.extras.tombstones?.playlists?.pl_6 > 0)
})
