import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

const extensions = [
  'js',
  'mjs',
  'css',
  'wasm',
  'webmanifest',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'svg',
  'ico',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
]
export const assetGlob = `**/*.{${extensions.join(',')}}`

interface Asset {
  url: string
  revision: string | null
  size: number
}

// Nuxt adds payloads and build metadata to the module's glob patterns. Only
// immutable build metadata is safe to cache alongside the static assets.
export async function assetManifest(publicDir: string, entries: Asset[]) {
  const manifest = []
  for (const entry of entries) {
    const path = entry.url.replace(/^\//, '')
    if (path === 'sw.js' || path.startsWith('api/') || /(?:^|\/)_payload\./.test(path))
      continue
    if (!extensions.includes(extname(path).slice(1))
      && !/^_nuxt\/builds\/meta\/[^/]+\.json$/.test(path)) {
      continue
    }

    // Workbox revisions aren't SRI hashes. Verify the bytes before caching
    // so an Access sign-in page cannot replace a bundle.
    const bytes = await readFile(join(publicDir, path))
    const integrity = `sha256-${createHash('sha256').update(bytes).digest('base64')}`
    const url = `/${path.split('/').map(encodeURIComponent).join('/')}`
    manifest.push({ ...entry, url, integrity })
  }
  return { manifest }
}
