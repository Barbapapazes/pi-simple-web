import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assetGlob, assetManifest } from './scripts/asset-manifest'

let publicDir: string

// Home-screen installers may fetch icons without the Cloudflare Access cookie.
function inlineIcon(src: string) {
  const png = readFileSync(new URL(`./public${src}`, import.meta.url), 'base64')
  return `data:image/png;base64,${png}`
}

const icons = [
  { src: '/pi-192.png', sizes: '192x192', type: 'image/png' },
  { src: '/pi-512.png', sizes: '512x512', type: 'image/png' },
  { src: '/pi-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' as const },
]

export default defineNuxtConfig({
  ssr: false,
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@comark/nuxt', '@nuxt/ui', '@pinia/nuxt', '@pinia/colada-nuxt', '@vite-pwa/nuxt'],
  css: ['~/assets/css/main.css'],
  hooks: {
    'nitro:init': (nitro) => {
      publicDir = nitro.options.output.publicDir
    },
  },
  pwa: {
    strategies: 'injectManifest',
    // usePushNotifications owns registration and subscription updates.
    client: { registerPlugin: false },
    injectRegister: false,
    // Fingerprint the generated manifest alongside the other static files.
    includeManifest: false,
    maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
    injectManifest: {
      swSrc: fileURLToPath(new URL('./public/sw.js', import.meta.url)),
      globPatterns: [assetGlob],
      globIgnores: ['sw.js', 'api/**', '**/_payload.*', '_nuxt/builds/latest.json'],
      manifestTransforms: [entries => assetManifest(publicDir, entries)],
    },
    manifest: {
      id: '/',
      name: 'Pi Simple Web',
      short_name: 'Pi',
      description: 'Chat with Pi and browse your sessions.',
      start_url: '/new',
      scope: '/',
      display: 'standalone',
      background_color: '#fafafa',
      theme_color: '#fafafa',
      icons: [...icons, ...icons.map(icon => ({ ...icon, src: inlineIcon(icon.src) }))],
      shortcuts: [{ name: 'New conversation', url: '/new' }],
    },
  },
  colorMode: {
    preference: 'system',
  },
  app: {
    head: {
      title: 'Pi Simple Web',
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
      meta: [
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-title', content: 'Pi' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
        { name: 'theme-color', media: '(prefers-color-scheme: light)', content: '#fafafa' },
        { name: 'theme-color', media: '(prefers-color-scheme: dark)', content: '#09090b' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/pi.svg' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: inlineIcon('/apple-touch-icon.png') },
        // The manifest is served behind the same Cloudflare Access login as the app.
        { rel: 'manifest', href: '/manifest.webmanifest', crossorigin: 'use-credentials' },
      ],
    },
  },
  runtimeConfig: {
    public: {
      apiBase: 'http://127.0.0.1:3001',
    },
  },
})
