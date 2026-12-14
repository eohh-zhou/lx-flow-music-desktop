<template>
  <dt id="sync_webdav">{{ $t('webdav__title') }}</dt>
  <dd :class="$style.panel" :aria-busy="locked">
    <p :class="$style.intro">{{ $t('webdav__intro') }}</p>

    <div :class="$style.card">
      <header>
        <strong>WebDAV</strong>
        <span role="status">{{ $t(state.configured ? 'webdav__configured' : 'webdav__not_configured') }}</span>
      </header>
      <p v-if="state.configured" :class="$style.muted">{{ remoteDisplay }}</p>
      <p :class="$style.muted" role="status">
        {{ state.busy ? $t(state.phase == 'testing' ? 'webdav__testing' : 'webdav__working') : state.lastSync ? $t('webdav__last_sync', { time: formatDate(state.lastSync) }) : $t('webdav__never') }}
      </p>
      <div :class="$style.actions">
        <button type="button" :disabled="locked || !loaded || !canSubmitCredentials" @click="testConnection">{{ $t('webdav__test') }}</button>
        <button type="button" :disabled="locked || !loaded || !canSubmitCredentials || lanEnabled" @click="syncNow">{{ $t('webdav__sync') }}</button>
        <button type="button" :disabled="locked || !loaded || !canSubmitCredentials || lanEnabled" @click="forceUpload">{{ $t('webdav__upload') }}</button>
        <button type="button" :disabled="locked || !loaded || !canSubmitCredentials || lanEnabled" @click="forceDownload">{{ $t('webdav__download') }}</button>
      </div>
    </div>

    <p v-if="error || state.error" :class="$style.notice" role="alert">{{ error || errorText(state.error) }}</p>
    <p v-if="lanEnabled" :class="$style.notice">{{ $t('webdav__error_lan_enabled') }}</p>
    <p v-if="actionHint" :class="$style.notice" role="status">{{ actionHint }}</p>

    <div v-if="loaded" :class="$style.form">
      <div :class="$style.presetRow">
        <span :class="$style.muted">{{ $t('webdav__preset_hint') }}</span>
        <button type="button" :disabled="locked" @click="applyJianguoyunPreset">{{ $t('webdav__preset_jianguoyun') }}</button>
      </div>

      <label for="webdav_url">{{ $t('webdav__url') }}</label>
      <input
        id="webdav_url"
        v-model="form.url"
        type="url"
        maxlength="512"
        :placeholder="$t('webdav__url_placeholder')"
        :disabled="locked"
        @input="markDirty"
      >

      <label for="webdav_username">{{ $t('webdav__username') }}</label>
      <input
        id="webdav_username"
        ref="usernameInputRef"
        v-model="form.username"
        type="text"
        maxlength="200"
        autocomplete="off"
        :placeholder="$t('webdav__username_placeholder')"
        :disabled="locked"
        @input="markDirty"
      >

      <label for="webdav_password">{{ $t('webdav__password') }}</label>
      <div :class="$style.passwordRow">
        <input
          id="webdav_password"
          v-model="form.password"
          type="password"
          maxlength="256"
          autocomplete="new-password"
          :placeholder="$t(state.hasPassword ? 'webdav__password_saved_placeholder' : 'webdav__password_placeholder')"
          :disabled="locked"
          @input="markDirty"
        >
        <button v-if="state.hasPassword" type="button" :disabled="locked" @click="clearSavedPassword">{{ $t('webdav__clear_password') }}</button>
      </div>

      <label for="webdav_path">{{ $t('webdav__path') }}</label>
      <input
        id="webdav_path"
        v-model="form.path"
        type="text"
        maxlength="256"
        :placeholder="$t('webdav__path_placeholder')"
        :disabled="locked"
        @input="markDirty"
      >

      <div :class="$style.saveRow">
        <button type="button" :disabled="locked || !dirty" @click="saveConfig">{{ $t('webdav__save') }}</button>
        <span v-if="dirty" :class="$style.muted">{{ $t('webdav__unsaved_hint') }}</span>
      </div>

      <label :class="$style.auto">
        <input
          type="checkbox"
          :checked="state.auto"
          :disabled="locked || !canSubmitCredentials || lanEnabled"
          @change="toggleAuto(($event.target as HTMLInputElement).checked)"
        >
        {{ $t('webdav__auto') }}
      </label>
      <p :class="$style.muted">{{ $t('webdav__auto_hint') }}</p>
    </div>

    <section v-if="state.conflict" :class="$style.conflict" aria-live="polite">
      <h3>{{ $t(state.conflict?.reason == 'first_sync' ? 'webdav__first_sync_title' : 'webdav__conflict_title') }}</h3>
      <p>{{ $t(state.conflict?.reason == 'first_sync' ? 'webdav__first_sync_hint' : 'webdav__conflict_hint') }}</p>
      <div :class="$style.version">
        <div>
          <strong>{{ $t('webdav__this_device') }}</strong>
          <p>{{ formatSummary(state.conflict?.local) }}</p>
        </div>
        <button type="button" :disabled="locked || lanEnabled" @click="resolveConflict('local')">{{ $t('webdav__keep_local') }}</button>
      </div>
      <div :class="$style.version">
        <div>
          <strong>{{ $t('webdav__cloud_version') }}</strong>
          <p>{{ state.conflict?.remote.lastModified ? `${formatDate(state.conflict?.remote.lastModified ?? 0)} · ` : '' }}{{ formatSummary(state.conflict?.remote) }}</p>
        </div>
        <button type="button" :disabled="locked || lanEnabled" @click="resolveConflict('remote')">{{ $t('webdav__use_cloud') }}</button>
      </div>
    </section>

    <details :class="$style.help" :open="!state.configured">
      <summary>{{ $t('webdav__setup') }}</summary>
      <ol>
        <li>{{ $t('webdav__setup_1') }}</li>
        <li>{{ $t('webdav__setup_2') }}</li>
        <li>{{ $t('webdav__setup_3') }}</li>
      </ol>
      <button type="button" @click="openUrl('https://www.jianguoyun.com/d/admin#safe')">{{ $t('webdav__open_jianguoyun') }}</button>
      <p>{{ $t('webdav__phone_hint') }}</p>
    </details>

    <p :class="$style.scope">{{ $t('webdav__scope') }}</p>
  </dd>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, shallowRef } from '@common/utils/vueTools'
