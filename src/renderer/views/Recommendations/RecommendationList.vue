<template>
  <div
    ref="dom_list"
    :class="$style.list"
    tabindex="0"
    @keydown="handleKeyDown"
    @contextmenu.capture="handleCopySelection"
  >
    <div v-if="selectedRows.length" :class="$style.batchBar" role="toolbar" :aria-label="$t('recommend__selected_count', { count: selectedRows.length })">
      <span :class="$style.batchCount">{{ $t('recommend__selected_count', { count: selectedRows.length }) }}</span>
      <div :class="$style.batchActions">
        <button type="button" @click="handlePlaySelected()">{{ $t('list__play') }}</button>
        <button type="button" @click="handleQueueTracks(selectedMusics, true)">{{ $t('recommend__play_next') }}</button>
        <button type="button" @click="handleQueueTracks(selectedMusics, false)">{{ $t('list__play_later') }}</button>
        <button type="button" @click="openCollectMultiple(selectedMusics)">{{ $t('list__add_to') }}</button>
        <button v-if="downloadEnabled && downloadableSelected.length" type="button" @click="openDownloadMultiple(downloadableSelected)">{{ $t('list__download') }}</button>
        <button type="button" @click="handleDismissRows(selectedRows)">{{ $t('recommend__not_interested') }}</button>
      </div>
      <div :class="$style.batchMeta">
        <button v-if="selectedRows.length < rowList.length" type="button" @click="selectAll">{{ $t('recommend__select_all') }}</button>
        <button type="button" @click="clearSelection">{{ $t('recommend__clear_selection') }}</button>
      </div>
    </div>

    <div :class="[$style.columns, $style.heading, { [$style.withDownload]: downloadEnabled }]" aria-hidden="true">
      <span>#</span><span>{{ $t('music_name') }}</span><span>{{ $t('music_singer') }}</span><span>{{ $t('music_time') }}</span><span />
    </div>

    <ol :class="$style.rows">
      <li
        v-for="(row, index) in rowList"
        :key="row.music.id"
        :class="[
          $style.columns,
          $style.row,
          {
            [$style.withDownload]: downloadEnabled,
            [$style.playing]: isCurrentPlay(row.music),
            [$style.selected]: isRowSelected(row.music.id, Number(index)),
            [$style.active]: activeId == row.music.id && !selectedIdSet.has(row.music.id),
          },
        ]"
        :data-recommendation-id="row.music.id"
        @click="handleRowClick($event, Number(index))"
        @contextmenu.prevent.stop="handleRowContextMenu($event, Number(index))"
      >
        <span :class="$style.order" @click.stop>
          <common-playing-indicator v-if="isCurrentPlay(row.music)" />
          <template v-else>{{ String(Number(index) + 1).padStart(2, '0') }}</template>
        </span>

        <div :class="$style.song">
          <button
            type="button"
            :class="$style.cover"
            :aria-label="$t('recommend__play_song', { name: row.music.name })"
            @click.stop="handleCoverPlay(Number(index))"
          >
            <svg-icon name="music" />
            <img v-if="row.music.meta.picUrl" :src="row.music.meta.picUrl" loading="lazy" decoding="async" alt="" @error="hideBrokenImage">
            <span :class="$style.playOverlay"><svg-icon name="play-outline" /></span>
          </button>
          <div :class="$style.info">
            <div :class="$style.title">
              <span class="select" :class="$style.name" :title="getSongTooltip(row)">{{ row.music.name }}</span>
              <span v-if="row.music.meta._qualitys?.flac24bit" :class="[$style.badge, $style.badgePrimary]">{{ $t('tag__lossless_24bit') }}</span>
              <span v-else-if="row.music.meta._qualitys?.ape || row.music.meta._qualitys?.flac || row.music.meta._qualitys?.wav" :class="[$style.badge, $style.badgePrimary]">{{ $t('tag__lossless') }}</span>
              <span v-else-if="row.music.meta._qualitys?.['320k']" :class="[$style.badge, $style.badgeSecondary]">{{ $t('tag__high_quality') }}</span>
              <small v-if="showSource" :class="$style.source">{{ getSourceName(row.music.source) }}</small>
            </div>
            <p v-if="getSubtitle(row)" :class="$style.reason" :title="getSubtitle(row)">{{ getSubtitle(row) }}</p>
          </div>
        </div>

        <div :class="$style.artistCell">
          <button
            v-if="row.music.singer"
            type="button"
            class="select"
            :class="$style.artistBtn"
            :title="$t('recommend__search_singer', { name: row.music.singer })"
            @click.stop="handleSearchSinger(row)"
          >
            {{ row.music.singer }}
          </button>
          <span v-else :class="$style.artist">{{ $t('unknown_singer') }}</span>
        </div>

        <span :class="$style.duration">{{ row.music.interval || '—' }}</span>

        <div :class="$style.actions" @click.stop>
          <button
            type="button"
            :aria-label="$t('recommend__play_later_song', { name: row.music.name })"
            :title="$t('list__play_later')"
            @click="handleQueueTracks([row.music], false)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h12M4 11h12M4 16h8m5-1v6m-3-3h6" /></svg>
          </button>
          <button
            type="button"
            :aria-label="$t('recommend__collect_song', { name: row.music.name })"
            :title="$t('software__add_to_list')"
            @click="openCollectSingle(row.music)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5 4.8 13.7a4.9 4.9 0 0 1 6.9-7l.3.3.3-.3a4.9 4.9 0 0 1 6.9 7L12 20.5Z" /></svg>
          </button>
          <button
            v-if="downloadEnabled"
            type="button"
            :disabled="!canDownload(row.music)"
            :aria-label="$t('recommend__download_song', { name: row.music.name })"
            :title="$t('list__download')"
            @click="openDownloadSingle(row.music)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" /></svg>
          </button>
          <button
            type="button"
            :aria-label="$t('recommend__dismiss_song', { name: row.music.name })"
            :title="$t('recommend__not_interested')"
            @click="handleDismissSingle(row)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
          </button>
          <button
            type="button"
            :aria-label="$t('recommend__more_actions', { name: row.music.name })"
            @click="handleMoreClick($event, Number(index))"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none" /></svg>
          </button>
        </div>
      </li>
    </ol>

    <common-list-add-modal v-if="selectedAddMusicInfo" v-model:show="isShowListAdd" :music-info="selectedAddMusicInfo" teleport="#view" />
    <common-list-add-multiple-modal v-model:show="isShowListAddMultiple" :music-list="multipleAddMusics" teleport="#view" @confirm="clearSelection" />
    <common-download-modal v-if="selectedDownloadMusicInfo" v-model:show="isShowDownload" :music-info="selectedDownloadMusicInfo" teleport="#view" />
    <common-download-multiple-modal v-model:show="isShowDownloadMultiple" :list="multipleDownloadMusics" teleport="#view" @confirm="clearSelection" />
    <base-menu v-model="isShowItemMenu" :menus="menus" :xy="menuLocation" item-name="name" @menu-click="handleMenuClick" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from '@common/utils/vueTools'
