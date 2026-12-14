import { net } from 'electron'
import { WEBDAV_MAX_BYTES } from '@common/types/webdavSync'
import type { SyncedListeningArchiveFile, WebDAVRemoteFile } from '@common/types/webdavSync'
import {
  buildWebDAVTargetUrl,
  getWebDAVListeningPath,
  getWebDAVPlaylistsPath,
  normalizeWebDAVPath,
  normalizeWebDAVUrl,
  parseWebDAVListeningFile,
  parseWebDAVPlaylistsFile,
} from '@common/utils/webdavSync'

export interface WebDAVCredentials {
  url: string
  username: string
  password: string
}

const REQUEST_TIMEOUT_MS = 30000
const PROPFIND_MAX_BYTES = 1024 * 1024

const authHeader = (username: string, password: string) =>
  'Basic ' + Buffer.from(`${username}:${password}`, 'utf8').toString('base64')

export const mapWebDAVStatusError = (status: number): Error => {
  if (status == 401) return new Error('auth_failed')
  if (status == 403) return new Error('forbidden')
  if (status == 404 || status == 409) return new Error('not_found')
  if (status == 423) return new Error('locked')
  if (status == 429 || status == 503) return new Error('rate_limit')
  if (status == 507) return new Error('quota_exceeded')
  return new Error('server_error')
}

// Keep credentials out of redirects, logs and error messages.
export const webdavRequest = async(
  url: string,
  init: RequestInit = {},
  limit = WEBDAV_MAX_BYTES,
) => {
  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, REQUEST_TIMEOUT_MS)
  try {
    const response = await net.fetch(url, { ...init, signal: controller.signal, redirect: 'error' })
    const contentLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > limit) throw new Error('too_large')
    const reader = response.body?.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    if (reader) {
      while (true) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.byteLength
        if (size > limit) {
          await reader.cancel()
          throw new Error('too_large')
        }
        chunks.push(part.value)
      }
    }
    return {
      status: response.status,
      headers: response.headers,
      text: Buffer.concat(chunks).toString('utf8'),
    }
  } catch (error: any) {
    if (error?.message == 'too_large') throw error
    throw new Error('network')
  } finally {
    clearTimeout(timer)
  }
}

export class WebDAVClient {
  constructor(private readonly getCredentials: () => WebDAVCredentials | null) {}

  private requireCredentials(): WebDAVCredentials {
    const creds = this.getCredentials()
    if (!creds?.url || !creds.username || !creds.password) throw new Error('not_configured')
    return {
      url: normalizeWebDAVUrl(creds.url),
      username: creds.username,
      password: creds.password,
    }
  }

  private headers(creds: WebDAVCredentials, extra: Record<string, string> = {}): Record<string, string> {
    return {
      Authorization: authHeader(creds.username, creds.password),
      ...extra,
    }
  }

  async testConnection(): Promise<void> {
    const creds = this.requireCredentials()
    let result = await webdavRequest(
      creds.url,
      { method: 'PROPFIND', headers: this.headers(creds, { Depth: '0' }) },
      PROPFIND_MAX_BYTES,
    )
    if (result.status == 400) {
      result = await webdavRequest(
        creds.url,
        { method: 'PROPFIND', headers: this.headers(creds, { Depth: '1' }) },
        PROPFIND_MAX_BYTES,
      )
    }
    if (result.status == 200 || result.status == 207) return
    throw mapWebDAVStatusError(result.status)
  }

  async ensureDirectory(syncPath: string): Promise<void> {
    const creds = this.requireCredentials()
    const normalized = normalizeWebDAVPath(syncPath)
    if (normalized == '/') return
    const segments = normalized.split('/').filter(Boolean)
    let current = ''
    for (const segment of segments) {
      current += `/${segment}`
      const targetUrl = buildWebDAVTargetUrl(creds.url, `${current}/`)
      const probe = await webdavRequest(
        targetUrl,
        { method: 'PROPFIND', headers: this.headers(creds, { Depth: '0' }) },
        PROPFIND_MAX_BYTES,
      )
      if (probe.status == 200 || probe.status == 207) continue
      if (probe.status != 404 && probe.status != 405 && probe.status != 400) {
        throw mapWebDAVStatusError(probe.status)
      }
      const created = await webdavRequest(
        targetUrl,
        { method: 'MKCOL', headers: this.headers(creds) },
        PROPFIND_MAX_BYTES,
      )
      // 405 indicates the collection already exists per RFC 4918.
      if (created.status == 200 || created.status == 201 || created.status == 204 || created.status == 405) continue
      throw mapWebDAVStatusError(created.status)
    }
  }

  async readPlaylists(syncPath: string): Promise<WebDAVRemoteFile | null> {
    const creds = this.requireCredentials()
    const targetUrl = buildWebDAVTargetUrl(creds.url, getWebDAVPlaylistsPath(syncPath))
    const result = await webdavRequest(
      targetUrl,
      { method: 'GET', headers: this.headers(creds) },
      WEBDAV_MAX_BYTES,
    )
    if (result.status == 404 || result.status == 409) return null
    if (result.status >= 200 && result.status < 300) return parseWebDAVPlaylistsFile(result.text)
    throw mapWebDAVStatusError(result.status)
  }

  async writePlaylists(syncPath: string, content: string): Promise<void> {
    const creds = this.requireCredentials()
    if (Buffer.byteLength(content, 'utf8') > WEBDAV_MAX_BYTES) throw new Error('too_large')
    await this.ensureDirectory(syncPath)
    const targetUrl = buildWebDAVTargetUrl(creds.url, getWebDAVPlaylistsPath(syncPath))
    const result = await webdavRequest(
      targetUrl,
      {
        method: 'PUT',
        headers: this.headers(creds, { 'Content-Type': 'application/json; charset=utf-8' }),
        body: content,
      },
      PROPFIND_MAX_BYTES,
    )
    if (result.status >= 200 && result.status < 300) return
    throw mapWebDAVStatusError(result.status)
  }

  async readListening(syncPath: string): Promise<SyncedListeningArchiveFile | null> {
    const creds = this.requireCredentials()
    const targetUrl = buildWebDAVTargetUrl(creds.url, getWebDAVListeningPath(syncPath))
    const result = await webdavRequest(
      targetUrl,
      { method: 'GET', headers: this.headers(creds) },
      WEBDAV_MAX_BYTES,
    )
    if (result.status == 404 || result.status == 409) return null
    if (result.status >= 200 && result.status < 300) return parseWebDAVListeningFile(result.text)
    throw mapWebDAVStatusError(result.status)
  }

  async writeListening(syncPath: string, content: string): Promise<void> {
    const creds = this.requireCredentials()
    if (Buffer.byteLength(content, 'utf8') > WEBDAV_MAX_BYTES) throw new Error('too_large')
    await this.ensureDirectory(syncPath)
    const targetUrl = buildWebDAVTargetUrl(creds.url, getWebDAVListeningPath(syncPath))
    const result = await webdavRequest(
      targetUrl,
      {
        method: 'PUT',
        headers: this.headers(creds, { 'Content-Type': 'application/json; charset=utf-8' }),
        body: content,
      },
      PROPFIND_MAX_BYTES,
    )
    if (result.status >= 200 && result.status < 300) return
    throw mapWebDAVStatusError(result.status)
  }
}
