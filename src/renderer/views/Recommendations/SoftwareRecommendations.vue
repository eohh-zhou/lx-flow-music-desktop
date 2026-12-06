<template>
  <section :class="$style.container">
    <section :class="$style.panel">
      <div :class="$style.options">
        <div :class="$style.field">
          <label>{{ $t('software__sources') }}</label>
          <base-selection v-model="prefs.source" :class="$style.selection" :list="sources" :disabled="loading" item-key="id" item-name="name" :aria-disabled="loading" :aria-label="$t('software__sources')" />
        </div>
        <div :class="$style.field">
          <label>{{ $t('recommend__variety') }}</label>
          <base-selection v-model="prefs.variety" :class="$style.selection" :list="varieties" :disabled="loading" item-key="id" item-name="name" :aria-disabled="loading" :aria-label="$t('recommend__variety')" />
        </div>
        <div :class="$style.actions">
          <span v-if="loading && stage" :class="$style.stage" role="status">{{ translate(stage) }}</span>
          <button type="button" :class="$style.update" :disabled="loading" @click="run"><svg :class="{ [$style.spinning]: loading }" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5m-3.6-4a7 7 0 0 1 11.8-2L20 9M4 15l2.8 3A7 7 0 0 0 18.6 16" /></svg>{{ $t(loading ? 'software__updating' : 'software__update') }}</button>
          <button v-if="loading" type="button" :class="$style.cancel" @click="cancel">{{ $t('ai_recommend__cancel') }}</button>
        </div>
      </div>
      <div :class="$style.secondary">
        <details ref="listsDropdown" :class="$style.lists">
          <summary><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16M4 10h16M4 15h9M4 20h9m5-5v6m-3-3h6" /></svg>{{ $t('software__reference_lists') }}<span>{{ prefs.lists == null ? $t('software__all_lists') : $t('software__selected_lists', { count: selectedCount }) }}</span><svg :class="$style.chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4" /></svg></summary>
          <div :class="$style.listOptions">
            <button type="button" :disabled="loading" @click="selectAllLists">{{ $t('software__all_lists') }}</button>
            <label v-for="list in userLists" :key="list.id"><input type="checkbox" :checked="prefs.lists?.includes(list.id) ?? true" :disabled="loading" @change="toggleList(list.id)">{{ list.name }}</label>
            <span v-if="!userLists.length">{{ $t('software__no_lists') }}</span>
          </div>
        </details>
        <base-checkbox id="software-avoid-recent" v-model="prefs.avoidRecent" :disabled="loading" :label="$t('software__avoid_recent')" />
      </div>
    </section>

    <div :class="$style.resultHeader">
      <div :class="$style.resultTitle">
        <strong>{{ $t('recommend__your_results') }}</strong>
        <span v-if="rows.length" :class="$style.count">{{ $t('software__track_count', { count: rows.length }) }}</span>
        <span v-if="updatedLabel" :class="$style.updated">{{ updatedLabel }}</span>
      </div>
      <div v-if="rows.length" :class="$style.headerActions">
        <button type="button" :class="$style.resultAction" @click="play(0)"><svg-icon name="play-outline" />{{ $t('recommend__play_all') }}</button>
        <button type="button" :class="$style.resultAction" @click="queueAll"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h12M4 11h12M4 16h8m5-1v6m-3-3h6" /></svg>{{ $t('recommend__play_later_all') }}</button>
        <button type="button" :class="$style.resultAction" @click="collectAll"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5 4.8 13.7a4.9 4.9 0 0 1 6.9-7l.3.3.3-.3a4.9 4.9 0 0 1 6.9 7L12 20.5Z" /></svg>{{ $t('recommend__collect_all') }}</button>
      </div>
    </div>

    <div v-if="undoBannerText" :class="$style.undoBar" role="status">
      <span>{{ undoBannerText }}</span>
      <button type="button" :class="$style.undoBtn" @click="undoDismiss">{{ $t('recommend__undo') }}</button>
      <button type="button" :class="$style.undoClose" :aria-label="$t('close')" @click="clearUndo">×</button>
    </div>
    <p v-else-if="feedbackText" :class="$style.feedback" role="status">{{ feedbackText }}</p>
    <p v-if="message" :class="$style.notice" role="status">{{ translate(message) }}</p>

    <main ref="resultsContainer" :class="[$style.results, 'scroll']" :aria-busy="loading">
      <RecommendationList
        v-if="rows.length"
        ref="listRef"
        :rows="rows"
        :show-source="prefs.source == 'all'"
        @play="play"
        @play-selected="playSelected"
        @dismiss="dismiss"
        @dismiss-multiple="dismissMultiple"
        @feedback="showFeedback"
      />
      <div v-else :class="$style.empty"><svg-icon name="recommendation-sparkles" /><p>{{ $t(loading ? 'recommend__waiting' : 'software__empty') }}</p></div>
    </main>

    <footer v-if="blocked.length" :class="$style.footer">
      <button type="button" @click="resetFeedback">{{ $t('recommend__reset_feedback', { count: blocked.length }) }}</button>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { sourceNames } from '@renderer/store'
