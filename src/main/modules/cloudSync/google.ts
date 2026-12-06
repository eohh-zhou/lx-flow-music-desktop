import { net, safeStorage, shell } from 'electron'
import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import type { Store } from '@main/utils/store'
import { CLOUD_MAX_BYTES, CLOUD_MAX_PARENTS, CLOUD_PROTOCOL, CLOUD_VERSION } from '@common/types/cloudSync'
import type { CloudHead, CloudRevision } from '@common/types/cloudSync'
import { parseRevision, validateHeader } from './protocol'

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata'
const API = 'https://www.googleapis.com/drive/v3/'
interface Client { client_id: string, client_secret: string, project_id: string }
interface Vault { client: Client, refresh?: string, access?: string, expires?: number }

export const parseGoogleClient = (text: string): Client => {
  if (Buffer.byteLength(text) > 16384) throw new Error('invalid_client')
  let value: any
  try { value = JSON.parse(text)?.installed } catch { throw new Error('invalid_client') }
  if (!value || typeof value.client_id != 'string' || !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(value.client_id) || typeof value.client_secret != 'string' || !value.client_secret || value.client_secret.length > 512 || typeof value.project_id != 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value.project_id)) throw new Error('invalid_client')
  return { client_id: value.client_id, client_secret: value.client_secret, project_id: value.project_id }
}

// Limit all responses, including chunked bodies. Keep credentials and Google error
// bodies out of IPC/errors/logs. Requests use Electron's configured proxy stack.
export const googleRequest = async(url: string, init: RequestInit = {}, limit = CLOUD_MAX_BYTES) => {
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, 45000)
  try {
    const response = await net.fetch(url, { ...init, signal: controller.signal, redirect: 'error' })
    if (Number(response.headers.get('content-length')) > limit) throw new Error('too_large')
    const reader = response.body?.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    if (reader) {
      while (true) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.byteLength
        if (size > limit) { await reader.cancel(); throw new Error('too_large') }
        chunks.push(part.value)
      }
    }
    return { status: response.status, headers: response.headers, text: Buffer.concat(chunks).toString('utf8') }
  } catch (error: any) {
    if (error.message == 'too_large') throw error
    throw new Error('network')
  } finally { clearTimeout(timer) }
}
const checkResponse = (status: number) => {
  if (status >= 200 && status < 300) return
  throw new Error(status == 401 ? 'auth_expired' : status == 403 ? 'drive_access' : status == 429 ? 'rate_limit' : status == 404 ? 'missing_revision' : 'google_error')
}

export class GoogleDrive {
  private vault: Vault | null = null
  private cancelLogin: (() => void) | null = null
  constructor(private readonly store: Store) {
    const saved = store.get<string>('vault')
    if (saved && safeStorage.isEncryptionAvailable()) {
      try {
        const value = JSON.parse(safeStorage.decryptString(Buffer.from(saved, 'base64')))
        const client = parseGoogleClient(JSON.stringify({ installed: value?.client }))
        this.vault = { client }
        if (typeof value.refresh == 'string' && value.refresh) this.vault.refresh = value.refresh
        if (typeof value.access == 'string' && value.access && Number.isFinite(value.expires)) {
          this.vault.access = value.access
          this.vault.expires = value.expires
        }
      } catch { /* Re-import when the OS key or stored configuration is unavailable. */ }
    }
  }

  get configured() { return Boolean(this.vault?.client) }
  get connected() { return Boolean(this.vault?.refresh) }
  get projectId() { return this.vault?.client.project_id ?? '' }

  private save() {
    if (!safeStorage.isEncryptionAvailable() || (process.platform == 'linux' && safeStorage.getSelectedStorageBackend() == 'basic_text')) throw new Error('secure_storage')
    this.store.set('vault', safeStorage.encryptString(JSON.stringify(this.vault)).toString('base64'))
  }

