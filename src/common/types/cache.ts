export const resourceCacheLimits = [0, 256, 512, 1024, 2048] as const
export type ResourceCacheLimit = typeof resourceCacheLimits[number]
export const normalizeResourceCacheLimit = (value: unknown): ResourceCacheLimit => resourceCacheLimits.includes(value as ResourceCacheLimit) ? value as ResourceCacheLimit : 0

export interface CacheUsage { count: number, bytes: number }
export type DatabaseCacheCategory = 'urls' | 'lyrics' | 'matches'
export type DiskCacheCategory = 'resources' | DatabaseCacheCategory
export interface DatabaseCacheUsage {
  urls: CacheUsage
  lyrics: CacheUsage
  matches: CacheUsage
}
export interface ResourceCachePolicy {
  activeLimitMB: number
  external: boolean
}
export interface CacheOverview {
  resources: number | null
  database: DatabaseCacheUsage | null
  policy: ResourceCachePolicy
}