import { useRouter } from '@common/utils/vueRouter'
import { clipboardWriteText, openUrl } from '@common/utils/electron'
import { LIST_IDS } from '@common/constants'
import { sourceNames } from '@renderer/store'
import { assertApiSupport } from '@renderer/store/utils'
import { appSetting } from '@renderer/store/setting'
import { playMusicInfo } from '@renderer/store/player/state'
import { addTempPlayList } from '@renderer/store/player/action'
import { playNext, togglePlay } from '@renderer/core/player'
import { addDislikeInfo, hasDislike } from '@renderer/core/dislikeList'
import musicSdk from '@renderer/utils/musicSdk'
import { formatMusicName, toOldMusicInfo } from '@renderer/utils'
import { dialog } from '@renderer/plugins/Dialog'
import { useI18n } from '@renderer/plugins/i18n'
import type { TrackRecommendation } from '@renderer/utils/recommendation/ranking'

const props = defineProps<{ rows: TrackRecommendation[], showSource?: boolean }>()
const emit = defineEmits<{
  play: [index: number]
  'play-selected': [tracks: LX.Music.MusicInfoOnline[], index: number]
  dismiss: [row: TrackRecommendation]
  'dismiss-multiple': [rows: TrackRecommendation[]]
  feedback: [key: string, params?: Record<string, string | number>]
}>()

