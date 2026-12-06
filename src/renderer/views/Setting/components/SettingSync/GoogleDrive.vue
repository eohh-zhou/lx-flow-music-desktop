<template>
  <dt id="sync_google_drive">{{ $t('cloud__title') }}</dt>
  <dd :class="$style.panel" :aria-busy="locked">
    <p :class="$style.intro">{{ $t('cloud__intro') }}</p>
    <div :class="$style.card">
      <header><strong>Google Drive</strong><span role="status">{{ $t(state?.connected ? 'cloud__connected' : 'cloud__disconnected') }}</span></header>
      <p v-if="state?.account">{{ state.account }}</p>
      <p v-if="state?.projectId" :class="$style.muted">{{ $t('cloud__project') }}: {{ state.projectId }}</p>
      <p :class="$style.muted" role="status">{{ state?.busy ? $t(state.phase == 'authorizing' ? 'cloud__authorizing' : 'cloud__working') : state?.lastSync ? $t('cloud__last_sync', { time: date(state.lastSync) }) : $t('cloud__never') }}</p>
      <div :class="$style.actions">
        <button v-if="!state?.connected" :disabled="locked || !loaded" @click="perform({ action: 'importClient' })">{{ $t(state?.configured ? 'cloud__replace_client' : 'cloud__import_client') }}</button>
        <button v-if="!state?.connected" :disabled="locked || !state?.configured" @click="perform({ action: 'connect' })">{{ $t('cloud__connect') }}</button>
        <template v-else>
          <button :disabled="locked || lanEnabled" @click="perform({ action: 'sync' })">{{ $t('cloud__sync') }}</button>
          <button :disabled="locked" @click="disconnect">{{ $t('cloud__disconnect') }}</button>
        </template>
        <button v-if="state?.phase == 'authorizing'" @click="cancelLogin">{{ $t('cloud__cancel_login') }}</button>
      </div>
    </div>
    <p v-if="error || state?.error" :class="$style.notice" role="alert">{{ error || errorText(state!.error) }}</p>
    <p v-if="lanEnabled" :class="$style.notice">{{ $t('cloud__error_lan_enabled') }}</p>
    <p v-if="state?.phase == 'synced' && !state?.busy" :class="$style.notice" role="status">{{ $t('cloud__synced') }}</p>
    <div v-if="loaded" :class="$style.options">
      <label for="cloud_device">{{ $t('cloud__device') }}</label>
      <input id="cloud_device" v-model="deviceName" maxlength="60" :disabled="locked" @change="configure(state.auto)">
      <label :class="$style.auto"><input type="checkbox" :checked="state.auto" :disabled="locked || !state.connected || lanEnabled" @change="configure(($event.target as HTMLInputElement).checked)">{{ $t('cloud__auto') }}</label>
      <p :class="$style.muted">{{ $t('cloud__auto_hint') }}</p>
    </div>
    <section v-if="state?.conflict" :class="$style.conflict" aria-live="polite">
      <h3>{{ $t('cloud__conflict') }}</h3>
      <p>{{ $t('cloud__conflict_hint') }}</p>
      <div :class="$style.version"><div><strong>{{ $t('cloud__this_device') }}</strong><p>{{ summary(state.conflict!.local) }}</p></div><button :disabled="locked || lanEnabled" @click="resolve('local')">{{ $t('cloud__keep_local') }}</button></div>
      <div v-for="item in state.conflict?.remote ?? []" :key="item.id" :class="$style.version"><div><strong>{{ item.deviceName }}</strong><p>{{ date(item.createdAt) }} · {{ summary(item) }}</p></div><button :disabled="locked || lanEnabled" @click="resolve(item.id)">{{ $t('cloud__use_cloud') }}</button></div>
    </section>
    <section :class="$style.history">
      <header><h3 id="sync_google_history">{{ $t('cloud__history') }}</h3><button :disabled="locked || !state?.connected" @click="perform({ action: 'history' })">{{ $t('cloud__load_history') }}</button></header>
      <p :class="$style.muted">{{ $t('cloud__history_hint') }}</p>
      <p v-if="historyLoaded && !state?.history.length" :class="$style.muted">{{ $t('cloud__history_empty') }}</p>
      <div v-for="item in state?.history ?? []" :key="item.id" :class="$style.version"><div><strong>{{ item.deviceName }}<small v-if="item.head"> · {{ $t('cloud__current') }}</small></strong><p>{{ date(item.createdAt) }} · {{ summary(item) }}</p></div><button :disabled="locked || lanEnabled || !!state?.conflict" @click="restore(item)">{{ $t('cloud__restore') }}</button></div>
    </section>
    <details :class="$style.help" :open="!state?.configured">
      <summary>{{ $t('cloud__setup') }}</summary>
      <ol><li>{{ $t('cloud__setup_1') }}</li><li>{{ $t('cloud__setup_2') }}</li><li>{{ $t('cloud__setup_3') }}</li></ol>
      <button @click="openUrl('https://console.cloud.google.com/apis/library/drive.googleapis.com')">{{ $t('cloud__open_console') }}</button>
      <p>{{ $t('cloud__phone_hint') }}</p>
    </details>
    <p :class="$style.scope">{{ $t('cloud__scope') }}</p>
  </dd>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from '@common/utils/vueTools'