  importClient(text: string) {
    const client = parseGoogleClient(text)
    const previous = this.vault
    this.vault = { client }
    try { this.save() } catch (error) { this.vault = previous; throw error }
  }

  disconnect() {
    this.cancel()
    if (this.vault) { this.vault = { client: this.vault.client }; this.save() }
  }

  cancel() { this.cancelLogin?.() }

  async connect() {
    if (!this.vault) throw new Error('not_configured')
    // Fail before opening a browser if tokens cannot be protected on this system.
    this.save()
    const client = this.vault.client
    const state = randomBytes(32).toString('base64url')
    const verifier = randomBytes(48).toString('base64url')
    let cancelled = false
    let rejectCode: (error: Error) => void = () => {}
    let resolveCode: (code: string) => void = () => {}
    const codePromise = new Promise<string>((resolve, reject) => { resolveCode = resolve; rejectCode = reject })
    // Register immediately to prevent an early cancel becoming an unhandled rejection.
    void codePromise.catch(() => {})
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      response.setHeader('Content-Type', 'text/plain; charset=utf-8')
      response.setHeader('Cache-Control', 'no-store')
      if (request.method != 'GET' || url.pathname != '/oauth/callback' || url.searchParams.get('state') != state) { response.writeHead(400); response.end('Invalid authorization response.'); return }
      if (url.searchParams.has('error')) { response.end('Authorization cancelled. You can return to LX Flow Music.'); rejectCode(new Error('auth_cancelled')); return }
      const code = url.searchParams.get('code')
      if (!code || code.length > 4096) { response.writeHead(400); response.end('Missing code.'); return }
      response.end('Authorization received. You can return to LX Flow Music.')
      resolveCode(code)
    })
    this.cancelLogin = () => { cancelled = true; rejectCode(new Error('auth_cancelled')); server.close() }
    const timer = setTimeout(() => { cancelled = true; rejectCode(new Error('auth_timeout')); server.close() }, 180000)
    try {
      await new Promise<void>((resolve, reject) => { server.once('error', () => { reject(new Error('auth_listener')) }); server.listen(0, '127.0.0.1', resolve) })
      const address = server.address()
      if (!address || typeof address == 'string' || cancelled) throw new Error('auth_cancelled')
      const redirect = `http://127.0.0.1:${address.port}/oauth/callback`
      const params = new URLSearchParams({ client_id: client.client_id, redirect_uri: redirect, response_type: 'code', scope: SCOPE, state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent select_account' })
      await shell.openExternal('https://accounts.google.com/o/oauth2/v2/auth?' + params.toString())
      const code = await codePromise
      server.close()
      const tokens = await this.exchange({ code, code_verifier: verifier, redirect_uri: redirect, grant_type: 'authorization_code' })
      if (cancelled) throw new Error('auth_cancelled')
      if (typeof tokens.refresh_token != 'string' || !tokens.refresh_token) throw new Error('auth_expired')
      this.vault = { client, refresh: tokens.refresh_token, access: tokens.access_token, expires: Date.now() + tokens.expires_in * 1000 }
      this.save()
    } finally { clearTimeout(timer); server.close(); this.cancelLogin = null }
  }

  private async exchange(values: Record<string, string>) {
    if (!this.vault) throw new Error('not_configured')
    const result = await googleRequest('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: this.vault.client.client_id, client_secret: this.vault.client.client_secret, ...values }).toString() }, 32768)
    if (result.status == 400 || result.status == 401) throw new Error('auth_expired')
    checkResponse(result.status)
    const tokens = JSON.parse(result.text)
    if (typeof tokens.access_token != 'string' || !tokens.access_token || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0) throw new Error('google_error')
    if (tokens.scope && !tokens.scope.split(' ').includes(SCOPE)) throw new Error('drive_access')
    return tokens
  }

  private async token(refresh = false): Promise<string> {
    if (!this.vault?.refresh) throw new Error('not_connected')
    if (!refresh && this.vault.access && (this.vault.expires ?? 0) > Date.now() + 60000) return this.vault.access
    const result = await this.exchange({ refresh_token: this.vault.refresh, grant_type: 'refresh_token' })
    this.vault.access = result.access_token
    this.vault.expires = Date.now() + result.expires_in * 1000
    this.save()
    return this.vault.access!
  }

  private async request(url: string, init: RequestInit = {}) {
    let result = await googleRequest(url, { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + await this.token() } })
    if (result.status == 401) result = await googleRequest(url, { ...init, headers: { ...init.headers, Authorization: 'Bearer ' + await this.token(true) } })
    checkResponse(result.status)
    return result
  }

  async account(): Promise<string> {
    const result = JSON.parse((await this.request(API + 'about?fields=user(emailAddress,displayName)')).text)
    return String(result.user?.emailAddress ?? result.user?.displayName ?? 'Google Drive').slice(0, 320)
  }

  async list(): Promise<CloudHead[]> {
    const result: CloudHead[] = []
    let page = ''
    const pages = new Set<string>()
    do {
      const query = new URLSearchParams({ spaces: 'appDataFolder', q: `trashed = false and appProperties has { key='protocol' and value='${CLOUD_PROTOCOL}' }`, fields: 'nextPageToken,incompleteSearch,files(id,appProperties)', pageSize: '1000', ...(page ? { pageToken: page } : {}) })
      const data = JSON.parse((await this.request(API + 'files?' + query.toString())).text)
      if (data.incompleteSearch || !Array.isArray(data.files)) throw new Error('incomplete_history')
      for (const file of data.files) {
        const p = file.appProperties
        if (!p || p.protocol != CLOUD_PROTOCOL || p.version != '1' || typeof file.id != 'string' || !/^\d+$/.test(p.parentCount) || Number(p.parentCount) > CLOUD_MAX_PARENTS) throw new Error('unsupported_protocol')
        const head: CloudHead = { protocol: CLOUD_PROTOCOL, version: CLOUD_VERSION, fileId: file.id, id: p.id, hash: p.hash, deviceId: p.deviceId, deviceName: p.deviceName, createdAt: Number(p.createdAt), parents: Array.from({ length: Number(p.parentCount) }, (_, i) => p['p' + i]) }
        validateHeader(head)
        result.push(head)
      }
      if (result.length > 2000) throw new Error('history_limit')
      page = data.nextPageToken ?? ''
      if (page && pages.has(page)) throw new Error('incomplete_history')
      pages.add(page)
    } while (page)
    return result
  }

  async read(head: CloudHead) {
    return parseRevision((await this.request(API + 'files/' + encodeURIComponent(head.fileId) + '?alt=media')).text, head)
  }

  async write(revision: CloudRevision) {
    validateHeader(revision)
    const body = JSON.stringify(revision)
    if (Buffer.byteLength(body) > CLOUD_MAX_BYTES) throw new Error('too_large')
    const appProperties: Record<string, string> = { protocol: CLOUD_PROTOCOL, version: '1', id: revision.id, hash: revision.hash, deviceId: revision.deviceId, deviceName: revision.deviceName, createdAt: String(revision.createdAt), parentCount: String(revision.parents.length) }
    revision.parents.forEach((id, i) => { appProperties['p' + i] = id })
    const start = await this.request('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': 'application/json', 'X-Upload-Content-Length': String(Buffer.byteLength(body)) }, body: JSON.stringify({ name: `lx-flow-sync-v1-${revision.id}.json`, mimeType: 'application/json', parents: ['appDataFolder'], appProperties }) })
    const location = new URL(start.headers.get('location') ?? 'https://invalid.local')
    if (location.origin != 'https://www.googleapis.com' || !location.pathname.startsWith('/upload/drive/v3/files')) throw new Error('google_error')
    await this.request(location.href, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body })
  }
}
