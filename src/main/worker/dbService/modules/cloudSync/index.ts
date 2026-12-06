import { getDB } from '../../db'
import { getAllUserList, getListMusics, invalidateListCache } from '../list'
import { overwriteListData } from '../list/dbHelper'
import { getDislikeListInfo } from '../dislike_list'
import { normalizeCloudData, preserveLocalTracks } from '@common/utils/cloudSync'
import { cloudHash } from '@main/modules/cloudSync/protocol'
import type { CloudData } from '@common/types/cloudSync'

const lists = (): LX.Sync.List.ListData => ({
  defaultList: getListMusics('default'),
  loveList: getListMusics('love'),
  userList: getAllUserList().map(list => ({ ...list, list: getListMusics(list.id) })),
})
export const cloudSyncRead = (): CloudData => getDB().transaction(() => normalizeCloudData({ lists: lists(), dislike: getDislikeListInfo().rules }, true))()

// Compare and replace in the database worker, so queued local edits cannot be
// overwritten between a network read and the commit. Both data sets commit together.
export const cloudSyncApply = (data: CloudData, expectedHash: string) => {
  const db = getDB()
  const result = db.transaction(() => {
    if (cloudHash(cloudSyncRead()) != expectedHash) throw new Error('local_changed')
    const clean = normalizeCloudData(data)
    const next = preserveLocalTracks(clean, lists())
    const dbLists = next.userList.map(({ list, ...info }, position) => ({ ...info, position }))
    const entries = [{ id: 'default', list: next.defaultList }, { id: 'love', list: next.loveList }, { id: 'temp', list: getListMusics('temp') }, ...next.userList]
    const music = entries.flatMap(({ id, list }) => list.map((item, order) => ({ ...item, listId: id, meta: JSON.stringify(item.meta), order })))
    overwriteListData(dbLists, music)
    db.prepare("DELETE FROM dislike_list WHERE type = 'music'").run()
    const insert = db.prepare("INSERT INTO dislike_list (type, content) VALUES ('music', ?)")
    for (const rule of clean.dislike.split('\n').filter(Boolean)) insert.run(rule)
    return { lists: next, dislike: clean.dislike }
  })()
  invalidateListCache()
  return result
}
