import { rendererInvoke } from '@common/rendererIpc'
import { WIN_MAIN_RENDERER_EVENT_NAME as names } from '@common/ipcNames'
import type { CacheOverview, CacheUsage, DiskCacheCategory } from '@common/types/cache'
import { clearRecommendationCache, getRecommendationCacheUsage } from './recommendation/session'
import { clearSoftwareCache, getSoftwareCacheUsage } from './recommendation/softwareSession'

export const cacheCategories = ['resources', 'urls', 'lyrics', 'matches', 'software', 'ai'] as const
export type CacheCategory = typeof cacheCategories[number]
export type CacheSnapshot = Record<CacheCategory, CacheUsage | null>
export const getCacheOverview = async() => rendererInvoke<CacheOverview>(names.cache_overview)
export const getRecommendationUsage = (): Pick<CacheSnapshot, 'software' | 'ai'> => {
  const read = (get: () => CacheUsage) => { try { return get() } catch { return null } }
  return { software: read(getSoftwareCacheUsage), ai: read(getRecommendationCacheUsage) }
}
export const clearCacheCategory = async(category: CacheCategory) => {
  if (category == 'software') clearSoftwareCache()
  else if (category == 'ai') clearRecommendationCache()
  else if (['resources', 'urls', 'lyrics', 'matches'].includes(category)) await rendererInvoke<DiskCacheCategory>(names.cache_clear, category)
  else throw new Error('Unknown cache category')
}
