import type { MetricRange, SessionMetrics } from '@pi-simple-web/shared/sessions/types/sessions'

export function useSessionMetrics(range: Ref<MetricRange>) {
  const apiBase = useRuntimeConfig().public.apiBase
  return useQuery({
    key: () => ['sessions', 'metrics', new Date().toISOString().slice(0, 10), range.value],
    query: () => $fetch<SessionMetrics>('/api/sessions/metrics', { baseURL: apiBase, credentials: 'include', query: { days: range.value } }),
    placeholderData: previous => previous,
    staleTime: 24 * 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
  })
}
