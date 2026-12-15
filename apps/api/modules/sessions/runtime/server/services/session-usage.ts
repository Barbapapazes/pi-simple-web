import type { SessionInfo } from '@earendil-works/pi-coding-agent'
import type { SessionKind, SessionUsage } from '@pi-simple-web/shared/sessions/types/sessions'
import type { Stats } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { readSessionKind, sessionKindEntry } from './session-kind.ts'

export const DAY_MS = 86_400_000

interface DayUsage extends SessionUsage {
  requests: number
  messages: number
  compactions: number
  savings: number | null
  models: Map<string, { provider: string, cost: number, requests: number }>
  tools: Map<string, number>
  hours: Map<number, number>
}

export interface CachedSessionMeta {
  daily: Map<number, DayUsage>
  kind?: SessionKind
  info: SessionInfo
  usage: SessionUsage
  version: string
}

// Cache only compact metadata and billing totals, never conversation entries.
// Bound memory with LRU eviction and share concurrent reads for the same file revision.
const cache = new Map<string, { version: string, entry: Promise<CachedSessionMeta | null> }>()
const MAX_CACHE_ENTRIES = 2000

export function statVersion(stats: Stats): string {
  return `${stats.ino}:${stats.mtimeMs}:${stats.ctimeMs}:${stats.size}`
}

function finiteOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function extractTextContent(message: Record<string, unknown>): string {
  const content = message.content
  if (typeof content === 'string')
    return content
  if (!Array.isArray(content))
    return ''
  let text = ''
  for (const block of content) {
    if (block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
      text = text ? `${text} ${block.text}` : block.text
  }
  return text
}

function getMessageActivityTime(entry: Record<string, unknown>, message = entry): number | undefined {
  if (typeof message.timestamp === 'number' && Number.isFinite(message.timestamp))
    return message.timestamp
  if (typeof entry.timestamp === 'string') {
    const parsed = Date.parse(entry.timestamp)
    if (!Number.isNaN(parsed))
      return parsed
  }
  return undefined
}

export function emptyUsage(): SessionUsage {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }
}

export function addUsage(target: SessionUsage, source: SessionUsage) {
  target.input += source.input
  target.output += source.output
  target.cacheRead += source.cacheRead
  target.cacheWrite += source.cacheWrite
  target.cost += source.cost
}

function recordUsage(day: DayUsage, source: Record<string, unknown>, request: boolean) {
  const usage = source.usage as Record<string, unknown> | undefined
  const prices = usage?.cost as Record<string, unknown> | undefined
  const cost = finiteOrZero(prices?.total)
  if (usage) {
    const input = finiteOrZero(usage.input)
    const cacheRead = finiteOrZero(usage.cacheRead)
    const cacheWrite = finiteOrZero(usage.cacheWrite)
    day.input += input
    day.output += finiteOrZero(usage.output)
    day.cacheRead += cacheRead
    day.cacheWrite += cacheWrite
    day.cost += cost
    // Infer the uncached rate only from this request's itemized charges.
    if (input > 0 && finiteOrZero(prices?.input) > 0 && (cacheRead || cacheWrite)
      && (!cacheRead || Number.isFinite(prices?.cacheRead)) && (!cacheWrite || Number.isFinite(prices?.cacheWrite))) {
      day.savings = (day.savings ?? 0) + (cacheRead + cacheWrite) * finiteOrZero(prices?.input) / input
        - finiteOrZero(prices?.cacheRead) - finiteOrZero(prices?.cacheWrite)
    }
  }
  if (!request && !cost)
    return
  const provider = typeof source.provider === 'string' ? source.provider : 'Unknown'
  const name = `${provider} / ${typeof source.model === 'string' ? source.model : 'Unknown'}`
  let model = day.models.get(name)
  if (!model) {
    model = { provider, requests: 0, cost: 0 }
    day.models.set(name, model)
  }
  model.cost += cost
  if (request)
    model.requests++
}

