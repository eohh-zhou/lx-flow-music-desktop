import { safeStorage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { mainHandle } from '@common/mainIpc'
import { WIN_MAIN_RENDERER_EVENT_NAME as names } from '@common/ipcNames'
import { WEBDAV_DEFAULT_PATH } from '@common/types/webdavSync'
import type { WebDAVCommand, WebDAVResult, WebDAVStatus } from '@common/types/webdavSync'
import { normalizeWebDAVPath, normalizeWebDAVUrl } from '@common/utils/webdavSync'
import getStore from '@main/utils/store'
import { WebDAVClient } from './client'
import { WebDAVEngine } from './engine'
import type { WebDAVJournal } from './engine'

const errorCodes = new Set([
  'invalid_url',
  'invalid_path',
  'invalid_username',
  'secure_storage',
  'not_configured',
  'network',
  'auth_failed',
  'forbidden',
  'not_found',
  'locked',
  'rate_limit',
  'quota_exceeded',
  'server_error',
  'too_large',
  'invalid_data',
  'remote_empty',
  'local_changed',
  'conflict_changed',
  'lan_enabled',
  'google_auto_enabled',
  'busy',
  'invalid_choice',
])

const errorCode = (error: unknown) =>
  error instanceof Error && errorCodes.has(error.message) ? error.message : 'operation_failed'

const canEncrypt = () =>
  safeStorage.isEncryptionAvailable() && !(process.platform == 'linux' && safeStorage.getSelectedStorageBackend() == 'basic_text')

const hasControlChars = (value: string) => {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 32 || code == 127) return true
  }
  return false
}

const emptyJournal = (): WebDAVJournal => ({
  baseListsHash: '',
  baseLists: undefined,
  baseDislikeHash: '',
  remoteLastModified: 0,
  lastSync: 0,
  extras: {},
})

