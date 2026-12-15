import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { reserveConversation } from '../apps/api/modules/conversations/runtime/server/services/conversation-requests.ts'

test('reserves one startup and replays its durable receipt without rerunning the prompt', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pi-requests-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const input = { message: 'Hello' }
  const first = reserveConversation(dir, 'one', input)
  assert.equal(first.status, 'reserved')
  assert.equal(reserveConversation(dir, 'one', input).status, 'pending')
  first.accept('session-1')
  assert.deepEqual(reserveConversation(dir, 'one', input), { status: 'accepted', id: 'session-1' })
  assert.equal(reserveConversation(dir, 'one', { message: 'Changed' }).status, 'conflict')
  assert.equal(reserveConversation(dir, 'one', { ...input, thinkingLevel: 'high' }).status, 'conflict')
  assert.equal(reserveConversation(dir, 'one', { ...input, metadata: { kind: 'review' } }).status, 'conflict')
  const second = reserveConversation(dir, 'two', input)
  assert.equal(second.status, 'reserved')
  second.cancel()
  const retry = reserveConversation(dir, 'two', input)
  assert.equal(retry.status, 'reserved')
  retry.accept('session-2')
})