import { computed, markRaw, onBeforeUnmount, onMounted, ref, watch } from '@common/utils/vueTools'
import RecommendationList from './RecommendationList.vue'
import { useI18n } from '@renderer/plugins/i18n'
import { tempListMeta, userLists } from '@renderer/store/list/state'
import { removeListMusics, setTempList } from '@renderer/store/list/action'
import { LIST_IDS } from '@common/constants'
import { playMusicInfo, tempPlayList } from '@renderer/store/player/state'
import { addTempPlayList, removeTempPlayList } from '@renderer/store/player/action'
import { playList, playNext } from '@renderer/core/player/action'
import { hasDislike } from '@renderer/core/dislikeList'
import { blockRecommendation, getBlockedKeys, recommendationBlocked as blocked, saveRecommendations, unblockRecommendation } from '@renderer/utils/recommendation/session'
import { softwarePreferences as prefs, softwareFeeds, saveSoftwareRecommendations } from '@renderer/utils/recommendation/softwareSession'
import { getOwnedLibraryKeys, getSoftwareProfile } from '@renderer/utils/recommendation/softwareData'
import { isOwnedTrack } from '@renderer/utils/recommendation/softwareProfile'
import { generateSoftwareTracks, type SoftwareSource } from '@renderer/utils/recommendation/softwareEngine'
import { selectSoftwareBatch } from '@renderer/utils/recommendation/softwareMmr'
import { trackSignature } from '@renderer/utils/recommendation/ranking'
import useVisibleArtists from '@renderer/utils/recommendation/useVisibleArtists'
import { dismissAndBackfillIds, formatRecommendationTime, restoreDismissedFeedIds, syncPlaybackAfterDismiss } from './utils'
import type { TrackRecommendation } from '@renderer/utils/recommendation/ranking'
import type { PreferenceBasis } from '@renderer/utils/recommendation/softwareProfile'

const t = useI18n()
const translate = (key: string, params?: Record<string, string | number>) => t(key as Parameters<typeof t>[0], params as any)
const sources = computed(() => [{ id: 'all', name: t('software__all_sources') }, { id: 'tx', name: sourceNames.value.tx }, { id: 'wy', name: sourceNames.value.wy }, { id: 'bili', name: 'bilibili' }])
const varieties = computed(() => (['familiar', 'balanced', 'explore'] as const).map(id => ({ id, name: t(`recommend__variety_${id}`) })))
const selectedCount = computed(() => userLists.filter(list => prefs.lists?.includes(list.id)).length)
const feed = computed(() => softwareFeeds[prefs.source])
const loading = ref(false)
const stage = ref('')
const preview = ref<TrackRecommendation[]>([])
const message = ref('')
const feedbackText = ref('')
const resultsContainer = ref<HTMLElement | null>(null)
const listsDropdown = ref<HTMLDetailsElement | null>(null)
const listRef = ref<{ openCollectMultiple: (musics: LX.Music.MusicInfoOnline[]) => void } | null>(null)
const owned = ref<Set<string>>(new Set())
const libraryReady = ref(false)

