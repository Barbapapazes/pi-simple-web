import type { SessionInfo } from '@earendil-works/pi-coding-agent'
import type { SessionUsage } from '@pi-simple-web/shared/sessions/types/sessions'
import { readFile, stat } from 'node:fs/promises'

// Cache only small totals, never conversation entries. Bound memory and share concurrent reads.
const cache = new Map<string, { version: string, usage: Promise<SessionUsage> }>()
const MAX_CACHE_ENTRIES = 2000

function finiteOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function addUsage(totals: SessionUsage, usage: unknown) {
  if (!usage || typeof usage !== 'object')
    return
  const record = usage as Record<string, unknown>
  totals.input += finiteOrZero(record.input)
  totals.output += finiteOrZero(record.output)
  totals.cacheRead += finiteOrZero(record.cacheRead)
  totals.cacheWrite += finiteOrZero(record.cacheWrite)
  const cost = record.cost
  if (cost && typeof cost === 'object')
    totals.cost += finiteOrZero((cost as Record<string, unknown>).total)
}

function parseSessionUsage(content: string, expectedId: string): SessionUsage {
  let matchedHeader = false
  const totals: SessionUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }

  let start = 0
  const length = content.length
  while (start < length) {
    let end = content.indexOf('\n', start)
    if (end === -1)
      end = length
    let lineEnd = end
    if (lineEnd > start && content.charCodeAt(lineEnd - 1) === 13)
      lineEnd--
    if (lineEnd > start) {
      const line = content.slice(start, lineEnd)
      if (line.trim()) {
        let parsed: unknown
        try {
          parsed = JSON.parse(line)
        }
        catch {
          parsed = null
        }
        if (parsed && typeof parsed === 'object') {
          const entry = parsed as Record<string, unknown>
          const type = entry.type
          if (type === 'session' && entry.id === expectedId) {
            matchedHeader = true
          }
          else if (type === 'usage' || type === 'compaction' || type === 'branch_summary') {
            addUsage(totals, entry.usage)
          }
          else if (type === 'message' && entry.message && typeof entry.message === 'object') {
            const message = entry.message as Record<string, unknown>
            if (message.role === 'assistant' || message.role === 'toolResult')
              addUsage(totals, message.usage)
          }
        }
      }
    }
    start = end + 1
  }

  if (!matchedHeader)
    throw new Error('Session header does not match')
  return totals
}

export async function readSessionUsage(info: SessionInfo): Promise<SessionUsage | null> {
  try {
    const stats = await stat(info.path)
    const version = `${info.id}:${stats.ino}:${stats.mtimeMs}:${stats.ctimeMs}:${stats.size}`
    const cached = cache.get(info.path)
    if (cached?.version === version) {
      cache.delete(info.path)
      cache.set(info.path, cached)
      return await cached.usage
    }
    const usage = (async () => {
      const content = await readFile(info.path, 'utf8')
      return parseSessionUsage(content, info.id)
    })()
    const item = { version, usage }
    cache.delete(info.path)
    cache.set(info.path, item)
    if (cache.size > MAX_CACHE_ENTRIES)
      cache.delete(cache.keys().next().value!)
    try {
      return await usage
    }
    catch (error) {
      if (cache.get(info.path) === item)
        cache.delete(info.path)
      throw error
    }
  }
  catch {
    // A deleted/unreadable session must not break the overview or appear free.
    return null
  }
}
