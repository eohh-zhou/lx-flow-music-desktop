import { createHash } from 'node:crypto'
import type {
  SyncedListeningArchiveFile,
  WebDAVConflict,
  WebDAVRemoteExtras,
  WebDAVRemoteFile,
  WebDAVStatus,
  WebDAVSyncData,
} from '@common/types/webdavSync'
import {
  canonicalWebDAVListeningJSON,
  canonicalWebDAVListsJSON,
  mergeWebDAVDislike,
  mergeWebDAVListeningArchives,
  mergeWebDAVLists,
  serializeWebDAVListeningFile,
  serializeWebDAVPlaylistsFile,
  summarizeWebDAVData,
} from '@common/utils/webdavSync'

export interface WebDAVLocalSnapshot {
  lists: LX.Sync.List.ListData
  dislike: string
}

export interface WebDAVJournal {
  baseListsHash: string
  baseDislikeHash: string
  remoteLastModified: number
  lastSync: number
  extras: WebDAVRemoteExtras
}

export interface WebDAVTransport {
  testConnection: () => Promise<void>
  readPlaylists: (syncPath: string) => Promise<WebDAVRemoteFile | null>
  writePlaylists: (syncPath: string, content: string) => Promise<void>
  readListening?: (syncPath: string) => Promise<SyncedListeningArchiveFile | null>
  writeListening?: (syncPath: string, content: string) => Promise<void>
}

interface Options {
  transport: WebDAVTransport
  journal: WebDAVJournal
  persist: (journal: WebDAVJournal) => void
  syncPath: () => string
  local: () => Promise<WebDAVLocalSnapshot>
  apply: (data: WebDAVSyncData, expectedHash: string) => Promise<void>
  localListening?: () => Promise<SyncedListeningArchiveFile>
  applyListening?: (archive: SyncedListeningArchiveFile) => Promise<void>
  backup: (data: WebDAVLocalSnapshot) => void
  guard: () => void
  now?: () => number
}

export const hashWebDAVLists = (lists: LX.Sync.List.ListData): string =>
  createHash('sha256').update(canonicalWebDAVListsJSON(lists)).digest('hex')

export const hashWebDAVDislike = (dislike: string): string =>
  createHash('sha256').update(dislike).digest('hex')

export const hashWebDAVSnapshot = (snapshot: WebDAVLocalSnapshot): string =>
  createHash('sha256').update(`${canonicalWebDAVListsJSON(snapshot.lists)}\u0000${snapshot.dislike}`).digest('hex')

const combineActions = (
  a: 'uploaded' | 'downloaded' | 'merged' | 'up_to_date',
  b: 'uploaded' | 'downloaded' | 'merged' | 'up_to_date',
): 'uploaded' | 'downloaded' | 'merged' | 'up_to_date' => {
  if (a == 'merged' || b == 'merged') return 'merged'
  if (a == 'up_to_date') return b
  if (b == 'up_to_date') return a
  if (a == b) return a
  return 'merged'
}

export class WebDAVEngine {
  conflict: WebDAVConflict | null = null
  lastAction: WebDAVStatus['lastAction'] = ''

  constructor(private readonly options: Options) {}

  private now(): number {
    return this.options.now ? this.options.now() : Date.now()
  }

  private save(update: Partial<WebDAVJournal>) {
    const next: WebDAVJournal = {
      ...this.options.journal,
      ...update,
    }
    this.options.persist(next)
    Object.assign(this.options.journal, next)
  }

  private conflictToken(local: WebDAVLocalSnapshot, remote: WebDAVRemoteFile): string {
    return createHash('sha256').update(JSON.stringify({
      local: hashWebDAVSnapshot(local),
      remoteLists: hashWebDAVLists(remote.data.lists),
      remoteDislike: remote.data.dislike ?? null,
      remoteModified: remote.lastModified,
    })).digest('hex')
  }

  private showConflict(
    reason: WebDAVConflict['reason'],
    local: WebDAVLocalSnapshot,
    remote: WebDAVRemoteFile,
  ) {
    this.conflict = {
      token: this.conflictToken(local, remote),
      reason,
      local: summarizeWebDAVData(local),
      remote: {
        ...summarizeWebDAVData(remote.data),
        lastModified: remote.lastModified,
      },
    }
  }

