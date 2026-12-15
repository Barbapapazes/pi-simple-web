<script setup lang="ts">
import type { SessionMetrics, UsageRank } from '@pi-simple-web/shared/sessions/types/sessions'
import { formatCost } from '@pi-simple-web/shared/utils/status'

const props = defineProps<{ metrics: SessionMetrics }>()
const sort = ref<'requests' | 'cost'>('requests')
const groups = computed(() => {
  const m = props.metrics
  function usage(title: string, data: UsageRank[]) {
    const key = sort.value
    const rows = [...data].sort((a, b) => b[key] - a[key]).slice(0, 6)
    return {
      title,
      rows: rows.map(row => ({
        name: row.name || 'Unknown',
        value: row[key],
        label: `${row.requests.toLocaleString()} · ${formatCost(row.cost)}`,
      })),
    }
  }
  return [
    usage('Models', m.models),
    usage('Workspaces', m.projects),
    usage('Providers', m.providers),
    { title: 'Tool calls', rows: m.tools.slice(0, 6).map(row => ({ name: row.name, value: row.count, label: row.count.toLocaleString() })) },
    { title: 'Sessions by estimated cost', rows: ['$0', 'Under $1', '$1 to <$5', '$5 to <$20', '$20+'].map((name, i) => ({ name, value: m.distribution[i]!, label: m.distribution[i]!.toLocaleString() })) },
  ].map(group => ({ ...group, max: Math.max(...group.rows.map(row => row.value)) || 1 }))
})
const heatmap = computed(() => {
  const { activity, daily, days } = props.metrics
  const first = Date.parse(daily[0]!.date) + (days - activity.length) * 86_400_000
  const max = Math.max(1, ...activity)
  return activity.map((count, i) => ({
    title: `${new Date(first + i * 86_400_000).toISOString().slice(0, 10)} · ${count} requests`,
    opacity: count ? 0.25 + 0.75 * Math.sqrt(count / max) : 0,
    row: i ? undefined : (new Date(first).getUTCDay() + 6) % 7 + 1,
  }))
})
const peak = computed(() => Math.max(1, ...props.metrics.hours))
</script>

<template>
  <div class="space-y-4 text-sm">
    <section class="overflow-hidden rounded-lg border border-default p-4">
      <h3 class="font-semibold text-highlighted">
        Request activity · Last {{ metrics.activity.length }} days
      </h3>
      <div class="mt-3 flex gap-2 overflow-x-auto text-xs text-muted">
        <div class="grid grid-rows-7 gap-1 leading-3">
          <span class="row-start-1">Mon</span><span class="row-start-3">Wed</span><span class="row-start-5">Fri</span><span class="row-start-7">Sun</span>
        </div>
        <div class="grid grid-flow-col grid-rows-7 gap-1">
          <div v-for="day in heatmap" :key="day.title" :title="day.title" class="size-3 rounded-xs bg-elevated" :style="{ gridRowStart: day.row }">
            <div class="size-full rounded-xs bg-primary" :style="{ opacity: day.opacity }" />
            <span class="sr-only">{{ day.title }}</span>
          </div>
        </div>
      </div>
      <h3 class="mt-6 font-semibold text-highlighted">
        Requests by hour · UTC
      </h3>
      <div class="mt-3 grid grid-cols-24 gap-1 text-center text-xs text-muted">
        <div v-for="(count, hour) in metrics.hours" :key="hour" :title="`${hour}:00 · ${count} requests`">
          <div class="flex h-20 items-end rounded-xs bg-elevated">
            <div class="w-full rounded-xs bg-primary/75" :style="{ height: `${count * 100 / peak}%` }" />
          </div>
          <span class="sr-only">{{ hour }}:00 · {{ count }} requests</span>
          <span v-if="hour % 3 === 0" aria-hidden="true">{{ hour }}</span>
        </div>
      </div>
    </section>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-xs text-muted">
        Top six by rank · Requests and estimated cost
      </p>
      <UFieldGroup>
        <UButton v-for="key in (['requests', 'cost'] as const)" :key="key" color="neutral" size="xs" :variant="sort === key ? 'solid' : 'outline'" :aria-pressed="sort === key" @click="sort = key">
          Rank by {{ key }}
        </UButton>
      </UFieldGroup>
    </div>
    <div class="grid gap-4 lg:grid-cols-2">
      <section v-for="group in groups" :key="group.title" class="min-w-0 space-y-3 rounded-lg border border-default p-4">
        <h3 class="font-semibold text-highlighted">
          {{ group.title }}
        </h3>
        <p v-if="!group.rows.length" class="text-muted">
          No activity recorded
        </p>
        <div v-for="row in group.rows" :key="row.name">
          <div class="flex justify-between gap-3 text-xs">
            <span class="truncate" :title="row.name">{{ row.name }}</span>
            <span class="shrink-0 text-muted tabular-nums">{{ row.label }}</span>
          </div>
          <div class="mt-1 h-1 rounded-full bg-elevated">
            <div class="h-full rounded-full bg-primary/75" :style="{ width: `${row.value * 100 / group.max}%` }" />
          </div>
        </div>
      </section>
      <section class="min-w-0 space-y-3 rounded-lg border border-default p-4">
        <h3 class="font-semibold text-highlighted">
          Most expensive sessions
        </h3>
        <p v-if="!metrics.expensive.length" class="text-muted">
          No costs recorded
        </p>
        <NuxtLink v-for="session in metrics.expensive" :key="session.id" :to="`/sessions/${encodeURIComponent(session.id)}`" class="flex justify-between gap-3 hover:text-primary">
          <span class="truncate">{{ session.name }}</span><span class="tabular-nums">{{ formatCost(session.cost) }}</span>
        </NuxtLink>
      </section>
    </div>
  </div>
</template>
