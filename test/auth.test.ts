import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { app } from '../src/worker'

const origin = 'https://example.com'
const password = 'correct horse battery staple'
const authEnv = (overrides: Record<string, unknown> = {}) => ({
  ...env,
  ADMIN_PASSWORD: password,
  DEV_ADMIN_BYPASS: undefined,
  LOGIN_LIMITER: undefined,
  ...overrides,
})

function login(body: unknown, overrides: Record<string, unknown> = {}, headers: Record<string, string> = { Origin: origin }) {
  return app.fetch(
    new Request(`${origin}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
    authEnv(overrides),
  )
}

function me(cookie?: string, overrides: Record<string, unknown> = {}) {
  return app.fetch(new Request(`${origin}/api/auth/me`, { headers: cookie ? { cookie } : {} }), authEnv(overrides))
}

function adminProjects(cookie?: string, overrides: Record<string, unknown> = {}) {
  return app.fetch(new Request(`${origin}/api/admin/share-links`, { headers: cookie ? { cookie } : {} }), authEnv(overrides))
}

async function sessionCookie(): Promise<string> {
  const response = await login({ password })
  expect(response.status).toBe(204)
  const header = response.headers.get('set-cookie') ?? ''
  expect(header).toMatch(/HttpOnly/)
  expect(header).toMatch(/Secure/)
  expect(header).toMatch(/SameSite=Strict/)
  return header.split(';')[0]
}

describe('admin password', () => {
  it('logs in with the right password and the cookie grants admin', async () => {
    const cookie = await sessionCookie()
    expect(await (await me(cookie)).json()).toEqual({ admin: true })
    expect((await adminProjects(cookie)).status).not.toBe(401)
  })

  it('rejects a wrong password', async () => {
    const response = await login({ password: 'nope' })
    expect(response.status).toBe(401)
    expect(response.headers.get('set-cookie')).toBeNull()
  })

  it('blocks admin API without a valid session', async () => {
    expect((await adminProjects()).status).toBe(401)
    expect((await adminProjects('reel_admin=garbage')).status).toBe(401)
  })

  it('rejects a tampered cookie', async () => {
    const cookie = await sessionCookie()
    const [name, value] = cookie.split('=')
    const [payload, signature] = value.split('.')
    const forgedPayload = btoa(JSON.stringify({ exp: 4102444800 })).replaceAll('=', '')
    expect((await adminProjects(`${name}=${forgedPayload}.${signature}`)).status).toBe(401)
    expect((await adminProjects(`${name}=${payload}.${signature.slice(0, -2)}AA`)).status).toBe(401)
  })

  it('logs every browser out when the password changes', async () => {
    const cookie = await sessionCookie()
    expect((await adminProjects(cookie, { ADMIN_PASSWORD: 'a brand new password' })).status).toBe(401)
  })

  it('refuses cross-site login attempts', async () => {
    expect((await login({ password }, {}, {})).status).toBe(403)
    expect((await login({ password }, {}, { Origin: 'https://evil.example' })).status).toBe(403)
  })

  it('rate limits login', async () => {
    const LOGIN_LIMITER = { limit: async () => ({ success: false }) }
    expect((await login({ password }, { LOGIN_LIMITER })).status).toBe(429)
  })

  it('reports not configured when no password is set', async () => {
    expect((await login({ password }, { ADMIN_PASSWORD: undefined })).status).toBe(503)
    expect((await adminProjects(undefined, { ADMIN_PASSWORD: undefined })).status).toBe(503)
  })

  it('logout clears the cookie', async () => {
    const response = await app.fetch(new Request(`${origin}/api/auth/logout`, { method: 'POST', headers: { Origin: origin } }), authEnv())
    expect(response.status).toBe(204)
    expect(response.headers.get('set-cookie')).toMatch(/Max-Age=0/)
  })
})
