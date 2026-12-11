const KUWO_POISONED_QQ_HOST_RE = /(^|\.)qqmusic\.qq\.com$/i

/**
 * Detect when a custom music source misroutes a Kuwo (`kw`) numeric songId
 * to QQ Music (`*.qqmusic.qq.com`), returning an unrelated track.
 */
export const isSuspiciousCrossPlatformAudioUrl = (
  requestedSource: string,
  url: string | null | undefined,
): boolean => {
  if (requestedSource !== 'kw' || !url || typeof url !== 'string') return false
  try {
    const host = new URL(url).hostname.toLowerCase()
    return KUWO_POISONED_QQ_HOST_RE.test(host)
  } catch {
    return false
  }
}

/**
 * When a Kuwo (`kw`) request returns a poisoned QQ Music URL at lower qualities
 * (e.g. flac/320k/128k), retry `flac24bit` first when available since higher-tier
 * Kuwo routes often return the real Kuwo stream.
 */
export const pickKuwoRetryQuality = (
  currentQuality: LX.Quality,
  availableQualities?: Partial<Record<LX.Quality, unknown>>,
  supportedApiQualities?: readonly string[],
): LX.Quality | null => {
  if (currentQuality === 'flac24bit') return null
  if (!availableQualities?.flac24bit) return null
  if (supportedApiQualities && !supportedApiQualities.includes('flac24bit')) return null
  return 'flac24bit'
}
