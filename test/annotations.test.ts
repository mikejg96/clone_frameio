import { applyD1Migrations, env } from 'cloudflare:test'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setDriveFetch } from '../src/drive'
import { app } from '../src/worker'

const root = 'ann-root'
const project = 'ann-project'
const file = 'ann-video'
const origin = 'https://example.com'
const adminEnv = () => ({ ...env, DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: 'ann-key', DEV_ADMIN_BYPASS: 'true' })
const reviewerEnv = () => ({ ...env, DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: 'ann-key' })
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } })
const commentsPath = `/api/admin/projects/${project}/videos/${file}/comments`

const valid = {
  v: 1,
  shapes: [
    { t: 'pen', c: '#ff0000', w: 3, pts: [[0.1, 0.1], [0.2, 0.25]] },
    { t: 'arrow', c: '#000000', w: 4, from: [0.5, 0.5], to: [0.6, 0.4] },
    { t: 'rect', c: '#ffffff', w: 2, x: 0.3, y: 0.3, w2: 0.2, h: 0.1 },
  ],
}

function post(body: Record<string, unknown>, path = commentsPath, envFor = adminEnv, headers: Record<string, string> = {}) {
  return app.fetch(
    new Request(`${origin}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: origin, 'X-Client-Id': 'client-annotations', ...headers },
      body: JSON.stringify({ body: 'see drawing', timeMs: 2000, ...body }),
    }),
    envFor(),
  )
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
  setDriveFetch(async (input) => {
    const url = new URL(input.toString())
    const query = url.searchParams.get('q') ?? ''
    if (url.pathname.endsWith('/files') && query.includes('mimeType =')) return json({ files: [{ id: project, name: 'Ann' }] })
    if (url.pathname.endsWith('/files') && query.includes('mimeType contains'))
      return json({ files: [{ id: file, name: 'Ann.mp4', mimeType: 'video/mp4' }] })
    return new Response('not found', { status: 404 })
  })
})
beforeEach(async () => {
  await env.DB.exec('DELETE FROM comments; DELETE FROM share_links')
})
afterAll(() => setDriveFetch(fetch))

describe('anonymous comments', () => {
  it('accepts a comment without a name and returns an empty authorName', async () => {
    const response = await post({})
    expect(response.status).toBe(201)
    expect(((await response.json()) as { authorName: string }).authorName).toBe('')
  })
})

describe('annotations', () => {
  it('round-trips a valid drawing and drops unknown fields', async () => {
    const withExtra = { ...valid, shapes: [{ ...valid.shapes[0], evil: '<script>' }, ...valid.shapes.slice(1)] }
    const created = await post({ annotation: withExtra })
    expect(created.status).toBe(201)
    const listed = (await (await app.fetch(new Request(`${origin}${commentsPath}`), adminEnv())).json()) as Array<{ annotation: unknown }>
    expect(listed[0].annotation).toEqual(valid)
  })

  it.each([
    ['bad colour', { v: 1, shapes: [{ ...valid.shapes[1], c: '#123456' }] }],
    ['old colour', { v: 1, shapes: [{ ...valid.shapes[1], c: '#40a9ff' }] }],
    ['coordinate outside 0..1', { v: 1, shapes: [{ ...valid.shapes[1], to: [1.5, 0.2] }] }],
    ['unknown shape', { v: 1, shapes: [{ t: 'circle', c: '#ffffff', w: 2 }] }],
    ['width out of range', { v: 1, shapes: [{ ...valid.shapes[2], w: 20 }] }],
    ['too many shapes', { v: 1, shapes: Array.from({ length: 51 }, () => valid.shapes[1]) }],
    ['too many points', { v: 1, shapes: [{ t: 'pen', c: '#ffffff', w: 2, pts: Array.from({ length: 501 }, () => [0.5, 0.5]) }] }],
    ['wrong version', { v: 2, shapes: [] }],
  ])('rejects %s', async (_label, annotation) => {
    const response = await post({ annotation })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ field: 'annotation' })
  })

  it('rejects an oversized drawing', async () => {
    const pts = Array.from({ length: 500 }, (_, i) => [i / 1000 + 0.123456789, 0.987654321])
    const annotation = { v: 1, shapes: Array.from({ length: 10 }, () => ({ t: 'pen', c: '#ffffff', w: 2, pts })) }
    expect((await post({ annotation })).status).toBe(400)
  })

  it('rejects a drawing on a reply', async () => {
    const parent = (await (await post({})).json()) as { id: string }
    const reply = await post({ parentId: parent.id, timeMs: null, annotation: valid })
    expect(reply.status).toBe(400)
  })

  it('a link with comments off cannot post a drawing', async () => {
    const created = await app.fetch(
      new Request(`${origin}/api/admin/share-links`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Origin: origin },
        body: JSON.stringify({ targetType: 'video', projectId: project, fileId: file, allowComments: false }),
      }),
      adminEnv(),
    )
    const { token } = (await created.json()) as { token: string }
    const response = await post({ annotation: valid }, `/api/s/${token}/videos/${file}/comments`, reviewerEnv)
    expect(response.status).toBe(403)
  })
})
