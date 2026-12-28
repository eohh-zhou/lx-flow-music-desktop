<template>
  <div :class="$style.container">
    <nav :class="$style.modes" :aria-label="$t('recommend__title')">
      <button type="button" :class="{[$style.selectedMode]: viewMode == 'software'}" :aria-pressed="viewMode == 'software'" @click="switchMode('software')">{{ $t('software__title') }}</button>
      <button type="button" :class="{[$style.selectedMode]: viewMode == 'ai'}" :aria-pressed="viewMode == 'ai'" @click="switchMode('ai')">{{ $t('software__ai_tab') }}</button>
      <button type="button" :class="$style.annualPill" @click="showAnnualReport = true">✦ {{ currentYear }} 年度听歌报告</button>
    </nav>
    <SoftwareRecommendations v-if="viewMode == 'software'" />
    <template v-else>
      <div :class="$style.platformHeader">
        <nav :class="$style.platforms" :aria-label="$t('recommend__platform')">
          <button v-for="item in platforms" :key="item.id" type="button" :class="{[$style.selected]: prefs.source == item.id}" :aria-pressed="prefs.source == item.id" @click="switchSource(item.id)">
            <svg :viewBox="item.viewBox" width="18" height="18" aria-hidden="true"><use :xlink:href="item.icon" /></svg>{{ item.label }}
          </button>
        </nav>
        <div :class="$style.platformActions">
          <base-btn v-if="rows.length" outline min @click="panelCollapsed = !panelCollapsed">{{ $t(panelCollapsed ? 'recommend__expand_preferences' : 'recommend__collapse_preferences') }}</base-btn>
          <base-btn outline min :disabled="loading" @click="showSettings = true">{{ $t('ai_recommend__settings') }}</base-btn>
        </div>
      </div>

      <section v-if="panelCollapsed && rows.length" :class="$style.compactPanel" :aria-label="$t('recommend__preferences')">
        <span :class="$style.compactSummary" :title="compactSummary">{{ compactSummary }}</span>
        <span v-if="loading && stage" :class="$style.stage" role="status">{{ translate(stage) }}</span>
        <div :class="$style.compactActions">
          <base-btn min :disabled="loading" @click="run()">{{ $t('ai_recommend__generate') }}</base-btn>
          <base-btn v-if="loading" min outline @click="cancel">{{ $t('ai_recommend__cancel') }}</base-btn>
        </div>
      </section>

      <section v-else :class="$style.panel" :aria-label="$t('recommend__preferences')">
        <base-input v-model="prefs.hint" :class="$style.preference" :auto-paste="false" :trim="false" :disabled="loading" maxlength="500" :placeholder="$t('recommend__placeholder')" :aria-label="$t('ai_recommend__preference')" @submit="run()" />
        <div :class="$style.presets">
          <button v-for="preset in presets" :key="preset" type="button" :disabled="loading" @click="prefs.hint = preset">{{ preset }}</button>
        </div>
        <div :class="$style.options">
          <base-checkbox id="recommend-profile" v-model="prefs.useProfile" :disabled="loading" :label="$t('recommend__use_profile')" />
          <base-selection v-if="prefs.useProfile" v-model="prefs.listId" :class="$style.listSelect" :list="seedLists" :disabled="loading" item-key="id" item-name="name" :aria-label="$t('recommend__reference_list')" />
          <span>{{ $t('recommend__variety') }}</span>
          <base-selection v-model="prefs.variety" :class="$style.variety" :list="varieties" :disabled="loading" item-key="id" item-name="name" :aria-label="$t('recommend__variety')" />
          <base-checkbox id="recommend-avoid-recent" v-model="prefs.avoidRecent" :disabled="loading" :label="$t('recommend__avoid_recent')" />
        </div>
        <div :class="$style.actions">
          <base-btn min :disabled="loading" @click="run()">{{ $t('ai_recommend__generate') }}</base-btn>
          <base-btn v-if="loading" min outline @click="cancel">{{ $t('ai_recommend__cancel') }}</base-btn>
          <span v-if="loading" role="status">{{ translate(stage) }}</span>
        </div>
        <p :class="$style.privacy">{{ $t(prefs.useProfile ? 'recommend__privacy_profile' : 'recommend__privacy_hint') }}</p>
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
      <p v-if="message || feed.notice" :class="$style.notice" role="status">{{ translate(message || feed.notice) }}</p>

      <main ref="resultsContainer" :class="[$style.results, 'scroll']" :aria-busy="loading">
        <RecommendationList
          v-if="rows.length"
          ref="listRef"
          :rows="rows"
          @play="play"
          @play-selected="playSelected"
          @dismiss="dismiss"
          @dismiss-multiple="dismissMultiple"
          @feedback="showFeedback"
        />
        <div v-else :class="$style.empty"><svg-icon name="recommendation-sparkles" /><p>{{ $t(loading ? 'recommend__waiting' : 'recommend__empty') }}</p></div>
      </main>

      <footer v-if="blocked.length" :class="$style.footer">
        <button type="button" @click="resetFeedback">{{ $t('recommend__reset_feedback', { count: blocked.length }) }}</button>
      </footer>
      <AiRecommendationSettings v-model="showSettings" />
    </template>
    <AnnualReportModal :visible="showAnnualReport" :initial-year="currentYear" @close="showAnnualReport = false" />
  </div>