export default () => {
  const store = getStore('webdav_sync')
  let password = ''
  const savedVault = store.get<string>('passwordVault')
  if (savedVault && safeStorage.isEncryptionAvailable()) {
    try {
      const decrypted = safeStorage.decryptString(Buffer.from(savedVault, 'base64'))
      if (typeof decrypted == 'string') password = decrypted
    } catch { /* Require re-entry when the OS encryption key is unavailable. */ }
  }

  let url = store.get<string>('url') ?? ''
  let username = store.get<string>('username') ?? ''
  let syncPath = store.get<string>('path') ?? WEBDAV_DEFAULT_PATH
  try { syncPath = normalizeWebDAVPath(syncPath) } catch { syncPath = WEBDAV_DEFAULT_PATH }

  const journal: WebDAVJournal = {
    ...emptyJournal(),
    ...(store.get<Partial<WebDAVJournal>>('journal') ?? {}),
  }

  const isConfigured = () => Boolean(url && username && password)

  const state: Omit<WebDAVStatus, 'configured' | 'url' | 'username' | 'hasPassword' | 'path' | 'lastSync' | 'lastAction' | 'conflict'> = {
    auto: store.get<boolean>('auto') === true,
    busy: false,
    phase: 'idle',
    error: '',
  }

  const resetJournal = () => {
    Object.assign(journal, emptyJournal())
    store.set('journal', journal)
    engine.conflict = null
  }

  const guard = () => {
    if (global.lx.appSetting['sync.enable']) throw new Error('lan_enabled')
    if (getStore('cloud_sync').get<boolean>('auto') === true) throw new Error('google_auto_enabled')
  }

  const client = new WebDAVClient(() => (isConfigured() ? { url, username, password } : null))

  let applying = false
  const engine = new WebDAVEngine({
    transport: client,
    journal,
    persist: next => { store.set('journal', next) },
    syncPath: () => syncPath,
    local: async() => global.lx.worker.dbService.webdavSyncRead(),
    localListening: async() => global.lx.worker.dbService.listeningSyncRead(),
    applyListening: async archive => {
      guard()
      await global.lx.worker.dbService.listeningSyncApply(archive)
    },
    guard,
    backup: data => {
      const dir = path.join(global.lxDataPath, 'webdav-sync-backups')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(
        path.join(dir, `${Date.now()}-${randomUUID()}.json`),
        JSON.stringify({ protocol: 'lx-flow-webdav-backup', version: 1, createdAt: Date.now(), data }),
        { encoding: 'utf8', flag: 'wx' },
      )
    },
    apply: async(data, expectedHash) => {
      guard()
      applying = true
      try {
        const result = await global.lx.worker.dbService.webdavSyncApply(data, expectedHash)
        global.lx.event_list.notifyCloudListReplace(result.lists)
        if (result.dislikeUpdated) global.lx.event_dislike.notifyCloudDislikeReplace(result.dislike)
      } finally {
        applying = false
      }
    },
  })

  const status = (): WebDAVStatus => ({
    configured: isConfigured(),
    url,
    username,
    hasPassword: Boolean(password),
    path: syncPath,
    auto: state.auto,
    busy: state.busy,
    phase: state.phase,
    error: state.error,
    lastSync: journal.lastSync,
    lastAction: engine.lastAction,
    conflict: engine.conflict,
  })

  let debounce: NodeJS.Timeout | null = null
  let listeningDebounce: NodeJS.Timeout | null = null

  const savePassword = (nextPassword: string) => {
    if (!nextPassword) {
      password = ''
      store.set('passwordVault', '')
      return
    }
    if (!canEncrypt()) throw new Error('secure_storage')
    const encrypted = safeStorage.encryptString(nextPassword).toString('base64')
    store.set('passwordVault', encrypted)
    password = nextPassword
  }

  const run = async(command: WebDAVCommand): Promise<WebDAVResult> => {
    if (command?.action == 'status') return { ok: true, status: status() }
    if (state.busy) return { ok: false, error: 'busy', status: status() }
    state.busy = true
    state.error = ''
    try {
      switch (command?.action) {
        case 'configure': {
          const cfg = command.config
          if (!cfg || typeof cfg != 'object') throw new Error('invalid_choice')
          const rawUrl = typeof cfg.url == 'string' ? cfg.url.trim() : ''
          const nextUrl = rawUrl ? normalizeWebDAVUrl(rawUrl) : ''
          const nextUsername = typeof cfg.username == 'string' ? cfg.username.trim() : ''
          if (nextUsername.length > 200 || hasControlChars(nextUsername)) throw new Error('invalid_username')
          const nextPath = normalizeWebDAVPath(cfg.path ?? WEBDAV_DEFAULT_PATH)
          const nextAuto = Boolean(cfg.auto)

          let nextPassword = password
          if (cfg.clearPassword) nextPassword = ''
          else if (typeof cfg.password == 'string' && cfg.password.length > 0) nextPassword = cfg.password

          const nextConfigured = Boolean(nextUrl && nextUsername && nextPassword)
          if (nextAuto) {
            if (!nextConfigured) throw new Error('not_configured')
            guard()
          }

          if (cfg.clearPassword) savePassword('')
          else if (typeof cfg.password == 'string' && cfg.password.length > 0) savePassword(cfg.password)

          const targetChanged = nextUrl != url || nextUsername != username || nextPath != syncPath
          url = nextUrl
          username = nextUsername
          syncPath = nextPath
          state.auto = nextConfigured ? nextAuto : false

          store.set('url', url)
          store.set('username', username)
          store.set('path', syncPath)
          store.set('auto', state.auto)

          if (targetChanged || !nextConfigured) resetJournal()
          state.phase = 'idle'
          engine.lastAction = ''
          if (state.auto) schedule()
          break
        }
        case 'test':
          if (!isConfigured()) throw new Error('not_configured')
          state.phase = 'testing'
          await engine.test()
          state.phase = journal.lastSync ? 'synced' : 'idle'
          break
        case 'sync':
        case 'upload':
        case 'download':
        case 'resolve':
          if (!isConfigured()) throw new Error('not_configured')
          state.phase = 'syncing'
          if (command.action == 'sync') await engine.sync()
          else if (command.action == 'upload') await engine.upload()
          else if (command.action == 'download') await engine.download()
          else if (command.action == 'resolve' && (command.choice == 'local' || command.choice == 'remote' || command.choice == 'merge')) await engine.resolve(command.token, command.choice)
          else throw new Error('invalid_choice')
          state.phase = engine.conflict ? 'conflict' : journal.lastSync ? 'synced' : 'idle'
          break
        default:
          throw new Error('invalid_choice')
      }
      state.busy = false
      return { ok: true, status: status() }
    } catch (error) {
      state.error = errorCode(error)
      state.phase = engine.conflict ? 'conflict' : 'error'
      state.busy = false
      return { ok: false, error: state.error, status: status() }
    }
  }

  const autoSync = () => {
    if (!state.auto || !isConfigured() || state.busy || engine.conflict) return
    if (global.lx.appSetting['sync.enable'] || getStore('cloud_sync').get<boolean>('auto') === true) return
    void run({ action: 'sync' })
  }

  const schedule = () => {
    if (!state.auto || applying) return
    if (debounce) clearTimeout(debounce)
    debounce = setTimeout(autoSync, 10000)
    debounce.unref()
  }

  const scheduleListening = () => {
    if (!state.auto || applying) return
    if (listeningDebounce) clearTimeout(listeningDebounce)
    listeningDebounce = setTimeout(autoSync, 60000)
    listeningDebounce.unref()
  }

  setInterval(autoSync, 5 * 60 * 1000).unref()
  global.lx.event_list.on('list_changed', schedule)
  global.lx.event_dislike.on('dislike_changed', schedule)
  ;(global.lx as any).notifyWebDAVListeningChanged = scheduleListening
  schedule()
  mainHandle<WebDAVCommand, WebDAVResult>(names.webdav_sync_action, async({ params }) => run(params))
}
