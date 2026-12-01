import { applyD1Migrations, env } from 'cloudflare:test'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setDriveFetch } from '../src/drive'
import { app } from '../src/worker'

const origin = 'https://example.com'
const token = 'visit-token'
const project = 'visit-project'
const file = 'visit-file'
const driveEnv = () => ({ ...env, GOOGLE_API_KEY: 'visit-key', DRIVE_ROOT_FOLDER_ID: 'visit-root', ADMIN_PASSWORD: 'test-password' })
const adminEnv = () => ({ ...driveEnv(), DEV_ADMIN_BYPASS: 'true' })

function json(value: unknown) {
  return new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })
}

async function open(visitorId?: string, cookie?: string) {
  const headers: Record<string, string> = {}
  if (visitorId) headers['X-Client-Id'] = visitorId
  if (cookie) headers.cookie = cookie
  return app.fetch(new Request(`${origin}/api/s/${token}`, { headers }), driveEnv())
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
  setDriveFetch(async (input) => {
    const url = new URL(input.toString())
    const query = url.searchParams.get('q') ?? ''
    if (url.pathname.endsWith('/files') && query.includes('mimeType =')) return json({ files: [{ id: project, name: 'Visit directory' }] })
    if (url.pathname.endsWith('/files') && query.includes('mimeType contains')) return json({ files: [{ id: file, name: 'Visit.mp4', mimeType: 'video/mp4' }] })
    return new Response('not found', { status: 404 })
  })
})

beforeEach(async () => {
  await env.DB.exec('DELETE FROM share_visits; DELETE FROM share_links; DELETE FROM login_failures')
  await env.DB.prepare('INSERT INTO share_links (token, project_id, target_type, name, allow_comments, created_at) VALUES (?, ?, ?, ?, 1, ?)').bind(token, project, 'project', 'Visit link', new Date().toISOString()).run()
})

afterAll(() => setDriveFetch(fetch))

describe('share visits', () => {
  it('counts distinct visitors and one open within the session window', async () => {
    expect((await open('visitor-one')).status).toBe(200)
    expect((await open('visitor-one')).status).toBe(200)
    expect((await open('visitor-two')).status).toBe(200)
    const rows = await env.DB.prepare('SELECT COUNT(*) AS visitors, COALESCE(SUM(opens), 0) AS opens FROM share_visits WHERE token = ?').bind(token).first<{ visitors: number; opens: number }>()
    expect(rows).toEqual({ visitors: 2, opens: 2 })
  })

  it('does not count missing clients or a valid admin session', async () => {
    await open()
    const login = await app.fetch(new Request(`${origin}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', Origin: origin }, body: JSON.stringify({ password: 'test-password' }) }), { ...adminEnv(), DEV_ADMIN_BYPASS: undefined, ADMIN_PASSWORD: 'test-password' })
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]
    await open('admin-client', cookie)
    const row = await env.DB.prepare('SELECT COUNT(*) AS count FROM share_visits WHERE token = ?').bind(token).first<{ count: number }>()
    expect(Number(row?.count)).toBe(0)
  })

  it('returns visitor stats in the admin share list', async () => {
    await open('visitor-one')
    const response = await app.fetch(new Request(`${origin}/api/admin/share-links`), adminEnv())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject([{ token, visitors: 1, opens: 1 }])
  })
})