export function parseSessionMetadata(content: string, filePath: string, stats: Stats): CachedSessionMeta | null {
  let header: Record<string, unknown> | null = null
  let kind: SessionKind | undefined
  let messageCount = 0
  let firstMessage = ''
  let name: string | undefined
  let lastActivityTime: number | undefined
  const usage = emptyUsage()
  let fallbackTime = stats.mtimeMs
  const daily: CachedSessionMeta['daily'] = new Map()
  function bucketFor(timestamp: number) {
    const day = Math.floor(timestamp / DAY_MS)
    let bucket = daily.get(day)
    if (!bucket) {
      bucket = { ...emptyUsage(), requests: 0, messages: 0, compactions: 0, savings: null, models: new Map(), tools: new Map(), hours: new Map() }
      daily.set(day, bucket)
    }
    return bucket
  }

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
          if (!header) {
            if (entry.type !== 'session' || typeof entry.id !== 'string' || !entry.id)
              return null
            header = entry
            fallbackTime = getMessageActivityTime(entry) ?? fallbackTime
          }
          else {
            const type = entry.type
            if (type === 'custom' && entry.customType === sessionKindEntry) {
              kind ??= readSessionKind(entry.data)
            }
            else if (type === 'session_info') {
              name = typeof entry.name === 'string' ? entry.name.trim() || undefined : undefined
            }
            else if (type === 'usage' || type === 'compaction' || type === 'branch_summary') {
              const bucket = bucketFor(getMessageActivityTime(entry) ?? fallbackTime)
              if (type === 'compaction')
                bucket.compactions++
              recordUsage(bucket, entry, false)
            }
            else if (type === 'message') {
              const message = entry.message
              if (message && typeof message === 'object') {
                const msg = message as Record<string, unknown>
                messageCount++
                const role = msg.role
                const activityTime = getMessageActivityTime(entry, msg)
                const time = activityTime ?? fallbackTime
                const bucket = bucketFor(time)
                bucket.messages++
                if (role === 'assistant' || role === 'toolResult')
                  recordUsage(bucket, msg, role === 'assistant')
                if (role === 'assistant') {
                  bucket.requests++
                  const hour = Math.floor(time / 3_600_000) % 24
                  bucket.hours.set(hour, (bucket.hours.get(hour) ?? 0) + 1)
                  if (Array.isArray(msg.content)) {
                    for (const block of msg.content) {
                      if (block?.type === 'toolCall' && typeof block.name === 'string')
                        bucket.tools.set(block.name, (bucket.tools.get(block.name) ?? 0) + 1)
                    }
                  }
                }
                if ('content' in msg && (role === 'user' || role === 'assistant')) {
                  if (typeof activityTime === 'number')
                    lastActivityTime = lastActivityTime === undefined ? activityTime : Math.max(lastActivityTime, activityTime)
                  if (!firstMessage && role === 'user') {
                    const text = extractTextContent(msg)
                    if (text)
                      firstMessage = text
                  }
                }
              }
            }
          }
        }
      }
    }
    start = end + 1
  }

  if (!header)
    return null

  for (const bucket of daily.values())
    addUsage(usage, bucket)

  const cwd = typeof header.cwd === 'string' ? header.cwd : ''
  const parentSessionPath = typeof header.parentSession === 'string' ? header.parentSession : undefined
  const headerTime = typeof header.timestamp === 'string' ? Date.parse(header.timestamp) : Number.NaN
  const modified = typeof lastActivityTime === 'number' && lastActivityTime > 0
    ? new Date(lastActivityTime)
    : !Number.isNaN(headerTime)
        ? new Date(headerTime)
        : stats.mtime
  const created = !Number.isNaN(headerTime) ? new Date(headerTime) : modified

  return {
    kind,
    version: statVersion(stats),
    info: {
      path: filePath,
      id: header.id as string,
      cwd,
      name,
      parentSessionPath,
      created,
      modified,
      messageCount,
      firstMessage: firstMessage || '(no messages)',
      allMessagesText: '',
    },
    usage,
    daily,
  }
}

export const sessionMetadataReader = {
  readFile: (filePath: string) => readFile(filePath, 'utf8'),
}

export function seedSessionMetadata(filePath: string, content: string, stats: Stats): CachedSessionMeta | null {
  const version = statVersion(stats)
  const meta = parseSessionMetadata(content, filePath, stats)
  cache.delete(filePath)
  cache.set(filePath, { version, entry: Promise.resolve(meta) })
  if (cache.size > MAX_CACHE_ENTRIES)
    cache.delete(cache.keys().next().value!)
  return meta
}

export async function readSessionMetadata(filePath: string, preloadedStats?: Stats): Promise<CachedSessionMeta | null> {
  try {
    const stats = preloadedStats ?? await stat(filePath)
    const version = statVersion(stats)
    const cached = cache.get(filePath)
    if (cached?.version === version) {
      cache.delete(filePath)
      cache.set(filePath, cached)
      return await cached.entry
    }
    const entry = (async () => {
      const content = await sessionMetadataReader.readFile(filePath)
      return parseSessionMetadata(content, filePath, stats)
    })()
    const item = { version, entry }
    cache.delete(filePath)
    cache.set(filePath, item)
    if (cache.size > MAX_CACHE_ENTRIES)
      cache.delete(cache.keys().next().value!)
    try {
      return await entry
    }
    catch (error) {
      if (cache.get(filePath) === item)
        cache.delete(filePath)
      throw error
    }
  }
  catch {
    return null
  }
}

export async function readSessionUsage(info: SessionInfo): Promise<SessionUsage | null> {
  const meta = await readSessionMetadata(info.path)
  if (!meta || meta.info.id !== info.id)
    return null
  return meta.usage
}
