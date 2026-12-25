import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { assetManifest } from '../apps/web/scripts/asset-manifest.ts'

const origin = 'https://pi.example'
const source = new URL('../apps/web/sw.js', import.meta.url)
const { buildSync } = createRequire(source)('esbuild')

test('the build fingerprints static assets, not the SPA, worker, payloads or update pointer', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'pi-assets-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await mkdir(join(dir, '_nuxt/builds/meta'), { recursive: true })
  const paths = [
    '_nuxt/app.js',
    '_nuxt/app.css',
    '_nuxt/builds/latest.json',
    '_nuxt/builds/meta/id.json',
    '_nuxt/app.js.map',
    'pi icon.svg',
    'index.html',
    '_payload.js',
    'sw.js',
    'api/session.js',
  ]
  const entries = paths.map(url => ({ url, revision: null, size: url.length }))
  const expected = ['_nuxt/app.js', '_nuxt/app.css', '_nuxt/builds/meta/id.json', 'pi icon.svg']
  for (const path of expected)
    await writeFile(join(dir, path), path)
  const { manifest } = await assetManifest(dir, entries)
  assert.deepEqual(manifest.map(entry => entry.url), expected.map(path => `/${encodeURI(path)}`))
  assert.match(manifest[0]!.integrity, /^sha256-/)
  assert.notEqual(manifest[0]!.integrity, manifest[1]!.integrity)
})

test('warm assets need no network, failed downloads retry and private requests bypass storage', async () => {
  const notifications: string[][] = []
  const handlers = new Map<string, Set<(event: unknown) => void>>()
  const files = new Map<string, Response>([['old', new Response('stale')]])
  const downloads: string[] = []
  const cache = {
    keys: async () => [...files.keys()].map(url => ({ url })),
    delete: async (request: Request) => files.delete(request.url),
    match: async (request: Request) => files.get(request.url)?.clone(),
    put: async (request: Request, response: Response) => files.set(request.url, response),
  }
  const pending: Promise<unknown>[] = []
  const waitUntil = (work: Promise<unknown>) => pending.push(work)
  let activated = false
  let claimed = false
  let preloadEnabled = false
  class FetchEvent {
    type = 'fetch'
    waitUntil = waitUntil
    request: Request
    preloadResponse?: Promise<Response>
    result?: Promise<Response>

    constructor(request: Request, preload?: Promise<Response>) {
      this.request = request
      this.preloadResponse = preload
    }

    respondWith(response: Promise<Response>) {
      this.result = response
    }
  }

  // Exercise the real Workbox router, plugins and lifecycle in a worker scope.
  const bundle = buildSync({
    entryPoints: [fileURLToPath(source)],
    bundle: true,
    write: false,
    define: {
      'process.env.NODE_ENV': '"production"',
      'self.__WB_MANIFEST': JSON.stringify([
        { url: '/app.js', revision: '1', integrity: 'js' },
        { url: '/app.css', revision: '1', integrity: 'css' },
        { url: '/pi.svg', revision: '1', integrity: 'svg' },
      ]),
    },
  })
  runInNewContext(`globalThis.self = globalThis;\n${bundle.outputFiles[0].text}`, {
    URL,
    Error,
    Request,
    Response,
    FetchEvent,
    setTimeout,
    navigator: { userAgent: 'test', language: 'fr' },
    location: new URL('/sw.js', origin),
    caches: { open: async () => cache, match: cache.match },
    clients: { claim() { claimed = true } },
    registration: {
      scope: origin,
      async showNotification(title: string, options: { body: string }) {
        notifications.push([title, options.body])
      },
      navigationPreload: { async enable() { preloadEnabled = true } },
    },
    async skipWaiting() { activated = true },
    addEventListener(name: string, handler: (event: unknown) => void) {
      if (!handlers.has(name))
        handlers.set(name, new Set())
      handlers.get(name)!.add(handler)
    },
    async fetch(request: Request) {
      const path = new URL(request.url).pathname
      downloads.push(path)
      if (request.mode === 'navigate')
        throw new Error('Offline')
      assert.equal(request.integrity, path.split('.').pop())
      assert.equal(request.redirect, 'error')
      if (path === '/app.css' && downloads.length <= 3)
        throw new Error('Temporary outage')
      if (path === '/pi.svg')
        return new Response('Sign in', { headers: { 'Content-Type': 'text/html' } })
      return new Response(path)
    },
  })
  function dispatch(type: string, event: unknown) {
    for (const handler of handlers.get(type)!)
      handler(event)
  }
  function request(path: string, mode = 'cors', preloadResponse?: Promise<Response>) {
    const input = new Request(new URL(path, origin))
    Object.defineProperty(input, 'mode', { value: mode })
    const event = new FetchEvent(input, preloadResponse)
    dispatch('fetch', event)
    return event.result
  }

  for (const payload of [{ title: 'Release notes', failed: false }, { failed: true }])
    dispatch('push', { data: { json: () => payload }, waitUntil() {} })
  assert.deepEqual(notifications, [
    ['Pi · Réponse terminée', 'Release notes'],
    ['Pi · Échec de la réponse', 'Touchez pour ouvrir la conversation.'],
  ])

  dispatch('install', { type: 'install', waitUntil })
  await Promise.all(pending)
  dispatch('activate', { type: 'activate', waitUntil })
  await Promise.all(pending)
  assert.ok(activated && claimed && preloadEnabled)
  assert.equal(files.size, 1)
  assert.equal(files.has('old'), false)
  assert.equal(await (await request('/app.js'))?.text(), '/app.js')
  assert.equal(await (await request('/app.css'))?.text(), '/app.css')
  await Promise.all(pending)
  assert.equal(await (await request('/app.css'))?.text(), '/app.css')
  const page = Promise.resolve(new Response('Sign in', { status: 401 }))
  assert.equal((await request('/sessions/id', 'navigate', page))?.status, 401)
  assert.deepEqual(downloads, ['/app.js', '/app.css', '/pi.svg', '/app.css'])
  const offline = await request('/new', 'navigate')
  assert.match(await offline!.text(), /Can't reach Pi/)
  assert.equal(offline!.headers.get('cache-control'), 'no-store')
  assert.equal(files.size, 2)
  for (const path of ['/api/sessions', '/api/conversations/id/events', '/sw.js', '/app.js?other', 'https://elsewhere.example/app.js'])
    assert.equal(request(path), undefined)
})
