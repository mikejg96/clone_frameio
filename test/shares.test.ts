import { applyD1Migrations, env } from 'cloudflare:test'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setDriveFetch } from '../src/drive'
import { app } from '../src/worker'

const root = 'shares-root'
const project = 'shares-project'
const file = 'shares-video'
const otherFile = 'shares-video-2'
const origin = 'https://example.com'
const adminEnv = () => ({ ...env, DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: 'shares-key', DEV_ADMIN_BYPASS: 'true' })
const reviewerEnv = () => ({ ...env, DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: 'shares-key' })
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })

type Link = { token: string; status: string; commentCount: number; lastOpenedAt: string | null; targetType: string; fileName: string | null }

function admin(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (init.method && init.method !== 'GET') {
    headers.set('Origin', origin)
    headers.set('content-type', 'application/json')
  }
  return app.fetch(new Request(`${origin}/api/admin${path}`, { ...init, headers }), adminEnv())
}

function reviewer(path: string, init: RequestInit = {}, clientId = 'reviewer-a') {
  const headers = new Headers(init.headers)
  headers.set('X-Client-Id', clientId)
  if (init.method && init.method !== 'GET') headers.set('content-type', 'application/json')
  return app.fetch(new Request(`${origin}/api/s/${path}`, { ...init, headers }), reviewerEnv())
}

async function createLink(body: Record<string, unknown>): Promise<Link> {
  const response = await admin('/share-links', { method: 'POST', body: JSON.stringify({ projectId: project, ...body }) })
  expect(response.status).toBe(201)
  return (await response.json()) as Link
}

const comment = (body = 'note') => JSON.stringify({ body, timeMs: 1000, authorName: 'Ana', clientId: 'admin-client-id' })

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
  setDriveFetch(async (input) => {
    const url = new URL(input.toString())
    const query = url.searchParams.get('q') ?? ''
    if (url.pathname.endsWith('/files') && query.includes('mimeType =')) return json({ files: [{ id: project, name: 'Shares' }] })
    if (url.pathname.endsWith('/files') && query.includes('mimeType contains'))
      return json({
        files: [
          { id: file, name: 'Shared.mp4', mimeType: 'video/mp4' },
          { id: otherFile, name: 'Other.mp4', mimeType: 'video/mp4' },
        ],
      })
    if (url.searchParams.get('alt') === 'media') return new Response('video', { headers: { 'content-type': 'video/mp4' } })
    return new Response('not found', { status: 404 })
  })
})
beforeEach(async () => {
  await env.DB.exec('DELETE FROM share_links; DELETE FROM comments')
})
afterAll(() => setDriveFetch(fetch))