const router = useRouter()
const t = useI18n()
const dom_list = ref<HTMLElement | null>(null)
const downloadEnabled = computed(() => appSetting['download.enable'])
const getSourceName = (source: LX.OnlineSource) => sourceNames.value[source]
const isCurrentPlay = (music: LX.Music.MusicInfoOnline) => playMusicInfo.musicInfo?.id == music.id
const canDownload = (music: LX.Music.MusicInfoOnline) => assertApiSupport(music.source)
const hideBrokenImage = (event: Event) => { (event.target as HTMLImageElement).style.display = 'none' }

const getSubtitle = (row: TrackRecommendation) => row.reason || row.music.meta.albumName || ''
const getSongTooltip = (row: TrackRecommendation) => row.music.meta.albumName
  ? `${row.music.name} — ${row.music.meta.albumName}`
  : row.music.name

// Selection state keyed by song ID so async Bilibili artist updates never drop selections.
const selectedIds = ref<string[]>([])
const activeId = ref('')
const rightClickIndex = ref(-1)
const menuMultiMode = ref(false)
let lastSelectIndex = -1
let clickTime = 0
let clickIndex = -1

const rowList = computed<TrackRecommendation[]>(() => props.rows)
const selectedIdSet = computed(() => new Set(selectedIds.value))
const selectedRows = computed<TrackRecommendation[]>(() => rowList.value.filter((row: TrackRecommendation) => selectedIdSet.value.has(row.music.id)))
const selectedMusics = computed<LX.Music.MusicInfoOnline[]>(() => selectedRows.value.map((row: TrackRecommendation) => row.music))
const downloadableSelected = computed(() => selectedMusics.value.filter(canDownload))

const isRowSelected = (id: string, index: number) => selectedIdSet.value.has(id) || rightClickIndex.value == index

const clearSelection = () => {
  selectedIds.value = []
  activeId.value = ''
  lastSelectIndex = -1
}

const selectAll = () => {
  selectedIds.value = rowList.value.map((row: TrackRecommendation) => row.music.id)
  if (rowList.value.length) lastSelectIndex = rowList.value.length - 1
}

watch(rowList, (rows: TrackRecommendation[]) => {
  const valid = new Set(rows.map((row: TrackRecommendation) => row.music.id))
  if (selectedIds.value.length) selectedIds.value = selectedIds.value.filter(id => valid.has(id))
  if (activeId.value && !valid.has(activeId.value)) activeId.value = ''
})

// Keyboard modifier tracking consistent with OnlineList.
const keyEvent = { isShiftDown: false, isModDown: false }
const onShiftDown = () => { keyEvent.isShiftDown = true }
const onShiftUp = () => { keyEvent.isShiftDown = false }
const onModDown = () => { keyEvent.isModDown = true }
const onModUp = () => { keyEvent.isModDown = false }
const onModADown = ({ event }: LX.KeyDownEevent) => {
  if (!event || (event.target as HTMLElement)?.tagName == 'INPUT') return
  if (!dom_list.value || !dom_list.value.contains(document.activeElement)) return
  event.preventDefault()
  if (event.repeat) return
  keyEvent.isModDown = false
  selectAll()
}
window.key_event?.on('key_shift_down', onShiftDown)
window.key_event?.on('key_shift_up', onShiftUp)
window.key_event?.on('key_mod_down', onModDown)
window.key_event?.on('key_mod_up', onModUp)
window.key_event?.on('key_mod+a_down', onModADown)
onBeforeUnmount(() => {
  window.key_event?.off('key_shift_down', onShiftDown)
  window.key_event?.off('key_shift_up', onShiftUp)
  window.key_event?.off('key_mod_down', onModDown)
  window.key_event?.off('key_mod_up', onModUp)
  window.key_event?.off('key_mod+a_down', onModADown)
})

