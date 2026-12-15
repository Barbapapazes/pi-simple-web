<script setup lang="ts">
import type { SessionKind } from '@pi-simple-web/shared/sessions/types/sessions'

const props = defineProps<{ kind?: SessionKind }>()
const kinds = {
  chat: { icon: 'i-lucide-message-square', label: 'Chat' },
  review: { icon: 'i-lucide-git-pull-request', label: 'Pull request review' },
  comment: { icon: 'i-lucide-message-square-reply', label: 'Review comment' },
  issue: { icon: 'i-lucide-circle-dot', label: 'Issue' },
  conflict: { icon: 'i-lucide-git-merge', label: 'Merge conflict' },
  dependencies: { icon: 'i-lucide-package', label: 'Dependency updates' },
  mention: { icon: 'i-lucide-at-sign', label: 'Mention' },
} satisfies Record<SessionKind, { icon: string, label: string }>
const item = computed(() => kinds[props.kind ?? 'chat'])
</script>

<template>
  <span class="inline-flex shrink-0 align-middle" :title="item.label">
    <UIcon :name="item.icon" class="size-4 opacity-60" />
    <span class="sr-only">{{ item.label }}: </span>
  </span>
</template>
