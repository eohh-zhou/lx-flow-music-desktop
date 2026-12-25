import type {
  SyncedDeviceListeningLedger,
  SyncedListeningArchiveFile,
  SyncedListeningDay,
  SyncedListeningTrack,
  WebDAVListsBase,
  WebDAVListSummary,
  WebDAVRemoteExtras,
  WebDAVRemoteFile,
  WebDAVSyncData,
  WebDAVTombstones,
} from '@common/types/webdavSync'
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

export const getWebDAVListeningPath = (syncPath: string): string => {
  const normalized = normalizeWebDAVPath(syncPath)
  return normalized == '/' ? '/listening_archive.json' : `${normalized}listening_archive.json`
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

const MAX_TOMBSTONE_PLAYLISTS = 500
const MAX_TOMBSTONE_TRACKS_PER_LIST = 1000
const TOMBSTONE_RESERVED_IDS = new Set(['__proto__', 'prototype', 'constructor'])

export const normalizeWebDAVTombstones = (raw: any): WebDAVTombstones => {
  const playlists: Record<string, number> = {}
  const tracks: Record<string, Record<string, number>> = {}
  if (!raw || typeof raw != 'object') return { playlists, tracks }

  if (raw.playlists && typeof raw.playlists == 'object') {
    const entries = Object.entries(raw.playlists)
      .filter(([k, v]) => k && !TOMBSTONE_RESERVED_IDS.has(k) && Number.isFinite(Number(v)) && Number(v) > 0)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, MAX_TOMBSTONE_PLAYLISTS)
    for (const [k, v] of entries) playlists[k] = Math.floor(Number(v))
  }

  if (raw.tracks && typeof raw.tracks == 'object') {
    for (const [listId, mapVal] of Object.entries(raw.tracks)) {
      if (!listId || TOMBSTONE_RESERVED_IDS.has(listId) || !mapVal || typeof mapVal != 'object') continue
      const entries = Object.entries(mapVal as Record<string, unknown>)
        .filter(([tk, ts]) => tk && !TOMBSTONE_RESERVED_IDS.has(tk) && Number.isFinite(Number(ts)) && Number(ts) > 0)
        .sort((a, b) => Number(b[1]) - Number(a[1]))
        .slice(0, MAX_TOMBSTONE_TRACKS_PER_LIST)
      if (!entries.length) continue
      const bucket: Record<string, number> = {}
      for (const [tk, ts] of entries) bucket[tk] = Math.floor(Number(ts))
      tracks[listId] = bucket
    }
  }

  return { playlists, tracks }
}

export const hasAnyWebDAVTombstones = (tombstones?: WebDAVTombstones | null): boolean => {
  if (!tombstones) return false
  if (Object.keys(tombstones.playlists ?? {}).length > 0) return true
  return Object.values(tombstones.tracks ?? {}).some(bucket => Object.keys(bucket ?? {}).length > 0)
}

export const canonicalWebDAVTombstonesJSON = (tombstones?: WebDAVTombstones | null): string =>
  canonicalCloudJSON(normalizeWebDAVTombstones(tombstones))