</template>

<script setup lang="ts">
import { sourceNames } from '@renderer/store'
import { computed, markRaw, onBeforeUnmount, ref, watch } from '@common/utils/vueTools'
import RecommendationList from './RecommendationList.vue'
import { useRoute, useRouter } from '@common/utils/vueRouter'
import { useI18n } from '@renderer/plugins/i18n'
import { LIST_IDS } from '@common/constants'
import { tempListMeta, userLists } from '@renderer/store/list/state'
import { removeListMusics, setTempList } from '@renderer/store/list/action'
import { playMusicInfo, tempPlayList } from '@renderer/store/player/state'
import { addTempPlayList, removeTempPlayList } from '@renderer/store/player/action'
import { playList, playNext } from '@renderer/core/player/action'
import { hasDislike } from '@renderer/core/dislikeList'
import { cancelAiRecommendation, createAiJobId, getAiRecommendConfig, getRecommendationError } from '@renderer/utils/aiRecommendation'
import { recommendationPreferences as prefs, recommendationFeeds, recommendationSources, recommendationBlocked as blocked, getBlockedKeys, blockRecommendation, unblockRecommendation, saveRecommendations } from '@renderer/utils/recommendation/session'
import { getRecommendationProfile } from '@renderer/utils/recommendation/profile'
import { generateTracks } from '@renderer/utils/recommendation/engine'
import { checkCancelled } from '@renderer/utils/recommendation/providers'
import { trackSignature } from '@renderer/utils/recommendation/ranking'
import { filterAiTracks, selectAiBatch } from '@renderer/utils/recommendation/aiRanking'
import { getOwnedLibraryKeys } from '@renderer/utils/recommendation/softwareData'
import { isOwnedTrack } from '@renderer/utils/recommendation/softwareProfile'
import useVisibleArtists from '@renderer/utils/recommendation/useVisibleArtists'
import { dismissAndBackfillIds, formatRecommendationTime, restoreDismissedFeedIds, syncPlaybackAfterDismiss } from './utils'
import type { TrackRecommendation } from '@renderer/utils/recommendation/ranking'
import type { RecommendationSource } from '@common/types/aiRecommendation'
import AiRecommendationSettings from '@renderer/views/songList/List/components/AiRecommendationSettings.vue'
import SoftwareRecommendations from './SoftwareRecommendations.vue'
import AnnualReportModal from '@renderer/views/Listening/AnnualReportModal.vue'

const router = useRouter()
const route = useRoute()
const viewMode = ref<'software' | 'ai'>(route.query.mode == 'ai' || route.query.source ? 'ai' : 'software')
const t = useI18n()
const translate = (key: string, params?: Record<string, string | number>) => t(key as Parameters<typeof t>[0], params as any)
const loading = ref(false)
const stage = ref('')
const message = ref('')
const feedbackText = ref('')
const showSettings = ref(false)
const showAnnualReport = ref(false)
const currentYear = String(new Date().getFullYear())
const panelCollapsed = ref(false)
const resultsContainer = ref<HTMLElement | null>(null)
const listRef = ref<{ openCollectMultiple: (musics: LX.Music.MusicInfoOnline[]) => void } | null>(null)

const platforms = computed(() => [
  { id: 'tx' as const, label: sourceNames.value.tx, icon: '#icon-qq-music', viewBox: '0 0 1024 1024' },
  { id: 'wy' as const, label: sourceNames.value.wy, icon: '#icon-netease-music', viewBox: '0 0 1024 1024' },
  { id: 'bili' as const, label: 'bilibili', icon: '#icon-bilibili-fill', viewBox: '0 0 1024 1024' },
])
const varieties = computed(() => (['familiar', 'balanced', 'explore'] as const).map(id => ({ id, name: t(`recommend__variety_${id}`) })))
const presets = computed(() => (['relax', 'focus', 'commute', 'discover'] as const).map(key => t(`recommend__preset_${key}`)))
const seedLists = computed(() => [{ id: '', name: t('software__all_lists') }, ...userLists.map(list => ({ id: list.id, name: list.name }))])
const feed = computed(() => recommendationFeeds[prefs.source])
const owned = ref<Set<string>>(new Set())
const libraryReady = ref(false)

