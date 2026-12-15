<script setup lang="ts">
import type { SessionMetrics } from '@pi-simple-web/shared/sessions/types/sessions'
import { formatCost } from '@pi-simple-web/shared/utils/status'
import { barY, defineChart, lineY } from '@tanstack/charts'
import { scaleBand } from '@tanstack/charts/scales/band'
import { scaleLinear } from '@tanstack/charts/scales/linear'

const props = defineProps<{ daily: SessionMetrics['daily'] }>()
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })

const definition = computed(() => {
  const days = props.daily.map(day => ({ ...day, label: dateFormat.format(new Date(day.date)) }))
  const peakCost = Math.max(...days.map(day => day.cost)) || 1
  return defineChart({
    marks: [
      barY(days, { x: 'label', y: 'requests', fill: 'var(--ui-primary)', fillOpacity: 0.6 }),
      lineY(days, { x: 'label', y: 'cost', yScale: 'cost', stroke: 'var(--ui-warning)', strokeWidth: 2 }),
    ],
    scales: {
      x: { scale: () => scaleBand<string>().padding(0.25) },
      y: { scale: scaleLinear, grid: true, nice: true },
      cost: {
        channel: 'y',
        side: 'right',
        scale: scaleLinear().domain([0, peakCost]),
        axis: { ticks: { format: formatCost } },
      },
    },
    focus: 'group-x',
    maxFocusDistance: Number.POSITIVE_INFINITY,
    svgAnimation: false,
  })
})
</script>

<template>
  <UCard class="shrink-0" :ui="{ body: 'p-4 sm:p-5' }">
    <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
      <div class="flex items-center gap-2">
        <h2 class="font-semibold text-highlighted">
          Daily usage
        </h2>
        <UBadge color="neutral" variant="subtle" size="sm">
          Last {{ daily.length }} days · UTC
        </UBadge>
        <UTooltip text="Each assistant response counts as a model request. Estimated USD cost includes all recorded usage, including compaction." :ui="{ content: 'max-w-xs', text: 'whitespace-normal' }">
          <UButton icon="i-lucide-info" aria-label="About daily usage" color="neutral" variant="link" size="xs" />
        </UTooltip>
      </div>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted tabular-nums sm:text-sm">
        <span class="flex items-center gap-1.5">
          <span class="size-2.5 rounded-xs bg-primary/60" />
          Requests
        </span>
        <span class="flex items-center gap-1.5">
          <span class="h-0.5 w-3 bg-warning" />
          Est. cost
        </span>
      </div>
    </div>

    <UChart
      class="mt-4"
      :definition="definition"
      :height="200"
      aria-label="Daily model requests (left axis) and estimated cost in USD (right axis)"
    >
      <template #tooltip="{ primaryPoint: { datum } }">
        <div class="space-y-1 tabular-nums">
          <strong>{{ datum.label }}</strong>
          <p>Requests: {{ datum.requests.toLocaleString() }}</p>
          <p>Est. cost: {{ formatCost(datum.cost) }}</p>
        </div>
      </template>
    </UChart>
  </UCard>
</template>