interface UndoSnapshot {
  source: SoftwareSource
  rows: TrackRecommendation[]
  previousIds: string[]
}
const undoSnapshot = ref<UndoSnapshot | null>(null)
let undoTimer: ReturnType<typeof setTimeout> | null = null
let feedbackTimer: ReturnType<typeof setTimeout> | null = null

const updatedLabel = computed(() => {
  const formatted = formatRecommendationTime(feed.value.updatedAt)
  return formatted ? t('recommend__updated', { time: formatted }) : ''
})

const undoBannerText = computed(() => {
  const snap = undoSnapshot.value
  if (!snap || snap.source != prefs.source || !snap.rows.length) return ''
  return snap.rows.length == 1
    ? translate('recommend__dismissed_one', { name: snap.rows[0].music.name })
    : translate('recommend__dismissed_many', { count: snap.rows.length })
})

const clearUndo = () => {
  if (undoTimer) { clearTimeout(undoTimer); undoTimer = null }
  undoSnapshot.value = null
}

const showFeedback = (key: string, params?: Record<string, string | number>) => {
  if (feedbackTimer) clearTimeout(feedbackTimer)
  feedbackText.value = translate(key, params)
  feedbackTimer = setTimeout(() => {
    feedbackText.value = ''
    feedbackTimer = null
  }, 3200)
}

const allowed = (row: TrackRecommendation) => libraryReady.value && !isOwnedTrack(row.music, owned.value) && !getBlockedKeys().has(row.music.id) && !getBlockedKeys().has(trackSignature(row.music)) && !hasDislike(row.music)
const rows = computed(() => selectSoftwareBatch(loading.value && preview.value.length ? preview.value : feed.value.ids.flatMap(id => { const row = feed.value.pool.find(row => row.music.id == id); return row ? [row] : [] }), { variety: prefs.variety, allowed, limit: 60 }))

let controller: AbortController | null = null
let version = 0
let libraryController: AbortController | null = null

// Only hide cached songs before the initial library check completes; subsequent refreshes
// swap `owned` atomically so collecting a song never flashes an empty screen or resets scroll.
const refreshOwned = async() => {
  libraryController?.abort()
  const signal = (libraryController = new AbortController()).signal
  try {
    const keys = await getOwnedLibraryKeys(signal)
    if (!signal.aborted) { owned.value = keys; libraryReady.value = true }
  } catch { /* Hide cached results until the initial local library check succeeds. */ }
}

const listsChanged = (ids: string[]) => { if (ids.some(id => userLists.some(list => list.id == id))) void refreshOwned() }
watch(() => userLists.map(list => list.id).join(','), () => { void refreshOwned() }, { immediate: true })
window.app_event.on('myListUpdate', listsChanged)

const persist = () => { if (!saveSoftwareRecommendations()) message.value = 'recommend__storage_failed' }
const cancel = () => { version++; controller?.abort(); controller = null; loading.value = false; stage.value = ''; preview.value = [] }
watch(() => prefs.source, () => { cancel(); clearUndo(); message.value = '' })
watch(prefs, persist, { deep: true })

const handleOutsideClick = (event: MouseEvent) => {
  if (!listsDropdown.value?.open) return
  if (typeof Node != 'undefined' && event.target instanceof Node && !listsDropdown.value.contains(event.target)) {
    listsDropdown.value.open = false
  }
}
onMounted(() => { if (typeof document != 'undefined') document.addEventListener('click', handleOutsideClick) })

const selectAllLists = () => {
  prefs.lists = null
  if (listsDropdown.value) listsDropdown.value.open = false
}

const toggleList = (id: string) => {
  const selected = new Set(prefs.lists ?? userLists.map(list => list.id))
  if (selected.has(id)) selected.delete(id); else selected.add(id)
  prefs.lists = [...selected]
}

