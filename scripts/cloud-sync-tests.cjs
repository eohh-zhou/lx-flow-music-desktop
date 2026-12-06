const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
const plain = value => JSON.parse(JSON.stringify(value))

function loader(mocks = {}) {
  const cache = new Map()
  const load = file => {
    file = path.resolve(root, file)
    if (Object.hasOwn(mocks, file)) return mocks[file]
    if (cache.has(file)) return cache.get(file).exports
    const module = { exports: {} }; cache.set(file, module)
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText
    vm.runInNewContext(code, { module, exports: module.exports, Buffer, console, process, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, setInterval, clearInterval, require(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      if (name.startsWith('node:')) return require(name)
      let target = name.startsWith('@common/') ? path.join(root, 'src/common', name.slice(8)) : name.startsWith('@main/') ? path.join(root, 'src/main', name.slice(6)) : name.startsWith('.') ? path.resolve(path.dirname(file), name) : null
      if (!target) throw new Error('Unexpected dependency: ' + name)
      if (Object.hasOwn(mocks, target)) return mocks[target]
      if (fs.existsSync(target + '.ts')) target += '.ts'
      else if (fs.existsSync(path.join(target, 'index.ts'))) target = path.join(target, 'index.ts')
      return load(target)
    } }, { filename: file })
    return module.exports
  }
  return load
}
const load = loader()
const { normalizeCloudData, preserveLocalTracks, canonicalCloudJSON } = load('src/common/utils/cloudSync.ts')
const { createRevision, cloudHash, revisionHeads, parseRevision, decideSync } = load('src/main/modules/cloudSync/protocol.ts')
const { CloudEngine } = load('src/main/modules/cloudSync/engine.ts')
const device = { id: '11111111-1111-4111-8111-111111111111', name: 'Test desktop' }
const song = (id = '1') => ({ id: 'tx_' + id, source: 'tx', name: '曲 ' + id, singer: '歌手', interval: '03:00', meta: { songId: id, albumName: '专辑', strMediaMid: id, qualitys: [{ type: '128k', size: null }], _qualitys: { '128k': { size: null } } } })
const data = (id = '1') => normalizeCloudData({ lists: { defaultList: [song(id)], loveList: [], userList: [] }, dislike: '' })
const revision = (value, parents = []) => createRevision(value, parents, device.id, device.name)
const header = rev => { const { data, ...rest } = plain(rev); return { ...rest, fileId: rev.id } }

function transport() {
  const records = new Map()
  return {
    records, writes: 0, failAfterWrite: false,
    async list() { return [...records.values()].map(header) },
    async read(head) { const value = records.get(head.id); return parseRevision(JSON.stringify(value), head) },
    async write(value) { this.writes++; records.set(value.id, plain(value)); if (this.failAfterWrite) { this.failAfterWrite = false; throw new Error('network') } },
  }
}
function client(remote, value = data(), saved) {
  const h = { value: plain(value), backups: [], journal: saved ?? { base: null, pending: null, lastSync: 0 }, blocked: false }
  h.engine = new CloudEngine({
    transport: remote, journal: h.journal, persist: next => { h.saved = plain(next) },
    local: async() => plain(h.value),
    apply: async(next, expected) => { if (cloudHash(h.value) != expected) throw new Error('local_changed'); h.value = plain(next) },
    backup: current => h.backups.push(plain(current)), guard: () => { if (h.blocked) throw new Error('lan_enabled') }, device: () => device,
  })
  return h
}

test('Portable projection strips paths, URLs and tokens, preserves order and all supported qualities', () => {
  const original = data()
  Object.assign(original.lists.defaultList[0].meta, { picUrl: 'https://private', lrcUrl: 'secret', toggleMusicInfo: { cookie: 'secret' }, token: 'secret' })
  original.lists.defaultList.push({ id: 'local', source: 'local', meta: { filePath: 'C:/private.mp3' } })
  original.lists.userList.push({ id: 'local-list', name: 'Local list', locationUpdateTime: 33, list: [original.lists.defaultList[1]] })
  const result = normalizeCloudData(original, true)
  assert.equal(result.lists.defaultList.length, 1)
  assert.equal(result.lists.userList[0].list.length, 0)
  assert.doesNotMatch(JSON.stringify(result), /private|secret|filePath|picUrl/)
  const restored = preserveLocalTracks(result, original.lists)
  assert.equal(restored.defaultList[1].id, 'local')
  assert.equal(restored.userList[0].list[0].id, 'local')
  assert.deepEqual(plain(normalizeCloudData({ lists: restored, dislike: '' }, true)), plain(result))
  for (const type of ['128k', '192k', '320k', 'flac', 'flac24bit', 'ape', 'wav']) {
    const sample = data(); sample.lists.defaultList[0].meta.qualitys = [{ type, size: '3MB' }]
    assert.equal(normalizeCloudData(sample).lists.defaultList[0].meta.qualitys[0].type, type)
  }
  assert.equal(normalizeCloudData({ ...data(), dislike: ' A @ B \na@b\n@ Singer\n\n' }).dislike, '@singer\na@b')
})

