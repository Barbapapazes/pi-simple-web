import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  accountId: '791273e4d0a39e921e3dc7a6a76acf61',
  worker: {
    name: 'pi-simple-web',
    compatibilityDate: '2026-10-17',
    entrypoint: './worker.mjs',
    env: {
      API: bindings.vpcService({ id: '01a2766c-bc21-73b1-b495-2ecf0e03147f' }),
    },
    assets: {
      runWorkerFirst: ['/api/*'],
      notFoundHandling: 'single-page-application',
    },
    domains: ['barbabot.soubiran.dev'],
    workersDev: false,
    previewUrls: false,
  },
})
