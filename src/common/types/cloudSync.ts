export const CLOUD_PROTOCOL = 'lx-flow-sync'
export const CLOUD_VERSION = 1
export const CLOUD_MAX_BYTES = 20 * 1024 * 1024
// Eight fixed appProperties + twenty parents stay below Drive's 30 private properties.
export const CLOUD_MAX_PARENTS = 20
export interface CloudData {
  lists: LX.Sync.List.ListData
  dislike: string
}
export interface CloudRevision {
  protocol: typeof CLOUD_PROTOCOL
  version: typeof CLOUD_VERSION
  id: string
  parents: string[]
  deviceId: string
  deviceName: string
  createdAt: number
  hash: string
  data: CloudData
}
export type CloudHead = Omit<CloudRevision, 'data'> & { fileId: string }
export interface CloudSummary { lists: number, tracks: number, dislikes: number }
export interface CloudHistoryItem extends CloudSummary { id: string, deviceName: string, createdAt: number, head: boolean }
export interface CloudStatus {
  configured: boolean
  connected: boolean
  account: string
  projectId: string
  deviceName: string
  auto: boolean
  busy: boolean
  phase: 'idle' | 'authorizing' | 'syncing' | 'conflict' | 'error' | 'synced'
  error: string
  lastSync: number
  history: CloudHistoryItem[]
  conflict: { token: string, local: CloudSummary, remote: CloudHistoryItem[] } | null
}
export type CloudCommand = { action: 'status' | 'connect' | 'cancel' | 'disconnect' | 'sync' | 'history' | 'importClient' }
| { action: 'configure', auto: boolean, deviceName: string }
| { action: 'resolve', token: string, choice: 'local' | string }
| { action: 'restore', id: string }
export type CloudResult = { ok: true, status: CloudStatus } | { ok: false, error: string, status: CloudStatus }
