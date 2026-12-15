<script setup lang="ts">
import type { SessionMetrics } from '@pi-simple-web/shared/sessions/types/sessions'
import { formatCost } from '@pi-simple-web/shared/utils/status'

const props = defineProps<{ daily: SessionMetrics['daily'] }>()
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
const selected = ref<number>()
const last = computed(() => props.daily.length - 1)
const index = computed(() => selected.value ?? last.value)
const maxRequests = computed(() => Math.max(1, ...props.daily.map(day => day.requests)))
const maxCost = computed(() => Math.max(...props.daily.map(day => day.cost)) || 1)
const points = computed(() => props.daily.map((day, i) => ({
  ...day,
  label: dateFormat.format(new Date(day.date)),
  x: (i + 0.5) * 100 / props.daily.length,
  height: day.requests * 100 / maxRequests.value,
  y: 100 - day.cost * 100 / maxCost.value,
})))
const line = computed(() => points.value.map(point => `${point.x},${point.y}`).join(' '))
const active = computed(() => points.value[index.value]!)
const ticks = computed(() => [0, Math.round(last.value / 2), last.value].map(i => points.value[i]!))

function inspect(event: PointerEvent) {
  const { left, width } = (event.currentTarget as HTMLElement).getBoundingClientRect()
  selected.value = Math.max(0, Math.min(last.value, Math.floor((event.clientX - left) * props.daily.length / width)))
}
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
        <time :datetime="active.date">{{ active.label }}</time>
        <span class="flex items-center gap-1.5">
          <span class="size-2.5 rounded-xs bg-primary/60" />
          Requests <strong class="text-highlighted">{{ active.requests.toLocaleString() }}</strong>
        </span>
        <span class="flex items-center gap-1.5">
          <span class="h-0.5 w-3 bg-warning" />
          Est. cost <strong class="text-highlighted">{{ formatCost(active.cost) }}</strong>
        </span>
      </div>
    </div>

    <div class="mt-6 grid grid-cols-[auto_1fr_auto] gap-x-2 text-xs text-muted tabular-nums">
      <div class="flex flex-col justify-between text-right">
        <span>{{ maxRequests.toLocaleString() }}</span>
        <span>0</span>
      </div>
      <div
        class="relative h-40 min-w-0 cursor-crosshair touch-pan-y rounded-xs outline-primary focus-visible:outline-2"
        role="slider"
        tabindex="0"
        aria-label="Daily requests and estimated cost, UTC"
        :aria-valuemin="0"
        :aria-valuemax="last"
        :aria-valuenow="index"
        :aria-valuetext="`${active.label}: ${active.requests} requests, ${formatCost(active.cost)} estimated cost`"
        @pointermove="inspect"
        @pointerdown="inspect"
        @pointerleave="$event.pointerType === 'mouse' && (selected = undefined)"
        @blur="selected = undefined"
        @keydown.left.prevent="selected = Math.max(0, index - 1)"
        @keydown.down.prevent="selected = Math.max(0, index - 1)"
        @keydown.right.prevent="selected = Math.min(last, index + 1)"
        @keydown.up.prevent="selected = Math.min(last, index + 1)"
        @keydown.home.prevent="selected = 0"
        @keydown.end.prevent="selected = last"
      >
        <svg class="size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0H100 M0 50H100 M0 100H100" class="stroke-default" vector-effect="non-scaling-stroke" />
          <rect
            v-for="(point, i) in points"
            :key="point.date"
            :x="point.x - 35 / daily.length"
            :y="100 - point.height"
            :width="70 / daily.length"
            :height="point.height"
            :class="i === index ? 'fill-primary' : 'fill-primary/50'"
          />
          <polyline :points="line" fill="none" class="stroke-warning" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
        </svg>
        <span class="absolute size-2.5 -translate-1/2 rounded-full bg-warning ring-2 ring-default" :style="{ left: `${active.x}%`, top: `${active.y}%` }" />
      </div>
      <div class="flex flex-col justify-between">
        <span>{{ formatCost(maxCost) }}</span>
        <span>$0</span>
      </div>
      <div class="col-start-2 mt-2 flex justify-between">
        <time v-for="tick in ticks" :key="tick.date" :datetime="tick.date">{{ tick.label }}</time>
      </div>
    </div>
  </UCard>
</template>
