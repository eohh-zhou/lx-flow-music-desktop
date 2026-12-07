import { dialog } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { mainHandle } from '@common/mainIpc'
import { WIN_MAIN_RENDERER_EVENT_NAME as names } from '@common/ipcNames'
import type { CloudCommand, CloudResult, CloudStatus } from '@common/types/cloudSync'
import getStore from '@main/utils/store'
import { GoogleDrive } from './google'
import { CloudEngine } from './engine'
import type { CloudJournal } from './engine'

const errorCodes = new Set(['invalid_client', 'secure_storage', 'not_configured', 'not_connected', 'network', 'auth_expired', 'auth_cancelled', 'auth_timeout', 'auth_listener', 'drive_access', 'rate_limit', 'google_error', 'missing_revision', 'unsupported_protocol', 'invalid_data', 'incomplete_history', 'too_many_conflicts', 'history_limit', 'too_large', 'local_changed', 'retry_sync', 'conflict_changed', 'invalid_choice', 'resolve_first', 'lan_enabled', 'webdav_auto_enabled', 'invalid_device', 'busy', 'disconnect_first'])
const errorCode = (error: unknown) => error instanceof Error && errorCodes.has(error.message) ? error.message : 'operation_failed'

export default () => {
  const store = getStore('cloud_sync')
  const drive = new GoogleDrive(store)
  let deviceId = store.get<string>('deviceId')
  if (!deviceId) { deviceId = randomUUID(); store.set('deviceId', deviceId) }
  const initialName = os.hostname().slice(0, 20)
  const state: CloudStatus = {
    configured: drive.configured,
    connected: drive.connected,
    projectId: drive.projectId,
    account: store.get<string>('account') ?? '',
    deviceName: store.get<string>('deviceName') ?? initialName,
    auto: store.get<boolean>('auto') === true,
    busy: false,
    phase: 'idle',
    error: '',
    lastSync: 0,
    history: [],
    conflict: null,
  }
  const journal: CloudJournal = store.get<CloudJournal>('journal') ?? { base: null, pending: null, lastSync: 0 }
  const reset = () => { Object.assign(journal, { base: null, pending: null, lastSync: 0 }); store.set('journal', journal); engine.conflict = null; engine.history = [] }
  const guard = () => {
    if (global.lx.appSetting['sync.enable']) throw new Error('lan_enabled')
    if (getStore('webdav_sync').get<boolean>('auto') === true) throw new Error('webdav_auto_enabled')
  }
  let applying = false
  const engine = new CloudEngine({
    transport: drive,
    journal,
    persist: next => { store.set('journal', next) },
    local: async() => global.lx.worker.dbService.cloudSyncRead(),
    guard,
    device: () => ({ id: deviceId, name: state.deviceName }),
    backup: data => {
      const dir = path.join(global.lxDataPath, 'cloud-sync-backups')
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({ protocol: 'lx-flow-local-backup', version: 1, createdAt: Date.now(), data }), { encoding: 'utf8', flag: 'wx' })
    },
    apply: async(data, expectedHash) => {
      guard()
      applying = true
      try {
        const result = await global.lx.worker.dbService.cloudSyncApply(data, expectedHash)
        global.lx.event_list.notifyCloudListReplace(result.lists)
        global.lx.event_dislike.notifyCloudDislikeReplace(result.dislike)
      } finally { applying = false }
    },
  })
  const status = (): CloudStatus => ({ ...state, configured: drive.configured, connected: drive.connected, projectId: drive.projectId, lastSync: journal.lastSync, history: engine.history, conflict: engine.conflict })
  let debounce: NodeJS.Timeout | null = null

  const run = async(command: CloudCommand): Promise<CloudResult> => {
    if (command?.action == 'status') return { ok: true, status: status() }
    if (command?.action == 'cancel') { drive.cancel(); return { ok: true, status: status() } }
    if (state.busy) return { ok: false, error: 'busy', status: status() }
    state.busy = true
    state.error = ''
    try {
      switch (command?.action) {
        case 'importClient': {
          if (drive.connected) throw new Error('disconnect_first')
          const selected = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'Google OAuth desktop client', extensions: ['json'] }] })
          if (selected.canceled || !selected.filePaths[0]) break
          if (fs.statSync(selected.filePaths[0]).size > 16384) throw new Error('invalid_client')
          drive.importClient(fs.readFileSync(selected.filePaths[0], 'utf8'))
          reset()
          state.account = ''; store.set('account', '')
          state.phase = 'idle'
          break
        }
        case 'connect':
          state.phase = 'authorizing'
          await drive.connect()
          reset()
          state.account = ''; store.set('account', '')
          state.account = await drive.account()
          store.set('account', state.account)
          state.phase = 'idle'
          break
        case 'disconnect':
          drive.disconnect()
          state.auto = false; store.set('auto', false)
          state.account = ''; store.set('account', '')
          reset(); state.phase = 'idle'
          break
        case 'configure':
          if (typeof command.deviceName != 'string' || !command.deviceName.trim() || Array.from(command.deviceName).some(char => char.charCodeAt(0) < 32) || Buffer.byteLength(command.deviceName.trim()) > 60 || typeof command.auto != 'boolean') throw new Error('invalid_device')
          if (command.auto) { guard(); if (!drive.connected) throw new Error('not_connected') }
          store.set('deviceName', command.deviceName.trim()); store.set('auto', command.auto)
          state.deviceName = command.deviceName.trim(); state.auto = command.auto
          if (state.auto) schedule()
          break
        case 'sync':
        case 'resolve':
        case 'restore':
        case 'history':
          if (!drive.connected) throw new Error('not_connected')
          state.phase = 'syncing'
          if (command.action == 'sync') await engine.sync()
          else if (command.action == 'resolve') await engine.resolve(command.token, command.choice)
          else if (command.action == 'restore') await engine.restore(command.id)
          else await engine.loadHistory()
          state.phase = engine.conflict ? 'conflict' : journal.lastSync ? 'synced' : 'idle'
          break
        default: throw new Error('invalid_choice')
      }
      state.busy = false
      return { ok: true, status: status() }
    } catch (error) {
      state.error = errorCode(error)
      state.phase = engine.conflict ? 'conflict' : state.error == 'auth_cancelled' ? 'idle' : 'error'
      state.busy = false
      return { ok: false, error: state.error, status: status() }
    }
  }
  const autoSync = () => {
    if (state.auto && drive.connected && !state.busy && !engine.conflict && !global.lx.appSetting['sync.enable'] && getStore('webdav_sync').get<boolean>('auto') !== true) void run({ action: 'sync' })
  }
  const schedule = () => {
    if (!state.auto || applying) return
    if (debounce) clearTimeout(debounce)
    debounce = setTimeout(autoSync, 10000)
    debounce.unref()
  }
  setInterval(autoSync, 5 * 60 * 1000).unref()
  global.lx.event_list.on('list_changed', schedule)
  global.lx.event_dislike.on('dislike_changed', schedule)
  schedule()
  mainHandle<CloudCommand, CloudResult>(names.cloud_sync_action, async({ params }) => run(params))
}
