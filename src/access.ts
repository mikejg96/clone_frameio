type AccessEnv = { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }
type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string }
type Jwks = { keys?: Jwk[] }

let fetchJwks: typeof fetch = (...args) => fetch(...args)
let cached: { domain: string; keys: Map<string, CryptoKey>; expiresAt: number } | null = null

export function setAccessFetch(fetcher: typeof fetch): void { fetchJwks = fetcher; cached = null }

function configured(env: AccessEnv): env is AccessEnv & { ACCESS_TEAM_DOMAIN: string; ACCESS_AUD: string } {
  return Boolean(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD && !env.ACCESS_TEAM_DOMAIN.startsWith('REPLACE_WITH_') && !env.ACCESS_AUD.startsWith('REPLACE_WITH_'))
}

function base64UrlDecode(value: string): Uint8Array {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4))
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function keysFor(env: AccessEnv & { ACCESS_TEAM_DOMAIN: string }, force = false): Promise<Map<string, CryptoKey>> {
  if (!force && cached && cached.domain === env.ACCESS_TEAM_DOMAIN && cached.expiresAt > Date.now()) return cached.keys
  const response = await fetchJwks(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`)
  if (!response.ok) throw new Error(`Access JWKS failed (${response.status})`)
  const body = await response.json() as Jwks
  const keys = new Map<string, CryptoKey>()
  for (const jwk of body.keys ?? []) {
    if (!jwk.kid || jwk.kty !== 'RSA') continue
    keys.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']))
  }
  cached = { domain: env.ACCESS_TEAM_DOMAIN, keys, expiresAt: Date.now() + 3600_000 }
  return keys
}

function jsonError(): Response { return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json' } }) }

export async function verifyAccess(request: Request, env: AccessEnv): Promise<boolean> {
  if (!configured(env)) return false
  const token = request.headers.get('Cf-Access-Jwt-Assertion')
  if (!token) return false
  try {
    const [encodedHeader, encodedPayload, encodedSignature] = token.split('.')
    if (!encodedHeader || !encodedPayload || !encodedSignature) return false
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(encodedHeader))) as { alg?: string; kid?: string }
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(encodedPayload))) as { aud?: string | string[]; iss?: string; exp?: number; nbf?: number }
    if (header.alg !== 'RS256' || !header.kid) return false
    const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
    const now = Math.floor(Date.now() / 1000)
    if (!audience.includes(env.ACCESS_AUD) || payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}` || typeof payload.exp !== 'number' || payload.exp < now - 60 || (typeof payload.nbf === 'number' && payload.nbf > now + 60)) return false
    let keys = await keysFor(env)
    let key = keys.get(header.kid)
    if (!key) { keys = await keysFor(env, true); key = keys.get(header.kid) }
    if (!key) return false
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64UrlDecode(encodedSignature), new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`))
  } catch { return false }
}

export function accessUnauthorized(): Response { return jsonError() }
export function accessConfigured(env: AccessEnv): boolean { return configured(env) }