const handleRowClick = (event: MouseEvent, index: number) => {
  if (isShowItemMenu.value || rightClickIndex.value > -1) return
  const row = rowList.value[index]
  if (!row) return

  if (event.shiftKey || keyEvent.isShiftDown) {
    const anchor = lastSelectIndex >= 0 && lastSelectIndex < rowList.value.length ? lastSelectIndex : index
    const start = Math.min(anchor, index)
    const end = Math.max(anchor, index)
    selectedIds.value = rowList.value.slice(start, end + 1).map((item: TrackRecommendation) => item.music.id)
    activeId.value = row.music.id
    clickTime = 0
    clickIndex = -1
    return
  }

  if (event.ctrlKey || event.metaKey || keyEvent.isModDown) {
    lastSelectIndex = index
    activeId.value = row.music.id
    if (selectedIdSet.value.has(row.music.id)) {
      selectedIds.value = selectedIds.value.filter(id => id != row.music.id)
    } else {
      selectedIds.value = [...selectedIds.value, row.music.id]
    }
    clickTime = 0
    clickIndex = -1
    return
  }

  if (selectedIds.value.length) selectedIds.value = []
  activeId.value = row.music.id
  lastSelectIndex = index

  const now = window.performance.now()
  if (now - clickTime <= 400 && clickIndex === index) {
    emit('play', index)
    clickTime = 0
    clickIndex = -1
    return
  }
  clickTime = now
  clickIndex = index
}

const handleKeyDown = (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() == 'a') {
    event.preventDefault()
    selectAll()
    return
  }
  if (event.key == 'Escape') {
    clearSelection()
    return
  }
  if (event.key == 'Enter') {
    if (selectedRows.value.length > 1) {
      handlePlaySelected()
    } else if (activeId.value) {
      const index = rowList.value.findIndex((row: TrackRecommendation) => row.music.id == activeId.value)
      if (index > -1) emit('play', index)
    }
  }
}

const handleCoverPlay = (index: number) => {
  const row = rowList.value[index]
  if (!row) return
  if (isCurrentPlay(row.music)) {
    togglePlay()
    return
  }
  emit('play', index)
}

const handlePlaySelected = (startMusicId?: string) => {
  const tracks = selectedMusics.value
  if (!tracks.length) return
  const index = startMusicId ? Math.max(0, tracks.findIndex((item: LX.Music.MusicInfoOnline) => item.id == startMusicId)) : 0
  emit('play-selected', tracks, index)
  clearSelection()
}

const handleQueueTracks = (tracks: LX.Music.MusicInfoOnline[], isTop: boolean) => {
  if (!tracks.length) return
  addTempPlayList(tracks.map(musicInfo => ({
    listId: LIST_IDS.PLAY_LATER,
    musicInfo,
    ...(isTop ? { isTop: true } : {}),
  })))
  if (tracks.length > 1) {
    emit('feedback', isTop ? 'recommend__added_play_next_count' : 'recommend__added_play_later_count', { count: tracks.length })
    clearSelection()
  } else {
    emit('feedback', isTop ? 'recommend__added_play_next' : 'recommend__added_play_later')
  }
}

// Modals (single + batch add to playlist & download).
const isShowListAdd = ref(false)
const isShowListAddMultiple = ref(false)
const selectedAddMusicInfo = ref<LX.Music.MusicInfoOnline | null>(null)
const multipleAddMusics = ref<LX.Music.MusicInfoOnline[]>([])

const isShowDownload = ref(false)
const isShowDownloadMultiple = ref(false)
const selectedDownloadMusicInfo = ref<LX.Music.MusicInfoOnline | null>(null)
const multipleDownloadMusics = ref<LX.Music.MusicInfoOnline[]>([])

const openCollectSingle = (music: LX.Music.MusicInfoOnline) => {
  selectedAddMusicInfo.value = music
  void nextTick(() => {
    isShowListAdd.value = true
  })
}

const openCollectMultiple = (musics: LX.Music.MusicInfoOnline[]) => {
  if (!musics.length) return
  if (musics.length == 1) {
    openCollectSingle(musics[0])
    return
  }
  multipleAddMusics.value = [...musics]
  void nextTick(() => {
    isShowListAddMultiple.value = true
  })
}

const openDownloadSingle = (music: LX.Music.MusicInfoOnline) => {
  if (!canDownload(music)) return
  selectedDownloadMusicInfo.value = music
  void nextTick(() => {
    isShowDownload.value = true
  })
}

const openDownloadMultiple = (musics: LX.Music.MusicInfoOnline[]) => {
  const valid = musics.filter(canDownload)
  if (!valid.length) return
  if (valid.length == 1) {
    openDownloadSingle(valid[0])
    return
  }
  multipleDownloadMusics.value = [...valid]
  void nextTick(() => {
    isShowDownloadMultiple.value = true
  })
}

