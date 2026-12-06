import { getDB } from '../../db'
import type { CacheUsage, DatabaseCacheCategory, DatabaseCacheUsage } from '@common/types/cache'

// Payload bytes only: shared database indexes, WAL and free pages cannot be
// attributed to a single category. Do not report these as reclaimable disk bytes.
export const cacheUsage = (): DatabaseCacheUsage => {
  const db = getDB()
  return db.transaction(() => ({
    urls: db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(length(CAST(id AS BLOB)) + length(CAST(url AS BLOB))), 0) AS bytes FROM music_url').get() as CacheUsage,
    lyrics: db.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(length(CAST(id AS BLOB)) + length(CAST(type AS BLOB)) + length(CAST(text AS BLOB))), 0) AS bytes FROM lyric WHERE source = 'raw'").get() as CacheUsage,
    matches: db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(length(CAST(source_id AS BLOB)) + length(CAST(id AS BLOB)) + length(CAST(name AS BLOB)) + length(CAST(singer AS BLOB)) + length(CAST(source AS BLOB)) + length(CAST(meta AS BLOB))), 0) AS bytes FROM music_info_other_source').get() as CacheUsage,
  }))()
}

export const clearManagedCache = (category: DatabaseCacheCategory) => {
  const db = getDB()
  switch (category) {
    case 'urls': db.prepare('DELETE FROM music_url').run(); break
    case 'lyrics': db.prepare("DELETE FROM lyric WHERE source = 'raw'").run(); break
    case 'matches': db.prepare('DELETE FROM music_info_other_source').run(); break
    default: throw new Error('Unknown cache category')
  }
}