test('Canonical serialization is deterministic and rejects malformed, future, and tampered revisions', () => {
  assert.equal(canonicalCloudJSON({ z: 1, a: ['汉字', 1, null] }), '{"a":["汉字",1,null],"z":1}')
  const r = revision(data())
  assert.deepEqual(plain(parseRevision(JSON.stringify(r), header(r))), plain(r))
  for (const modify of [r => { r.version = 2 }, r => { r.data.dislike = 'changed' }, r => { r.data.secret = 'extra' }, r => { r.parents = [r.id] }, r => { r.data.lists.userList = [{ id: '__proto__', name: '', list: [] }] }]) {
    const broken = plain(r); modify(broken)
    assert.throws(() => parseRevision(JSON.stringify(broken), header(r)))
  }
  const duplicate = data(); duplicate.lists.defaultList.push(song())
  assert.throws(() => normalizeCloudData(duplicate), /invalid_data/)
})

test('Published mobile interoperability vector has a stable hash and validates as a v1 revision', () => {
  const example = JSON.parse(fs.readFileSync(path.join(root, 'doc/cloud-sync-v1.example.json'), 'utf8'))
  assert.equal(cloudHash(normalizeCloudData(example.data)), 'ef50a5697a8058a79de4e39c78f4f3a7c00bf2247ae8d62fb64216fd1d4a4369')
  assert.deepEqual(plain(parseRevision(JSON.stringify(example), header(example))), example)
})

test('DAG heads detect concurrent writes, missing ancestors, cycles and ID collisions', () => {
  const a = revision(data()); const b = revision(data('2'), [a.id]); const c = revision(data('3'), [a.id])
  assert.equal(revisionHeads([a, b, c].map(header)).length, 2)
  const merge = revision(data('2'), [b.id, c.id])
  assert.equal(revisionHeads([a, b, c, merge].map(header))[0].id, merge.id)
  assert.equal(revisionHeads([header(a), { ...header(a), fileId: 'duplicate-file' }]).length, 1)
  assert.throws(() => revisionHeads([header(b)]), /incomplete_history/)
  assert.throws(() => revisionHeads([header(a), { ...header(a), hash: '0'.repeat(64) }]), /invalid_data/)
  assert.throws(() => revisionHeads([{ ...header(a), parents: [b.id] }, header(b)]), /invalid_data/)
})

test('Sync decisions never choose a concurrent winner by device clock', () => {
  const a = revision(data()); const head = header(a)
  assert.equal(decideSync(data(), [], null), 'upload')
  assert.equal(decideSync(data(), [], { id: a.id, hash: a.hash }), 'missing')
  assert.equal(decideSync(data(), [head], null), 'equal')
  assert.equal(decideSync(data('2'), [head], null), 'conflict')
  assert.equal(decideSync(data('2'), [head], { id: a.id, hash: a.hash }), 'upload')
  assert.equal(decideSync(data(), [head, header(revision(data()))], { id: a.id, hash: a.hash }), 'conflict')
})

