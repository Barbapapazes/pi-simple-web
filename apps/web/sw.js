import { clientsClaim } from '@vite-pwa/workbox-swkit/core'
import { enable as enableNavigationPreload } from '@vite-pwa/workbox-swkit/navigation-preload'
import { PrecacheController } from '@vite-pwa/workbox-swkit/precaching'
import { Route, Router } from '@vite-pwa/workbox-swkit/routing'
import { NetworkOnly } from '@vite-pwa/workbox-swkit/strategies'

// Pi needs a live server. Keep the fallback self-contained and never store
// authenticated pages, session data or API streams in Cache Storage.
const offlinePage = `<!doctype html>
<html lang="en">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Connection lost · Pi Simple Web</title>
  <style>
    :root { color-scheme: light dark; font: 1rem system-ui; }
    body { margin: 0; min-height: 100dvh; display: grid; place-items: center; text-align: center; }
    main { padding: 1.5rem; }
    h1 { font-size: 1.5rem; }
    a { display: inline-block; padding: .8rem 1.2rem; background: CanvasText; color: Canvas; border-radius: .6rem; text-decoration: none; }
  </style>
  <main>
    <h1>Can't reach Pi</h1>
    <p>Check your connection to open your sessions.</p>
    <a href="">Try again</a>
  </main>
  <script>window.addEventListener('online', () => location.reload())</script>
</html>`

// Keep updates silent. Claim existing tabs without reloading conversations.
globalThis.addEventListener('install', event => event.waitUntil(globalThis.skipWaiting()))
clientsClaim()
enableNavigationPreload()

const assets = new PrecacheController({
  cacheName: 'pi-simple-web-assets-v1',
  parallel: { enabled: true, concurrency: 4 },
  plugins: [{
    requestWillFetch({ request, event }) {
      return new Request(request, {
        redirect: 'error',
        priority: event.type === 'install' ? 'low' : 'auto',
        cache: new URL(request.url).pathname.startsWith('/_nuxt/') ? 'force-cache' : 'no-cache',
      })
    },
    cacheWillUpdate({ response }) {
      if (response.status !== 200 || response.redirected
        || response.headers.get('content-type')?.includes('text/html')
        || response.headers.get('cache-control')?.includes('no-store')) {
        return null
      }
      return response
    },
    handlerDidError({ event }) {
      // A missed download must not abort the install. Workbox repairs the
      // missing entry on first use using the manifest's integrity hash.
      if (event.type === 'install')
        return Response.error()
      return fetch(event.request)
    },
  }],
})
// eslint-disable-next-line no-restricted-globals -- Workbox replaces this exact expression at build time.
assets.precache(self.__WB_MANIFEST)

const router = new Router()
router.addFetchListener()
router.registerRoute(new Route(
  ({ request, url, sameOrigin }) => {
    if (!sameOrigin || request.mode === 'navigate' || url.search
      || request.headers.has('range') || request.cache === 'no-store') {
      return false
    }
    const cacheKey = assets.getCacheKeyForURL(url.href)
    return cacheKey && { cacheKey, integrity: assets.getIntegrityForCacheKey(cacheKey) }
  },
  // Use a same-origin URL so even no-cors image loads can be repaired with SRI.
  ({ event, url, params }) => assets.strategy.handle({ event, request: url.href, params }),
))

// Check Access on every navigation. Only a network failure (not a 401/403)
// should replace the server's response with the offline page.
const navigation = new Route(
  ({ request, url, sameOrigin }) =>
    sameOrigin && request.mode === 'navigate' && /^\/(?:new\/?|sessions\/[^/]+\/?)?$/.test(url.pathname),
  new NetworkOnly(),
)
navigation.setCatchHandler(async () => new Response(offlinePage, {
  headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
}))
router.registerRoute(navigation)

globalThis.addEventListener('push', (event) => {
  const { session, failed, title: conversationTitle } = event.data?.json() || {}
  const path = typeof session === 'string' ? `/sessions/${encodeURIComponent(session)}` : '/'
  const french = globalThis.navigator.language.startsWith('fr')
  const title = french
    ? (failed ? 'Pi · Échec de la réponse' : 'Pi · Réponse terminée')
    : (failed ? 'Pi · Response failed' : 'Pi · Response ready')
  event.waitUntil(globalThis.registration.showNotification(title, {
    body: conversationTitle || (french ? 'Touchez pour ouvrir la conversation.' : 'Tap to open the conversation.'),
    icon: '/pi-192.png',
    tag: path,
    data: { path },
  }))
})

globalThis.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.path || '/', globalThis.location.origin)
  if (url.origin !== globalThis.location.origin)
    return
  event.waitUntil((async () => {
    const windows = await globalThis.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find(client => new URL(client.url).pathname === url.pathname)
    if (existing)
      return existing.focus()
    return globalThis.clients.openWindow(url.href)
  })())
})
