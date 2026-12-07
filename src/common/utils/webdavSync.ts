import type { WebDAVListSummary, WebDAVRemoteExtras, WebDAVRemoteFile, WebDAVSyncData } from '@common/types/webdavSync'
import { WEBDAV_DEFAULT_PATH } from '@common/types/webdavSync'
import { canonicalCloudJSON } from './cloudSync'

const SUPPORTED_SOURCES = ['kw', 'kg', 'tx', 'wy', 'mg', 'bili']
const SUPPORTED_QUALITIES = ['128k', '192k', '320k', 'flac', 'flac24bit', 'ape', 'wav']
const RESERVED_IDS = new Set(['__proto__', 'prototype', 'constructor'])
const RESERVED_LIST_IDS = new Set(['default', 'love', 'temp', '__proto__', 'prototype', 'constructor'])

const hasControlChars = (value: string) => {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code < 32 || code == 127) return true
  }
  return false
}

const cleanString = (value: unknown, max: number): string => {
  if (typeof value != 'string' || value.length > max || value.includes('\u0000')) throw new Error('invalid_data')
  return value
}

const cleanIdentity = (value: unknown): string => {
  const id = cleanString(value, 300)
  if (!id || RESERVED_IDS.has(id)) throw new Error('invalid_data')
  return id
}

const cleanScalar = (value: unknown): string | number => {
  if (typeof value == 'number' && Number.isSafeInteger(value)) return value
  return cleanString(value, 500)
}

export const normalizeWebDAVUrl = (raw: string): string => {
  if (typeof raw != 'string') throw new Error('invalid_url')
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512 || hasControlChars(trimmed)) throw new Error('invalid_url')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('invalid_url')
  }
  if ((parsed.protocol != 'https:' && parsed.protocol != 'http:') || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('invalid_url')
  }
  const pathname = parsed.pathname.endsWith('/') ? parsed.pathname : `${parsed.pathname}/`
  return `${parsed.origin}${pathname}`
}

export const normalizeWebDAVPath = (raw: string): string => {
  if (typeof raw != 'string') return WEBDAV_DEFAULT_PATH
  const trimmed = raw.trim().replace(/\\/g, '/')
  if (!trimmed) return WEBDAV_DEFAULT_PATH
  if (trimmed.length > 256 || hasControlChars(trimmed)) throw new Error('invalid_path')
  const segments = trimmed.split('/').filter(Boolean)
  if (segments.some(segment => segment == '.' || segment == '..')) throw new Error('invalid_path')
  return segments.length ? `/${segments.join('/')}/` : '/'
}

export const getWebDAVPlaylistsPath = (syncPath: string): string => {
  const normalized = normalizeWebDAVPath(syncPath)
  return normalized == '/' ? '/playlists.json' : `${normalized}playlists.json`
}

export const buildWebDAVTargetUrl = (baseUrl: string, remotePath: string): string => {
  const normalizedBase = normalizeWebDAVUrl(baseUrl).replace(/\/+$/, '')
  const segments = remotePath.replace(/\\/g, '/').split('/').filter(Boolean)
  if (!segments.length) return `${normalizedBase}/`
  if (segments.some(segment => segment == '.' || segment == '..')) throw new Error('invalid_path')
  return `${normalizedBase}/${segments.map(segment => encodeURIComponent(segment)).join('/')}`
}

const normalizeTrack = (value: any): LX.Music.MusicInfoOnline | null => {
  if (!value || typeof value != 'object') return null
  if (!SUPPORTED_SOURCES.includes(value.source)) return null
  if (!value.meta || typeof value.meta != 'object') return null
  const id = cleanIdentity(value.id)
  const meta = value.meta
  const songIdRaw = meta.songId ?? meta.id ?? id
  const songId = cleanScalar(songIdRaw)
  const qualitys: Array<{ type: string, size: string | null, hash?: string }> = []
  if (Array.isArray(meta.qualitys)) {
    const seenQuality = new Set<string>()
    for (const q of meta.qualitys) {
      if (!q || typeof q != 'object' || !SUPPORTED_QUALITIES.includes(q.type) || seenQuality.has(q.type)) continue
      seenQuality.add(q.type)
      qualitys.push({
        type: q.type,
        size: q.size == null ? null : cleanString(String(q.size), 100),
        ...(q.hash == null ? {} : { hash: cleanString(String(q.hash), 200) }),
      })
      if (qualitys.length >= 20) break
    }
  }
  const cleanMeta: Record<string, any> = {
    songId,
    albumName: typeof meta.albumName == 'string' ? cleanString(meta.albumName, 2000) : '',
    qualitys,
    _qualitys: {},
  }
  for (const q of qualitys) {
    cleanMeta._qualitys[q.type] = { size: q.size, ...(q.hash == null ? {} : { hash: q.hash }) }
  }
  for (const key of ['albumId', 'id', 'albumMid', 'strMediaMid', 'hash', 'copyrightId']) {
    if (meta[key] != null) cleanMeta[key] = cleanScalar(meta[key])
  }
  return {
    id,
    source: value.source,
    name: typeof value.name == 'string' ? cleanString(value.name, 2000) : '',
    singer: typeof value.singer == 'string' ? cleanString(value.singer, 2000) : '',
    interval: value.interval == null ? null : cleanString(String(value.interval), 40),
    meta: cleanMeta as LX.Music.MusicInfoOnline['meta'],
  }
}

