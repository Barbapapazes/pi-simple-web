import { createRemoteJWKSet, jwtVerify } from 'jose'

const frontend = 'https://barbabot.soubiran.dev'
const issuer = 'https://soubiran.cloudflareaccess.com'
const audience = '2502eed4deb4f95dbbf22b1b1acedee692cfd0c3c77e99d68fe77f603047d1ea'
const keys = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))

function unauthorized() {
  return Response.json({ statusMessage: 'Reload Barbabot to sign in again.' }, { status: 401, headers: { 'Cache-Control': 'no-store' } })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.origin !== frontend || !url.pathname.startsWith('/api/'))
      return new Response(null, { status: 404 })
    if (!['GET', 'POST'].includes(request.method))
      return new Response(null, { status: 405 })
    const origin = request.headers.get('Origin')
    if ((origin || request.method === 'POST') && origin !== frontend)
      return new Response(null, { status: 403 })

    // The VPC service reaches the unauthenticated loopback API directly.
    // Only accept signed assertions for the Web and API Access application.
    const assertion = request.headers.get('Cf-Access-Jwt-Assertion')
    if (!assertion)
      return unauthorized()
    try {
      await jwtVerify(assertion, keys, { issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'email'] })
    }
    catch {
      return unauthorized()
    }

    const headers = new Headers()
    for (const name of ['Accept', 'Content-Type', 'If-None-Match', 'Origin']) {
      const value = request.headers.get(name)
      if (value)
        headers.set(name, value)
    }
    // HTTP selects the configured loopback port on the far end of the encrypted tunnel.
    url.protocol = 'http:'
    const response = await env.API.fetch(url.href, {
      method: request.method,
      headers,
      body: request.body,
      redirect: 'manual',
    })
    if (response.status >= 300 && response.status < 400 && response.status !== 304)
      return new Response(null, { status: 502 })

    // Pass through the readable stream, including SSE, without buffering.
    const result = new Response(response.body, response)
    result.headers.delete('Set-Cookie')
    result.headers.set('Cache-Control', 'no-store, no-transform')
    return result
  },
}
