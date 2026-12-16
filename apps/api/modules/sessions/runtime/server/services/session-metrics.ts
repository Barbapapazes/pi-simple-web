import type { MetricRange, MetricTotals, SessionMetrics, UsageRank } from '@pi-simple-web/shared/sessions/types/sessions'
import type { CachedSessionMeta } from './session-usage.ts'
import { addUsage, DAY_MS, emptyUsage } from './session-usage.ts'

function totals(): MetricTotals {
  return { sessions: 0, requests: 0, activeDays: 0, usage: emptyUsage() }
}

function rank(map: Map<string, UsageRank>, name: string, values: Pick<UsageRank, 'cost' | 'requests'>) {
  const row = map.get(name)
  if (row) {
    row.cost += values.cost
    row.requests += values.requests
  }
  else {
    map.set(name, { name, cost: values.cost, requests: values.requests })
  }
}

// Keep both rankings available for instant client-side toggles without sending every workspace.
function leaders(map: Map<string, UsageRank>) {
  const rows = [...map.values()]
  if (rows.length <= 6)
    return rows
  const requests = rows.sort((a, b) => b.requests - a.requests).slice(0, 6)
  const cost = rows.sort((a, b) => b.cost - a.cost).slice(0, 6)
  return [...new Set([...requests, ...cost])]
}

export function calculateSessionMetrics(sessions: CachedSessionMeta[], today: number, range: MetricRange): SessionMetrics {
  let start = today - range + 1
  if (!range) {
    start = today
    for (const { info, daily } of sessions) {
      start = Math.min(start, Math.floor(info.created.getTime() / DAY_MS))
      for (const day of daily.keys())
        start = Math.min(start, day)
    }
    start = Math.max(0, start)
  }
  const days = today - start + 1
  // Bound the series even for multi-year histories. Keep exact daily counts for streaks.
  const interval = days <= 90 ? 1 : Math.max(7, Math.ceil(days / 90))
  const daily = Array.from({ length: Math.ceil(days / interval) }, (_, index) => ({
    date: new Date((start + index * interval) * DAY_MS).toISOString().slice(0, 10),
    sessions: 0,
    messages: 0,
    requests: 0,
    ...emptyUsage(),
  }))
  const current = totals()
  const previous = range ? totals() : null
  const previousActive = new Set<number>()
  const activity = new Map<number, number>()
  const hours = Array.from<number>({ length: 24 }).fill(0)
  const models = new Map<string, UsageRank>()
  const providers = new Map<string, UsageRank>()
  const projects = new Map<string, UsageRank>()
  const tools = new Map<string, number>()
  const expensive: SessionMetrics['expensive'] = []
  const distribution = [0, 0, 0, 0, 0]
  let messages = 0
  let compactions = 0
  let cacheSavings: number | null = null
  const date = new Date(today * DAY_MS)
  const monthStart = today - date.getUTCDate() + 1
  const monthDays = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  let completedCost = 0
  for (const { info, daily: buckets } of sessions) {
    // Count each session once per period it touches, even across midnight.
    const created = Math.floor(info.created.getTime() / DAY_MS)
    const intervals = new Set<number>()
    if (created >= start && created <= today)
      intervals.add(Math.floor((created - start) / interval))
    let prior = created >= start - range && created < start
    let cost = 0
    let requests = 0
    for (const [day, bucket] of buckets) {
      if (day > today)
        continue
      if (day >= monthStart && day < today)
        completedCost += bucket.cost
      if (day < start) {
        if (previous && day >= start - range) {
          prior = true
          previous.requests += bucket.requests
          addUsage(previous.usage, bucket)
          if (bucket.requests)
            previousActive.add(day)
        }
        continue
      }
      const index = Math.floor((day - start) / interval)
      intervals.add(index)
      const point = daily[index]!
      point.messages += bucket.messages
      point.requests += bucket.requests
      addUsage(point, bucket)
      addUsage(current.usage, bucket)
      cost += bucket.cost
      requests += bucket.requests
      messages += bucket.messages
      compactions += bucket.compactions
      if (bucket.savings !== null)
        cacheSavings = (cacheSavings ?? 0) + bucket.savings
      if (bucket.requests)
        activity.set(day, (activity.get(day) ?? 0) + bucket.requests)
      for (const [hour, count] of bucket.hours)
        hours[hour]! += count
      for (const [name, count] of bucket.tools)
        tools.set(name, (tools.get(name) ?? 0) + count)
      for (const [name, model] of bucket.models) {
        rank(models, name, model)
        rank(providers, model.provider, model)
      }
    }
    if (previous && prior)
      previous.sessions++
    if (!intervals.size)
      continue
    for (const index of intervals)
      daily[index]!.sessions++
    current.sessions++
    current.requests += requests
    rank(projects, info.cwd, { requests, cost })
    distribution[cost === 0 ? 0 : cost < 1 ? 1 : cost < 5 ? 2 : cost < 20 ? 3 : 4]!++
    if (cost > 0 && (expensive.length < 5 || cost > expensive[4]!.cost)) {
      expensive.push({ id: info.id, name: (info.name || info.firstMessage).slice(0, 100), cost })
      expensive.sort((a, b) => b.cost - a.cost)
      if (expensive.length > 5)
        expensive.pop()
    }
  }
  if (previous)
    previous.activeDays = previousActive.size
  current.activeDays = activity.size
  let streak = 0
  for (const day of activity.keys()) {
    if (activity.has(day - 1))
      continue
    let end = day + 1
    while (activity.has(end))
      end++
    streak = Math.max(streak, end - day)
  }
  const length = Math.min(days, 365)
  return {
    ...current,
    previous,
    daily,
    interval,
    days,
    hours,
    streak,
    messages,
    compactions,
    cacheSavings,
    expensive,
    distribution,
    activity: Array.from({ length }, (_, i) => activity.get(today - length + i + 1) ?? 0),
    models: leaders(models),
    providers: leaders(providers),
    projects: leaders(projects),
    tools: Array.from(tools, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 6),
    projection: today > monthStart ? completedCost * monthDays / (today - monthStart) : null,
    workspaces: projects.size - Number(projects.has('')),
    sessionsPerDay: current.sessions / days,
    missingUsage: 0,
  }
}
