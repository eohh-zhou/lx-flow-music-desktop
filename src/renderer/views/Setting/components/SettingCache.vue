<template>
  <dt id="cache">{{ $t('cache__title') }}</dt>
  <dd :class="$style.panel" :aria-busy="loading || busy">
    <header :class="$style.heading">
      <p>{{ $t('cache__intro') }}</p>
      <button type="button" :disabled="loading || busy" @click="refresh">{{ $t(loading ? 'cache__loading' : 'cache__refresh') }}</button>
    </header>
    <p v-if="error" :class="$style.notice" role="alert">{{ error }}</p>
    <p v-if="message" :class="$style.notice" role="status">{{ message }}</p>
    <section :class="$style.summary" :aria-label="$t('cache__usage')">
      <div><span>{{ $t('cache__resources') }}</span><strong>{{ size(snapshot.resources?.bytes) }}</strong><small>{{ $t('cache__resource_size') }}</small></div>
      <div><span>{{ $t('cache__metadata') }}</span><strong>{{ size(metadataBytes) }}</strong><small>{{ $t('cache__metadata_size') }}</small></div>
    </section>

    <section :class="$style.policy">
      <div><h3 id="cache_policy">{{ $t('cache__limit') }}</h3><p>{{ $t('cache__limit_hint') }}</p></div>
      <select id="cache_limit" :value="savedLimit" :disabled="busy || loading || !policy || policy?.external" :aria-label="$t('cache__limit')" @change="savePolicy">
        <option v-for="limit in resourceCacheLimits" :key="limit" :value="limit">{{ limitLabel(limit) }}</option>
      </select>
      <p v-if="policy" :class="$style.policyState" role="status">{{ policy?.external ? $t('cache__external') : $t('cache__active_limit', { limit: limitLabel(policy?.activeLimitMB ?? 0) }) }}<span v-if="needsRestart"> · {{ $t('cache__restart') }}</span></p>
    </section>

    <div :class="$style.sectionHeading"><h3 id="cache_categories">{{ $t('cache__categories') }}</h3><button type="button" :disabled="loading || busy || !hasCache" @click="clear('all')">{{ $t('cache__clear_all') }}</button></div>
    <ul :class="$style.rows">
      <li v-for="item in rows" :id="`cache_${item.id}`" :key="item.id">
        <div :class="$style.rowText"><h4>{{ item.title }}</h4><p>{{ item.policy }}</p></div>
        <div :class="$style.rowSize"><strong>{{ size(snapshot[item.id]?.bytes) }}</strong><small v-if="item.id != 'resources' && snapshot[item.id]">{{ $t('cache__entries', { count: snapshot[item.id]!.count }) }}</small></div>
        <button type="button" :disabled="loading || busy || !canClear(item.id)" :aria-label="$t('cache__clear_named', { name: item.title })" @click="clear(item.id)">{{ $t('cache__clear') }}</button>
      </li>
    </ul>
    <p :class="$style.footnote">{{ $t('cache__measurement') }}</p>
    <details :class="$style.rules"><summary id="cache_rules">{{ $t('cache__rules') }}</summary><p>{{ $t('cache__memory_rule') }}</p><p>{{ $t('cache__listening_rule') }}</p></details>
    <p :class="$style.protected">{{ $t('cache__protected') }}</p>
  </dd>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from '@common/utils/vueTools'
import { normalizeResourceCacheLimit, resourceCacheLimits } from '@common/types/cache'
import type { ResourceCachePolicy } from '@common/types/cache'
import { useI18n } from '@renderer/plugins/i18n'
import { dialog } from '@renderer/plugins/Dialog'
import { appSetting } from '@renderer/store/setting'
import { updateSetting } from '@renderer/utils/ipc'
import { sizeFormate } from '@common/utils/common'
import { cacheCategories, clearCacheCategory, getCacheOverview, getRecommendationUsage } from '@renderer/utils/cache'
import type { CacheCategory, CacheSnapshot } from '@renderer/utils/cache'