export const buildWebDAVListsBase = (listsRaw: LX.Sync.List.ListData, hash: string): WebDAVListsBase => {
  const lists = normalizeWebDAVLists(listsRaw)
  return {
    hash,
    defaultIds: lists.defaultList.map(t => t.id),
    loveIds: lists.loveList.map(t => t.id),
    userLists: lists.userList.map(u => ({
      id: u.id,
      name: u.name,
      trackIds: u.list.map(t => t.id),
    })),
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
  if (parsed.tombstones && typeof parsed.tombstones == 'object') {
    const normalizedTombs = normalizeWebDAVTombstones(parsed.tombstones)
    if (hasAnyWebDAVTombstones(normalizedTombs)) extras.tombstones = normalizedTombs
  }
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
  if (hasAnyWebDAVTombstones(extras?.tombstones)) {
    payload.tombstones = normalizeWebDAVTombstones(extras?.tombstones)
  }
  if (typeof data.dislike == 'string') payload.dislike = data.dislike
  return JSON.stringify(payload)
}

export const canonicalWebDAVListsJSON = (lists: LX.Sync.List.ListData): string => canonicalCloudJSON(lists)

const mergeTrackArrays = (
  primary: LX.Music.MusicInfo[],
  secondary: LX.Music.MusicInfo[],
): LX.Music.MusicInfo[] => {
  const seen = new Set<string>()
  const merged: LX.Music.MusicInfo[] = []
  for (const track of primary) {
    if (!track || seen.has(track.id)) continue
    seen.add(track.id)
    merged.push(track)
  }
  for (const track of secondary) {
    if (!track || seen.has(track.id)) continue
    seen.add(track.id)
    merged.push(track)
  }
  return merged
}

/**
 * Additive union merge for playlists and tracks across desktop and mobile.
 * Uses remote's existing ordering as the canonical base and appends local-only tracks/playlists
 * so desktop and mobile converge deterministically in one round without ping-pong re-uploads.
 * Never drops existing songs or playlists from either side:
 * - defaultList & loveList union tracks by id
 * - userList matches by id first, then by trimmed playlist name; unions tracks inside matched lists
 *   and appends local-only playlists.
 */
export const mergeWebDAVLists = (
  localRaw: LX.Sync.List.ListData,
  remoteRaw: LX.Sync.List.ListData,
): LX.Sync.List.ListData => {
  const local = normalizeWebDAVLists(localRaw)
  const remote = normalizeWebDAVLists(remoteRaw)

  const defaultList = mergeTrackArrays(remote.defaultList, local.defaultList)
  const loveList = mergeTrackArrays(remote.loveList, local.loveList)

  const mergedUserList: LX.List.UserListInfoFull[] = remote.userList.map(item => ({
    ...item,
    list: [...item.list],
  }))
  const byId = new Map<string, LX.List.UserListInfoFull>()
  const byName = new Map<string, LX.List.UserListInfoFull>()
  for (const item of mergedUserList) {
    byId.set(item.id, item)
    const trimmedName = item.name.trim()
    if (trimmedName && !byName.has(trimmedName)) byName.set(trimmedName, item)
  }

  for (const localList of local.userList) {
    const trimmedName = localList.name.trim()
    const target = byId.get(localList.id) ?? (trimmedName ? byName.get(trimmedName) : undefined)
    if (target) {
      target.list = mergeTrackArrays(target.list, localList.list)
      if (!target.source && localList.source) {
        target.source = localList.source
        if (localList.sourceListId != null) target.sourceListId = localList.sourceListId
      }
    } else {
      const added: LX.List.UserListInfoFull = {
        ...localList,
        list: [...localList.list],
      }
      mergedUserList.push(added)
      byId.set(added.id, added)
      if (trimmedName && !byName.has(trimmedName)) byName.set(trimmedName, added)
    }
  }

  return normalizeWebDAVLists({
    defaultList,
    loveList,
    userList: mergedUserList,
  })
}

const arraysEqual = (a: string[], b: string[]): boolean => {
  if (a.length != b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] != b[i]) return false
  }
  return true
}

const pruneTombstonesForDesktopLists = (
  tombstones: WebDAVTombstones,
  liveLists: LX.Sync.List.ListData,
): WebDAVTombstones => {
  const normalized = normalizeWebDAVTombstones(tombstones)
  const liveUserIds = new Set(liveLists.userList.map(u => u.id))
  const playlists: Record<string, number> = {}
  for (const [id, ts] of Object.entries(normalized.playlists)) {
    if (!liveUserIds.has(id)) playlists[id] = ts
  }

  const liveTracksByList = new Map<string, Set<string>>([
    ['default', new Set(liveLists.defaultList.map(t => t.id))],
    ['love', new Set(liveLists.loveList.map(t => t.id))],
  ])
  for (const u of liveLists.userList) {
    liveTracksByList.set(u.id, new Set(u.list.map(t => t.id)))
  }

  const tracks: Record<string, Record<string, number>> = {}
  for (const [listId, bucket] of Object.entries(normalized.tracks)) {
    const liveTrackIds = liveTracksByList.get(listId)
    const nextBucket: Record<string, number> = {}
    let count = 0
    for (const [tid, ts] of Object.entries(bucket)) {
      if (liveTrackIds?.has(tid)) continue
      nextBucket[tid] = ts
      count++
    }
    if (count > 0) tracks[listId] = nextBucket
  }

  return normalizeWebDAVTombstones({ playlists, tracks })
}

