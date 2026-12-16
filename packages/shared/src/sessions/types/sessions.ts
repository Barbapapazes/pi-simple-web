import type { ConversationEntry } from '@pi-simple-web/shared/types/conversation'

export interface SessionUsage {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cost: number
}

export const sessionKinds = ['chat', 'review', 'comment', 'issue', 'conflict', 'dependencies', 'mention'] as const
export type SessionKind = typeof sessionKinds[number]

export interface SessionSummary {
  kind?: SessionKind
  id: string
  name?: string
  cwd: string
  created: string
  modified: string
  messageCount: number
  firstMessage: string
  usage: SessionUsage | null
}

export interface SessionPage {
  items: SessionSummary[]
  nextOffset: number | null
  total: number
}

export const metricRanges = [7, 30, 90, 365, 0] as const
export type MetricRange = typeof metricRanges[number]

export interface MetricTotals {
  sessions: number
  requests: number
  activeDays: number
  usage: SessionUsage
}

export interface UsageRank {
  name: string
  requests: number
  cost: number
}

export interface SessionMetrics extends MetricTotals {
  daily: (SessionUsage & { date: string, sessions: number, messages: number, requests: number })[]
  interval: number
  days: number
  previous: MetricTotals | null
  activity: number[]
  hours: number[]
  streak: number
  models: UsageRank[]
  providers: UsageRank[]
  projects: UsageRank[]
  tools: { name: string, count: number }[]
  expensive: { id: string, name: string, cost: number }[]
  distribution: number[]
  compactions: number
  cacheSavings: number | null
  projection: number | null
  workspaces: number
  sessionsPerDay: number
  messages: number
  missingUsage: number
}

export interface SessionStatus {
  workspace: string
  gitBranch: string | null
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cacheHitRate: number | null
  cost: number
  context: { tokens: number | null, contextWindow: number, percent: number | null } | null
  autoCompaction: boolean
  subscription: boolean
}

export interface SessionDetail extends SessionSummary {
  version: string
  model: { provider: string, modelId: string } | null
  thinkingLevel: string
  leafId: string | null
  entryCount: number
  status: SessionStatus
  branch: ConversationEntry[]
}
