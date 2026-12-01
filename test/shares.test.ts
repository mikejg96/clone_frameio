import { applyD1Migrations, env } from 'cloudflare:test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setDriveFetch } from '../src/drive'
import { app } from '../src/worker'

const root = 'shares-root'
const project = 'shares-project'
const file = 'shares-video'
const base = `https://example.com/api/admin/projects/${project}`
const adminEnv = () => ({ ...env, DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: 'shares-key', DEV_ADMIN_BYPASS: 'true' })
const reviewerEnv = () => ({ ...env, DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: 'shares-key' })
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
  await env.DB.exec('DELETE FROM share_links; DELETE FROM comments')
  setDriveFetch(async (input) => {
    const url = new URL(input.toString()); const query = url.searchParams.get('q') ?? ''
    if (url.pathname.endsWith('/files') && query.includes('mimeType =')) return json({ files: [{ id: project, name: 'Shares' }] })
    if (url.pathname.endsWith('/files') && query.includes('mimeType contains')) return json({ files: [{ id: file, name: 'Shared.mp4', mimeType: 'video/mp4' }] })
    if (url.searchParams.get('alt') === 'media') return new Response('video', { status: 200, headers: { 'content-type': 'video/mp4' } })
    return new Response('not found', { status: 404 })
  })
})
afterAll(() => setDriveFetch(fetch))

describe('share links and reviewer identity', () => {
  it('creates, lists, resolves, and revokes links', async () => {
    const created = await app.fetch(new Request(`${base}/share-links`, { method: 'POST' }), adminEnv())
    expect(created.status).toBe(201)
    const link = await created.json() as { token: string }
    expect(link.token).toHaveLength(43)
    expect((await app.fetch(new Request(`${base}/share-links`), adminEnv())).status).toBe(200)
    const projectResponse = await app.fetch(new Request(`https://example.com/api/s/${link.token}`), reviewerEnv())
    expect(projectResponse.status).toBe(200)
    const revoked = await app.fetch(new Request(`https://example.com/api/admin/share-links/${link.token}`, { method: 'DELETE' }), adminEnv())
    expect(revoked.status).toBe(204)
    const revokedResponse = await app.fetch(new Request(`https://example.com/api/s/${link.token}`), reviewerEnv())
    const unknownResponse = await app.fetch(new Request('https://example.com/api/s/not-a-real-token'), reviewerEnv())
    expect(revokedResponse.status).toBe(404); expect(await revokedResponse.text()).toBe(await unknownResponse.text())
  })

  it('sets mine, prevents reviewer edits/deletes, and permits resolve', async () => {
    const created = await app.fetch(new Request(`${base}/share-links`, { method: 'POST' }), adminEnv())
    const token = (await created.json() as { token: string }).token
    const reviewer = `https://example.com/api/s/${token}/videos/${file}/comments`
    const first = await app.fetch(new Request(reviewer, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Client-Id': 'reviewer-a' }, body: JSON.stringify({ body: 'mine', timeMs: 0, authorName: 'A', clientId: 'ignored' }) }), reviewerEnv())
    expect(first.status).toBe(201)
    const comment = await first.json() as { id: string; mine: boolean; authorClientId?: string }
    expect(comment.mine).toBe(true); expect(comment.authorClientId).toBeUndefined()
    const other = await app.fetch(new Request(`${base}/videos/${file}/comments`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Client-Id': 'admin-client' }, body: JSON.stringify({ body: 'other', timeMs: 100, authorName: 'B', clientId: 'admin-client' }) }), adminEnv())
    const otherComment = await other.json() as { id: string }
    const edit = await app.fetch(new Request(`${reviewer}/${otherComment.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'X-Client-Id': 'reviewer-a' }, body: JSON.stringify({ body: 'hijack' }) }), reviewerEnv())
    const remove = await app.fetch(new Request(`${reviewer}/${otherComment.id}`, { method: 'DELETE', headers: { 'X-Client-Id': 'reviewer-a' } }), reviewerEnv())
    const resolve = await app.fetch(new Request(`${reviewer}/${otherComment.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'X-Client-Id': 'reviewer-a' }, body: JSON.stringify({ resolved: true }) }), reviewerEnv())
    expect(edit.status).toBe(403); expect(remove.status).toBe(403); expect(resolve.status).toBe(200)
    const listed = await app.fetch(new Request(reviewer, { headers: { 'X-Client-Id': 'reviewer-a' } }), reviewerEnv())
    const rows = await listed.json() as Array<{ mine: boolean; authorClientId?: string }>
    expect(rows.some((row) => row.mine)).toBe(true); expect(rows.every((row) => row.authorClientId === undefined)).toBe(true)
  })
})