test('Two clients publish, pull, detect divergent local edits and resolve without deleting history', async() => {
  const remote = transport(); const desktop = client(remote)
  await desktop.engine.sync(); assert.equal(remote.writes, 1)
  await desktop.engine.sync(); assert.equal(remote.writes, 1)
  const phone = client(remote)
  await phone.engine.sync()
  phone.value = plain(data('2')); await phone.engine.sync()
  await desktop.engine.sync(); assert.deepEqual(desktop.value, plain(data('2')))
  assert.equal(desktop.backups.length, 1)
  desktop.value = plain(data('desktop')); phone.value = plain(data('phone'))
  await phone.engine.sync(); await desktop.engine.sync()
  assert.ok(desktop.engine.conflict)
  const previous = remote.records.size
  await desktop.engine.resolve(desktop.engine.conflict.token, 'local')
  assert.equal(remote.records.size, previous + 1)
  await phone.engine.sync(); assert.deepEqual(phone.value, desktop.value)
  assert.equal(desktop.engine.conflict, null)
})

test('First contact asks before replacing even an empty local library, and stale choices cannot overwrite edits', async() => {
  const remote = transport(); const first = client(remote); await first.engine.sync()
  const empty = normalizeCloudData({ lists: { defaultList: [], loveList: [], userList: [] }, dislike: '' })
  const other = client(remote, empty); await other.engine.sync()
  assert.ok(other.engine.conflict)
  const token = other.engine.conflict.token; other.value = plain(data('new-edit'))
  await assert.rejects(other.engine.resolve(token, 'local'), /conflict_changed/)
  assert.equal(remote.writes, 1)
  const chosen = other.engine.conflict.remote[0].id
  await other.engine.resolve(other.engine.conflict.token, chosen)
  assert.deepEqual(other.value, plain(data()))
  assert.deepEqual(other.backups[0], plain(data('new-edit')))
})

test('Uncertain uploads survive restarts and retry with the same revision ID', async() => {
  const remote = transport(); const first = client(remote)
  remote.failAfterWrite = true
  await assert.rejects(first.engine.sync(), /network/)
  assert.ok(first.saved.pending)
  const id = first.saved.pending.id
  const restarted = client(remote, first.value, first.saved)
  await restarted.engine.sync()
  assert.equal(remote.writes, 1)
  assert.equal(restarted.journal.base.id, id)
  assert.equal(restarted.journal.pending, null)
  assert.equal(remote.records.size, 1)
})

test('A local edit during download is rejected at commit and remains available for conflict resolution', async() => {
  const remote = transport(); const a = client(remote); await a.engine.sync()
  const b = client(remote); await b.engine.sync(); b.value = plain(data('remote')); await b.engine.sync()
  const read = remote.read.bind(remote)
  remote.read = async head => { const result = await read(head); a.value = plain(data('edited-during-download')); return result }
  const base = a.journal.base.id
  await assert.rejects(a.engine.sync(), /local_changed/)
  assert.equal(a.journal.base.id, base)
  assert.deepEqual(a.value, plain(data('edited-during-download')))
  remote.read = read; await a.engine.sync(); assert.ok(a.engine.conflict)
})

test('History restore appends a new revision and backs up current content; LAN guard prevents cloud writes', async() => {
  const remote = transport(); const a = client(remote); await a.engine.sync()
  const first = a.journal.base.id
  a.value = plain(data('new')); await a.engine.sync()
  await a.engine.loadHistory(); assert.equal(a.engine.history.length, 2)
  await a.engine.restore(first)
  assert.equal(remote.records.size, 3)
  assert.deepEqual(a.value, plain(data()))
  assert.deepEqual(a.backups[0], plain(data('new')))
  a.blocked = true; a.value = plain(data('blocked'))
  await assert.rejects(a.engine.sync(), /lan_enabled/)
  assert.equal(remote.writes, 3)
})

function database() {
  const db = new DatabaseSync(':memory:')
  let transaction = 0
  const adapter = {
    transaction(fn) { return (...args) => { const name = 'sp' + ++transaction; db.exec('SAVEPOINT ' + name); try { const value = fn(...args); db.exec('RELEASE ' + name); return value } catch (error) { db.exec('ROLLBACK TO ' + name); db.exec('RELEASE ' + name); throw error } } },
    prepare(sql) {
      const stmt = db.prepare(sql); stmt.setAllowUnknownNamedParameters(true)
      return Object.fromEntries(['all', 'get', 'run'].map(method => [method, (...args) => stmt[method](...args.map(arg => arg && typeof arg == 'object' ? Object.fromEntries(Object.entries(arg).map(([key, value]) => [key, value ?? null])) : arg ?? null))]))
    },
  }
  const mocked = loader({
    [path.join(root, 'src/main/worker/dbService/db')]: { getDB: () => adapter },
    '@common/constants': { LIST_IDS: { DEFAULT: 'default', LOVE: 'love', TEMP: 'temp' }, SPLIT_CHAR: { DISLIKE_NAME: '@', DISLIKE_NAME_ALIAS: '#' } },
    '@common/utils/common': { arrPush: (target, values) => target.push(...values) }, '@common/types/library': { toLibraryTrack: value => value },
  })
  for (const sql of mocked('src/main/worker/dbService/tables.ts').default.values()) db.exec(sql)
  return { db, list: mocked('src/main/worker/dbService/modules/list/index.ts'), worker: mocked('src/main/worker/dbService/modules/cloudSync/index.ts') }
}

