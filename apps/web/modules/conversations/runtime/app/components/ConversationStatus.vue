<script setup lang="ts">
import type { SessionDetail, SessionStatus } from '@pi-simple-web/shared/sessions/types/sessions'
import { formatTokens } from '@pi-simple-web/shared/utils/status'

defineProps<{ status: SessionStatus, model?: SessionDetail['model'], thinkingLevel?: string }>()
function focusUsagePanel(event: Event) {
  event.preventDefault()
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.focus({ preventScroll: true })
  }
}
</script>

<template>
  <div class="mt-2">
    <ConversationStatusDetails class="hidden sm:block" :status="status" :model="model" :thinking-level="thinkingLevel" />
    <UPopover :content="{ side: 'top', align: 'end', onOpenAutoFocus: focusUsagePanel }">
      <button
        type="button"
        class="flex min-h-8 w-full items-center justify-between gap-1 whitespace-nowrap font-mono text-[0.6875rem] leading-4 text-muted tabular-nums sm:hidden"
        aria-label="Show session usage, model and reasoning details"
      >
        <span>↑{{ formatTokens(status.input) }}</span>
        <span>↓{{ formatTokens(status.output) }}</span>
        <span>${{ status.cost.toFixed(3) }}</span>
        <span :class="status.context?.percent != null && status.context.percent > 90 ? 'text-error' : status.context?.percent != null && status.context.percent > 70 ? 'text-warning' : ''">
          {{ status.context?.percent != null ? `${status.context.percent.toFixed(1)}%` : '?' }}
        </span>
        <span v-if="model" class="min-w-0 truncate">{{ model.modelId }}</span>
        <UIcon name="i-lucide-ellipsis" class="size-4 shrink-0" />
      </button>
      <template #content>
        <ConversationStatusDetails class="w-80 max-w-[calc(100vw-2rem)] p-3" :status="status" :model="model" :thinking-level="thinkingLevel" />
      </template>
    </UPopover>
  </div>
</template>
