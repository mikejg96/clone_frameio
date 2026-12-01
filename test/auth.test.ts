import { applyD1Migrations, env } from 'cloudflare:test'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { app } from '../src/worker'

const origin = 'https://example.com'
const password = 'correct horse battery staple'
const authEnv = (overrides: Record<string, unknown> = {}) => ({
  ...env,
  ADMIN_PASSWORD: password,
  DEV_ADMIN_BYPASS: undefined,
  ...overrides,
})

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
})
beforeEach(async () => {
  await env.DB.exec('DELETE FROM login_failures')
})

function login(body: unknown, overrides: Record<string, unknown> = {}, headers: Record<string, string> = { Origin: origin, 'CF-Connecting-IP': '203.0.113.7' }) {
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

  it('locks an IP out after 5 wrong passwords, even for the right one', async () => {
    for (let i = 0; i < 5; i++) expect((await login({ password: 'wrong' })).status).toBe(401)
    expect((await login({ password: 'wrong' })).status).toBe(429)
    expect((await login({ password })).status).toBe(429)
    const sameNetwork = await login({ password }, {}, { Origin: origin, 'CF-Connecting-IP': '203.0.113.99' })
    expect(sameNetwork.status).toBe(429)
    const otherNetwork = await login({ password }, {}, { Origin: origin, 'CF-Connecting-IP': '198.51.100.9' })
    expect(otherNetwork.status).toBe(204)
  })

  it('pauses all logins after 50 failures site-wide', async () => {
    for (let i = 0; i < 50; i++) {
      await login({ password: 'wrong' }, {}, { Origin: origin, 'CF-Connecting-IP': `10.${i}.0.1` })
    }
    expect((await login({ password }, {}, { Origin: origin, 'CF-Connecting-IP': '192.0.2.1' })).status).toBe(429)
  })

  it('groups IPv6 addresses by /64', async () => {
    const { clientNetwork } = await import('../src/auth')
    expect(clientNetwork('2001:db8:1:2:aaaa::1')).toBe(clientNetwork('2001:db8:1:2:bbbb:cccc:dddd:eeee'))
    expect(clientNetwork('2001:db8:1:2::1')).not.toBe(clientNetwork('2001:db8:1:3::1'))
    expect(clientNetwork('203.0.113.7')).toBe('203.0.113.0/24')
  })

  it('a successful login resets the failure count', async () => {
    for (let i = 0; i < 4; i++) await login({ password: 'wrong' })
    expect((await login({ password })).status).toBe(204)
    for (let i = 0; i < 4; i++) expect((await login({ password: 'wrong' })).status).toBe(401)
  })

  it('the lockout ends when the window expires', async () => {
    for (let i = 0; i < 5; i++) await login({ password: 'wrong' })
    await env.DB.prepare('UPDATE login_failures SET window_ends_at = ?').bind('2000-01-01T00:00:00.000Z').run()
    expect((await login({ password })).status).toBe(204)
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