const mergeTrackArraysThreeWay = (
  listId: string,
  baseIds: string[],
  localArr: LX.Music.MusicInfo[],
  remoteArr: LX.Music.MusicInfo[],
  remoteTombstones: WebDAVTombstones,
  nextTombstones: WebDAVTombstones,
  now: number,
): LX.Music.MusicInfo[] => {
  const baseSet = new Set(baseIds)
  const localMap = new Map<string, LX.Music.MusicInfo>()
  for (const t of localArr) if (t?.id && !localMap.has(t.id)) localMap.set(t.id, t)
  const remoteMap = new Map<string, LX.Music.MusicInfo>()
  for (const t of remoteArr) if (t?.id && !remoteMap.has(t.id)) remoteMap.set(t.id, t)

  const remoteTrackTombs = remoteTombstones.tracks[listId] ?? {}
  const localDeleted = new Set<string>()
  for (const id of baseSet) {
    if (!localMap.has(id)) {
      localDeleted.add(id)
      nextTombstones.tracks[listId] ??= {}
      nextTombstones.tracks[listId][id] = Math.max(nextTombstones.tracks[listId][id] ?? 0, now)
    }
  }

  const remoteDeleted = new Set<string>()
  for (const id of baseSet) {
    if (!remoteMap.has(id) && remoteTrackTombs[id]) {
      remoteDeleted.add(id)
    }
  }

  const survivingBase = baseIds.filter(id => localMap.has(id) && remoteMap.has(id))
  const remoteSurvivingOrder = remoteArr.map(t => t.id).filter(id => localMap.has(id) && baseSet.has(id))
  const localSurvivingOrder = localArr.map(t => t.id).filter(id => remoteMap.has(id) && baseSet.has(id))
  const preferLocalOrder =
    !arraysEqual(localSurvivingOrder, survivingBase) &&
    arraysEqual(remoteSurvivingOrder, survivingBase)

  const primary = preferLocalOrder ? localArr : remoteArr
  const secondary = preferLocalOrder ? remoteArr : localArr

  const result: LX.Music.MusicInfo[] = []
  const seen = new Set<string>()
  const pushIfAlive = (track: LX.Music.MusicInfo, fromLocal: boolean) => {
    if (!track?.id || seen.has(track.id)) return
    if (localDeleted.has(track.id)) return
    if (remoteDeleted.has(track.id) && !(fromLocal && !baseSet.has(track.id))) return
    seen.add(track.id)
    result.push(track)
  }

  for (const t of primary) pushIfAlive(t, preferLocalOrder)
  for (const t of secondary) pushIfAlive(t, !preferLocalOrder)
  return result
}

/**
 * Base-aware 3-way merge matching mobile's mergeListsWithBase:
 * - No base: additive union (preserves both sides cleanly).
 * - Remote unchanged since base: local is authoritative (honors local deletions & reorders) and emits tombstones.
 * - Remote changed: honors remote tombstoned deletions & ordering while additively keeping non-tombstoned items and new additions from both sides.
 */