test('Real SQLite applies list + dislike atomically, preserves local tracks/temp/history, and invalidates caches only on success', () => {
  const { db, list, worker } = database()
  const original = data().lists
  const local = { id: 'local_1', source: 'local', name: 'Local', singer: '', interval: '01:00', meta: { filePath: 'D:/private.mp3', ext: 'mp3' } }
  original.defaultList.push(local)
  original.userList.push({ id: 'local_only', name: 'Retained local', locationUpdateTime: null, list: [local] })
  list.listDataOverwrite({ ...original, tempList: [song('temp')] })
  db.prepare("INSERT INTO dislike_list VALUES ('music', 'old', NULL)").run()
  db.prepare("INSERT INTO dislike_list VALUES ('other', 'keep', NULL)").run()
  db.prepare("INSERT INTO listening_session VALUES ('listen', 1, 100, '{}')").run()
  const before = worker.cloudSyncRead()
  assert.doesNotMatch(JSON.stringify(before), /private.mp3/)
  db.exec("CREATE TRIGGER fail_rule BEFORE INSERT ON dislike_list WHEN NEW.content='fail' BEGIN SELECT RAISE(ABORT, 'simulated full disk'); END")
  const next = data('new'); next.dislike = 'fail'
  assert.throws(() => worker.cloudSyncApply(next, cloudHash(before)), /simulated full disk/)
  assert.deepEqual(plain(worker.cloudSyncRead()), plain(before))
  assert.equal(list.getListMusics('default')[0].id, 'tx_1')
  next.dislike = 'new'
  assert.throws(() => worker.cloudSyncApply(next, 'bad hash'), /local_changed/)
  worker.cloudSyncApply(next, cloudHash(before))
  assert.equal(list.getListMusics('default')[0].id, 'tx_new')
  assert.equal(list.getListMusics('default')[1].meta.filePath, 'D:/private.mp3')
  assert.equal(list.getListMusics('local_only')[0].id, 'local_1')
  assert.equal(list.getListMusics('temp')[0].id, 'tx_temp')
  assert.equal(db.prepare("SELECT content FROM dislike_list WHERE type='other'").get().content, 'keep')
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM listening_session').get().n, 1)
  assert.equal(worker.cloudSyncRead().dislike, 'new')
  db.close()
})

function googleFixture(fetcher, openExternal) {
  const saved = new Map()
  const subject = loader({ electron: {
    net: { fetch: fetcher }, shell: { openExternal },
    safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret', encryptString: text => Buffer.from('encrypted:' + text), decryptString: bytes => bytes.toString().slice(10) },
  } })('src/main/modules/cloudSync/google.ts')
  const drive = new subject.GoogleDrive({ get: key => saved.get(key), set: (key, value) => saved.set(key, value) })
  const config = JSON.stringify({ installed: { client_id: 'test.apps.googleusercontent.com', client_secret: 'secret', project_id: 'project', auth_uri: 'https://untrusted.invalid', token_uri: 'https://untrusted.invalid' } })
  drive.importClient(config)
  return { drive, saved, subject, config }
}
const response = (data, status = 200, headers) => new Response(typeof data == 'string' ? data : JSON.stringify(data), { status, headers })