import { openUrl } from '@common/utils/electron'
import { useI18n } from '@renderer/plugins/i18n'
import { dialog } from '@renderer/plugins/Dialog'
import { appSetting } from '@renderer/store/setting'
import { webdavSyncAction } from '@renderer/utils/webdavSync'
import { WEBDAV_DEFAULT_PATH, WEBDAV_JIANGUOYUN_URL } from '@common/types/webdavSync'
import type { WebDAVCommand, WebDAVListSummary, WebDAVStatus } from '@common/types/webdavSync'
import type { Message } from '@root/lang'

const t = useI18n()
const state = shallowRef<WebDAVStatus>({
  configured: false,
  url: '',
  username: '',
  hasPassword: false,
  path: WEBDAV_DEFAULT_PATH,
  auto: false,
  busy: false,
  phase: 'idle',
  error: '',
  lastSync: 0,
  lastAction: '',
  conflict: null,
})

const form = reactive({
  url: '',
  username: '',
  password: '',
  path: WEBDAV_DEFAULT_PATH,
})

const loaded = ref(false)
const dirty = ref(false)
const pending = ref(false)
const confirming = ref(false)
const error = ref('')
const savedNotice = ref(false)
const usernameInputRef = ref<HTMLInputElement | null>(null)

const locked = computed(() => pending.value || confirming.value || state.value.busy)
const lanEnabled = computed(() => appSetting['sync.enable'])
const canSubmitCredentials = computed(() =>
  Boolean(form.url.trim() && form.username.trim() && (form.password.length > 0 || state.value.hasPassword)),
)
const remoteDisplay = computed(() => {
  const base = state.value.url.replace(/\/+$/, '')
  const normalizedPath = state.value.path == '/' ? '/playlists.json' : `${state.value.path}playlists.json`
  return `${base}${normalizedPath}`
})
const actionHint = computed(() => {
  if (error.value || state.value.error || state.value.busy) return ''
  if (savedNotice.value) return t('webdav__saved')
  if (state.value.lastAction == 'tested') return t('webdav__test_ok')
  if (state.value.lastAction == 'merged') return t('webdav__merged')
  if (state.value.lastAction == 'uploaded') return t('webdav__uploaded')
  if (state.value.lastAction == 'downloaded') return t('webdav__downloaded')
  if (state.value.lastAction == 'up_to_date') return t('webdav__up_to_date')
  return ''
})