interface UndoSnapshot {
  source: RecommendationSource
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

const compactSummary = computed(() => {
  const parts: string[] = []
  if (prefs.hint.trim()) parts.push(prefs.hint.trim())
  if (prefs.useProfile) {
    const selected = seedLists.value.find(item => item.id == prefs.listId)?.name
    parts.push(selected ? `${t('recommend__use_profile')}（${selected}）` : t('recommend__use_profile'))
  }
  parts.push(t(`recommend__variety_${prefs.variety}`))
  return parts.join(' · ')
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

const allowed = (music: LX.Music.MusicInfoOnline) => libraryReady.value && !isOwnedTrack(music, owned.value) && !hasDislike(music)
const rows = computed(() => {
  if (feed.value.mode != 'ai') return []
  const visible = feed.value.ids.flatMap(id => {
    const row = feed.value.pool.find(row => row.music.id == id)
    return row ? [row] : []
  })
  return filterAiTracks(visible, { source: prefs.source, owned: owned.value, blocked: getBlockedKeys(), allowed })
})

let controller: AbortController | null = null
let jobId = ''
let version = 0
let libraryController: AbortController | null = null

const refreshOwned = async() => {
  libraryController?.abort()
  const signal = (libraryController = new AbortController()).signal
  try {
    const keys = await getOwnedLibraryKeys(signal)
    if (!signal.aborted) { owned.value = keys; libraryReady.value = true }
  } catch { /* Cached songs stay hidden until the initial local library check completes. */ }
}

const listsChanged = (ids: string[]) => { if (viewMode.value == 'ai' && ids.some(id => userLists.some(list => list.id == id))) void refreshOwned() }
window.app_event.on('myListUpdate', listsChanged)
watch(() => [viewMode.value, userLists.map(list => list.id).join(',')], () => {
  if (viewMode.value == 'ai') void refreshOwned()
  else libraryController?.abort()
}, { immediate: true })

const stop = () => {
  version++
  controller?.abort()
  controller = null
  if (jobId) void cancelAiRecommendation(jobId).catch(() => {})
  jobId = ''
  loading.value = false
}
const persist = () => { if (!saveRecommendations()) message.value = 'recommend__storage_failed' }

useVisibleArtists(resultsContainer, rows, music => {
  const target = recommendationFeeds[prefs.source]
  target.pool = markRaw(target.pool.map(row => row.music.id == music.id ? { ...row, music } : row))
  persist()
})

const switchSource = (source: RecommendationSource) => {
  void router.replace({ path: '/recommendations', query: { mode: 'ai', source } })
}
const switchMode = (mode: 'software' | 'ai') => {
  stop()
  clearUndo()
  viewMode.value = mode
  void router.replace({ path: '/recommendations', query: mode == 'ai' ? { mode, source: prefs.source } : { mode } })
}
watch(() => [route.query.mode, route.query.source], ([mode, source]) => { viewMode.value = mode == 'ai' || (mode != 'software' && source) ? 'ai' : 'software' })
watch(viewMode, () => { stop() })
watch(() => route.query.source, value => {
  const source = recommendationSources.find(source => source == value)
  if (source) prefs.source = source
}, { immediate: true })
watch(() => prefs.source, () => {
  stop()
  clearUndo()
  message.value = ''
  if (!rows.value.length) panelCollapsed.value = false
  persist()
})
watch(() => rows.value.length, length => { if (!length) panelCollapsed.value = false })
watch(seedLists, lists => { if (!lists.some(list => list.id == prefs.listId)) prefs.listId = '' }, { immediate: true })
watch(prefs, persist, { deep: true })

const run = async() => {
  if (loading.value) return
  stop()
  clearUndo()
  const current = version
  const source = prefs.source
  const hint = prefs.hint.trim()
  const variety = prefs.variety
  const { useProfile, listId, avoidRecent } = prefs
  const signal = (controller = new AbortController()).signal
  loading.value = true
  message.value = ''
  stage.value = 'recommend__preparing'
  const currentJob = jobId = createAiJobId()
  try {
    const config = await getAiRecommendConfig()
    checkCancelled(signal)
    if (!config.configured) { showSettings.value = true; throw new Error('ai_recommend__error_config') }
    checkCancelled(signal)
    const profile = await getRecommendationProfile(useProfile, listId, avoidRecent, signal)
    checkCancelled(signal)
    owned.value = profile.owned
    libraryReady.value = true
    if (!hint && !profile.seeds.length) throw new Error('recommend__need_preference')
    const blockedKeys = new Set([...getBlockedKeys(), ...profile.skipped])
    const seen = new Set([...profile.recent, ...recommendationFeeds[source].seen, ...rows.value.flatMap(row => [row.music.id, trackSignature(row.music)])])
    const result = await generateTracks({
      context: { jobId: currentJob, source, hint, variety, seeds: profile.seeds, recentSeeds: profile.recentSeeds, avoidedSeeds: profile.avoidedSeeds },
      signal,
      blocked: blockedKeys,
      seen,
      owned: profile.owned,
      allowed: music => !hasDislike(music),
      onStage: value => { if (current == version) stage.value = value },
    })
    checkCancelled(signal)
    if (!result.pool.length) throw new Error('recommend__empty_filtered')
    if (current != version) return
    const selected = selectAiBatch(result.pool, { source, variety, blocked: getBlockedKeys(), owned: owned.value, allowed, limit: 40 })
    if (!selected.length) throw new Error('recommend__empty_filtered')
    const target = recommendationFeeds[source]
    Object.assign(target, { pool: markRaw(result.pool), ids: selected.map(row => row.music.id), updatedAt: Date.now(), mode: 'ai', notice: result.notice })
    target.seen = [...new Set([...target.seen, ...selected.flatMap(row => [row.music.id, trackSignature(row.music)])])].slice(-160)
    panelCollapsed.value = true
    persist()
  } catch (error) {
    if (current != version) return
    const text = error instanceof Error ? error.message : String(error)
    message.value = /^recommend__/.test(text) ? text : /ai_recommend__|bilibili__/.test(text) ? getRecommendationError(error) : 'recommend__error_search'
  } finally {
    if (current == version) { loading.value = false; jobId = ''; controller = null }
  }
}

const cancel = () => { stop(); message.value = 'ai_recommend__cancelled' }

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
    candidates => selectAiBatch(candidates, { source, variety: prefs.variety, blocked: getBlockedKeys(), owned: owned.value, allowed, limit: 40 }),
    40,
  )
  persist()
  clearUndo()
  undoSnapshot.value = { source, rows: [...targetRows], previousIds }
  undoTimer = setTimeout(clearUndo, 6000)
  void syncPlaybackAfterDismiss({
    removedIds,
    tempListId: tempListMeta.id,
    tempListPrefix: 'recommendations:',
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
  const target = recommendationFeeds[snap.source]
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
  message.value = 'recommend__feedback_reset'
  persist()
}

const play = async(index: number) => {
  const songs = rows.value.map(row => row.music)
  if (!songs[index]) return
  try { await setTempList(`recommendations:${prefs.source}`, songs); playList(LIST_IDS.TEMP, index) } catch { message.value = 'recommend__play_failed' }
}

const playSelected = async(tracks: LX.Music.MusicInfoOnline[], index: number) => {
  if (!tracks[index]) return
  try { await setTempList(`recommendations:${prefs.source}`, tracks); playList(LIST_IDS.TEMP, index) } catch { message.value = 'recommend__play_failed' }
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

onBeforeUnmount(() => {
  stop()
  clearUndo()
  if (feedbackTimer) clearTimeout(feedbackTimer)
  libraryController?.abort()
  window.app_event.off('myListUpdate', listsChanged)
  saveRecommendations()
})
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';
.container { height: 100%; min-height: 0; display: flex; flex-direction: column; padding: 0 12px; box-sizing: border-box; button:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; } }
.modes { display: flex; align-items: center; flex: none; gap: 20px; padding: 2px 0 12px; button { border: none; border-bottom: 2px solid transparent; padding: 8px 0; background: none; color: var(--color-font-label); font-size: 15px; cursor: pointer; &.selectedMode { color: var(--color-primary); border-bottom-color: var(--color-primary); } } }
.modes .annualPill { margin-left: auto; border: none; border-radius: 999px; padding: 6px 14px; font-size: 12px; font-weight: 700; color: #fff; background: linear-gradient(135deg, #8c5cf6, #ec4899); box-shadow: 0 6px 16px rgba(140, 92, 246, 0.28); transition: transform 0.2s; &:hover { transform: translateY(-1px); } }
.platformHeader { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; padding-bottom: 10px; flex: none; }
.platforms { display: flex; gap: 8px; button { display: inline-flex; gap: 7px; align-items: center; padding: 7px 10px; border: none; border-radius: 6px; color: var(--color-font-label); background: transparent; cursor: pointer; font-size: 12px; svg { fill: currentColor; } &:hover { color: var(--color-font); background: var(--color-primary-alpha-900); } &.selected { color: var(--color-primary); background: var(--color-primary-alpha-900); } } }
.platformActions { display: flex; align-items: center; gap: 8px; }
.compactPanel { flex: none; display: flex; align-items: center; gap: 10px; padding: 7px 10px; margin-bottom: 4px; border-radius: 8px; background: var(--color-primary-alpha-900); font-size: 12px; }
.compactSummary { flex: 1; min-width: 0; color: var(--color-font); .mixin-ellipsis-1(); }
.stage { flex: none; font-size: 11px; color: var(--color-font-label); }
.compactActions { flex: none; display: flex; align-items: center; gap: 8px; }
.panel { flex: none; padding: 0 1px 8px; }
.preference { width: 100%; box-sizing: border-box; }
.presets { display: flex; flex-wrap: wrap; gap: 12px; padding-top: 8px; button { border: none; color: var(--color-700); background: transparent; padding: 2px 0; font-size: 11px; cursor: pointer; &:hover { color: var(--color-primary); } } }
.options { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 12px 0; font-size: 12px; }
.listSelect { width: 140px; max-width: 180px; }
.variety { width: 105px; }
.listSelect, .variety { :global(.label-content) { border-radius: 4px; padding: 0 5px; background: transparent; color: var(--color-font); &:hover { color: var(--color-primary); background: var(--color-primary-alpha-900); } } }
.actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; font-size: 12px; color: var(--color-font-label); }
.privacy { margin-top: 8px; font-size: 10px; line-height: 1.5; color: var(--color-700); }
.resultHeader { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 14px; padding: 11px 1px; border-bottom: 1px solid var(--color-primary-alpha-900); flex: none; }
.resultTitle { display: flex; align-items: center; flex: 1; min-width: 0; gap: 8px; strong { font-size: 14px; font-weight: 600; } }
.count, .updated { font-size: 11px; color: var(--color-font-label); white-space: nowrap; }
.updated { opacity: .85; }
.headerActions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; }
.resultAction { display: inline-flex; flex: none; align-items: center; justify-content: center; gap: 4px; border: none; padding: 4px 6px; border-radius: 5px; color: var(--color-750); background: none; font-size: 11.5px; cursor: pointer; transition: color @transition-fast, background-color @transition-fast; svg { width: 14px; height: 14px; fill: currentColor; } path { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; } &:hover:not(:disabled) { color: var(--color-primary); background: var(--color-primary-alpha-900); } &:disabled { opacity: .4; cursor: default; } }
.undoBar { flex: none; display: flex; align-items: center; gap: 10px; margin: 8px 0 2px; padding: 7px 12px; border-radius: 7px; background: var(--color-primary-alpha-900); font-size: 12px; color: var(--color-font); > span { flex: 1; min-width: 0; .mixin-ellipsis-1(); } }
.undoBtn { flex: none; border: none; border-radius: 5px; padding: 3px 9px; background: var(--color-primary); color: #fff; font-size: 11px; font-weight: 600; cursor: pointer; &:hover { opacity: .9; } }
.undoClose { flex: none; border: none; padding: 0 4px; background: none; color: var(--color-font-label); font-size: 15px; line-height: 1; cursor: pointer; &:hover { color: var(--color-font); } }
.feedback { flex: none; font-size: 11.5px; line-height: 1.5; padding: 6px 2px 2px; color: var(--color-primary); }
.notice { flex: none; padding: 6px 2px 4px; font-size: 12px; line-height: 1.6; color: var(--color-primary-font); }
.results { flex: 1; min-height: 0; overflow: auto; padding-bottom: 8px; }
.empty { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; min-height: 90px; color: var(--color-font-label); gap: 14px; font-size: 13px; text-align: center; svg { width: 30px; height: 30px; opacity: .6; } }
.footer { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; padding: 7px 2px; color: var(--color-font-label); font-size: 11px; button { border: none; background: none; color: var(--color-font-label); cursor: pointer; text-decoration: underline; &:hover { color: var(--color-primary); } } }
</style>
