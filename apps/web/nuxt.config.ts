import { readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { prepareServiceWorker } from './scripts/prepare-service-worker.ts'

// Home-screen installers may fetch icons without the Cloudflare Access cookie.
function inlineIcon(src: string) {
  const png = readFileSync(new URL(`./public${src}`, import.meta.url), 'base64')
  return `data:image/png;base64,${png}`
}

export default defineNuxtConfig({
  ssr: false,
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@comark/vue/nuxt', '@nuxt/ui', '@pinia/nuxt', '@pinia/colada-nuxt'],
  css: ['~/assets/css/main.css'],
  hooks: {
    'nitro:build:public-assets': async (nitro) => {
      const publicDir = nitro.options.output.publicDir
      const path = join(publicDir, 'manifest.webmanifest')
      const manifest = JSON.parse(await readFile(path, 'utf8'))
      // Keep file URLs as fallbacks and fingerprint the final manifest.
      const embedded = manifest.icons.map((icon: { src: string }) => ({ ...icon, src: inlineIcon(icon.src) }))
      manifest.icons.push(...embedded)
      await writeFile(path, JSON.stringify(manifest))
      await prepareServiceWorker(publicDir)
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