describe('share links', () => {
  it('a video link serves only its own video', async () => {
    const link = await createLink({ targetType: 'video', fileId: file })
    expect(link.token).toHaveLength(43)

    const landing = await reviewer(link.token)
    expect(landing.status).toBe(200)
    const data = (await landing.json()) as { videos: Array<{ id: string }>; link: { targetType: string } }
    expect(data.link.targetType).toBe('video')
    expect(data.videos.map((video) => video.id)).toEqual([file])

    expect((await reviewer(`${link.token}/videos/${file}/stream`)).status).toBe(200)
    expect((await reviewer(`${link.token}/videos/${otherFile}`)).status).toBe(404)
    expect((await reviewer(`${link.token}/videos/${otherFile}/stream`)).status).toBe(404)
    expect((await reviewer(`${link.token}/videos/${otherFile}/comments`)).status).toBe(404)
  })

  it('a project link serves every video in its project', async () => {
    const link = await createLink({ targetType: 'project' })
    const data = (await (await reviewer(link.token)).json()) as { videos: Array<{ id: string }> }
    expect(data.videos.map((video) => video.id).sort()).toEqual([file, otherFile].sort())
    expect((await reviewer(`${link.token}/videos/${otherFile}/stream`)).status).toBe(200)
  })

  it('revoked, expired and unknown links all get the identical 404', async () => {
    const revoked = await createLink({ targetType: 'video', fileId: file })
    expect((await admin(`/share-links/${revoked.token}`, { method: 'DELETE' })).status).toBe(204)
    const expired = await createLink({ targetType: 'video', fileId: file, expiresAt: '2000-01-01T00:00:00Z' })

    const bodies = await Promise.all(
      [revoked.token, expired.token, 'not-a-real-token'].map(async (token) => {
        const response = await reviewer(token)
        expect(response.status).toBe(404)
        return response.text()
      }),
    )
    expect(new Set(bodies).size).toBe(1)
    expect((await reviewer(`${expired.token}/videos/${file}/stream`)).status).toBe(404)
  })

  it('rejects an invalid expiry date', async () => {
    const response = await admin('/share-links', {
      method: 'POST',
      body: JSON.stringify({ projectId: project, targetType: 'video', fileId: file, expiresAt: 'next tuesday' }),
    })
    expect(response.status).toBe(400)
  })

  it('a video link cannot target a file outside the project', async () => {
    const response = await admin('/share-links', {
      method: 'POST',
      body: JSON.stringify({ projectId: project, targetType: 'video', fileId: 'not-in-project' }),
    })
    expect(response.status).toBe(404)
  })

  it('comments off blocks writes but allows reading', async () => {
    const link = await createLink({ targetType: 'video', fileId: file, allowComments: false })
    await admin(`/projects/${project}/videos/${file}/comments`, { method: 'POST', body: comment('from admin') })

    const post = await reviewer(`${link.token}/videos/${file}/comments`, { method: 'POST', body: comment() })
    expect(post.status).toBe(403)
    expect(await post.json()).toEqual({ error: 'comments_disabled' })

    const list = await reviewer(`${link.token}/videos/${file}/comments`)
    expect(list.status).toBe(200)
    expect(((await list.json()) as unknown[]).length).toBe(1)
  })

  it('reviewers edit/delete only their own comments but may resolve, and never see client ids', async () => {
    const link = await createLink({ targetType: 'video', fileId: file })
    const path = `${link.token}/videos/${file}/comments`

    const mine = await reviewer(path, { method: 'POST', body: comment('mine') })
    expect(mine.status).toBe(201)
    const mineBody = (await mine.json()) as Record<string, unknown>
    expect(mineBody.mine).toBe(true)
    expect(mineBody).not.toHaveProperty('authorClientId')

    const theirs = (await (await reviewer(path, { method: 'POST', body: comment('theirs') }, 'reviewer-b')).json()) as { id: string }
    expect((await reviewer(`${path}/${theirs.id}`, { method: 'PATCH', body: JSON.stringify({ body: 'hijack' }) })).status).toBe(403)
    expect((await reviewer(`${path}/${theirs.id}`, { method: 'DELETE' })).status).toBe(403)
    expect((await reviewer(`${path}/${theirs.id}`, { method: 'PATCH', body: JSON.stringify({ resolved: true }) })).status).toBe(200)

    const rows = (await (await reviewer(path)).json()) as Array<Record<string, unknown>>
    expect(rows.filter((row) => row.mine).map((row) => row.body)).toEqual(['mine'])
    expect(JSON.stringify(rows)).not.toContain('reviewer-')
  })

  it('the shares list reports status, comment count and last opened', async () => {
    const active = await createLink({ targetType: 'video', fileId: file, name: 'Client cut' })
    const revoked = await createLink({ targetType: 'project' })
    await admin(`/share-links/${revoked.token}`, { method: 'DELETE' })
    await reviewer(`${active.token}/videos/${file}/comments`, { method: 'POST', body: comment() })
    await reviewer(active.token)

    const links = (await (await admin('/share-links')).json()) as Link[]
    const byToken = new Map(links.map((link) => [link.token, link]))
    expect(byToken.get(active.token)).toMatchObject({ status: 'active', commentCount: 1, targetType: 'video', fileName: 'Shared.mp4' })
    expect(byToken.get(active.token)?.lastOpenedAt).not.toBeNull()
    expect(byToken.get(revoked.token)?.status).toBe('revoked')

    const filtered = (await (await admin(`/share-links?projectId=${project}&fileId=${file}`)).json()) as Link[]
    expect(filtered.map((link) => link.token)).toEqual([active.token])
  })
})
