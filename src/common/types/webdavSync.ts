export const WEBDAV_MAX_BYTES = 20 * 1024 * 1024
export const WEBDAV_DEFAULT_PATH = '/LX_Music/'
export const WEBDAV_JIANGUOYUN_URL = 'https://dav.jianguoyun.com/dav/'

export interface SyncedListeningTrack {
  id: string
  source: string
  name: string
  singer: string
  seconds: number
  plays: number
  completed: number
  skipped: number
}

export interface SyncedListeningDay {
  seconds: number
  tracks: Record<string, SyncedListeningTrack>
  hours?: number[]
}

export interface SyncedDeviceListeningLedger {
  deviceId: string
  platform: 'desktop' | 'mobile'
  updatedAt: number
  days: Record<string, SyncedListeningDay>
}

export interface SyncedListeningArchiveFile {
  version: 1
  lastModified: number
  devices: Record<string, SyncedDeviceListeningLedger>
}

export interface WebDAVListsBase {
  hash: string
  defaultIds: string[]
  loveIds: string[]
  userLists: Array<{
    id: string
    name: string
    trackIds: string[]
  }>
}

export interface WebDAVTombstones {
  playlists: Record<string, number>
  tracks: Record<string, Record<string, number>>
}

export interface WebDAVSyncData {
  lists: LX.Sync.List.ListData
  dislike?: string
}

export interface WebDAVRemoteExtras {
  playHistory?: unknown[]
  downloadTasks?: unknown[]
  tempList?: unknown[]
  tombstones?: WebDAVTombstones
}

export interface WebDAVRemoteFile {
  version: string
  lastModified: number
  data: WebDAVSyncData
  extras: WebDAVRemoteExtras
}

export interface WebDAVListSummary {
  lists: number
  tracks: number
  dislikes: number
}

export interface WebDAVConflict {
  token: string
  reason: 'first_sync' | 'both_changed'
  local: WebDAVListSummary
  remote: WebDAVListSummary & { lastModified: number }
}

export interface WebDAVConfigInput {
  url: string
  username: string
  password?: string
  clearPassword?: boolean
  path: string
  auto: boolean
}

export interface WebDAVStatus {
  configured: boolean
  url: string
  username: string
  hasPassword: boolean
  path: string
  auto: boolean
  busy: boolean
  phase: 'idle' | 'testing' | 'syncing' | 'conflict' | 'error' | 'synced'
  error: string
  lastSync: number
  lastAction: '' | 'tested' | 'uploaded' | 'downloaded' | 'merged' | 'up_to_date'
  conflict: WebDAVConflict | null
}

export type WebDAVCommand =
  | { action: 'status' | 'test' | 'sync' | 'upload' | 'download' }
  | { action: 'configure', config: WebDAVConfigInput }
  | { action: 'resolve', token: string, choice: 'local' | 'remote' | 'merge' }

export type WebDAVResult =
  | { ok: true, status: WebDAVStatus }
  | { ok: false, error: string, status: WebDAVStatus }