const formatDate = (time: number) => new Date(time).toLocaleString()
const formatSummary = (item?: WebDAVListSummary | null) => t('webdav__counts', {
  lists: item?.lists ?? 0,
  tracks: item?.tracks ?? 0,
  dislikes: item?.dislikes ?? 0,
})
const errorText = (code: string) => t(`webdav__error_${code}` as keyof Message)

let disposed = false
let generation = 0

const syncFormFromState = (next: WebDAVStatus) => {
  form.url = next.url
  form.username = next.username
  form.password = ''
  form.path = next.path || WEBDAV_DEFAULT_PATH
  dirty.value = false
}

const markDirty = () => {
  dirty.value = true
  savedNotice.value = false
}

const poll = async() => {
  const token = generation
  try {
    const result = await webdavSyncAction({ action: 'status' })
    if (disposed || token != generation) return
    state.value = result.status
    if (!loaded.value) {
      syncFormFromState(result.status)
      loaded.value = true
    }
  } catch {
    if (!disposed) error.value = t('webdav__error_operation_failed')
  }
}

const perform = async(command: WebDAVCommand, options: { syncForm?: boolean } = {}) => {
  if (locked.value) return null
  generation++
  pending.value = true
  error.value = ''
  savedNotice.value = false
  try {
    const result = await webdavSyncAction(command)
    if (disposed) return null
    state.value = result.status
    if (options.syncForm && result.ok) syncFormFromState(result.status)
    return result
  } catch {
    if (!disposed) error.value = t('webdav__error_operation_failed')
    return null
  } finally {
    pending.value = false
    generation++
  }
}

const saveConfigWithAuto = async(auto: boolean, clearPassword = false) => {
  const result = await perform({
    action: 'configure',
    config: {
      url: form.url,
      username: form.username,
      ...(clearPassword ? { clearPassword: true } : form.password ? { password: form.password } : {}),
      path: form.path || WEBDAV_DEFAULT_PATH,
      auto,
    },
  }, { syncForm: true })
  return Boolean(result?.ok)
}

const ensureSavedBeforeAction = async() => {
  if (!dirty.value && state.value.configured) return true
  return saveConfigWithAuto(state.value.auto)
}

const applyJianguoyunPreset = () => {
  form.url = WEBDAV_JIANGUOYUN_URL
  if (!form.path.trim()) form.path = WEBDAV_DEFAULT_PATH
  markDirty()
  usernameInputRef.value?.focus()
}

const saveConfig = async() => {
  const ok = await saveConfigWithAuto(state.value.auto)
  if (ok && !disposed) savedNotice.value = true
}

const clearSavedPassword = async() => {
  await saveConfigWithAuto(false, true)
}

const toggleAuto = async(auto: boolean) => {
  await saveConfigWithAuto(auto)
}

const testConnection = async() => {
  if (!(await ensureSavedBeforeAction()) || disposed) return
  await perform({ action: 'test' })
}

const syncNow = async() => {
  if (!(await ensureSavedBeforeAction()) || disposed) return
  await perform({ action: 'sync' })
}