// Actions shared between buttons, batch bar, and context menu.
const handleSearchSong = (music: LX.Music.MusicInfoOnline) => {
  void router.push({
    path: '/search',
    query: { text: `${music.name} ${music.singer}`.trim() },
  })
}

const handleSearchSinger = (row: TrackRecommendation) => {
  if (!row.music.singer) return
  void router.push({
    path: '/search',
    query: { text: row.music.singer },
  })
}

const getMusicDetailUrl = (music: LX.Music.MusicInfoOnline) => {
  const sdk = musicSdk[music.source] as unknown as { getMusicDetailPageUrl?: (info: unknown) => string | undefined } | undefined
  return sdk?.getMusicDetailPageUrl?.(toOldMusicInfo(music))
}

const handleOpenMusicDetail = (music: LX.Music.MusicInfoOnline) => {
  const url = getMusicDetailUrl(music)
  if (url) void openUrl(url)
}

const handleCopyName = (musics: LX.Music.MusicInfoOnline[]) => {
  if (!musics.length) return
  const text = musics.map(info => formatMusicName(appSetting['download.fileName'], info.name, info.singer)).join('\n')
  clipboardWriteText(text)
  emit('feedback', 'recommend__copied_name')
}

const handleDislikeMusic = async(music: LX.Music.MusicInfoOnline) => {
  const confirmed = await dialog.confirm({
    message: music.singer
      ? t('lists__dislike_music_singer_tip', { name: music.name, singer: music.singer })
      : t('lists__dislike_music_tip', { name: music.name }),
    cancelButtonText: t('cancel_button_text_2'),
    confirmButtonText: t('confirm_button_text'),
  })
  if (!confirmed) return
  await addDislikeInfo([{ name: music.name, singer: music.singer }])
  if (hasDislike(playMusicInfo.musicInfo)) void playNext(true)
}

const handleDismissSingle = (row: TrackRecommendation) => {
  selectedIds.value = selectedIds.value.filter(id => id != row.music.id)
  emit('dismiss', row)
}

const handleDismissRows = (targetRows: TrackRecommendation[]) => {
  if (!targetRows.length) return
  if (targetRows.length == 1) {
    handleDismissSingle(targetRows[0])
    return
  }
  const removed = new Set(targetRows.map(row => row.music.id))
  selectedIds.value = selectedIds.value.filter(id => !removed.has(id))
  emit('dismiss-multiple', targetRows)
}

// Right-click & "More" context menu.
const isShowItemMenu = ref(false)
const menuLocation = reactive({ x: 0, y: 0 })
const menuControl = reactive({
  download: true,
  search: true,
  sourceDetail: true,
  dislike: true,
})

const menus = computed(() => [
  { name: t('list__play'), action: 'play', disabled: false },
  { name: t('recommend__play_next'), action: 'playNext', disabled: false },
  { name: t('list__play_later'), action: 'playLater', disabled: false },
  { name: t('list__add_to'), action: 'addTo', disabled: false },
  { name: t('list__download'), action: 'download', disabled: !menuControl.download },
  { name: t('list__copy_name'), action: 'copyName', disabled: false },
  { name: t('list__search'), action: 'search', disabled: !menuControl.search },
  { name: t('list__source_detail'), action: 'sourceDetail', disabled: !menuControl.sourceDetail },
  { name: t('recommend__not_interested'), action: 'dismiss', disabled: false },
  { name: t('list__dislike'), action: 'dislike', disabled: !menuControl.dislike },
])

const getMenuTargets = (index: number): TrackRecommendation[] => {
  const row = rowList.value[index]
  if (!row) return []
  if (menuMultiMode.value && selectedRows.value.length > 1 && selectedIdSet.value.has(row.music.id)) {
    return selectedRows.value
  }
  return [row]
}

const openContextMenu = (x: number, y: number, index: number, allowMulti: boolean) => {
  const row = rowList.value[index]
  if (!row) return
  const useMulti = allowMulti && selectedRows.value.length > 1 && selectedIdSet.value.has(row.music.id)
  const targets = useMulti ? selectedRows.value : [row]
  const isSingle = targets.length == 1
  menuControl.download = targets.some((item: TrackRecommendation) => canDownload(item.music))
  menuControl.search = isSingle
  menuControl.sourceDetail = isSingle && !!getMusicDetailUrl(row.music)
  menuControl.dislike = isSingle && !hasDislike(row.music)
  menuLocation.x = x
  menuLocation.y = y
  if (isShowItemMenu.value) isShowItemMenu.value = false
  void nextTick(() => {
    rightClickIndex.value = index
    menuMultiMode.value = useMulti
    isShowItemMenu.value = true
  })
}