export const mergeWebDAVListsWithBase = (
  localRaw: LX.Sync.List.ListData,
  remoteRaw: LX.Sync.List.ListData,
  base: WebDAVListsBase | null | undefined,
  localHash: string,
  remoteHash: string,
  remoteTombstonesRaw?: WebDAVTombstones | null,
  now = Date.now(),
): {
  lists: LX.Sync.List.ListData
  tombstones: WebDAVTombstones
} => {
  const local = normalizeWebDAVLists(localRaw)
  const remote = normalizeWebDAVLists(remoteRaw)
  const remoteTombstones = normalizeWebDAVTombstones(remoteTombstonesRaw)

  if (!base?.hash) {
    const merged = mergeWebDAVLists(local, remote)
    return {
      lists: merged,
      tombstones: pruneTombstonesForDesktopLists(remoteTombstones, merged),
    }
  }

  const localUnchanged = localHash == base.hash
  const remoteUnchanged = remoteHash == base.hash

  if (localUnchanged && remoteUnchanged) {
    return { lists: local, tombstones: remoteTombstones }
  }

  if (remoteUnchanged && !localUnchanged) {
    const nextTombstones = normalizeWebDAVTombstones(remoteTombstones)
    const localDefaultIds = new Set(local.defaultList.map(t => t.id))
    const localLoveIds = new Set(local.loveList.map(t => t.id))
    const localUserById = new Map(local.userList.map(u => [u.id, u]))

    for (const id of base.defaultIds) {
      if (!localDefaultIds.has(id)) {
        nextTombstones.tracks.default ??= {}
        nextTombstones.tracks.default[id] = now
      }
    }
    for (const id of base.loveIds) {
      if (!localLoveIds.has(id)) {
        nextTombstones.tracks.love ??= {}
        nextTombstones.tracks.love[id] = now
      }
    }
    for (const basePl of base.userLists) {
      const curPl = localUserById.get(basePl.id)
      if (!curPl) {
        nextTombstones.playlists[basePl.id] = now
      } else {
        const curIds = new Set(curPl.list.map(t => t.id))
        for (const tid of basePl.trackIds) {
          if (!curIds.has(tid)) {
            nextTombstones.tracks[basePl.id] ??= {}
            nextTombstones.tracks[basePl.id][tid] = now
          }
        }
      }
    }

    return {
      lists: local,
      tombstones: pruneTombstonesForDesktopLists(nextTombstones, local),
    }
  }

  const nextTombstones = normalizeWebDAVTombstones(remoteTombstones)
  const defaultList = mergeTrackArraysThreeWay(
    'default',
    base.defaultIds,
    local.defaultList,
    remote.defaultList,
    remoteTombstones,
    nextTombstones,
    now,
  )
  const loveList = mergeTrackArraysThreeWay(
    'love',
    base.loveIds,
    local.loveList,
    remote.loveList,
    remoteTombstones,
    nextTombstones,
    now,
  )

  const baseUserById = new Map(base.userLists.map(u => [u.id, u]))
  const localUserById = new Map(local.userList.map(u => [u.id, u]))
  const localUserByName = new Map<string, LX.List.UserListInfoFull>()
  for (const u of local.userList) {
    const trimmed = u.name.trim()
    if (trimmed && !localUserByName.has(trimmed)) localUserByName.set(trimmed, u)
  }

  const matchedLocalIds = new Set<string>()
  const mergedUserList: LX.List.UserListInfoFull[] = []

  for (const remotePl of remote.userList) {
    const trimmedName = remotePl.name.trim()
    const localPl = localUserById.get(remotePl.id) ?? (trimmedName ? localUserByName.get(trimmedName) : undefined)
    const basePl = baseUserById.get(remotePl.id) ?? (localPl ? baseUserById.get(localPl.id) : undefined)

    if (localPl) {
      matchedLocalIds.add(localPl.id)
      const mergedTracks = mergeTrackArraysThreeWay(
        remotePl.id,
        basePl?.trackIds ?? [],
        localPl.list,
        remotePl.list,
        remoteTombstones,
        nextTombstones,
        now,
      )
      const useLocalName = Boolean(basePl) && remotePl.name == basePl?.name && localPl.name != basePl?.name
      mergedUserList.push({
        ...remotePl,
        name: useLocalName ? localPl.name : remotePl.name,
        source: remotePl.source ?? localPl.source,
        sourceListId: remotePl.sourceListId ?? localPl.sourceListId,
        list: mergedTracks,
      })
    } else if (basePl) {
      const baseTrackSet = new Set(basePl.trackIds)
      const remoteNewTracks = remotePl.list.filter(t => !baseTrackSet.has(t.id))
      if (remoteNewTracks.length > 0) {
        mergedUserList.push({ ...remotePl, list: remoteNewTracks })
      } else {
        nextTombstones.playlists[remotePl.id] = Math.max(nextTombstones.playlists[remotePl.id] ?? 0, now)
      }
    } else {
      mergedUserList.push({ ...remotePl, list: [...remotePl.list] })
    }
  }

  for (const localPl of local.userList) {
    if (matchedLocalIds.has(localPl.id)) continue
    const basePl = baseUserById.get(localPl.id)
    const deletedOnRemote = Boolean(remoteTombstones.playlists[localPl.id])

    if (basePl && deletedOnRemote) {
      const baseTrackSet = new Set(basePl.trackIds)
      const localNewTracks = localPl.list.filter(t => !baseTrackSet.has(t.id))
      if (localNewTracks.length > 0) {
        mergedUserList.push({ ...localPl, list: localNewTracks })
      }
    } else {
      mergedUserList.push({ ...localPl, list: [...localPl.list] })
    }
  }

  const normalized = normalizeWebDAVLists({
    defaultList,
    loveList,
    userList: mergedUserList,
  })
  return {
    lists: normalized,
    tombstones: pruneTombstonesForDesktopLists(nextTombstones, normalized),
  }
}

