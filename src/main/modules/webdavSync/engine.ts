import { createHash } from 'node:crypto'
import type {
  WebDAVConflict,
  WebDAVRemoteExtras,
  WebDAVRemoteFile,
  WebDAVStatus,
  WebDAVSyncData,
} from '@common/types/webdavSync'
import {
  canonicalWebDAVListsJSON,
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
}

interface Options {
  transport: WebDAVTransport
  journal: WebDAVJournal
  persist: (journal: WebDAVJournal) => void
  syncPath: () => string
  local: () => Promise<WebDAVLocalSnapshot>
  apply: (data: WebDAVSyncData, expectedHash: string) => Promise<void>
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

  async test() {
    await this.options.transport.testConnection()
    this.lastAction = 'tested'
  }

  async sync() {
    this.options.guard()
    const local = await this.options.local()
    const remote = await this.options.transport.readPlaylists(this.options.syncPath())

    if (!remote) {
      await this.uploadLocal(local, this.options.journal.remoteLastModified, this.options.journal.extras)
      return
    }

    const localListsHash = hashWebDAVLists(local.lists)
    const localDislikeHash = hashWebDAVDislike(local.dislike)
    const remoteListsHash = hashWebDAVLists(remote.data.lists)
    const hasRemoteDislike = typeof remote.data.dislike == 'string'
    const remoteDislikeHash = typeof remote.data.dislike == 'string' ? hashWebDAVDislike(remote.data.dislike) : ''

    const sameContent = localListsHash == remoteListsHash && (!hasRemoteDislike || localDislikeHash == remoteDislikeHash)
    if (sameContent) {
      this.save({
        baseListsHash: localListsHash,
        baseDislikeHash: hasRemoteDislike ? remoteDislikeHash : localDislikeHash,
        remoteLastModified: remote.lastModified,
        lastSync: this.now(),
        extras: remote.extras,
      })
      this.conflict = null
      this.lastAction = 'up_to_date'
      return
    }

    if (!this.options.journal.baseListsHash) {
      this.showConflict('first_sync', local, remote)
      return
    }

    const localListsChanged = localListsHash != this.options.journal.baseListsHash
    const localDislikeChanged = localDislikeHash != this.options.journal.baseDislikeHash
    const remoteListsChanged = remoteListsHash != this.options.journal.baseListsHash
    const remoteDislikeChanged = hasRemoteDislike && remoteDislikeHash != this.options.journal.baseDislikeHash

    if (hasRemoteDislike) {
      const localChanged = localListsChanged || localDislikeChanged
      const remoteChanged = remoteListsChanged || remoteDislikeChanged
      if (localChanged && remoteChanged) {
        this.showConflict('both_changed', local, remote)
        return
      }
      if (remoteChanged) {
        await this.applyRemote(local, remote)
        return
      }
      await this.uploadLocal(local, remote.lastModified, remote.extras)
      return
    }

    // Remote was uploaded by mobile (which does not carry desktop dislike rules).
    if (remoteListsChanged && localListsChanged) {
      this.showConflict('both_changed', local, remote)
      return
    }
    if (remoteListsChanged) {
      await this.applyRemote(local, remote)
      return
    }
    await this.uploadLocal(local, remote.lastModified, remote.extras)
  }

  async resolve(token: string, choice: 'local' | 'remote') {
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
    if (choice == 'local') {
      await this.uploadLocal(local, remote.lastModified, remote.extras)
      return
    }
    await this.applyRemote(local, remote)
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
  }

  async download() {
    this.options.guard()
    const local = await this.options.local()
    const remote = await this.options.transport.readPlaylists(this.options.syncPath())
    if (!remote) throw new Error('remote_empty')
    await this.applyRemote(local, remote)
  }
}
