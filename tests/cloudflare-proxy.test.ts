import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import worker from '../apps/web/worker.mjs'

const origin = 'https://barbabot.soubiran.dev'
const audience = '2502eed4deb4f95dbbf22b1b1acedee692cfd0c3c77e99d68fe77f603047d1ea'
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })

function assertion(aud = audience, exp = Math.floor(Date.now() / 1000) + 60) {
  const claims = { aud: [aud], iss: 'https://soubiran.cloudflareaccess.com', exp, email: 'user@example.com' }
  const data = [{ alg: 'RS256', kid: 'test' }, claims].map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.')
  return `${data}.${sign('sha256', Buffer.from(data), privateKey).toString('base64url')}`
}

test('Access authentication, origin checks and private API streaming', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(String(url), 'https://soubiran.cloudflareaccess.com/cdn-cgi/access/certs')
    return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }] })
  })
  const stream = new TransformStream()
  const upstream = t.mock.fn(async (url: string, init: RequestInit) => {
    assert.equal(url, 'http://barbabot.soubiran.dev/api/conversations?test=1')
    assert.equal(init.redirect, 'manual')
    assert.equal(init.method, 'POST')
    const sent = new Headers(init.headers)
    assert.equal(sent.get('cookie'), null)
    assert.equal(sent.get('authorization'), null)
    assert.equal(sent.get('Cf-Access-Jwt-Assertion'), null)
    assert.equal(await new Response(init.body).text(), '{}')
    return new Response(stream.readable, { headers: { 'Content-Type': 'text/event-stream', 'Set-Cookie': 'secret=value' } })
  })
  const env = { API: { fetch: upstream } }
  const url = `${origin}/api/conversations?test=1`
  for (const token of ['', 'invalid', assertion('other'), assertion(audience, 1)]) {
    const request = new Request(url, { headers: { 'Cf-Access-Jwt-Assertion': token } })
    assert.equal((await worker.fetch(request, env)).status, 401)
  }
  const headers = { 'Cf-Access-Jwt-Assertion': assertion() }
  for (const source of ['', 'null', 'https://other.soubiran.dev']) {
    const request = new Request(url, { method: 'POST', headers: { ...headers, Origin: source } })
    assert.equal((await worker.fetch(request, env)).status, 403)
  }
  assert.equal(upstream.mock.callCount(), 0)
  const response = await worker.fetch(new Request(url, {
    method: 'POST',
    headers: { ...headers, Origin: origin, Cookie: 'private=data', Authorization: 'private' },
    body: '{}',
  }), env)
  assert.equal(response.body, stream.readable)
  assert.equal(response.headers.get('content-type'), 'text/event-stream')
  assert.equal(response.headers.get('set-cookie'), null)
  await stream.writable.close()

  upstream.mock.mockImplementation(async () => new Response(null, { status: 304 }))
  assert.equal((await worker.fetch(new Request(url, { headers }), env)).status, 304)
})