export const mergeWebDAVDislike = (local: string, remote?: string): string => {
  if (typeof remote != 'string' || !remote.trim()) return normalizeDislikeRules(local)
  if (!local.trim()) return normalizeDislikeRules(remote)
  return normalizeDislikeRules(`${local}\n${remote}`)
}

const LISTENING_SOURCES = new Set(['tx', 'wy', 'bili', 'kw', 'kg', 'mg', 'local'])
const DAY_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const DEVICE_ID_RE = /^[\da-z._:-]{3,80}$/i
const MAX_LISTENING_DEVICES = 32
const MAX_LISTENING_DAYS_PER_DEVICE = 400
const MAX_LISTENING_TRACKS_PER_DAY = 500

export const inferListeningSource = (source: unknown, trackId: string): string => {
  if (typeof source == 'string' && LISTENING_SOURCES.has(source)) return source
  const prefix = String(trackId || '').split('_')[0]
  if (LISTENING_SOURCES.has(prefix)) return prefix
  return 'local'
}

export const normalizeListeningTrackKey = (source: string, id: string): string => {
  const cleanId = String(id || '').replace(/^track:/, '').trim()
  const cleanSource = inferListeningSource(source, cleanId)
  return `${cleanSource}:${cleanId}`
}

const clampNonNeg = (value: unknown, max = 86400 * 365): number => {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(max, Math.round(n * 100) / 100)
}

const clampCount = (value: unknown, max = 100000): number => {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(max, Math.floor(n))
}

const normalizeHours = (value: unknown): number[] | undefined => {
  if (!Array.isArray(value) || value.length != 24) return undefined
  const out = value.map(v => clampNonNeg(v, 86400))
  return out.some(v => v > 0) ? out : undefined
}

const normalizeListeningTrack = (rawKey: string, value: any): SyncedListeningTrack | null => {
  if (!value || typeof value != 'object') return null
  const rawId = typeof value.id == 'string' && value.id.trim()
    ? value.id.trim()
    : rawKey.replace(/^track:/, '').replace(/^(tx|wy|kw|kg|mg|bili|local):/, '').trim()
  if (!rawId || rawId.length > 500 || RESERVED_IDS.has(rawId)) return null
  const source = inferListeningSource(value.source, rawId)
  const seconds = clampNonNeg(value.seconds, 86400)
  const plays = clampCount(value.plays, 10000)
  const completed = clampCount(value.completed, 10000)
  const skipped = clampCount(value.skipped, 10000)
  if (seconds <= 0 && plays <= 0 && completed <= 0 && skipped <= 0) return null
  const name = typeof value.name == 'string' ? value.name.trim().slice(0, 120) : ''
  const singer = typeof value.singer == 'string' ? value.singer.trim().slice(0, 120) : ''
  return {
    id: rawId,
    source,
    name: name || '未知歌曲',
    singer,
    seconds,
    plays,
    completed,
    skipped,
  }
}

