import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

type Reservation
  = | { status: 'pending' | 'conflict' }
    | { status: 'accepted', id: string }
    | { status: 'reserved', accept: (id: string) => void, cancel: () => void }

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

// Persist the reservation before any asynchronous session setup. A process crash
// with an unresolved reservation must not silently start a second conversation.
export function reserveConversation(directory: string, key: string, input: { message: string, thinkingLevel?: string, metadata?: { kind: string } }): Reservation {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(directory, 'conversation-requests.sqlite'))
  const request = digest(key)
  const fields = [input.message, input.thinkingLevel ?? null]
  if (input.metadata)
    fields.push(input.metadata.kind)
  const hash = digest(JSON.stringify(fields))
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS conversation_requests (
      request TEXT PRIMARY KEY,
      fingerprint TEXT NOT NULL,
      session TEXT,
      created_at INTEGER NOT NULL
    )`)
    const insert = db.prepare('INSERT INTO conversation_requests VALUES (?, ?, NULL, ?) ON CONFLICT(request) DO NOTHING')
    if (insert.run(request, hash, Date.now()).changes === 0) {
      const row = db.prepare('SELECT fingerprint, session FROM conversation_requests WHERE request = ?').get(request)
      db.close()
      if (row?.fingerprint !== hash)
        return { status: 'conflict' }
      return typeof row.session === 'string' ? { status: 'accepted', id: row.session } : { status: 'pending' }
    }
  }
  catch (error) {
    db.close()
    throw error
  }

  return {
    status: 'reserved',
    accept(id) {
      db.prepare('UPDATE conversation_requests SET session = ? WHERE request = ?').run(id, request)
      db.close()
    },
    cancel() {
      try {
        db.prepare('DELETE FROM conversation_requests WHERE request = ? AND session IS NULL').run(request)
      }
      finally {
        db.close()
      }
    },
  }
}
