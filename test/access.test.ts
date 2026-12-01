import { env } from 'cloudflare:test'
import { beforeAll, describe, expect, it } from 'vitest'
import { setAccessFetch } from '../src/access'
import { setDriveFetch } from '../src/drive'
import { app } from '../src/worker'

const domain = 'team.example.com'
const aud = 'access-audience'
let privateKey: CryptoKey
let jwk: JsonWebKey & { kid: string; alg: string; use: string }

function b64(value: string | ArrayBuffer): string { const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value); let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '') }
async function token(overrides: Record<string, unknown> = {}) { const now = Math.floor(Date.now() / 1000); const header = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key' })); const payload = b64(JSON.stringify({ aud, iss: `https://${domain}`, iat: now, nbf: now, exp: now + 300, ...overrides })); const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${header}.${payload}`)); return `${header}.${payload}.${b64(signature)}` }
const requestEnv = (extra: Record<string, string> = {}) => ({ ...env, DRIVE_ROOT_FOLDER_ID: 'access-root', GOOGLE_API_KEY: 'access-key', ACCESS_TEAM_DOMAIN: domain, ACCESS_AUD: aud, ...extra })

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  privateKey = pair.privateKey
  jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey) as JsonWebKey), kid: 'test-key', alg: 'RS256', use: 'sig' }
  setAccessFetch(async () => new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'content-type': 'application/json' } }))
  setDriveFetch(async () => new Response(JSON.stringify({ files: [{ id: 'project', name: 'Project' }] }), { headers: { 'content-type': 'application/json' } }))
})

describe('Cloudflare Access admin guard', () => {
  it('rejects missing, invalid, expired, and wrong-audience assertions', async () => {
    const url = 'https://example.com/api/admin/projects'
    expect((await app.fetch(new Request(url), requestEnv())).status).toBe(401)
    expect((await app.fetch(new Request(url, { headers: { 'Cf-Access-Jwt-Assertion': 'bad' } }), requestEnv())).status).toBe(401)
    expect((await app.fetch(new Request(url, { headers: { 'Cf-Access-Jwt-Assertion': await token({ exp: Math.floor(Date.now() / 1000) - 120 }) } }), requestEnv())).status).toBe(401)
    expect((await app.fetch(new Request(url, { headers: { 'Cf-Access-Jwt-Assertion': await token({ aud: 'wrong' }) } }), requestEnv())).status).toBe(401)
  })

  it('accepts a valid assertion, returns 503 when unconfigured, and honors the local bypass', async () => {
    const valid = await app.fetch(new Request('https://example.com/api/admin/projects', { headers: { 'Cf-Access-Jwt-Assertion': await token() } }), requestEnv())
    expect(valid.status).toBe(200)
    const missing = await app.fetch(new Request('https://example.com/api/admin/projects'), requestEnv({ ACCESS_TEAM_DOMAIN: 'REPLACE_WITH_ACCESS_TEAM_DOMAIN', ACCESS_AUD: 'REPLACE_WITH_ACCESS_AUD' }))
    expect(missing.status).toBe(503)
    const bypass = await app.fetch(new Request('https://example.com/api/admin/projects'), requestEnv({ ACCESS_TEAM_DOMAIN: 'REPLACE_WITH_ACCESS_TEAM_DOMAIN', ACCESS_AUD: 'REPLACE_WITH_ACCESS_AUD', DEV_ADMIN_BYPASS: 'true' }))
    expect(bypass.status).toBe(200)
  })
})