const markSeen = (selected: TrackRecommendation[]) => { feed.value.seen = [...new Set([...feed.value.seen, ...selected.flatMap(row => [row.music.id, trackSignature(row.music)])])].slice(-160) }
const withPreviewMetadata = <T extends TrackRecommendation>(pool: T[]): T[] => {
  const resolved = new Map(preview.value.filter(row => row.music.source == 'bili' && row.music.singer).map(row => [row.music.id, row.music]))
  return pool.map(row => !row.music.singer && resolved.has(row.music.id) ? { ...row, music: resolved.get(row.music.id)! } : row)
}

const run = async() => {
  if (loading.value) return
  cancel()
  clearUndo()
  const current = version
  const source = prefs.source
  const generation = feed.value.generation ?? 0
  const seen = new Set([...feed.value.seen, ...rows.value.flatMap(row => [row.music.id, trackSignature(row.music)])])
  const showPreview = !rows.value.length
  const signal = (controller = new AbortController()).signal
  loading.value = true
  stage.value = 'software__preparing'
  message.value = ''
  try {
    const profile = await getSoftwareProfile(prefs.lists, signal)
    if (signal.aborted || current != version) return
    owned.value = profile.owned
    libraryReady.value = true
    if (!profile.seeds.length) throw new Error('software__need_seeds')
    stage.value = 'software__searching'
    const reason = (basis: PreferenceBasis, name: string) => t(`software__reason_${basis}`, { name })
    const result = await generateSoftwareTracks(profile, {
      source,
      blocked: getBlockedKeys(),
      avoidRecent: prefs.avoidRecent,
      variety: prefs.variety,
      rotation: generation,
      seen,
      reason,
      signal,
      allowed: music => !hasDislike(music),
      onResults: pool => {
        if (signal.aborted || current != version || !showPreview) return
        preview.value = markRaw(withPreviewMetadata(pool))
      },
    })
    if (signal.aborted || current != version) return
    if (!result.pool.length) throw new Error(result.partial ? 'software__error' : 'software__no_results')
    const target = softwareFeeds[source]
    const pool = withPreviewMetadata(result.pool)
    const selected = selectSoftwareBatch(pool, { variety: prefs.variety, allowed, limit: 60 })
    if (!selected.length) throw new Error('software__no_results')
    Object.assign(target, { pool: markRaw(pool), ids: selected.map(row => row.music.id), updatedAt: Date.now(), generation: (generation + 1) % 1000000 })
    markSeen(selected)
    message.value = result.partial ? 'software__partial' : ''
    persist()
  } catch (error) {
    if (current != version) return
    const key = error instanceof Error ? error.message : ''
    message.value = /^software__/.test(key) ? key : 'software__error'
  } finally { if (current == version) { loading.value = false; stage.value = ''; controller = null; preview.value = [] } }
}

const dismissMultiple = (targetRows: TrackRecommendation[]) => {
  if (!targetRows.length) return
  const source = prefs.source
  const previousIds = [...feed.value.ids]
  const removedIds = targetRows.map(row => row.music.id)
  for (const row of targetRows) blockRecommendation(row)
  feed.value.ids = dismissAndBackfillIds(
    feed.value.ids,
    feed.value.pool,
    removedIds,
    candidates => selectSoftwareBatch(candidates, { variety: prefs.variety, allowed, limit: 60 }),
    60,
  )
  persist()
  clearUndo()
  undoSnapshot.value = { source, rows: [...targetRows], previousIds }
  undoTimer = setTimeout(clearUndo, 6000)
  void syncPlaybackAfterDismiss({
    removedIds,
    tempListId: tempListMeta.id,
    tempListPrefix: 'software-recommendations:',
    playingMusicId: playMusicInfo.musicInfo?.id,
    tempPlayList,
    removeTempPlayList,
    removeTempQueueMusics: async ids => removeListMusics({ listId: LIST_IDS.TEMP, ids }),
    playNext,
  })
}

const dismiss = (row: TrackRecommendation) => { dismissMultiple([row]) }

