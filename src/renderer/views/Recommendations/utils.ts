import type { TrackRecommendation } from '@renderer/utils/recommendation/ranking'

const pad2 = (value: number) => String(value).padStart(2, '0')

export const formatRecommendationTime = (timestamp: number, now = Date.now()) => {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
  const target = new Date(timestamp)
  const current = new Date(now)
  const hhmm = `${pad2(target.getHours())}:${pad2(target.getMinutes())}`
  if (
    target.getFullYear() == current.getFullYear() &&
    target.getMonth() == current.getMonth() &&
    target.getDate() == current.getDate()
  ) {
    return hhmm
  }
  if (target.getFullYear() == current.getFullYear()) {
    return `${pad2(target.getMonth() + 1)}-${pad2(target.getDate())} ${hhmm}`
  }
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}`
}

export const dismissAndBackfillIds = <T extends TrackRecommendation>(
  currentIds: string[],
  pool: T[],
  removedIds: string[],
  selectEligible: (candidates: T[]) => T[],
  limit: number,
) => {
  const removed = new Set(removedIds)
  const remaining = currentIds.filter(id => !removed.has(id))
  const seen = new Set(remaining)
  const maxSlots = Math.min(limit, currentIds.length)
  if (remaining.length >= maxSlots) return remaining

  const orderedPool = [
    ...remaining.flatMap(id => {
      const match = pool.find(row => row.music.id == id)
      return match ? [match] : []
    }),
    ...pool.filter(row => !seen.has(row.music.id) && !removed.has(row.music.id)),
  ]
  const eligible = selectEligible(orderedPool)
  const next = [...remaining]
  for (const row of eligible) {
    if (next.length >= maxSlots) break
    if (seen.has(row.music.id) || removed.has(row.music.id)) continue
    seen.add(row.music.id)
    next.push(row.music.id)
  }
  return next
}

export const restoreDismissedFeedIds = (
  currentIds: string[],
  previousIds: string[],
  restoredIds: string[],
  validPoolIds: Set<string>,
) => {
  const restored = new Set(restoredIds)
  const currentSet = new Set(currentIds)
  const next: string[] = []
  const used = new Set<string>()
  for (const id of previousIds) {
    if (!validPoolIds.has(id) || used.has(id)) continue
    if (currentSet.has(id) || restored.has(id)) {
      used.add(id)
      next.push(id)
    }
  }
  for (const id of currentIds) {
    if (!validPoolIds.has(id) || used.has(id)) continue
    used.add(id)
    next.push(id)
  }
  return next
}

export interface DismissPlaybackContext {
  removedIds: string[]
  tempListId: string
  tempListPrefix: string
  playingMusicId: string | null | undefined
  tempPlayList: Array<{ musicInfo: { id: string } }>
  removeTempPlayList: (index: number) => void
  removeTempQueueMusics: (ids: string[]) => Promise<void> | void
  playNext: (isAutoToggle?: boolean) => Promise<void> | void
}

export const syncPlaybackAfterDismiss = async({
  removedIds,
  tempListId,
  tempListPrefix,
  playingMusicId,
  tempPlayList,
  removeTempPlayList,
  removeTempQueueMusics,
  playNext,
}: DismissPlaybackContext) => {
  if (!removedIds.length) return
  const removed = new Set(removedIds)
  for (let index = tempPlayList.length - 1; index >= 0; index--) {
    if (removed.has(tempPlayList[index].musicInfo.id)) removeTempPlayList(index)
  }
  if (tempListId.startsWith(tempListPrefix)) {
    try {
      await removeTempQueueMusics(removedIds)
    } catch { /* Keep dismissal resilient even if temp queue sync fails. */ }
  }
  if (playingMusicId && removed.has(playingMusicId)) {
    try {
      await playNext(true)
    } catch { /* Ignore player errors during auto-skip. */ }
  }
}