const confirmAction = async(message: string) => {
  if (locked.value) return false
  confirming.value = true
  try {
    return await dialog.confirm({
      message,
      confirmButtonText: t('confirm_button_text'),
      cancelButtonText: t('cancel_button_text'),
    })
  } finally {
    confirming.value = false
  }
}

const forceUpload = async() => {
  if (!(await confirmAction(t('webdav__upload_confirm'))) || disposed) return
  if (!(await ensureSavedBeforeAction()) || disposed) return
  await perform({ action: 'upload' })
}

const forceDownload = async() => {
  if (!(await confirmAction(t('webdav__download_confirm'))) || disposed) return
  if (!(await ensureSavedBeforeAction()) || disposed) return
  await perform({ action: 'download' })
}

const resolveConflict = async(choice: 'local' | 'remote') => {
  const token = state.value.conflict?.token
  if (!token) return
  const message = t(choice == 'local' ? 'webdav__keep_confirm' : 'webdav__use_confirm')
  if (!(await confirmAction(message)) || disposed) return
  await perform({ action: 'resolve', token, choice })
}

void poll()
const timer = setInterval(() => { void poll() }, 2000)
onBeforeUnmount(() => {
  disposed = true
  clearInterval(timer)
  generation++
})
</script>

<style lang="less" module>
.panel { padding: 0 8px 28px; font-size: 12px; line-height: 1.8; }
.intro { margin: 16px 0; color: var(--color-600); }
.panel .card { padding: 20px; border: 1px solid var(--color-primary-alpha-600); border-radius: 12px; background: var(--color-primary-alpha-900); p { margin: 7px 0; word-break: break-word; } header strong { font-size: 19px; } header span { color: var(--color-primary); } }
.panel header { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.panel button { border: 1px solid var(--color-primary-alpha-600); border-radius: 7px; padding: 6px 12px; background: transparent; color: var(--color-primary); cursor: pointer; font: inherit; white-space: nowrap; &:disabled { opacity: .45; cursor: default; } }
.panel button:focus-visible, .panel input:focus-visible, .help summary:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 3px; }
.actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
.muted { color: var(--color-600); font-size: 11px; }
.notice { color: var(--color-primary); padding: 12px 0 0; }
.form {
  margin: 22px 0;
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 12px 18px;
  input:not([type=checkbox]) {
    color: var(--color-font);
    background: transparent;
    border: 1px solid var(--color-200);
    border-radius: 6px;
    padding: 8px 10px;
    max-width: 380px;
    width: 100%;
    font: inherit;
    box-sizing: border-box;
  }
  > p { grid-column: 1 / -1; margin: 0; }
}
.presetRow {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding-bottom: 4px;
}
.passwordRow {
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: 380px;
  input { flex: 1; min-width: 0; }
}
.saveRow {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 2px;
}
.auto {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 6px;
  input { accent-color: var(--color-primary); }
}
.conflict { border: 1px solid var(--color-primary-alpha-600); border-radius: 12px; padding: 18px; margin: 20px 0; > p { color: var(--color-600); margin-top: 8px; } }
.panel h3 { font-size: 14px; font-weight: 600; }
.version { display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 15px 0; border-bottom: 1px solid var(--color-100); > div { min-width: 0; word-break: break-word; } p { color: var(--color-600); font-size: 11px; margin-top: 4px; } }
.help { margin: 22px 0; summary { color: var(--color-primary); cursor: pointer; } ol { list-style: decimal; padding: 12px 0 12px 22px; color: var(--color-600); li { padding: 4px 0; } } > p { margin-top: 12px; color: var(--color-600); } }
.scope { color: var(--color-600); font-size: 11px; padding: 14px 18px; background: var(--color-primary-alpha-900); border-radius: 8px; }
@media (max-width: 820px) {
  .form { grid-template-columns: 1fr; }
  .version { flex-wrap: wrap; gap: 10px; }
  .panel .card { padding: 15px; }
}
</style>