const undoDismiss = () => {
  const snap = undoSnapshot.value
  if (!snap) return
  clearUndo()
  for (const row of snap.rows) unblockRecommendation(row)
  const target = softwareFeeds[snap.source]
  target.ids = restoreDismissedFeedIds(
    target.ids,
    snap.previousIds,
    snap.rows.map(row => row.music.id),
    new Set(target.pool.map(row => row.music.id)),
  )
  persist()
  showFeedback('recommend__undone')
}

const resetFeedback = () => {
  clearUndo()
  blocked.splice(0)
  saveRecommendations()
  persist()
  showFeedback('recommend__feedback_reset')
}

const play = async(index: number) => {
  const songs = rows.value.map(row => row.music)
  if (!songs[index]) return
  try { await setTempList(`software-recommendations:${prefs.source}`, songs); playList(LIST_IDS.TEMP, index) } catch { message.value = 'recommend__play_failed' }
}

const playSelected = async(tracks: LX.Music.MusicInfoOnline[], index: number) => {
  if (!tracks[index]) return
  try { await setTempList(`software-recommendations:${prefs.source}`, tracks); playList(LIST_IDS.TEMP, index) } catch { message.value = 'recommend__play_failed' }
}

const queueAll = () => {
  const songs = rows.value.map(row => row.music)
  if (!songs.length) return
  addTempPlayList(songs.map(musicInfo => ({ listId: LIST_IDS.PLAY_LATER, musicInfo })))
  showFeedback(songs.length > 1 ? 'recommend__added_play_later_count' : 'recommend__added_play_later', { count: songs.length })
}

const collectAll = () => {
  const songs = rows.value.map(row => row.music)
  if (!songs.length) return
  listRef.value?.openCollectMultiple(songs)
}

useVisibleArtists(resultsContainer, rows, music => {
  if (loading.value && preview.value.length) {
    preview.value = markRaw(preview.value.map(row => row.music.id == music.id ? { ...row, music } : row))
    return
  }
  const target = softwareFeeds[prefs.source]
  target.pool = markRaw(target.pool.map(row => row.music.id == music.id ? { ...row, music } : row))
  persist()
})