const normalizeTracks = (values: unknown): LX.Music.MusicInfoOnline[] => {
  if (!Array.isArray(values) || values.length > 100000) throw new Error('invalid_data')
  const seen = new Set<string>()
  const result: LX.Music.MusicInfoOnline[] = []
  for (const item of values) {
    const track = normalizeTrack(item)
    if (!track || seen.has(track.id)) continue
    seen.add(track.id)
    result.push(track)
  }
  return result
}

export const normalizeDislikeRules = (value: string): string => {
  const raw = cleanString(value, 500000)
  return [...new Set(raw.split('\n').map(line => {
    const [name, singer] = line.toLowerCase().split('@').map(part => part.trim())
    return singer ? `${name}@${singer}` : name
  }).filter(Boolean))].sort().join('\n')
}

export const normalizeWebDAVLists = (listsValue: any): LX.Sync.List.ListData => {
  if (!listsValue || typeof listsValue != 'object') throw new Error('invalid_data')
  if (!Array.isArray(listsValue.defaultList) || !Array.isArray(listsValue.loveList) || !Array.isArray(listsValue.userList)) {
    throw new Error('invalid_data')
  }
  if (listsValue.userList.length > 2000) throw new Error('invalid_data')
  const seen = new Set<string>(RESERVED_LIST_IDS)
  const userList: LX.List.UserListInfoFull[] = []
  for (const item of listsValue.userList) {
    if (!item || typeof item != 'object') throw new Error('invalid_data')
    const id = cleanIdentity(item.id)
    if (seen.has(id)) continue
    seen.add(id)
    userList.push({
      id,
      name: cleanString(item.name ?? '', 2000),
      locationUpdateTime: null,
      ...(SUPPORTED_SOURCES.includes(item.source)
        ? { source: item.source, ...(item.sourceListId == null ? {} : { sourceListId: String(cleanScalar(item.sourceListId)) }) }
        : {}),
      list: normalizeTracks(item.list ?? []),
    })
  }
  return {
    defaultList: normalizeTracks(listsValue.defaultList),
    loveList: normalizeTracks(listsValue.loveList),
    userList,
  }
}

export const parseWebDAVPlaylistsFile = (rawText: string): WebDAVRemoteFile => {
  let parsed: any
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error('invalid_data')
  }
  if (!parsed || typeof parsed != 'object' || !parsed.data || typeof parsed.data != 'object') {
    throw new Error('invalid_data')
  }
  const lastModified = parsed.lastModified == null ? 0 : Number(parsed.lastModified)
  if (!Number.isFinite(lastModified) || lastModified < 0) throw new Error('invalid_data')
  const lists = normalizeWebDAVLists(parsed.data)
  const dislike = typeof parsed.dislike == 'string' ? normalizeDislikeRules(parsed.dislike) : undefined
  const extras: WebDAVRemoteExtras = {}
  if (Array.isArray(parsed.playHistory)) extras.playHistory = parsed.playHistory.slice(0, 5000)
  if (Array.isArray(parsed.downloadTasks)) extras.downloadTasks = parsed.downloadTasks.slice(0, 5000)
  if (Array.isArray(parsed.data.tempList)) extras.tempList = parsed.data.tempList.slice(0, 2000)
  return {
    version: typeof parsed.version == 'string' ? parsed.version : '2',
    lastModified,
    data: { lists, ...(dislike === undefined ? {} : { dislike }) },
    extras,
  }
}

export const serializeWebDAVPlaylistsFile = (
  data: WebDAVSyncData,
  lastModified: number,
  extras?: WebDAVRemoteExtras,
): string => {
  const payload: Record<string, any> = {
    version: '2',
    lastModified,
    data: {
      defaultList: data.lists.defaultList,
      loveList: data.lists.loveList,
      userList: data.lists.userList,
      ...(extras?.tempList ? { tempList: extras.tempList } : {}),
    },
  }
  if (extras?.playHistory) payload.playHistory = extras.playHistory
  if (extras?.downloadTasks) payload.downloadTasks = extras.downloadTasks
  if (typeof data.dislike == 'string') payload.dislike = data.dislike
  return JSON.stringify(payload)
}

export const canonicalWebDAVListsJSON = (lists: LX.Sync.List.ListData): string => canonicalCloudJSON(lists)

export const summarizeWebDAVData = (data: WebDAVSyncData): WebDAVListSummary => ({
  lists: data.lists.userList.length,
  tracks: data.lists.defaultList.length + data.lists.loveList.length + data.lists.userList.reduce((sum, list) => sum + list.list.length, 0),
  dislikes: data.dislike ? data.dislike.split('\n').filter(Boolean).length : 0,
})