import { openUrl } from '@common/utils/electron'
import { useI18n } from '@renderer/plugins/i18n'
import { dialog } from '@renderer/plugins/Dialog'
import { appSetting } from '@renderer/store/setting'
import { cloudSyncAction } from '@renderer/utils/cloudSync'
import type { CloudCommand, CloudHistoryItem, CloudStatus, CloudSummary } from '@common/types/cloudSync'
import type { Message } from '@root/lang'

const t = useI18n()
const state = shallowRef<CloudStatus>({ configured: false, connected: false, account: '', projectId: '', deviceName: '', auto: false, busy: false, phase: 'idle', error: '', lastSync: 0, history: [], conflict: null })
const loaded = ref(false)
const pending = ref(false)
const confirming = ref(false)
const error = ref('')
const deviceName = ref('')
const historyLoaded = ref(false)
const locked = computed(() => pending.value || confirming.value || state.value.busy)
const lanEnabled = computed(() => appSetting['sync.enable'])
const date = (time: number) => new Date(time).toLocaleString()
const summary = (item: CloudSummary) => t('cloud__counts', { lists: item.lists, tracks: item.tracks, dislikes: item.dislikes })
const errorText = (code: string) => t(`cloud__error_${code}` as keyof Message)
let disposed = false
let generation = 0
const poll = async() => {
  const token = generation
  try {
    const result = await cloudSyncAction({ action: 'status' })
    if (disposed || token != generation) return
    if (!loaded.value) deviceName.value = result.status.deviceName
    loaded.value = true
    state.value = result.status
  } catch { if (!disposed) error.value = t('cloud__error_operation_failed') }
}
const perform = async(command: CloudCommand) => {
  if (locked.value) return
  generation++
  pending.value = true
  error.value = ''
  try {
    const result = await cloudSyncAction(command)
    if (disposed) return
    state.value = result.status
    deviceName.value = result.status.deviceName
    if (command.action == 'history' && result.ok) historyLoaded.value = true
  } catch { if (!disposed) error.value = t('cloud__error_operation_failed') } finally { pending.value = false; generation++ }
}
const configure = async(auto: boolean) => { await perform({ action: 'configure', auto, deviceName: deviceName.value }) }
const cancelLogin = async() => { await cloudSyncAction({ action: 'cancel' }).catch(() => { error.value = t('cloud__error_operation_failed') }) }
const confirmed = async(message: string) => {
  if (locked.value) return false
  confirming.value = true
  try { return await dialog.confirm({ message, confirmButtonText: t('confirm_button_text'), cancelButtonText: t('cancel_button_text') }) } finally { confirming.value = false }
}
const disconnect = async() => { if (await confirmed(t('cloud__disconnect_confirm')) && !disposed) await perform({ action: 'disconnect' }) }
const resolve = async(choice: string) => {
  const token = state.value?.conflict?.token
  if (token && await confirmed(t(choice == 'local' ? 'cloud__keep_confirm' : 'cloud__use_confirm')) && !disposed) await perform({ action: 'resolve', token, choice })
}
const restore = async(item: CloudHistoryItem) => {
  if (await confirmed(t('cloud__restore_confirm', { time: date(item.createdAt), device: item.deviceName })) && !disposed) await perform({ action: 'restore', id: item.id })
}
void poll()
const timer = setInterval(() => { void poll() }, 2000)
onBeforeUnmount(() => { disposed = true; clearInterval(timer); generation++ })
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
.notice { color: var(--color-primary); padding: 12px 0; }
.options { margin: 22px 0; display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 12px 18px; input:not([type=checkbox]) { color: var(--color-font); background: transparent; border: 1px solid var(--color-200); border-radius: 6px; padding: 8px 10px; max-width: 260px; font: inherit; } p { grid-column: 1 / -1; } }
.auto { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; input { accent-color: var(--color-primary); } }
.conflict { border: 1px solid var(--color-primary-alpha-600); border-radius: 12px; padding: 18px; margin: 20px 0; > p { color: var(--color-600); margin-top: 8px; } }
.panel h3 { font-size: 14px; font-weight: 600; }
.version { display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 15px 0; border-bottom: 1px solid var(--color-100); > div { min-width: 0; word-break: break-word; } p { color: var(--color-600); font-size: 11px; margin-top: 4px; } small { font-size: 11px; color: var(--color-primary); } }
.history { margin: 26px 0; > p { margin-top: 10px; } }
.help { margin: 22px 0; summary { color: var(--color-primary); cursor: pointer; } ol { list-style: decimal; padding: 12px 0 12px 22px; color: var(--color-600); li { padding: 4px 0; } } > p { margin-top: 12px; color: var(--color-600); } }
.scope { color: var(--color-600); font-size: 11px; padding: 14px 18px; background: var(--color-primary-alpha-900); border-radius: 8px; }
@media (max-width: 820px) { .version { flex-wrap: wrap; gap: 10px; } .panel .card { padding: 15px; } }
</style>