  private async uploadLocal(
    local: WebDAVLocalSnapshot,
    previousRemoteModified: number,
    extras: WebDAVRemoteExtras,
  ) {
    this.options.guard()
    const nextModified = Math.max(this.now(), previousRemoteModified + 1)
    const content = serializeWebDAVPlaylistsFile(local, nextModified, extras)
    await this.options.transport.writePlaylists(this.options.syncPath(), content)
    this.save({
      baseListsHash: hashWebDAVLists(local.lists),
      baseDislikeHash: hashWebDAVDislike(local.dislike),
      remoteLastModified: nextModified,
      lastSync: this.now(),
      extras,
    })
    this.conflict = null
    this.lastAction = 'uploaded'
  }

  private async applyRemote(local: WebDAVLocalSnapshot, remote: WebDAVRemoteFile) {
    this.options.guard()
    this.options.backup(local)
    await this.options.apply(remote.data, hashWebDAVSnapshot(local))
    const effectiveDislike = typeof remote.data.dislike == 'string' ? remote.data.dislike : local.dislike
    this.save({
      baseListsHash: hashWebDAVLists(remote.data.lists),
      baseDislikeHash: hashWebDAVDislike(effectiveDislike),
      remoteLastModified: remote.lastModified,
      lastSync: this.now(),
      extras: remote.extras,
    })
    this.conflict = null
    this.lastAction = 'downloaded'
  }

  /**
   * Additive per-device CRDT merge for listening archives (listening_archive.json).
   * Always merges across devices and never overwrites another device's records.
   */
  private async syncListening(): Promise<'uploaded' | 'downloaded' | 'merged' | 'up_to_date'> {
    if (
      !this.options.localListening ||
      !this.options.applyListening ||
      !this.options.transport.readListening ||
      !this.options.transport.writeListening
    ) {
      return 'up_to_date'
    }

    this.options.guard()
    const local = await this.options.localListening()
    let remote: SyncedListeningArchiveFile | null = null
    try {
      remote = await this.options.transport.readListening(this.options.syncPath())
    } catch (error: any) {
      // Allow recovering if an older/damaged listening_archive.json cannot be parsed
      if (error?.message != 'invalid_data') throw error
      remote = null
    }

    const merged = mergeWebDAVListeningArchives(local, remote)
    const mergedCanon = canonicalWebDAVListeningJSON(merged)
    const localCanon = canonicalWebDAVListeningJSON(local)
    const remoteCanon = remote ? canonicalWebDAVListeningJSON(remote) : ''
    const hasAnyData = Object.keys(merged.devices).length > 0

    let appliedLocal = false
    let uploadedRemote = false

    if (mergedCanon != localCanon) {
      await this.options.applyListening(merged)
      appliedLocal = true
    }

    if (hasAnyData && (!remote || mergedCanon != remoteCanon)) {
      const nextModified = Math.max(this.now(), (remote?.lastModified ?? 0) + 1)
      await this.options.transport.writeListening(
        this.options.syncPath(),
        serializeWebDAVListeningFile(merged, nextModified),
      )
      uploadedRemote = true
    }

    if (appliedLocal && uploadedRemote) return 'merged'
    if (uploadedRemote) return 'uploaded'
    if (appliedLocal) return 'downloaded'
    return 'up_to_date'
  }

  async test() {
    await this.options.transport.testConnection()
    this.lastAction = 'tested'
  }