export const normalizeDeviceListeningLedger = (
  deviceId: string,
  raw: any,
): SyncedDeviceListeningLedger | null => {
  if (!raw || typeof raw != 'object') return null
  const id = String(raw.deviceId || deviceId || '').trim()
  if (!DEVICE_ID_RE.test(id) || RESERVED_IDS.has(id)) return null
  const platform: 'desktop' | 'mobile' = raw.platform == 'mobile' ? 'mobile' : 'desktop'
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) >= 0 ? Math.floor(Number(raw.updatedAt)) : 0
  const daysRaw = raw.days && typeof raw.days == 'object' ? raw.days : {}
  const dayKeys = Object.keys(daysRaw)
    .filter(key => DAY_KEY_RE.test(key))
    .sort()
    .slice(-MAX_LISTENING_DAYS_PER_DEVICE)

  const days: Record<string, SyncedListeningDay> = {}
  for (const dateKey of dayKeys) {
    const dayObj = daysRaw[dateKey]
    if (!dayObj || typeof dayObj != 'object') continue
    const tracksRaw = dayObj.tracks && typeof dayObj.tracks == 'object' ? dayObj.tracks : {}
    const tracks: Record<string, SyncedListeningTrack> = {}
    let trackCount = 0
    let trackSecondsSum = 0
    for (const [rawKey, rawTrack] of Object.entries(tracksRaw)) {
      if (trackCount >= MAX_LISTENING_TRACKS_PER_DAY) break
      const normalized = normalizeListeningTrack(rawKey, rawTrack)
      if (!normalized) continue
      const key = normalizeListeningTrackKey(normalized.source, normalized.id)
      const prev = tracks[key]
      if (prev) {
        prev.seconds = Math.max(prev.seconds, normalized.seconds)
        prev.plays = Math.max(prev.plays, normalized.plays)
        prev.completed = Math.max(prev.completed, normalized.completed)
        prev.skipped = Math.max(prev.skipped, normalized.skipped)
        if (prev.name == '未知歌曲' && normalized.name != '未知歌曲') prev.name = normalized.name
        if (!prev.singer && normalized.singer) prev.singer = normalized.singer
      } else {
        tracks[key] = normalized
        trackCount++
      }
    }
    for (const t of Object.values(tracks)) trackSecondsSum += t.seconds
    const seconds = Math.max(clampNonNeg(dayObj.seconds, 86400), Math.round(trackSecondsSum * 100) / 100)
    const hours = normalizeHours(dayObj.hours)
    if (seconds <= 0 && trackCount == 0) continue
    days[dateKey] = {
      seconds,
      tracks,
      ...(hours ? { hours } : {}),
    }
  }

  return {
    deviceId: id,
    platform,
    updatedAt,
    days,
  }
}

export const normalizeListeningArchiveFile = (raw: any): SyncedListeningArchiveFile => {
  if (!raw || typeof raw != 'object') throw new Error('invalid_data')
  const lastModified = raw.lastModified == null ? 0 : Number(raw.lastModified)
  if (!Number.isFinite(lastModified) || lastModified < 0) throw new Error('invalid_data')
  const rawDevices = raw.devices && typeof raw.devices == 'object' ? raw.devices : {}
  const devices: Record<string, SyncedDeviceListeningLedger> = {}
  const entries = Object.entries(rawDevices)
    .map(([key, val]) => normalizeDeviceListeningLedger(key, val))
    .filter((entry): entry is SyncedDeviceListeningLedger => Boolean(entry))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_LISTENING_DEVICES)

  for (const device of entries) {
    devices[device.deviceId] = device
  }

  return {
    version: 1,
    lastModified,
    devices,
  }
}

export const parseWebDAVListeningFile = (rawText: string): SyncedListeningArchiveFile => {
  let parsed: any
  try {
    parsed = JSON.parse(rawText)
  } catch {
    throw new Error('invalid_data')
  }
  return normalizeListeningArchiveFile(parsed)
}

export const serializeWebDAVListeningFile = (
  archive: SyncedListeningArchiveFile,
  lastModified: number,
): string => {
  const normalized = normalizeListeningArchiveFile({ ...archive, lastModified })
  return JSON.stringify(normalized)
}

/**
 * Canonical content representation excluding volatile timestamps (lastModified / updatedAt),
 * so unchanged listening ledgers do not trigger redundant WebDAV uploads.
 */
export const canonicalWebDAVListeningJSON = (archive: SyncedListeningArchiveFile): string => {
  const normalized = normalizeListeningArchiveFile(archive)
  const content: Record<string, { platform: string, days: Record<string, SyncedListeningDay> }> = {}
  for (const deviceId of Object.keys(normalized.devices).sort()) {
    const dev = normalized.devices[deviceId]
    content[deviceId] = {
      platform: dev.platform,
      days: dev.days,
    }
  }
  return canonicalCloudJSON(content)
}