onBeforeUnmount(() => {
  cancel()
  clearUndo()
  if (feedbackTimer) clearTimeout(feedbackTimer)
  libraryController?.abort()
  window.app_event.off('myListUpdate', listsChanged)
  if (typeof document != 'undefined') document.removeEventListener('click', handleOutsideClick)
  saveSoftwareRecommendations()
})
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';
.container { display: flex; flex-direction: column; flex: 1; min-height: 0; button:focus-visible, summary:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; } }
.panel { flex: none; position: relative; z-index: 2; padding: 0 1px 10px; }
.options { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 18px; font-size: 12px; }
.field { display: flex; align-items: center; gap: 9px; label { flex: none; color: var(--color-700); font-size: 11px; } }
.selection { width: 125px; :global(.label-content) { padding: 0 5px; border-radius: 4px; background: transparent; color: var(--color-font); &:hover { background: var(--color-primary-alpha-900); color: var(--color-primary); } } :global(.label-content) :global(.icon) { color: var(--color-font-label); font-size: 10px; } &[aria-disabled="true"] { pointer-events: none; opacity: .6; } }
.actions { display: flex; align-items: center; gap: 10px; margin-left: auto; }
.stage { font-size: 11px; color: var(--color-font-label); }
.update { display: inline-flex; align-items: center; justify-content: center; gap: 7px; min-height: 30px; box-sizing: border-box; padding: 6px 12px; border: 1px solid var(--color-primary-alpha-700); border-radius: 8px; background: var(--color-button-background); color: var(--color-button-font); font-size: 12px; font-weight: 600; cursor: pointer; transition: background-color @transition-fast; svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; } &:hover:not(:disabled) { background: var(--color-button-background-hover); } &:disabled { opacity: .65; cursor: default; } }
.cancel { border: none; padding: 5px 0; color: var(--color-font-label); background: none; font-size: 11px; cursor: pointer; &:hover { color: var(--color-primary); } }
.secondary { position: relative; display: flex; align-items: center; flex-wrap: wrap; gap: 8px 20px; margin-top: 7px; font-size: 11px; color: var(--color-font-label); > :last-child { margin-left: auto; } }
.lists { font-size: 11px; summary { display: flex; align-items: center; gap: 6px; cursor: pointer; list-style: none; color: var(--color-font); &::-webkit-details-marker { display: none; } > svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; } > span { color: var(--color-font-label); } } &[open] .chevron { transform: rotate(180deg); } }
.chevron { transition: transform @transition-fast; }
.listOptions { position: absolute; left: 0; top: calc(100% + 12px); z-index: 10; display: flex; gap: 10px 14px; flex-wrap: wrap; box-sizing: border-box; width: 420px; max-width: 100%; max-height: 200px; overflow: auto; padding: 14px; align-items: center; border: 1px solid var(--color-150); border-radius: 10px; background: var(--color-050); box-shadow: 0 8px 24px rgba(0, 0, 0, .1); label { display: inline-flex; align-items: center; gap: 5px; } input { accent-color: var(--color-primary); } button { border: none; padding: 2px 0; color: var(--color-primary); background: none; cursor: pointer; font-size: 11px; } }
.resultHeader { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; padding: 11px 1px; border-bottom: 1px solid var(--color-primary-alpha-900); }
.resultTitle { display: flex; align-items: center; flex: 1; min-width: 0; gap: 8px; strong { font-size: 14px; font-weight: 600; } }
.count, .updated { color: var(--color-font-label); font-size: 11px; white-space: nowrap; }
.updated { opacity: .85; }
.headerActions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.resultAction { display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 4px; border: none; padding: 4px 6px; border-radius: 5px; color: var(--color-750); background: none; font-size: 11.5px; cursor: pointer; transition: color @transition-fast, background-color @transition-fast; svg { width: 14px; height: 14px; fill: currentColor; } path { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; } &:hover:not(:disabled) { color: var(--color-primary); background: var(--color-primary-alpha-900); } &:disabled { opacity: .4; cursor: default; } }
.undoBar { flex: none; display: flex; align-items: center; gap: 10px; margin: 8px 0 2px; padding: 7px 12px; border-radius: 7px; background: var(--color-primary-alpha-900); font-size: 12px; color: var(--color-font); > span { flex: 1; min-width: 0; .mixin-ellipsis-1(); } }
.undoBtn { flex: none; border: none; border-radius: 5px; padding: 3px 9px; background: var(--color-primary); color: #fff; font-size: 11px; font-weight: 600; cursor: pointer; &:hover { opacity: .9; } }
.undoClose { flex: none; border: none; padding: 0 4px; background: none; color: var(--color-font-label); font-size: 15px; line-height: 1; cursor: pointer; &:hover { color: var(--color-font); } }
.feedback { flex: none; font-size: 11.5px; line-height: 1.5; padding: 6px 2px 2px; color: var(--color-primary); }
.notice { flex: none; font-size: 12px; line-height: 1.5; padding: 6px 2px 4px; color: var(--color-primary-font); }
.results { flex: 1; min-height: 0; overflow: auto; padding-bottom: 8px; }
.empty { min-height: 170px; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; color: var(--color-font-label); font-size: 13px; svg { width: 35px; height: 35px; fill: currentColor; opacity: .65; } }
.footer { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; padding: 7px 2px; color: var(--color-font-label); font-size: 11px; button { border: none; background: none; color: var(--color-font-label); cursor: pointer; text-decoration: underline; &:hover { color: var(--color-primary); } } }
.spinning { animation: software-spin 1.2s linear infinite; }
@keyframes software-spin { to { transform: rotate(360deg); } }
@media (max-width: 1000px) { .options { gap: 10px 12px; } .selection { width: 112px; } .field { gap: 6px; } .headerActions { gap: 6px; } }
@media (prefers-reduced-motion: reduce) { .spinning { animation: none; } }
</style>
