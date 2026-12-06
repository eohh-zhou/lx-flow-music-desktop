import type { CloudData, CloudSummary } from '@common/types/cloudSync'

const sources = ['kw', 'kg', 'tx', 'wy', 'mg', 'bili']
const qualities = ['128k', '320k', 'flac', 'flac24bit', '192k', 'ape', 'wav']
const string = (value: unknown, max: number): string => {
  if (typeof value != 'string' || value.length > max || value.includes('\u0000')) throw new Error('invalid_data')
  return value
}
const identity = (value: unknown) => {
  const id = string(value, 300)
  if (!id || ['__proto__', 'prototype', 'constructor'].includes(id)) throw new Error('invalid_data')
  return id
}
const scalar = (value: unknown) => {
  if (typeof value == 'number' && Number.isSafeInteger(value)) return value
  return string(value, 500)
}
const track = (value: any): LX.Music.MusicInfoOnline => {
  if (!value || !sources.includes(value.source) || !value.meta) throw new Error('invalid_data')
  const meta = value.meta
  const qualitys = Array.isArray(meta.qualitys) ? meta.qualitys.map((q: any) => {
    if (!qualities.includes(q?.type)) throw new Error('invalid_data')
    return { type: q.type, size: q.size == null ? null : string(q.size, 100), ...(q.hash == null ? {} : { hash: string(q.hash, 200) }) }
  }) : []
  const clean: Record<string, any> = { songId: scalar(meta.songId), albumName: string(meta.albumName ?? '', 2000), qualitys, _qualitys: {} }
  if (qualitys.length > 20) throw new Error('invalid_data')
  for (const q of qualitys) clean._qualitys[q.type] = { size: q.size, ...(q.hash == null ? {} : { hash: q.hash }) }
  for (const key of ['albumId', 'id', 'albumMid', 'strMediaMid', 'hash', 'copyrightId']) {
    if (meta[key] != null) clean[key] = scalar(meta[key])
  }
  // Transport song identities, never device paths, resolved URLs, cookies or API keys.
  return {
    id: identity(value.id),
    source: value.source,
    name: string(value.name, 2000),
    singer: string(value.singer, 2000),
    interval: value.interval == null ? null : string(value.interval, 40),
    meta: clean as LX.Music.MusicInfoOnline['meta'],
  }
}
const tracks = (values: any, local: boolean) => {
  if (!Array.isArray(values) || values.length > 100000) throw new Error('invalid_data')
  const seen = new Set<string>()
  return values.filter(item => !local || item?.source != 'local').map(item => {
    const result = track(item)
    if (seen.has(result.id)) throw new Error('invalid_data')
    seen.add(result.id)
    return result
  })
}
export const normalizeCloudData = (value: any, local = false): CloudData => {
  if (!value?.lists || !Array.isArray(value.lists.userList) || value.lists.userList.length > 2000) throw new Error('invalid_data')
  const seen = new Set(['default', 'love', 'temp'])
  const userList = value.lists.userList.map((item: any): LX.List.UserListInfoFull => {
    const id = identity(item?.id)
    if (seen.has(id)) throw new Error('invalid_data')
    seen.add(id)
    return {
      id,
      name: string(item.name, 2000),
      locationUpdateTime: null,
      ...(sources.includes(item.source) ? { source: item.source, ...(item.sourceListId == null ? {} : { sourceListId: String(scalar(item.sourceListId)) }) } : {}),
      list: tracks(item.list, local),
    }
  })
  const dislike = [...new Set(string(value.dislike, 500000).split('\n').map(line => {
    const [name, singer] = line.toLowerCase().split('@').map(part => part.trim())
    return singer ? `${name}@${singer}` : name
  }).filter(Boolean))].sort().join('\n')
  return { lists: { defaultList: tracks(value.lists.defaultList, local), loveList: tracks(value.lists.loveList, local), userList }, dislike }
}

// Keys sorted by UTF-16 code units; arrays retain order. See doc/cloud-sync-protocol.md.
export const canonicalCloudJSON = (value: any): string => {
  if (Array.isArray(value)) return '[' + value.map(canonicalCloudJSON).join(',') + ']'
  if (value && typeof value == 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalCloudJSON(value[key])).join(',') + '}'
  return JSON.stringify(value)
}
export const summarizeCloudData = (data: CloudData): CloudSummary => ({
  lists: data.lists.userList.length,
  tracks: data.lists.defaultList.length + data.lists.loveList.length + data.lists.userList.reduce((sum, list) => sum + list.list.length, 0),
  dislikes: data.dislike ? data.dislike.split('\n').length : 0,
})
export const isEmptyCloudData = (data: CloudData) => {
  const count = summarizeCloudData(data)
  return !count.lists && !count.tracks && !count.dislikes
}

export const preserveLocalTracks = (remote: CloudData, current: LX.Sync.List.ListData): LX.Sync.List.ListData => {
  const merge = (online: LX.Music.MusicInfo[], old: LX.Music.MusicInfo[]) => [...online, ...old.filter(item => item.source == 'local')]
  const userList = remote.lists.userList.map(list => ({ ...list, list: merge(list.list, current.userList.find(old => old.id == list.id)?.list ?? []) }))
  for (const old of current.userList) {
    if (!userList.some(list => list.id == old.id) && old.list.some(item => item.source == 'local')) userList.push({ ...old, list: old.list.filter(item => item.source == 'local') })
  }
  return { defaultList: merge(remote.lists.defaultList, current.defaultList), loveList: merge(remote.lists.loveList, current.loveList), userList }
}
