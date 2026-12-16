<script setup lang="ts">
import type { SessionMetrics } from '@pi-simple-web/shared/sessions/types/sessions'
import { formatCost, formatTokens } from '@pi-simple-web/shared/utils/status'
import { areaY, barY, defineChart, dot, lineY } from '@tanstack/charts'
import { scaleBand } from '@tanstack/charts/scales/band'
import { scaleLinear } from '@tanstack/charts/scales/linear'

const props = defineProps<{ metrics: SessionMetrics }>()
const modes = ['Requests', 'Sessions vs messages', 'Tokens', 'Cache hit', 'Cumulative cost'] as const
const mode = ref<typeof modes[number]>('Requests')
const averageFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const series = [
  { key: 'input', label: 'Input', color: 'var(--ui-primary)' },
  { key: 'output', label: 'Output', color: 'var(--ui-info)' },
  { key: 'cacheRead', label: 'Cache read', color: 'var(--ui-warning)' },
  { key: 'cacheWrite', label: 'Cache write', color: 'var(--ui-error)' },
] as const
const days = computed(() => {
  const formatter = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: props.metrics.days > 365 ? 'numeric' : undefined, timeZone: 'UTC' })
  let cumulative = 0
  return props.metrics.daily.map((day) => {
    cumulative += day.cost
    const prompt = day.input + day.cacheRead + day.cacheWrite
    return {
      ...day,
      label: formatter.format(new Date(day.date)),
      cumulative,
      hit: prompt ? day.cacheRead / prompt * 100 : null,
      messagesPerSession: day.sessions ? day.messages / day.sessions : null,
    }
  })
})
const definition = computed(() => {
  const rows = days.value
  const primary = 'var(--ui-primary)'
  const requests = mode.value === 'Requests'
  const sessions = mode.value === 'Sessions vs messages'
  const marks = requests || sessions
    ? [
        barY(rows, { x: 'label', y: sessions ? 'sessions' : 'requests', fill: primary, fillOpacity: 0.6 }),
        lineY(rows, { x: 'label', y: sessions ? 'messages' : 'cost', yScale: 'secondary', stroke: 'var(--ui-warning)', strokeWidth: 2 }),
        ...(sessions
          ? [
              lineY(rows, { x: 'label', y: 'messagesPerSession', stroke: 'var(--ui-info)', strokeWidth: 2 }),
              dot(rows.filter(row => row.messagesPerSession !== null), { x: 'label', y: 'messagesPerSession', fill: 'var(--ui-info)', r: 2.5 }),
            ]
          : []),
      ]
    : mode.value === 'Tokens'
      ? [barY(rows.flatMap(row => series.map(s => ({ ...row, key: s.key, value: row[s.key], color: s.color }))), {
          x: 'label',
          y: 'value',
          z: 'key',
          fill: row => row.color,
        })]
      : mode.value === 'Cache hit'
        ? [
            lineY(rows, { x: 'label', y: 'hit', stroke: primary, strokeWidth: 2 }),
            dot(rows.filter(row => row.hit !== null), { x: 'label', y: 'hit', fill: primary, r: 3 }),
          ]
        : [areaY(rows, { x: 'label', y: 'cumulative', fill: primary, fillOpacity: 0.2 }), lineY(rows, { x: 'label', y: 'cumulative', stroke: primary })]
  const format = mode.value === 'Cumulative cost' ? formatCost : mode.value === 'Cache hit' ? (v: number) => `${v}%` : formatTokens
  return defineChart({
    marks,
    scales: {
      x: { scale: () => scaleBand<string>().padding(0.25) },
      y: { scale: mode.value === 'Cache hit' ? scaleLinear().domain([0, 100]) : scaleLinear, grid: true, nice: true, axis: { ticks: { format } } },
      ...((requests || sessions) && { secondary: {
        channel: 'y' as const,
        side: 'right' as const,
        scale: scaleLinear().domain([0, Math.max(...rows.map(day => sessions ? day.messages : day.cost)) || 1]),
        axis: { ticks: { format: sessions ? formatTokens : formatCost } },
      } }),
    },
    focus: 'group-x',
    maxFocusDistance: Number.POSITIVE_INFINITY,
    svgAnimation: false,
  })
})
</script>

<template>
  <UCard class="shrink-0" :ui="{ body: 'p-4 sm:p-5' }">
    <div class="flex flex-wrap items-center justify-between gap-3 text-sm">
      <h3 class="font-semibold text-highlighted">
        {{ metrics.interval === 1 ? 'Daily usage' : `Usage · ${metrics.interval}-day intervals by start date` }}
      </h3>
      <div class="flex flex-wrap gap-1">
        <UButton v-for="item in modes" :key="item" size="xs" color="neutral" :variant="mode === item ? 'subtle' : 'ghost'" :aria-pressed="mode === item" @click="mode = item">
          {{ item }}
        </UButton>
      </div>
    </div>
    <div class="mt-2 flex flex-wrap gap-3 text-xs text-muted">
      <template v-if="mode === 'Tokens'">
        <span v-for="s in series" :key="s.key" class="flex items-center gap-1"><span class="size-2 rounded-xs" :style="{ background: s.color }" />{{ s.label }}</span>
      </template>
      <template v-else-if="mode === 'Requests'">
        <span class="flex items-center gap-1"><span class="size-2 rounded-xs bg-primary/60" />Requests</span>
        <span class="flex items-center gap-1"><span class="h-0.5 w-3 bg-warning" />Est. cost</span>
      </template>
      <template v-else-if="mode === 'Sessions vs messages'">
        <span class="flex items-center gap-1"><span class="size-2 rounded-xs bg-primary/60" />Sessions (left)</span>
        <span class="flex items-center gap-1"><span class="h-0.5 w-3 bg-info" />Avg. messages/session (left)</span>
        <span class="flex items-center gap-1"><span class="h-0.5 w-3 bg-warning" />Messages (right)</span>
      </template>
      <span v-else>{{ mode === 'Cache hit' ? 'Cache reads as a share of prompt tokens' : 'Running estimated cost over this period (USD)' }}</span>
    </div>
    <UChart :key="mode" class="mt-4" :definition="definition" :height="200" :aria-label="mode">
      <template #tooltip="{ primaryPoint: { datum } }">
        <div class="space-y-1 tabular-nums">
          <strong>{{ datum.label }}</strong>
          <template v-if="mode === 'Tokens'">
            <p v-for="s in series" :key="s.key">
              {{ s.label }}: {{ datum[s.key].toLocaleString() }}
            </p>
          </template>
          <p v-else-if="mode === 'Cache hit'">
            {{ datum.hit == null ? 'No prompt tokens' : `${datum.hit.toFixed(1)}%` }}
          </p>
          <p v-else-if="mode === 'Cumulative cost'">
            {{ formatCost(datum.cumulative) }}
          </p>
          <template v-else-if="mode === 'Sessions vs messages'">
            <p>Sessions: {{ datum.sessions.toLocaleString() }}</p>
            <p>Messages: {{ datum.messages.toLocaleString() }}</p>
            <p>Avg. messages/session: {{ datum.messagesPerSession == null ? '—' : averageFormat.format(datum.messagesPerSession) }}</p>
          </template>
          <template v-else>
            <p>Requests: {{ datum.requests.toLocaleString() }}</p>
            <p>Est. cost: {{ formatCost(datum.cost) }}</p>
          </template>
        </div>
      </template>
    </UChart>
  </UCard>
</template>