  /**
   * Additive bi-directional sync:
   * - Playlists, tracks and dislike rules are union-merged without overwriting either side.
   * - Listening archives are CRDT-merged per device so desktop and mobile totals accumulate accurately.
   */
  async sync() {
    this.options.guard()
    const local = await this.options.local()
    const remote = await this.options.transport.readPlaylists(this.options.syncPath())

    let listsAction: 'uploaded' | 'downloaded' | 'merged' | 'up_to_date' = 'up_to_date'

    if (!remote) {
      await this.uploadLocal(local, this.options.journal.remoteLastModified, this.options.journal.extras)
      listsAction = 'uploaded'
    } else {
      const localListsHash = hashWebDAVLists(local.lists)
      const localDislikeHash = hashWebDAVDislike(local.dislike)
      const remoteListsHash = hashWebDAVLists(remote.data.lists)
      const hasRemoteDislike = typeof remote.data.dislike == 'string'
      const remoteDislikeHash = typeof remote.data.dislike == 'string' ? hashWebDAVDislike(remote.data.dislike) : ''

      // When remote hasn't changed since our last sync, allow pure local reorder/additions to preserve local order;
      // otherwise use remote as canonical base order and append local additions to guarantee 1-round convergence (no ping-pong).
      const remoteUnchangedSinceBase =
        Boolean(this.options.journal.baseListsHash) &&
        remoteListsHash == this.options.journal.baseListsHash
      const mergedLists = remoteUnchangedSinceBase
        ? mergeWebDAVLists(remote.data.lists, local.lists)
        : mergeWebDAVLists(local.lists, remote.data.lists)
      const mergedDislike = mergeWebDAVDislike(local.dislike, remote.data.dislike)
      const mergedListsHash = hashWebDAVLists(mergedLists)
      const mergedDislikeHash = hashWebDAVDislike(mergedDislike)

      const needApplyLocal = mergedListsHash != localListsHash || mergedDislikeHash != localDislikeHash
      const needUploadRemote =
        mergedListsHash != remoteListsHash ||
        (hasRemoteDislike ? mergedDislikeHash != remoteDislikeHash : mergedDislike.length > 0)

      if (needApplyLocal) {
        this.options.backup(local)
        await this.options.apply(
          { lists: mergedLists, dislike: mergedDislike },
          hashWebDAVSnapshot(local),
        )
      }

      let nextRemoteModified = remote.lastModified
      if (needUploadRemote) {
        nextRemoteModified = Math.max(this.now(), remote.lastModified + 1)
        const content = serializeWebDAVPlaylistsFile(
          { lists: mergedLists, dislike: mergedDislike },
          nextRemoteModified,
          remote.extras,
        )
        await this.options.transport.writePlaylists(this.options.syncPath(), content)
      }

      this.save({
        baseListsHash: mergedListsHash,
        baseDislikeHash: mergedDislikeHash,
        remoteLastModified: nextRemoteModified,
        lastSync: this.now(),
        extras: remote.extras,
      })
      this.conflict = null

      if (needApplyLocal && needUploadRemote) listsAction = 'merged'
      else if (needUploadRemote) listsAction = 'uploaded'
      else if (needApplyLocal) listsAction = 'downloaded'
      else listsAction = 'up_to_date'
    }

    const listeningAction = await this.syncListening()
    const finalAction = combineActions(listsAction, listeningAction)
    if (listeningAction != 'up_to_date') {
      this.save({ lastSync: this.now() })
    }
    this.lastAction = finalAction
  }

  async resolve(token: string, choice: 'local' | 'remote' | 'merge') {
    this.options.guard()
    const local = await this.options.local()
    const remote = await this.options.transport.readPlaylists(this.options.syncPath())
    if (!remote) {
      this.conflict = null
      throw new Error('conflict_changed')
    }
    if (!this.conflict || token != this.conflict.token || token != this.conflictToken(local, remote)) {
      this.showConflict(this.options.journal.baseListsHash ? 'both_changed' : 'first_sync', local, remote)
      throw new Error('conflict_changed')
    }
    if (choice == 'merge') {
      this.conflict = null
      await this.sync()
      return
    }
    if (choice == 'local') {
      await this.uploadLocal(local, remote.lastModified, remote.extras)
      await this.syncListening()
      return
    }
    await this.applyRemote(local, remote)
    await this.syncListening()
  }

  async upload() {
    this.options.guard()
    const local = await this.options.local()
    let previousRemoteModified = this.options.journal.remoteLastModified
    let extras = this.options.journal.extras
    try {
      const remote = await this.options.transport.readPlaylists(this.options.syncPath())
      if (remote) {
        previousRemoteModified = Math.max(previousRemoteModified, remote.lastModified)
        extras = remote.extras
      }
    } catch (error: any) {
      // Allow overwriting a corrupted remote file when the user explicitly forces upload.
      if (error?.message != 'invalid_data') throw error
    }
    await this.uploadLocal(local, previousRemoteModified, extras)
    await this.syncListening()
  }

  async download() {
    this.options.guard()
    const local = await this.options.local()
    const remote = await this.options.transport.readPlaylists(this.options.syncPath())
    if (!remote) throw new Error('remote_empty')
    await this.applyRemote(local, remote)
    await this.syncListening()
  }
}
