import assert from 'node:assert/strict'
import { statSync } from 'node:fs'
import { test } from 'node:test'
import { calculateSessionMetrics } from '../apps/api/modules/sessions/runtime/server/services/session-metrics.ts'
import { DAY_MS, parseSessionMetadata } from '../apps/api/modules/sessions/runtime/server/services/session-usage.ts'

const today = Date.parse('2026-04-11T00:00:00Z') / DAY_MS
const stats = statSync(import.meta.filename)
function session(id: string, days: number[]) {
  const entries = [
    { type: 'session', id, cwd: '/app', timestamp: new Date((today - days[0]!) * DAY_MS).toISOString() },
    ...days.map(offset => ({
      type: 'message',
      message: {
        role: 'assistant',
        timestamp: (today - offset) * DAY_MS + 3_600_000,
        model: 'model',
        provider: 'provider',
        content: [{ type: 'toolCall', name: 'read' }],
        usage: { input: 10, output: 1, cacheRead: 20, cacheWrite: 10, cost: { total: 4, input: 1, cacheRead: 0.5, cacheWrite: 1.5 } },
      },
    })),
    { type: 'compaction', timestamp: new Date(today * DAY_MS).toISOString(), usage: { input: 5, cacheRead: 100, cost: { total: 1 } } },
  ]
  return parseSessionMetadata(entries.map(entry => JSON.stringify(entry)).join('\n'), id, stats)!
}

test('range metrics split long sessions, include today and compare the prior non-overlapping period', () => {
  const meta = session('one', [14, 13, 7, 6, 2, 1, 0, 0])
  const m = calculateSessionMetrics([meta], today, 7)
  assert.equal(m.sessions, 1)
  assert.equal(m.previous?.sessions, 1)
  assert.equal(m.previous?.requests, 2)
  assert.equal(m.previous?.activeDays, 2)
  assert.equal(m.previous?.usage.cost, 8)
  assert.equal(m.requests, 5)
  assert.equal(m.activeDays, 4)
  assert.equal(m.streak, 3)
  assert.deepEqual(m.activity, [1, 0, 0, 0, 1, 1, 2])
  assert.equal(m.hours[1], 5)
  assert.equal(m.compactions, 1)
  assert.equal(m.cacheSavings, 5)
  assert.equal(m.projection, 48) // Four $4 requests over ten complete days, projected over April.
  assert.deepEqual(m.usage, { input: 55, output: 5, cacheRead: 200, cacheWrite: 50, cost: 21 })
  assert.deepEqual(m.tools, [{ name: 'read', count: 5 }])
  assert.deepEqual(m.projects, [{ name: '/app', cost: 21, requests: 5 }])
  assert.deepEqual(m.models[0], { name: 'provider / model', cost: 20, requests: 5 })
  assert.deepEqual(m.providers[1], { name: 'Unknown', cost: 1, requests: 0 })
  assert.deepEqual(m.distribution, [0, 0, 0, 0, 1])
  assert.equal(m.expensive[0]?.cost, 21)
  assert.equal(calculateSessionMetrics([meta], today, 0).usage.cost, meta.usage.cost)
})

test('daily sessions count each session once per UTC day it touches', () => {
  const m = calculateSessionMetrics([
    session('continued', [8, 6, 0, 0]),
    session('new', [1, 0]),
  ], today, 7)
  assert.deepEqual(m.daily.map(day => day.sessions), [1, 0, 0, 0, 0, 1, 2])
  assert.deepEqual(m.daily.map(day => day.messages), [1, 0, 0, 0, 0, 1, 3])
})

test('multi-year series stay bounded without losing totals or mixing the heatmap and period', () => {
  const sessions = Array.from({ length: 8 }, (_, i) => session(String(i), [2000, 1, 0]))
  const m = calculateSessionMetrics(sessions, today, 0)
  assert.equal(m.previous, null)
  assert.equal(m.days, 2001)
  assert.equal(m.activity.length, 365)
  assert.equal(m.activeDays, 3)
  assert.equal(m.streak, 2)
  assert.ok(m.daily.length <= 90)
  assert.equal(m.daily.at(-1)?.sessions, 8)
  assert.equal(m.daily.reduce((sum, day) => sum + day.cost, 0), 104)
  assert.equal(m.expensive.length, 5)
  assert.equal(m.projects.length, 1)
  assert.equal(m.models[0]?.requests, 24)
})

test('empty histories have no pricing or forecast on the first of a month', () => {
  const m = calculateSessionMetrics([], today - 10, 30)
  assert.equal(m.cacheSavings, null)
  assert.equal(m.projection, null)
  assert.equal(m.sessionsPerDay, 0)
  assert.equal(m.daily.length, 30)
})
