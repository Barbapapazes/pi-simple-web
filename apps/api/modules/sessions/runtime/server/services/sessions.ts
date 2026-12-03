import type { SessionEntry, SessionInfo } from '@earendil-works/pi-coding-agent'
import type { SessionDetail, SessionMetrics, SessionPage, SessionSummary, SessionUsage } from '@pi-simple-web/shared/sessions/types/sessions'
import type { ConversationBlock, ConversationEntry } from '@pi-simple-web/shared/types/conversation'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { parseSessionEntries, SessionManager } from '@earendil-works/pi-coding-agent'
import { readSessionUsage } from './session-usage.ts'
import { recordedStatus, statusEnvironment } from './status.ts'
import { createTimedCache } from './timed-cache.ts'
import { createVersionedCache } from './versioned-cache.ts'

const indexes = new Map<string, { expires: number, value: Promise<Map<string, SessionInfo>> }>()
const details = createVersionedCache<SessionDetail | null>()
const history = createTimedCache<SessionInfo[]>(5000)
const metrics = createTimedCache<SessionMetrics>(24 * 60 * 60 * 1000)

function getCachedHistory(sessionDir?: string): Promise<SessionInfo[]> {
  return history.get(sessionDir || '', () => listSessions(sessionDir))
}

// Discovery is shared across detail, list, and metrics requests; hits require only stat(), not listAll().
export async function findSessionInfo(id: string, sessionDir?: string): Promise<SessionInfo | undefined> {
  const key = sessionDir || ''
  let index = indexes.get(key)
  // Known IDs remain usable after the discovery TTL: stat() detects deletion
  // and file changes without rescanning every conversation on each idle check.
  if (index) {
    indexes.delete(key)
    indexes.set(key, index)
    const known = (await index.value).get(id)
    if (known)
      return known
  }
  if (!index || index.expires <= Date.now()) {
    const value = getCachedHistory(sessionDir).then((sessions) => {
      const byId = new Map<string, SessionInfo>()
      for (const info of sessions) {
        if (!byId.has(info.id))
          byId.set(info.id, info)
      }
      return byId
    })
    index = { expires: Date.now() + 5000, value }
    indexes.delete(key)
    indexes.set(key, index)
    if (indexes.size > 16)
      indexes.delete(indexes.keys().next().value!)
    void value.catch(() => {
      if (indexes.get(key) === index)
        indexes.delete(key)
    })
  }
  return (await index.value).get(id)
}

export function invalidateSessionIndex(sessionDir?: string) {
  const key = sessionDir || ''
  indexes.delete(key)
  history.invalidate(key)
  metrics.invalidate(key)
}

export async function sessionFile(id: string, sessionDir?: string, retry = true): Promise<{ info: SessionInfo, version: string, size: number, mtimeMs: number } | null> {
  const info = await findSessionInfo(id, sessionDir)
  if (!info)
    return null
  try {
    const stats = await stat(info.path)
    const version = createHash('sha256').update(`${info.path}:${info.id}:${stats.ino}:${stats.mtimeMs}:${stats.ctimeMs}:${stats.size}`).digest('hex')
    return { info, version, size: stats.size, mtimeMs: stats.mtimeMs }
  }
  catch {
    invalidateSessionIndex(sessionDir)
    return retry ? sessionFile(id, sessionDir, false) : null
  }
}

export async function listSessions(sessionDir?: string): Promise<SessionInfo[]> {
  const sessions = sessionDir
    ? await SessionManager.listAll(sessionDir)
    : await SessionManager.listAll()
  return sessions.sort((a, b) => b.modified.getTime() - a.modified.getTime() || a.id.localeCompare(b.id))
}

async function summarizeSessionsWithConcurrency(sessions: SessionInfo[]): Promise<SessionSummary[]> {
  const summaries = Array.from<SessionSummary>({ length: sessions.length })
  let next = 0
  // Limit simultaneous conversation reads on a cold cache.
  await Promise.all(Array.from({ length: Math.min(16, sessions.length) }, async () => {
    while (next < sessions.length) {
      const index = next++
      const info = sessions[index]!
      summaries[index] = summarizeSession(info, await readSessionUsage(info))
    }
  }))
  return summaries
}