const handleRowContextMenu = (event: MouseEvent, index: number) => {
  openContextMenu(event.pageX, event.pageY, index, true)
}

const handleMoreClick = (event: MouseEvent, index: number) => {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  openContextMenu(rect.left, rect.bottom + 4, index, false)
}

watch(isShowItemMenu, visible => {
  if (!visible) {
    void nextTick(() => {
      if (!isShowItemMenu.value) rightClickIndex.value = -1
    })
  }
})

const handleMenuClick = (item?: { action: string }) => {
  const index = rightClickIndex.value
  isShowItemMenu.value = false
  rightClickIndex.value = -1
  if (!item || index < 0) return
  const targets = getMenuTargets(index)
  if (!targets.length) return
  const musics = targets.map((row: TrackRecommendation) => row.music)

  switch (item.action) {
    case 'play':
      if (targets.length > 1) handlePlaySelected(rowList.value[index]?.music.id)
      else emit('play', index)
      break
    case 'playNext':
      handleQueueTracks(musics, true)
      break
    case 'playLater':
      handleQueueTracks(musics, false)
      break
    case 'addTo':
      openCollectMultiple(musics)
      break
    case 'download':
      openDownloadMultiple(musics)
      break
    case 'copyName':
      handleCopyName(musics)
      break
    case 'search':
      handleSearchSong(musics[0])
      break
    case 'sourceDetail':
      handleOpenMusicDetail(musics[0])
      break
    case 'dismiss':
      handleDismissRows(targets)
      break
    case 'dislike':
      void handleDislikeMusic(musics[0])
      break
  }
}

// Right-clicking highlighted text copies it without opening the context menu (matching OnlineList).
const handleCopySelection = (event: MouseEvent) => {
  const target = event.target as HTMLElement | null
  if (!target?.classList?.contains('select')) return
  const selection = window.getSelection()?.toString().trim()
  if (!selection) return
  event.preventDefault()
  event.stopImmediatePropagation()
  clipboardWriteText(selection)
  emit('feedback', 'recommend__copied_name')
}

defineExpose({
  openCollectMultiple,
  clearSelection,
})
</script>

<style lang="less" module>
@import '@renderer/assets/styles/layout.less';

.list {
  width: 100%;
  min-width: 0;
  outline: none;
}

.batchBar {
  position: sticky;
  top: 0;
  z-index: 4;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 7px 10px;
  margin-bottom: 4px;
  border-radius: 8px;
  background: var(--color-050);
  border: 1px solid var(--color-primary-alpha-700);
  font-size: 12px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, .08);

  button {
    border: none;
    border-radius: 5px;
    padding: 4px 8px;
    background: transparent;
    color: var(--color-font);
    font-size: 11px;
    cursor: pointer;
    transition: background-color @transition-fast, color @transition-fast;

    &:hover {
      color: var(--color-primary);
      background: var(--color-primary-alpha-900);
    }
  }
}

.batchCount {
  font-weight: 600;
  color: var(--color-primary);
  font-size: 12px;
}

.batchActions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
}

.batchMeta {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 4px;

  button {
    color: var(--color-font-label);
  }
}

.columns {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) minmax(90px, 22%) 46px 118px;
  align-items: center;
  gap: 12px;
  padding: 0 10px;

  &.withDownload {
    grid-template-columns: 28px minmax(0, 1fr) minmax(90px, 22%) 46px 146px;
  }
}

.heading {
  height: 30px;
  color: var(--color-font-label);
  font-size: 11px;
  user-select: none;

  > :first-child {
    text-align: center;
  }
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
}

