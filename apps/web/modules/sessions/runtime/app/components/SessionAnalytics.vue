<script setup lang="ts">
import type { MetricTotals, SessionMetrics } from '@pi-simple-web/shared/sessions/types/sessions'
import { formatCost, formatTokens } from '@pi-simple-web/shared/utils/status'

const props = defineProps<{ metrics: SessionMetrics }>()
const expanded = ref(false)
function values({ sessions, requests, usage, activeDays }: MetricTotals) {
  const prompt = usage.input + usage.cacheRead + usage.cacheWrite
  return { sessions, requests, cost: usage.cost, tokens: prompt + usage.output, hit: prompt ? usage.cacheRead * 100 / prompt : null, activeDays }
}
function change(value: number | null, base: number | null | undefined, points: boolean) {
  if (value == null || base == null)
    return '—'
  if (!points && !base)
    return value ? 'New' : 'No change'
  const delta = points ? value - base : (value - base) * 100 / base
  return `${delta > 0 ? '+' : ''}${delta.toFixed(1)}${points ? ' pp' : '%'}`
}
const stats = computed(() => {
  const m = props.metrics
  const now = values(m)
  const prev = m.previous && values(m.previous)
  const cards = [
    ['sessions', 'Sessions', now.sessions.toLocaleString()],
    ['requests', 'Model requests', now.requests.toLocaleString()],
    ['cost', 'Estimated cost', formatCost(now.cost)],
    ['tokens', 'Total tokens', formatTokens(now.tokens)],
    ['hit', 'Cache hit rate', now.hit === null ? '—' : `${now.hit.toFixed(1)}%`],
    ['activeDays', 'Active days', `${now.activeDays} / ${m.days}`],
  ] as const
  return cards.map(([key, label, value]) => ({ label, value, delta: change(now[key], prev?.[key], key === 'hit') }))
})
const details = computed(() => {
  const m = props.metrics
  const u = m.usage
  return [
    ['Messages', m.messages.toLocaleString()],
    ['Workspaces', m.workspaces.toLocaleString()],
    ['Longest streak', `${m.streak} days`],
    ['Sessions / day', m.sessionsPerDay.toFixed(1)],
    ['Requests / session', m.sessions ? (m.requests / m.sessions).toFixed(1) : '—'],
    ['Compactions', m.compactions.toLocaleString()],
    ['Input', formatTokens(u.input)],
    ['Output', formatTokens(u.output)],
    ['Cache read / write', `${formatTokens(u.cacheRead)} / ${formatTokens(u.cacheWrite)}`],
    ['Cost / session', m.sessions ? formatCost(u.cost / m.sessions) : '—'],
    ['Cost / request', m.requests ? formatCost(u.cost / m.requests) : '—'],
    ['Est. cache savings', m.cacheSavings === null ? '—' : formatCost(m.cacheSavings)],
    ['Current month forecast', m.projection === null ? '—' : formatCost(m.projection)],
  ]
})
</script>

<template>
  <div class="min-w-0 shrink-0 space-y-4">
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4">
      <div v-for="stat in stats" :key="stat.label" class="min-w-0 rounded-lg border border-default p-3 sm:p-5">
        <p class="text-sm text-muted">
          {{ stat.label }}
        </p>
        <div class="mt-2 flex flex-wrap items-baseline justify-between gap-1 tabular-nums">
          <span class="text-xl font-semibold tracking-tight wrap-anywhere text-highlighted sm:text-3xl">{{ stat.value }}</span>
          <span v-if="metrics.previous" class="text-xs text-muted">{{ stat.delta }}</span>
        </div>
      </div>
    </div>
    <p class="text-xs text-muted">
      <template v-if="metrics.previous">
        Compared with the preceding {{ metrics.days }} days.
      </template>
      Sessions count once per period with creation or activity. Each assistant response counts as a request. Active days require a request.
    </p>
    <SessionUsageChart :metrics="metrics" />
    <UButton block color="neutral" variant="outline" :trailing-icon="expanded ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" :aria-expanded="expanded" @click="expanded = !expanded">
      {{ expanded ? 'Hide' : 'Show' }} breakdowns, activity and costs
    </UButton>
    <template v-if="expanded">
      <dl class="grid grid-cols-2 gap-4 rounded-lg border border-default p-4 text-sm sm:grid-cols-3 xl:grid-cols-5">
        <div v-for="[label, value] in details" :key="label">
          <dt class="text-muted">
            {{ label }}
          </dt>
          <dd class="font-semibold text-highlighted tabular-nums">
            {{ value }}
          </dd>
        </div>
      </dl>
      <p class="text-xs text-muted">
        Costs are API estimates including compaction, not subscription charges. Savings compare priced cache reads and writes with uncached input on the same request, excluding incomplete pricing. The forecast uses completed UTC days this calendar month regardless of period.
      </p>
      <LazySessionBreakdowns :metrics="metrics" />
    </template>
  </div>
</template>
