import { createHash, randomUUID } from 'node:crypto'
import { CLOUD_MAX_BYTES, CLOUD_MAX_PARENTS, CLOUD_PROTOCOL, CLOUD_VERSION } from '@common/types/cloudSync'
import type { CloudData, CloudHead, CloudRevision } from '@common/types/cloudSync'
import { canonicalCloudJSON, normalizeCloudData } from '@common/utils/cloudSync'

export const cloudHash = (data: CloudData) => createHash('sha256').update(canonicalCloudJSON(data), 'utf8').digest('hex')
export const validId = (id: unknown): id is string => typeof id == 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id)
export const validateHeader = (value: any) => {
  if (value?.protocol != CLOUD_PROTOCOL || value.version != CLOUD_VERSION) throw new Error('unsupported_protocol')
  if (!validId(value.id) || !validId(value.deviceId) || !Array.isArray(value.parents) || value.parents.length > CLOUD_MAX_PARENTS || value.parents.some((p: unknown) => !validId(p) || p == value.id) || new Set(value.parents).size != value.parents.length) throw new Error('invalid_data')
  if (typeof value.deviceName != 'string' || Buffer.byteLength(value.deviceName, 'utf8') > 60 || !Number.isSafeInteger(value.createdAt) || value.createdAt < 0 || !/^[a-f0-9]{64}$/.test(value.hash)) throw new Error('invalid_data')
}
export const parseRevision = (text: string, expected: CloudHead): CloudRevision => {
  if (Buffer.byteLength(text, 'utf8') > CLOUD_MAX_BYTES) throw new Error('too_large')
  const value = JSON.parse(text)
  validateHeader(value)
  const data = normalizeCloudData(value.data)
  for (const key of ['id', 'hash', 'deviceId', 'deviceName', 'createdAt', 'parents'] as const) {
    if (canonicalCloudJSON(value[key]) != canonicalCloudJSON(expected[key])) throw new Error('invalid_data')
  }
  if (cloudHash(data) != value.hash || canonicalCloudJSON(data) != canonicalCloudJSON(value.data)) throw new Error('invalid_data')
  return { protocol: CLOUD_PROTOCOL, version: CLOUD_VERSION, id: value.id, parents: value.parents, deviceId: value.deviceId, deviceName: value.deviceName, createdAt: value.createdAt, hash: value.hash, data }
}
export const createRevision = (data: CloudData, parents: string[], deviceId: string, deviceName: string): CloudRevision => ({
  protocol: CLOUD_PROTOCOL, version: CLOUD_VERSION, id: randomUUID(), parents, deviceId, deviceName, createdAt: Date.now(), hash: cloudHash(data), data,
})
export const revisionHeads = (headers: CloudHead[]) => {
  const all = new Map<string, CloudHead>()
  for (const item of headers) {
    validateHeader(item)
    const previous = all.get(item.id)
    if (previous && canonicalCloudJSON({ ...previous, fileId: '' }) != canonicalCloudJSON({ ...item, fileId: '' })) throw new Error('invalid_data')
    all.set(item.id, item)
  }
  const parents = new Set<string>()
  const visited = new Set<string>()
  const visiting = new Set<string>()
  const visit = (item: CloudHead) => {
    if (visiting.has(item.id)) throw new Error('invalid_data')
    if (visited.has(item.id)) return
    visiting.add(item.id)
    for (const parent of item.parents) {
      const ancestor = all.get(parent)
      if (!ancestor) throw new Error('incomplete_history')
      parents.add(parent); visit(ancestor)
    }
    visiting.delete(item.id); visited.add(item.id)
  }
  for (const item of all.values()) visit(item)
  const heads = [...all.values()].filter(item => !parents.has(item.id))
  if (heads.length > CLOUD_MAX_PARENTS) throw new Error('too_many_conflicts')
  return heads.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id))
}

export type CloudDecision = 'upload' | 'download' | 'equal' | 'conflict' | 'missing'
export const decideSync = (local: CloudData, heads: CloudHead[], base: { id: string, hash: string } | null): CloudDecision => {
  const hash = cloudHash(local)
  if (!heads.length) return base ? 'missing' : 'upload'
  if (heads.length > 1) return 'conflict'
  if (heads[0].hash == hash) return 'equal'
  if (!base) return 'conflict'
  if (heads[0].id == base.id) return 'upload'
  return hash == base.hash ? 'download' : 'conflict'
}