.row {
  min-height: 66px;
  border-radius: 7px;
  position: relative;
  user-select: none;
  transition: background-color @transition-fast;

  &::after {
    content: '';
    position: absolute;
    left: 50px;
    right: 10px;
    bottom: 0;
    height: 1px;
    background: var(--color-font);
    opacity: .06;
    pointer-events: none;
  }

  &:hover,
  &:focus-within {
    background: var(--color-primary-alpha-900);

    .actions {
      color: var(--color-font);
    }
  }

  &.active {
    background: var(--color-primary-alpha-900);
  }

  &.selected {
    background: var(--color-primary-alpha-800);
  }

  &.playing {
    background: var(--color-primary-alpha-900);

    .name {
      color: var(--color-primary);
      font-weight: 600;
    }

    .order {
      color: var(--color-primary);
      opacity: 1;
    }
  }

  button:focus-visible {
    outline: 2px solid var(--color-primary);
    outline-offset: 2px;
  }
}

.order {
  position: relative;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: 11px;
  color: var(--color-font-label);
  font-variant-numeric: tabular-nums;
  opacity: .8;
}

.song {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 10px 0;
}

.cover {
  position: relative;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  border: none;
  border-radius: 6px;
  overflow: hidden;
  padding: 0;
  background: var(--color-150);
  color: var(--color-font-label);
  cursor: pointer;
  box-shadow: 0 1px 4px rgba(0, 0, 0, .1);

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  > svg {
    width: 20px;
    height: 20px;
    fill: currentColor;
  }

  &:hover .playOverlay,
  &:focus-visible .playOverlay {
    opacity: 1;
  }
}

.playOverlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0;
  background: rgba(0, 0, 0, .38);
  color: white;
  transition: opacity @transition-fast;

  svg {
    width: 22px;
    height: 22px;
    fill: currentColor;
  }
}

.info {
  flex: 1;
  min-width: 0;
}

.title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.name {
  min-width: 0;
  color: var(--color-font);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.5;
  user-select: text;
  .mixin-ellipsis-1();
}

.badge {
  flex: none;
  font-size: 9px;
  line-height: 1.3;
  padding: 1px 4px;
  border-radius: 3px;
  font-weight: 600;
}

.badgePrimary {
  color: var(--color-primary);
  border: 1px solid var(--color-primary-alpha-600);
}

.badgeSecondary {
  color: var(--color-750);
  border: 1px solid var(--color-350);
}

.source {
  flex: none;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--color-primary-alpha-900);
  color: var(--color-primary);
  font-size: 10px;
  font-weight: 500;
  line-height: 1.4;
}

.reason {
  margin: 3px 0 0;
  color: var(--color-750);
  opacity: .85;
  font-size: 11px;
  line-height: 1.4;
  .mixin-ellipsis-1();
}

.artistCell {
  min-width: 0;
  display: flex;
  align-items: center;
}

.artistBtn {
  max-width: 100%;
  border: none;
  padding: 0;
  background: none;
  color: var(--color-750);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  user-select: text;
  .mixin-ellipsis-1();

  &:hover {
    color: var(--color-primary);
    text-decoration: underline;
  }
}

.artist {
  min-width: 0;
  color: var(--color-font-label);
  font-size: 12px;
  .mixin-ellipsis-1();
}

.duration {
  color: var(--color-750);
  opacity: .85;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}

.actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  color: var(--color-750);

  button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 5px;
    padding: 4px;
    color: inherit;
    background: none;
    cursor: pointer;
    transition: color @transition-fast, background-color @transition-fast;

    svg {
      width: 16px;
      height: 16px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.65;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    &:hover:not(:disabled) {
      color: var(--color-primary);
      background: var(--color-primary-alpha-900);
    }

    &:disabled {
      opacity: .32;
      cursor: default;
    }
  }
}

@media (max-width: 1000px) {
  .columns {
    grid-template-columns: 24px minmax(0, 1fr) minmax(72px, 18%) 42px 112px;
    gap: 8px;
    padding: 0 4px;

    &.withDownload {
      grid-template-columns: 24px minmax(0, 1fr) minmax(72px, 18%) 42px 136px;
    }
  }

  .song {
    gap: 9px;
  }

  .source,
  .badge {
    display: none;
  }

  .actions {
    gap: 1px;

    button {
      width: 24px;
      height: 24px;
    }
  }
}

@media (prefers-reduced-motion: reduce) {
  .row,
  .playOverlay,
  .batchBar button,
  .actions button {
    transition: none;
  }
}
</style>