export async function listSessionSummaries(sessionDir?: string): Promise<SessionSummary[]> {
  const sessions = await listSessions(sessionDir)
  return summarizeSessionsWithConcurrency(sessions)
}

export async function listSessionPage(options: { offset: number, limit: number, search: string }, sessionDir?: string): Promise<SessionPage> {
  const sessions = await getCachedHistory(sessionDir)
  const term = options.search.trim().toLowerCase()
  const filtered = term
    ? sessions.filter(session =>
        (session.name && session.name.toLowerCase().includes(term))
        || session.firstMessage.toLowerCase().includes(term)
        || session.cwd.toLowerCase().includes(term)
        || session.id.toLowerCase().includes(term),
      )
    : sessions
  const page = filtered.slice(options.offset, options.offset + options.limit)
  const items = await Promise.all(page.map(async info => summarizeSession(info, await readSessionUsage(info))))
  const next = options.offset + items.length
  return {
    items,
    total: filtered.length,
    nextOffset: next < filtered.length ? next : null,
  }
}

export function readSessionMetrics(sessionDir?: string): Promise<SessionMetrics> {
  return metrics.get(sessionDir || '', () => calculateSessionMetrics(sessionDir))
}

async function calculateSessionMetrics(sessionDir?: string): Promise<SessionMetrics> {
  const rawSessions = await getCachedHistory(sessionDir)
  const sessions = await summarizeSessionsWithConcurrency(rawSessions)
  const workspaceSet = new Set<string>()
  const result: SessionMetrics = {
    sessions: sessions.length,
    workspaces: 0,
    messages: 0,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 },
    missingUsage: 0,
  }
  for (const session of sessions) {
    if (session.cwd)
      workspaceSet.add(session.cwd)
    result.messages += session.messageCount
    if (!session.usage) {
      result.missingUsage++
      continue
    }
    result.usage.input += session.usage.input
    result.usage.output += session.usage.output
    result.usage.cacheRead += session.usage.cacheRead
    result.usage.cacheWrite += session.usage.cacheWrite
    result.usage.cost += session.usage.cost
  }
  result.workspaces = workspaceSet.size
  return result
}

function safeIsoString(date: Date, fallback?: Date): string {
  if (!Number.isNaN(date.getTime()))
    return date.toISOString()
  if (fallback && !Number.isNaN(fallback.getTime()))
    return fallback.toISOString()
  return new Date(0).toISOString()
}

export function summarizeSession(session: SessionInfo, usage: SessionUsage | null = null): SessionSummary {
  const modified = safeIsoString(session.modified)
  const created = safeIsoString(session.created, session.modified)
  return {
    id: session.id,
    name: session.name,
    cwd: session.cwd,
    created,
    modified,
    messageCount: session.messageCount,
    firstMessage: session.firstMessage,
    usage: usage ? { input: usage.input, output: usage.output, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite, cost: usage.cost } : null,
  }
}

function formatData(value: unknown): string {
  return JSON.stringify(value, null, 2) ?? ''
}

function contentBlocks(content: unknown): ConversationBlock[] {
  if (typeof content === 'string')
    return [{ type: 'text', text: content }]
  if (!Array.isArray(content))
    return []
  return content.map((block): ConversationBlock => {
    if (!block || typeof block !== 'object')
      return { type: 'data', text: formatData(block) }
    if (block.type === 'text')
      return { type: 'text', text: typeof block.text === 'string' ? block.text : '' }
    if (block.type === 'thinking')
      return { type: 'thinking', text: typeof block.thinking === 'string' && block.thinking ? block.thinking : 'Redacted thinking' }
    if (block.type === 'toolCall') {
      return {
        type: 'toolCall',
        name: typeof block.name === 'string' ? block.name : undefined,
        toolCallId: typeof block.id === 'string' ? block.id : undefined,
        arguments: block.arguments && typeof block.arguments === 'object' ? block.arguments : undefined,
        text: block.name === 'read' ? (typeof block.arguments?.path === 'string' ? block.arguments.path : '') : formatData(block.arguments),
      }
    }
    // Never render SVG or remote image URLs from a conversation.
    if (block.type === 'image' && typeof block.mimeType === 'string' && /^image\/(?:png|jpeg|gif|webp)$/.test(block.mimeType)
      && typeof block.data === 'string' && /^[A-Z0-9+/=\s]+$/i.test(block.data)) {
      return { type: 'image', src: `data:${block.mimeType};base64,${block.data}` }
    }
    return { type: 'data', text: formatData(block) }
  })
}