test('OAuth uses external Google browser, PKCE/state and loopback; ignores configurable endpoints and persists no plain token', async() => {
  let auth; let exchange
  const h = googleFixture(async(url, init) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token')
    exchange = new URLSearchParams(init.body)
    return response({ access_token: 'test-access-token', refresh_token: 'test-refresh-token', expires_in: 3600, scope: 'https://www.googleapis.com/auth/drive.appdata' })
  }, async url => {
    auth = new URL(url)
    assert.equal(auth.origin, 'https://accounts.google.com')
    const callback = new URL(auth.searchParams.get('redirect_uri'))
    assert.equal(callback.hostname, '127.0.0.1')
    callback.searchParams.set('state', 'wrong'); callback.searchParams.set('code', 'code')
    assert.equal((await fetch(callback)).status, 400)
    callback.searchParams.set('state', auth.searchParams.get('state'))
    assert.equal((await fetch(callback)).status, 200)
  })
  await h.drive.connect()
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(crypto.createHash('sha256').update(exchange.get('code_verifier')).digest('base64url'), auth.searchParams.get('code_challenge'))
  assert.equal(exchange.get('redirect_uri'), auth.searchParams.get('redirect_uri'))
  assert.ok(h.drive.connected)
  assert.doesNotMatch(h.saved.get('vault'), /test-access-token|test-refresh-token|secret/)
  h.drive.disconnect(); assert.equal(h.drive.connected, false)
  for (const bad of ['{}', JSON.stringify({ web: JSON.parse(h.config).installed }), '{']) assert.throws(() => h.subject.parseGoogleClient(bad), /invalid_client/)
})

test('OAuth cancellation closes the callback server and never stores a token', async() => {
  let redirect
  const h = googleFixture(async() => { throw new Error('should not exchange') }, async url => { redirect = new URL(url).searchParams.get('redirect_uri'); h.drive.cancel() })
  await assert.rejects(h.drive.connect(), /auth_cancelled/)
  assert.equal(h.drive.connected, false)
  await assert.rejects(fetch(redirect))
})

test('Google response size is bounded and network errors do not expose authorization headers', async() => {
  const h = googleFixture(async() => response('x'.repeat(100)), async() => {})
  await assert.rejects(h.subject.googleRequest('https://www.googleapis.com/test', {}, 20), /too_large/)
  const fail = googleFixture(async() => { throw new Error('Authorization: Bearer secret') }, async() => {})
  await assert.rejects(fail.subject.googleRequest('https://www.googleapis.com/test'), error => error.message == 'network')
})

test('An incomplete encrypted configuration does not crash startup or expose stale credentials', () => {
  const h = googleFixture(async() => response({}), async() => {})
  for (const corrupt of [{}, null, { client: { client_id: 'invalid' }, refresh: 'stale' }]) {
    const drive = new h.subject.GoogleDrive({ get: () => Buffer.from('encrypted:' + JSON.stringify(corrupt)).toString('base64'), set: () => {} })
    assert.equal(drive.configured, false)
    assert.equal(drive.connected, false)
    assert.equal(drive.projectId, '')
  }
})

const authenticated = h => {
  const vault = { client: JSON.parse(h.config).installed, refresh: 'refresh', access: 'access', expires: Date.now() + 3600000 }
  h.saved.set('vault', Buffer.from('encrypted:' + JSON.stringify(vault)).toString('base64'))
  return new h.subject.GoogleDrive({ get: key => h.saved.get(key), set: (key, value) => h.saved.set(key, value) })
}
const properties = r => ({ protocol: r.protocol, version: '1', id: r.id, hash: r.hash, deviceId: r.deviceId, deviceName: r.deviceName, createdAt: String(r.createdAt), parentCount: String(r.parents.length), ...Object.fromEntries(r.parents.map((p, i) => ['p' + i, p])) })

test('Drive lists all pages, refreshes a rejected access token once, and validates downloaded snapshots', async() => {
  const a = revision(data()); const b = revision(data('2'), [a.id])
  let unauthorized = true; let refreshes = 0; const requests = []
  const h = googleFixture(async(url, init) => {
    requests.push(url)
    if (url == 'https://oauth2.googleapis.com/token') {
      assert.equal(new URLSearchParams(init.body).get('grant_type'), 'refresh_token')
      refreshes++; return response({ access_token: 'new-access', expires_in: 3600 })
    }
    if (unauthorized) { unauthorized = false; return response({}, 401) }
    assert.equal(init.headers.Authorization, 'Bearer new-access')
    const u = new URL(url)
    if (u.searchParams.has('alt')) return response(b)
    assert.equal(u.searchParams.get('spaces'), 'appDataFolder')
    assert.ok(u.searchParams.get('q').includes('appProperties'))
    return u.searchParams.has('pageToken') ? response({ files: [{ id: b.id, appProperties: properties(b) }] }) : response({ nextPageToken: 'second', files: [{ id: a.id, appProperties: properties(a) }] })
  }, async() => {})
  const drive = authenticated(h)
  const headers = await drive.list()
  assert.equal(headers.length, 2)
  assert.equal(refreshes, 1)
  assert.deepEqual(plain(await drive.read(headers[1])), plain(b))
  assert.equal(requests.length, 5)
})

