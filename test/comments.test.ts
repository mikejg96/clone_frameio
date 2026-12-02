import { env, applyD1Migrations } from 'cloudflare:test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setDriveFetch } from '../src/drive'
import { app } from '../src/worker'

const root = 'comments-root'
const project = 'project-comments'
const file = 'video-comments'
const requestEnv = () => ({ ...env, DEV_ADMIN_BYPASS: 'true', DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: 'comments-test-key' })
const endpoint = `/api/admin/projects/${project}/videos/${file}/comments`

function json(value: unknown, init?: ResponseInit) { return new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' }, ...init }) }
async function post(body: unknown) { return app.fetch(new Request(`https://example.com${endpoint}`, { method: 'POST', headers: { 'content-type': 'application/json', Origin: 'https://example.com' }, body: JSON.stringify(body) }), requestEnv()) }

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
  await env.DB.exec('DELETE FROM comments')
  setDriveFetch(async (input) => {
    const url = new URL(input.toString())
    if (url.pathname.endsWith('/files')) {
      const query = url.searchParams.get('q') ?? ''
      if (query.includes('mimeType =')) return json({ files: [{ id: project, name: 'Comments' }] })
      if (query.includes('mimeType contains') && query.includes(project)) return json({ files: [{ id: file, name: 'Comments.mp4', mimeType: 'video/mp4' }] })
    }
    return new Response('not found', { status: 404 })
  })
})

afterAll(() => setDriveFetch(fetch))

describe('comments', () => {
  it('creates and lists comments ordered by timestamp, supports replies and resolve', async () => {
    const later = await post({ body: 'later', timeMs: 200, authorName: 'Ada', clientId: 'client-ada-1234' })
    const earlier = await post({ body: 'earlier', timeMs: 100, authorName: 'Ada', clientId: 'client-ada-1234' })
    expect(later.status).toBe(201); expect(earlier.status).toBe(201)
    const parent = await earlier.json() as { id: string }
    const reply = await post({ body: 'reply', parentId: parent.id, timeMs: null, authorName: 'Grace', clientId: 'client-grace-1234' })
    expect(reply.status).toBe(201)
    const replyToReply = await post({ body: 'nested', parentId: (await reply.json() as { id: string }).id, authorName: 'Grace', clientId: 'client-grace-1234' })
    expect(replyToReply.status).toBe(400)
    const listed = await app.fetch(new Request(`https://example.com${endpoint}`), requestEnv())
    const rows = await listed.json() as Array<{ body: string; parentId: string | null }>
    expect(rows.map((row) => row.body)).toEqual(['earlier', 'later', 'reply'])
    const resolved = await app.fetch(new Request(`https://example.com${endpoint}/${parent.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', Origin: 'https://example.com' }, body: JSON.stringify({ resolved: true }) }), requestEnv())
    expect(resolved.status).toBe(200)
    expect((await resolved.json() as { resolved: boolean }).resolved).toBe(true)
  })

  it('validates input and soft-deletes a parent with its replies hidden', async () => {
    const invalid = await post({ body: '   ', timeMs: 0, authorName: 'Ada', clientId: 'client-ada-1234' })
    expect(invalid.status).toBe(400)
    expect(await invalid.json()).toEqual({ error: 'invalid', field: 'body' })
    const parentResponse = await post({ body: 'to delete', timeMs: 300, authorName: 'Ada', clientId: 'client-ada-1234' })
    const parent = await parentResponse.json() as { id: string }
    await post({ body: 'hidden reply', parentId: parent.id, authorName: 'Ada', clientId: 'client-ada-1234' })
    const deleted = await app.fetch(new Request(`https://example.com${endpoint}/${parent.id}`, { method: 'DELETE', headers: { Origin: 'https://example.com' } }), requestEnv())
    expect(deleted.status).toBe(204)
    const listed = await app.fetch(new Request(`https://example.com${endpoint}`), requestEnv())
    expect(JSON.stringify(await listed.json())).not.toContain('hidden reply')
  })

  it('returns 404 for an out-of-project video and comments from another file', async () => {
    const outside = await app.fetch(new Request('https://example.com/api/admin/projects/not-root/videos/not-video/comments'), requestEnv())
    expect(outside.status).toBe(404)
    await env.DB.prepare('INSERT INTO comments (id, project_id, file_id, author_name, author_client_id, body, time_ms, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind('other-comment', project, 'other-file', 'Ada', 'client-ada-1234', 'other', 0, new Date().toISOString(), new Date().toISOString()).run()
    const patch = await app.fetch(new Request(`https://example.com${endpoint}/other-comment`, { method: 'PATCH', headers: { 'content-type': 'application/json', Origin: 'https://example.com' }, body: JSON.stringify({ resolved: true }) }), requestEnv())
    expect(patch.status).toBe(404)
  })

  it('allows an empty body only when an annotation is present', async () => {
    const annotation = { v: 1, shapes: [{ t: 'rect', c: '#ff0000', w: 3, x: 0.1, y: 0.1, w2: 0.4, h: 0.3 }] }
    const withDrawing = await post({ body: '   ', annotation, timeMs: 0, clientId: 'client-drawing-1234' })
    expect(withDrawing.status).toBe(201)
    expect(await withDrawing.json()).toMatchObject({ body: '', annotation })
    const withoutDrawing = await post({ body: '   ', timeMs: 0, clientId: 'client-drawing-1234' })
    expect(withoutDrawing.status).toBe(400)
    expect(await withoutDrawing.json()).toEqual({ error: 'invalid', field: 'body' })
  })
  it('accepts a top-level comment without a time and still rejects a negative time', async () => {
    const general = await post({ body: 'general note', timeMs: null, clientId: 'client-general-1234' })
    expect(general.status).toBe(201)
    expect((await general.json() as { timeMs: number | null }).timeMs).toBeNull()
    const negative = await post({ body: 'bad', timeMs: -1, clientId: 'client-general-1234' })
    expect(negative.status).toBe(400)
  })
})
