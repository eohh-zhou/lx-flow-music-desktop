import { createHash } from 'node:crypto'
import type { CloudData, CloudHead, CloudHistoryItem, CloudRevision, CloudStatus } from '@common/types/cloudSync'
import { canonicalCloudJSON, summarizeCloudData } from '@common/utils/cloudSync'
import { cloudHash, createRevision, decideSync, revisionHeads } from './protocol'

export interface CloudJournal { base: { id: string, hash: string } | null, pending: CloudRevision | null, lastSync: number }
export interface CloudTransport { list: () => Promise<CloudHead[]>, read: (head: CloudHead) => Promise<CloudRevision>, write: (revision: CloudRevision) => Promise<void> }
interface Options {
  transport: CloudTransport
  journal: CloudJournal
  persist: (journal: CloudJournal) => void
  local: () => Promise<CloudData>
  apply: (data: CloudData, expectedHash: string) => Promise<void>
  backup: (data: CloudData) => void
  guard: () => void
  device: () => { id: string, name: string }
}
export class CloudEngine {
  conflict: CloudStatus['conflict'] = null
  history: CloudHistoryItem[] = []
  private versionCount = 0
  constructor(private readonly options: Options) {}

  private save(update: Partial<CloudJournal>) {
    const next = { ...this.options.journal, ...update }
    this.options.persist(next)
    Object.assign(this.options.journal, next)
  }

  private ack(revision: Pick<CloudHead, 'id' | 'hash'>) {
    this.save({ base: { id: revision.id, hash: revision.hash }, lastSync: Date.now() })
    this.conflict = null
  }

  private token(local: CloudData, heads: CloudHead[]) {
    return createHash('sha256').update(canonicalCloudJSON({ local: cloudHash(local), remote: heads.map(h => ({ id: h.id, hash: h.hash })).sort((a, b) => a.id.localeCompare(b.id)) })).digest('hex')
  }

  private async item(head: CloudHead, isHead: boolean): Promise<CloudHistoryItem> {
    const revision = await this.options.transport.read(head)
    return { id: head.id, deviceName: head.deviceName, createdAt: head.createdAt, head: isHead, ...summarizeCloudData(revision.data) }
  }

  private async showConflict(local: CloudData, heads: CloudHead[]) {
    const remote: CloudHistoryItem[] = []
    for (const head of heads) remote.push(await this.item(head, true))
    this.conflict = { token: this.token(local, heads), local: summarizeCloudData(local), remote }
  }

  private async apply(revision: CloudRevision, local: CloudData) {
    this.options.guard()
    // Save before replacing, and require the worker to compare the local hash in
    // the same transaction as the replacement. Network waits never lock editing.
    this.options.backup(local)
    await this.options.apply(revision.data, cloudHash(local))
    this.ack(revision)
  }

  private async write(data: CloudData, heads: CloudHead[]) {
    this.options.guard()
    if (this.versionCount >= 2000) throw new Error('history_limit')
    const device = this.options.device()
    const revision = createRevision(data, heads.map(head => head.id), device.id, device.name)
    // A durable outbox lets a timeout/restart retry the same logical revision.
    this.save({ pending: revision })
    await this.options.transport.write(revision)
    this.save({ pending: null })
    return revision
  }

  private async finishPending(headers: CloudHead[]) {
    const pending = this.options.journal.pending
    if (!pending) return
    const uploaded = headers.find(head => head.id == pending.id)
    if (uploaded) {
      // Validate the actual payload, not just metadata, before clearing the outbox.
      const revision = await this.options.transport.read(uploaded)
      if (canonicalCloudJSON(revision) != canonicalCloudJSON(pending)) throw new Error('invalid_data')
    } else {
      this.options.guard()
      await this.options.transport.write(pending)
    }
    this.save({ pending: null })
  }

  async sync() {
    this.options.guard()
    let headers = await this.options.transport.list()
    this.versionCount = headers.length
    revisionHeads(headers)
    if (this.options.journal.pending) { await this.finishPending(headers); headers = await this.options.transport.list(); this.versionCount = headers.length }
    const heads = revisionHeads(headers)
    const base = this.options.journal.base
    if (base && !headers.some(head => head.id == base.id && head.hash == base.hash)) throw new Error('incomplete_history')
    const local = await this.options.local()
    const decision = decideSync(local, heads, this.options.journal.base)
    if (decision == 'missing') throw new Error('incomplete_history')
    if (decision == 'conflict') { await this.showConflict(local, heads); return }
    if (decision == 'equal') { await this.options.transport.read(heads[0]); this.ack(heads[0]); return }
    if (decision == 'download') { await this.apply(await this.options.transport.read(heads[0]), local); return }
    if (heads[0]) await this.options.transport.read(heads[0])
    const revision = await this.write(local, heads)
    this.ack(revision)
    // Detect another device's write during our upload immediately when visible.
    const after = revisionHeads(await this.options.transport.list())
    if (after.length > 1) await this.showConflict(await this.options.local(), after)
  }

  async resolve(token: string, choice: string) {
    this.options.guard()
    if (this.options.journal.pending) throw new Error('retry_sync')
    const headers = await this.options.transport.list()
    this.versionCount = headers.length
    const heads = revisionHeads(headers)
    const local = await this.options.local()
    if (!this.conflict || token != this.conflict.token || token != this.token(local, heads)) {
      await this.showConflict(local, heads)
      throw new Error('conflict_changed')
    }
    let data = local
    if (choice != 'local') {
      const selected = heads.find(head => head.id == choice)
      if (!selected) throw new Error('invalid_choice')
      data = (await this.options.transport.read(selected)).data
    }
    const revision = await this.write(data, heads)
    if (choice == 'local') this.ack(revision)
    else await this.apply(revision, local)
    const after = revisionHeads(await this.options.transport.list())
    if (after.length > 1) await this.showConflict(await this.options.local(), after)
  }

  async loadHistory() {
    const headers = await this.options.transport.list()
    const heads = new Set(revisionHeads(headers).map(head => head.id))
    const unique = [...new Map(headers.map(head => [head.id, head])).values()]
    const history: CloudHistoryItem[] = []
    for (const head of unique.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)).slice(0, 20)) history.push(await this.item(head, heads.has(head.id)))
    this.history = history
  }

  async restore(id: string) {
    this.options.guard()
    if (this.options.journal.pending) throw new Error('retry_sync')
    const headers = await this.options.transport.list()
    this.versionCount = headers.length
    const heads = revisionHeads(headers)
    if (heads.length > 1 || this.conflict) throw new Error('resolve_first')
    const selected = headers.find(head => head.id == id)
    if (!selected) throw new Error('missing_revision')
    const local = await this.options.local()
    const previous = await this.options.transport.read(selected)
    const revision = await this.write(previous.data, heads)
    await this.apply(revision, local)
    const after = revisionHeads(await this.options.transport.list())
    if (after.length > 1) await this.showConflict(await this.options.local(), after)
  }
}