export function conversationEntry(entry: SessionEntry): ConversationEntry {
  const result: ConversationEntry = {
    id: entry.id,
    type: entry.type,
    role: entry.type,
    timestamp: entry.timestamp,
    isError: false,
    blocks: [],
  }
  if (entry.type === 'message') {
    const message = entry.message
    if (!message || typeof message !== 'object') {
      result.blocks = [{ type: 'data', text: formatData(entry) }]
      return result
    }
    result.role = message.role
    if (message.role === 'bashExecution') {
      result.blocks = [
        { type: 'toolCall', name: 'bash', text: typeof message.command === 'string' ? message.command : '' },
        { type: 'text', text: typeof message.output === 'string' ? message.output : '' },
      ]
      result.isError = message.exitCode !== undefined && message.exitCode !== 0
    }
    else if ('content' in message) {
      result.blocks = contentBlocks(message.content)
      if (message.role === 'toolResult') {
        result.role = `tool: ${message.toolName}`
        result.toolCallId = message.toolCallId
        result.isError = Boolean(message.isError)
        const details = message.details
        if (details && typeof details === 'object' && 'diff' in details && typeof details.diff === 'string') {
          result.diff = details.diff
        }
      }
      if (message.role === 'assistant') {
        result.model = `${message.provider}/${message.model}`
        result.isError = message.stopReason === 'error'
        if (message.errorMessage)
          result.blocks.push({ type: 'text', text: message.errorMessage })
      }
    }
    else {
      result.blocks = [{ type: 'data', text: formatData(message) }]
    }
  }
  else if (entry.type === 'custom_message') {
    result.role = entry.customType
    result.blocks = contentBlocks(entry.content)
  }
  else if (entry.type === 'compaction' || entry.type === 'branch_summary') {
    result.blocks = [{ type: 'text', text: typeof entry.summary === 'string' ? entry.summary : '' }]
  }
  else {
    result.blocks = [{ type: 'data', text: formatData(entry) }]
  }
  return result
}

export async function readSession(id: string, sessionDir?: string): Promise<SessionDetail | null> {
  // Only paths discovered by the SDK are eligible. User input is never a file path.
  const file = await sessionFile(id, sessionDir)
  if (!file)
    return null
  const { info, version, size, mtimeMs } = file
  const detail = await details.get(info.path, version, size * 3, async () => {
    let raw: string
    try {
      raw = await readFile(info.path, 'utf8')
    }
    catch {
      invalidateSessionIndex(sessionDir)
      return null
    }
    const entries = parseSessionEntries(raw)
    if (!entries.some(entry => entry.type === 'session' && entry.id === id)) {
      invalidateSessionIndex(sessionDir)
      return null
    }
    // Open in memory: legacy migration must not rewrite the original file.
    const manager = SessionManager.inMemory(info.cwd, undefined, entries)
    const context = manager.buildSessionContext()
    const rawBranch = manager.getBranch()
    const status = await recordedStatus(manager, context.model, rawBranch)
    const branch = rawBranch.map(conversationEntry)
    let messageCount = 0
    let firstUser: SessionEntry | undefined
    for (const entry of entries) {
      if (entry.type === 'message') {
        messageCount++
        if (!firstUser && entry.message.role === 'user')
          firstUser = entry
      }
    }
    return {
      ...summarizeSession(info, status),
      version,
      // The discovery index may predate writes to this file.
      messageCount,
      modified: new Date(mtimeMs).toISOString(),
      name: manager.getSessionName(),
      firstMessage: firstUser?.type === 'message' ? conversationEntry(firstUser).blocks.filter(block => block.type === 'text').map(block => block.text || '').join(' ') : '',
      model: context.model,
      thinkingLevel: context.thinkingLevel,
      leafId: manager.getLeafId(),
      entryCount: manager.getEntryCount(),
      status,
      branch,
    }
  })
  if (!detail)
    return null
  // Git/settings can change without a session-file write. Never mutate cached data.
  return { ...detail, status: { ...detail.status, ...await statusEnvironment(info.cwd) } }
}