const t = useI18n()
const snapshot = shallowRef<CacheSnapshot>({ resources: null, urls: null, lyrics: null, matches: null, software: null, ai: null })
const policy = shallowRef<ResourceCachePolicy | null>(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const message = ref('')
let revision = 0
let disposed = false
const savedLimit = computed(() => normalizeResourceCacheLimit(appSetting['cache.resourceLimitMB']))
const needsRestart = computed(() => policy.value && !policy.value.external && savedLimit.value != policy.value.activeLimitMB)
const limitLabel = (limit: number) => limit ? `${limit} MB` : t('cache__automatic')
const size = (bytes?: number | null) => bytes == null ? '—' : sizeFormate(bytes)
const canClear = (id: CacheCategory) => {
  const usage = snapshot.value[id]
  return !!usage && (id == 'resources' ? usage.bytes > 0 : usage.count > 0)
}
const hasCache = computed(() => cacheCategories.some(canClear))
const metadataBytes = computed(() => {
  const data = cacheCategories.filter(id => id != 'resources').map(id => snapshot.value[id])
  return data.some(item => !item) ? null : data.reduce((sum, item) => sum + item!.bytes, 0)
})
const rows = computed(() => cacheCategories.map(id => ({ id, title: t(`cache__${id}`), policy: t(`cache__${id}_policy`) })))

const refresh = async() => {
  const token = ++revision
  loading.value = true
  error.value = ''
  try {
    const result = await getCacheOverview()
    if (disposed || token != revision) return
    policy.value = result.policy
    snapshot.value = {
      resources: result.resources == null ? null : { bytes: result.resources, count: 0 },
      urls: result.database?.urls ?? null,
      lyrics: result.database?.lyrics ?? null,
      matches: result.database?.matches ?? null,
      ...getRecommendationUsage(),
    }
    if (cacheCategories.some(id => !snapshot.value[id])) error.value = t('cache__read_error')
  } catch {
    if (!disposed && token == revision) {
      policy.value = null
      snapshot.value = { resources: null, urls: null, lyrics: null, matches: null, ...getRecommendationUsage() }
      error.value = t('cache__read_error')
    }
  } finally { if (!disposed && token == revision) loading.value = false }
}

const clear = async(id: CacheCategory | 'all') => {
  if (busy.value || loading.value) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const targets = id == 'all' ? cacheCategories.filter(canClear) : [id]
    const names = targets.map(target => t(`cache__${target}`)).join('、')
    if (!targets.length || !await dialog.confirm({ message: t('cache__confirm', { names }), confirmButtonText: t('cache__clear'), cancelButtonText: t('cancel_button_text') }) || disposed) return
    const failures: string[] = []
    for (const target of targets) {
      try { await clearCacheCategory(target) } catch { failures.push(t(`cache__${target}`)) }
    }
    if (disposed) return
    await refresh()
    if (disposed) return
    if (failures.length) error.value = t('cache__clear_error', { names: failures.join('、') })
    else message.value = t('cache__cleared')
  } catch { if (!disposed) error.value = t('cache__operation_error') } finally { if (!disposed) busy.value = false }
}
const savePolicy = async(event: Event) => {
  const select = event.target as HTMLSelectElement
  const limit = normalizeResourceCacheLimit(Number(select.value))
  if (busy.value || loading.value || !policy.value || policy.value.external) { select.value = String(savedLimit.value); return }
  busy.value = true
  message.value = ''
  error.value = ''
  try {
    await updateSetting({ 'cache.resourceLimitMB': limit })
    if (!disposed) message.value = t('cache__policy_saved')
  } catch { if (!disposed) { select.value = String(savedLimit.value); error.value = t('cache__operation_error') } } finally { if (!disposed) busy.value = false }
}
void refresh()
onBeforeUnmount(() => { disposed = true; revision++ })
</script>

<style lang="less" module>
.panel { padding: 0 8px; }
.heading { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin: 20px 0; p { color: var(--color-600); line-height: 1.8; font-size: 12px; } }
.panel button { border: 1px solid var(--color-primary-alpha-600); border-radius: 7px; padding: 7px 13px; color: var(--color-primary); background: transparent; cursor: pointer; font: inherit; font-size: 12px; white-space: nowrap; &:disabled { opacity: .45; cursor: default; } }
.panel button:focus-visible, .panel select:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 3px; }
.summary { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin: 20px 0 24px; > div { padding: 22px; border-radius: 13px; border: 1px solid var(--color-100); background: var(--color-primary-alpha-900); display: flex; flex-direction: column; gap: 10px; } span { font-size: 12px; color: var(--color-600); } strong { font-size: 29px; font-weight: 600; font-variant-numeric: tabular-nums; } small { font-size: 11px; color: var(--color-500); line-height: 1.5; } }
.policy { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 10px 22px; border: 1px solid var(--color-100); border-radius: 12px; padding: 20px; h3 { margin: 0 0 8px; font-size: 14px; font-weight: 600; } p { line-height: 1.8; color: var(--color-600); font-size: 11px; } select { max-width: 250px; padding: 9px 12px; border-radius: 7px; border: 1px solid var(--color-200); color: var(--color-font); background: var(--color-content-background); font: inherit; font-size: 12px; } }
.policyState { grid-column: 1 / -1; span { color: var(--color-primary); } }
.panel .sectionHeading { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin: 28px 0 4px; padding: 0; h3 { margin: 0; font-size: 14px; font-weight: 600; } }
.rows li { display: flex; align-items: center; gap: 18px; padding: 19px 0; border-bottom: 1px solid var(--color-100); }
.rowText { flex: 1; min-width: 0; h4 { font-size: 13px; font-weight: 600; } p { font-size: 11px; color: var(--color-600); line-height: 1.7; margin-top: 7px; } }
.rowSize { flex: none; text-align: right; min-width: 80px; strong { font-size: 14px; font-weight: 500; font-variant-numeric: tabular-nums; } small { display: block; font-size: 10px; color: var(--color-500); margin-top: 6px; } }
.footnote, .protected, .rules p { font-size: 11px; line-height: 1.8; color: var(--color-600); margin-top: 14px; }
.rules { margin-top: 24px; summary { font-size: 12px; cursor: pointer; color: var(--color-primary); } }
.protected { padding: 15px 18px; border-radius: 9px; background: var(--color-primary-alpha-900); }
.notice { padding: 12px 0; font-size: 12px; color: var(--color-primary); line-height: 1.7; }
@media (max-width: 820px) { .policy { grid-template-columns: 1fr; select { width: 100%; max-width: none; } } .summary { gap: 10px; > div { padding: 15px; } strong { font-size: 24px; } } .rows li { flex-wrap: wrap; gap: 10px; } .rowText { flex-basis: 100%; } .rowSize { text-align: left; margin-right: auto; } }
</style>
