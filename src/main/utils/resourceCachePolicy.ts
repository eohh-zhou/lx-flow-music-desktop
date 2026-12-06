import { readFileSync } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { STORE_NAMES } from '@common/constants'
import { normalizeResourceCacheLimit } from '@common/types/cache'
import type { ResourceCachePolicy } from '@common/types/cache'

let policy: ResourceCachePolicy = { activeLimitMB: 0, external: false }

// Chromium reads this switch before ready. Read only this setting after the
// portable/user-data directory has been resolved; normal settings load later.
export const initResourceCachePolicy = () => {
  if (app.commandLine.hasSwitch('disk-cache-size') || app.commandLine.hasSwitch('disable-http-cache')) {
    policy = { activeLimitMB: 0, external: true }
    return
  }
  let limit = 0
  try {
    const config = JSON.parse(readFileSync(path.join(global.lxDataPath, STORE_NAMES.APP_SETTINGS + '.json'), 'utf8'))
    limit = normalizeResourceCacheLimit(config?.setting?.['cache.resourceLimitMB'])
  } catch { /* Missing or damaged settings keep Chromium's automatic policy. */ }
  if (limit) app.commandLine.appendSwitch('disk-cache-size', String(limit * 1024 * 1024))
  policy = { activeLimitMB: limit, external: false }
}

export const getResourceCachePolicy = (): ResourceCachePolicy => ({ ...policy })
