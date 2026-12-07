import { createHash } from 'node:crypto'
import { getDB } from '../../db'
import { getAllUserList, getListMusics, invalidateListCache } from '../list'
import { overwriteListData } from '../list/dbHelper'
import { getDislikeListInfo } from '../dislike_list'
import { normalizeCloudData, preserveLocalTracks } from '@common/utils/cloudSync'
import { canonicalWebDAVListsJSON, normalizeDislikeRules, normalizeWebDAVLists } from '@common/utils/webdavSync'
import { cloudHash } from '@main/modules/cloudSync/protocol'
import type { CloudData } from '@common/types/cloudSync'
import type { WebDAVSyncData } from '@common/types/webdavSync'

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

const hashWebDAVLocal = (snapshot: { lists: LX.Sync.List.ListData, dislike: string }) =>
  createHash('sha256').update(`${canonicalWebDAVListsJSON(snapshot.lists)}\u0000${snapshot.dislike}`).digest('hex')

export const webdavSyncRead = (): { lists: LX.Sync.List.ListData, dislike: string } =>
  getDB().transaction(() => ({
    lists: normalizeWebDAVLists(lists()),
    dislike: normalizeDislikeRules(getDislikeListInfo().rules),
  }))()

export const webdavSyncApply = (data: WebDAVSyncData, expectedHash: string) => {
  const db = getDB()
  const result = db.transaction(() => {
    const current = {
      lists: normalizeWebDAVLists(lists()),
      dislike: normalizeDislikeRules(getDislikeListInfo().rules),
    }
    if (hashWebDAVLocal(current) != expectedHash) throw new Error('local_changed')
    const cleanLists = normalizeWebDAVLists(data.lists)
    const next = preserveLocalTracks({ lists: cleanLists, dislike: '' }, lists())
    const dbLists = next.userList.map(({ list, ...info }, position) => ({ ...info, position }))
    const entries = [{ id: 'default', list: next.defaultList }, { id: 'love', list: next.loveList }, { id: 'temp', list: getListMusics('temp') }, ...next.userList]
    const music = entries.flatMap(({ id, list }) => list.map((item, order) => ({ ...item, listId: id, meta: JSON.stringify(item.meta), order })))
    overwriteListData(dbLists, music)

    const dislikeUpdated = typeof data.dislike == 'string'
    const nextDislike = typeof data.dislike == 'string' ? normalizeDislikeRules(data.dislike) : current.dislike
    if (dislikeUpdated) {
      db.prepare("DELETE FROM dislike_list WHERE type = 'music'").run()
      const insert = db.prepare("INSERT INTO dislike_list (type, content) VALUES ('music', ?)")
      for (const rule of nextDislike.split('\n').filter(Boolean)) insert.run(rule)
    }
    return { lists: next, dislike: nextDislike, dislikeUpdated }
  })()
  invalidateListCache()
  return result
}