test('Resumable uploads use hidden app data and bounded parent properties, and refuse foreign upload locations', async() => {
  let uploaded; let metadata; let badLocation = false
  const h = googleFixture(async(url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer access')
    if (init.method == 'POST') {
      metadata = JSON.parse(init.body)
      return response('', 200, { location: badLocation ? 'https://other.invalid/token-steal' : 'https://www.googleapis.com/upload/drive/v3/files?upload_id=test' })
    }
    assert.equal(init.method, 'PUT'); uploaded = JSON.parse(init.body); return response({ id: 'file' })
  }, async() => {})
  const drive = authenticated(h)
  const r = revision(data(), Array.from({ length: 20 }, () => crypto.randomUUID()))
  await drive.write(r)
  assert.deepEqual(metadata.parents, ['appDataFolder'])
  assert.equal(metadata.appProperties.parentCount, '20')
  assert.ok(Object.keys(metadata.appProperties).length <= 30)
  for (const [key, value] of Object.entries(metadata.appProperties)) assert.ok(Buffer.byteLength(key) + Buffer.byteLength(value) <= 124)
  assert.deepEqual(uploaded, plain(r))
  badLocation = true
  await assert.rejects(drive.write(r), /google_error/)
})

test('Incomplete cloud queries, malformed versions and cloud erasure stop synchronization', async() => {
  for (const result of [{ incompleteSearch: true, files: [] }, { files: [{ id: 'x', appProperties: { protocol: 'lx-flow-sync', version: '2' } }] }]) {
    const h = googleFixture(async() => response(result), async() => {})
    await assert.rejects(authenticated(h).list(), /incomplete_history|unsupported_protocol/)
  }
  const remote = transport(); const a = client(remote); await a.engine.sync()
  remote.records.clear()
  await assert.rejects(a.engine.sync(), /incomplete_history/)
  remote.records.set('replacement', revision(data('replacement')))
  await assert.rejects(a.engine.sync(), /incomplete_history/)
  assert.deepEqual(a.value, plain(data()))
})

test('A second concurrent upload produces two heads and explicit conflict instead of last-writer wins', async() => {
  const remote = transport(); const a = client(remote); const b = client(remote)
  await a.engine.sync(); await b.engine.sync()
  a.value = plain(data('a')); b.value = plain(data('b'))
  const write = remote.write.bind(remote)
  let entered = 0; let release
  const both = new Promise(resolve => { release = resolve })
  remote.write = async r => { entered++; if (entered == 2) release(); await both; await write(r) }
  await Promise.all([a.engine.sync(), b.engine.sync()])
  assert.equal(revisionHeads(await remote.list()).length, 2)
  assert.ok(a.engine.conflict); assert.ok(b.engine.conflict)
  const before = remote.records.size
  remote.write = write
  await a.engine.resolve(a.engine.conflict.token, 'local')
  assert.equal(remote.records.size, before + 1)
  const head = revisionHeads(await remote.list())[0]
  assert.equal(head.parents.length, 2)
  await b.engine.sync(); assert.deepEqual(b.value, a.value)
})

test('Saving the outbox or local backup must succeed before upload or replacement', async() => {
  const remote = transport()
  const a = client(remote)
  a.engine.options.persist = () => { throw new Error('disk-full') }
  await assert.rejects(a.engine.sync(), /disk-full/)
  assert.equal(remote.writes, 0)
  const good = client(remote); await good.engine.sync()
  const pull = client(remote); await pull.engine.sync()
  good.value = plain(data('new')); await good.engine.sync()
  pull.engine.options.backup = () => { throw new Error('disk-full') }
  await assert.rejects(pull.engine.sync(), /disk-full/)
  assert.deepEqual(pull.value, plain(data()))
})