const mergeDeviceLedgers = (
  a: SyncedDeviceListeningLedger,
  b: SyncedDeviceListeningLedger,
): SyncedDeviceListeningLedger => {
  const dayKeys = [...new Set([...Object.keys(a.days), ...Object.keys(b.days)])]
    .sort()
    .slice(-MAX_LISTENING_DAYS_PER_DEVICE)

  const days: Record<string, SyncedListeningDay> = {}
  for (const dateKey of dayKeys) {
    const da = a.days[dateKey]
    const db = b.days[dateKey]
    if (!da) {
      days[dateKey] = db
      continue
    }
    if (!db) {
      days[dateKey] = da
      continue
    }
    const tracks: Record<string, SyncedListeningTrack> = {}
    const trackKeys = [...new Set([...Object.keys(da.tracks), ...Object.keys(db.tracks)])]
    let sumTrackSeconds = 0
    for (const tk of trackKeys) {
      const ta = da.tracks[tk]
      const tb = db.tracks[tk]
      if (!ta) {
        tracks[tk] = { ...tb }
      } else if (!tb) {
        tracks[tk] = { ...ta }
      } else {
        tracks[tk] = {
          id: ta.id || tb.id,
          source: ta.source != 'local' ? ta.source : tb.source,
          name: ta.name && ta.name != '未知歌曲' ? ta.name : tb.name,
          singer: ta.singer || tb.singer,
          seconds: Math.max(ta.seconds, tb.seconds),
          plays: Math.max(ta.plays, tb.plays),
          completed: Math.max(ta.completed, tb.completed),
          skipped: Math.max(ta.skipped, tb.skipped),
        }
      }
      sumTrackSeconds += tracks[tk].seconds
    }
    let hours: number[] | undefined
    if (da.hours || db.hours) {
      const ha = da.hours ?? Array(24).fill(0)
      const hb = db.hours ?? Array(24).fill(0)
      hours = Array.from({ length: 24 }, (_, idx) => Math.max(ha[idx] ?? 0, hb[idx] ?? 0))
    }
    days[dateKey] = {
      seconds: Math.max(da.seconds, db.seconds, Math.round(sumTrackSeconds * 100) / 100),
      tracks,
      ...(hours ? { hours } : {}),
    }
  }

  return {
    deviceId: a.deviceId,
    platform: a.updatedAt >= b.updatedAt ? a.platform : b.platform,
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    days,
  }
}

/**
 * CRDT per-device monotonic merge for listening archives.
 * - Different devices are preserved side by side and summed at display time (additive across devices, zero double counting).
 * - Same device counters take element-wise Math.max (monotonic, idempotent across repeated syncs).
 */
export const mergeWebDAVListeningArchives = (
  localRaw: SyncedListeningArchiveFile | null | undefined,
  remoteRaw: SyncedListeningArchiveFile | null | undefined,
): SyncedListeningArchiveFile => {
  const local = localRaw ? normalizeListeningArchiveFile(localRaw) : { version: 1 as const, lastModified: 0, devices: {} }
  const remote = remoteRaw ? normalizeListeningArchiveFile(remoteRaw) : { version: 1 as const, lastModified: 0, devices: {} }

  const devices: Record<string, SyncedDeviceListeningLedger> = {}
  const deviceIds = new Set([...Object.keys(local.devices), ...Object.keys(remote.devices)])
  for (const id of deviceIds) {
    const a = local.devices[id]
    const b = remote.devices[id]
    if (a && b) devices[id] = mergeDeviceLedgers(a, b)
    else if (a) devices[id] = a
    else if (b) devices[id] = b
  }

  return normalizeListeningArchiveFile({
    version: 1,
    lastModified: Math.max(local.lastModified, remote.lastModified),
    devices,
  })
}

export const summarizeWebDAVData = (data: WebDAVSyncData): WebDAVListSummary => ({
  lists: data.lists.userList.length,
  tracks: data.lists.defaultList.length + data.lists.loveList.length + data.lists.userList.reduce((sum, list) => sum + list.list.length, 0),
  dislikes: data.dislike ? data.dislike.split('\n').filter(Boolean).length : 0,
})
