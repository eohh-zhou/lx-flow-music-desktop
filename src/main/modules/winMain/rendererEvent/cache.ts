import { mainHandle } from '@common/mainIpc'
import { WIN_MAIN_RENDERER_EVENT_NAME as names } from '@common/ipcNames'
import type { CacheOverview, DiskCacheCategory } from '@common/types/cache'
import { getResourceCachePolicy } from '@main/utils/resourceCachePolicy'
import { clearCache, getCacheSize } from '../main'

export default () => {
  mainHandle<CacheOverview>(names.cache_overview, async() => {
    const [resources, database] = await Promise.allSettled([getCacheSize(), global.lx.worker.dbService.cacheUsage()])
    return {
      resources: resources.status == 'fulfilled' ? resources.value : null,
      database: database.status == 'fulfilled' ? database.value : null,
      policy: getResourceCachePolicy(),
    }
  })
  mainHandle<DiskCacheCategory>(names.cache_clear, async({ params }) => {
    if (params == 'resources') await clearCache()
    else if (params == 'urls' || params == 'lyrics' || params == 'matches') await global.lx.worker.dbService.clearManagedCache(params)
    else throw new Error('Unknown cache category')
  })
}
