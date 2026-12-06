#!/usr/bin/env node
// 网易云音乐最近播放探测脚本

import { createCipheriv, publicEncrypt, randomBytes, constants } from 'node:crypto'

const NETEASE_API_URL = 'https://music.163.com'
const DEFAULT_SONG_ID = '186016'
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'

const IV = Buffer.from('0102030405060708')
const PRESET_KEY = Buffer.from('0CoJUm6Qyw8W8jud')
const BASE62 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const PUBLIC_KEY = '-----BEGIN PUBLIC KEY-----\nMIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDgtQn2JZ34ZC28NWYpAUd98iZ37BUrX/aKzmFbt7clFSs6sXqHauqKWqdtLkF2KexO40H1YTX8z2lSgBBOAxLsvaklV8k4cBFK9snQXE9/DDaFt6Rr7iVZMldczhC0JNgTz+SHXT6CBHuX3e9SdB1Ua44oncaTWz7OBGLbCiK45wIDAQAB\n-----END PUBLIC KEY-----'

const args = process.argv.slice(2)
const hasFlag = flag => args.includes(flag)
const getArg = (name, fallback = '') => {
  const index = args.indexOf(name)
  return index === -1 ? fallback : args[index + 1] ?? fallback
}

const aesEncrypt = (buffer, key) => {
  const cipher = createCipheriv('aes-128-cbc', key, IV)
  return Buffer.concat([cipher.update(buffer), cipher.final()])
}

const weapi = object => {
  const text = JSON.stringify(object)
  const secretKey = randomBytes(16).map(n => BASE62.charAt(n % 62).charCodeAt(0))
  const first = aesEncrypt(Buffer.from(text), PRESET_KEY).toString('base64')
  const params = aesEncrypt(Buffer.from(first), secretKey).toString('base64')
  const padded = Buffer.concat([Buffer.alloc(128 - secretKey.length), Buffer.from(secretKey).reverse()])
  const encSecKey = publicEncrypt({ key: PUBLIC_KEY, padding: constants.RSA_NO_PADDING }, padded).toString('hex')
  return { params, encSecKey }
}

const parseCookies = cookie => {
  const result = new Map()
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=')
    if (index > 0) result.set(part.slice(0, index).trim(), part.slice(index + 1).trim())
  }
  return result
}

const buildCookie = cookie => {
  const cookies = parseCookies(cookie)
  if (!cookies.has('os')) cookies.set('os', 'pc')
  if (!cookies.has('appver')) cookies.set('appver', '2.9.7')
  return Array.from(cookies.entries()).map(([name, value]) => `${name}=${value}`).join('; ')
}

const requestNetease = async (path, params, rawCookie) => {
  const cookie = buildCookie(rawCookie)
  const cookies = parseCookies(cookie)
  const form = weapi({ ...params, csrf_token: cookies.get('__csrf') ?? '' })
  const response = await fetch(`${NETEASE_API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': USER_AGENT,
      Referer: 'https://music.163.com/',
      Origin: 'https://music.163.com',
      Cookie: cookie,
    },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const body = await response.json()
  if (Number(body.code) !== 200) throw new Error(`${path}: code ${body.code}`)
  return body
}

const resolveSong = async (songId, cookie) => {
  const body = await requestNetease('/weapi/v3/song/detail', {
    c: JSON.stringify([{ id: Number(songId) }]),
    ids: JSON.stringify([Number(songId)]),
  }, cookie)
  const song = body.songs?.[0]
  if (!song?.id) throw new Error(`resolve song: not found for ${songId}`)
  return {
    id: String(song.id),
    name: String(song.name ?? ''),
    albumId: String(song.al?.id ?? ''),
    duration: Math.max(1, Math.round(Number(song.dt ?? 240000) / 1000)),
  }
}

const readRecent = async cookie => {
  const body = await requestNetease('/weapi/play-record/song/list', { limit: 100 }, cookie)
  const list = Array.isArray(body.data?.list) ? body.data.list : []
  return list
}

const summarizeMatch = (recent, songId) => {
  const index = recent.findIndex(item => String(item?.data?.id ?? item?.resourceId ?? '') === songId)
  if (index === -1) return { found: false, index: -1, playTime: 0 }
  return {
    found: true,
    index,
    playTime: Number(recent[index]?.playTime ?? 0),
  }
}

const writeRecent = async (cookie, song) => {
  const sourceType = song.albumId ? 'album' : 'list'
  const logs = [
    {
      action: 'startplay',
      json: {
        id: Number(song.id),
        type: 'song',
        source: sourceType,
        sourceId: song.albumId,
        mainsite: '1',
        content: '',
      },
    },
    {
      action: 'play',
      json: {
        download: 0,
        end: 'playend',
        id: Number(song.id),
        source: sourceType,
        sourceId: song.albumId,
        time: song.duration,
        type: 'song',
        wifi: 0,
        mainsite: '1',
      },
    },
  ]
  return requestNetease('/weapi/feedback/weblog', { logs: JSON.stringify(logs) }, cookie)
}

const main = async () => {
  const write = hasFlag('--write')
  const confirmed = hasFlag('--confirm-write')
  const cookie = process.env.NETEASE_MUSIC_COOKIE?.trim() ?? ''
  const songId = getArg('--song-id', DEFAULT_SONG_ID)

  if (!cookie) {
    throw new Error('NETEASE_MUSIC_COOKIE is not set. Keep the cookie in the current process environment, not in a project file.')
  }
  if (write && !confirmed) {
    throw new Error('Writing is disabled unless --confirm-write is supplied explicitly.')
  }

  const song = await resolveSong(songId, cookie)
  const before = await readRecent(cookie)
  const baseline = summarizeMatch(before, song.id)

  console.log(JSON.stringify({
    mode: write ? 'write-and-verify' : 'read-only',
    song,
    baseline,
    recentSongCount: before.length,
  }, null, 2))

  if (!write) return

  const startedAt = Date.now()
  await writeRecent(cookie, song)
  await new Promise(resolve => setTimeout(resolve, 1_500))

  const after = await readRecent(cookie)
  const verified = summarizeMatch(after, song.id)
  const success = verified.found && verified.playTime >= Math.max(baseline.playTime, startedAt - 60_000)

  console.log(JSON.stringify({
    verified,
    success,
  }, null, 2))

  if (!success) process.exitCode = 2
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
