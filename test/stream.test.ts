import { env } from 'cloudflare:test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { setDriveFetch } from '../src/drive'
import { app } from '../src/worker'

const root = 'stream-root'
const key = 'stream-test-key'
let mediaHeaders: Headers | undefined
let upstreamStatus = 206

function json(value: unknown) { return new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } }) }

beforeAll(() => {
  setDriveFetch(async (input, init) => {
    const url = new URL(input.toString())
    if (url.pathname.endsWith('/files')) {
      const query = url.searchParams.get('q') ?? ''
      if (query.includes('mimeType =')) return json({ files: [{ id: 'project-good', name: 'Good project' }] })
      if (query.includes('mimeType contains') && query.includes('project-good')) return json({ files: [{ id: 'video-good', name: 'Good.mp4', mimeType: 'video/mp4', size: '11', modifiedTime: '2026-01-01T00:00:00Z' }] })
    }
    if (url.searchParams.get('alt') === 'media') {
      mediaHeaders = new Headers(init?.headers)
      if (upstreamStatus === 403) return new Response(`denied key=${key}`, { status: 403, headers: { 'x-upstream-secret': key } })
      return new Response('video bytes', { status: upstreamStatus, headers: { 'content-type': 'video/mp4', 'content-length': '11', 'content-range': 'bytes 0-10/100', etag: 'etag-1', 'x-unwanted': key } })
    }
    return new Response('not found', { status: 404 })
  })
})

afterAll(() => setDriveFetch(fetch))

describe('video streaming', () => {
  it('forwards Range and preserves a 206 content range', async () => {
    upstreamStatus = 206
    const response = await app.fetch(new Request('https://example.com/api/admin/projects/project-good/videos/video-good/stream', { headers: { Range: 'bytes=0-10', 'If-Range': 'etag-1', 'X-Should-Not-Forward': 'no' } }), { ...env, DEV_ADMIN_BYPASS: 'true', DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: key })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe('bytes 0-10/100')
    expect(mediaHeaders?.get('range')).toBe('bytes=0-10')
    expect(mediaHeaders?.get('if-range')).toBe('etag-1')
    expect(mediaHeaders?.has('x-should-not-forward')).toBe(false)
  })

  it.each(['document', 'empty'])('refuses Sec-Fetch-Dest %s so the stream only plays in the player', async (dest) => {
    const response = await app.fetch(new Request('https://example.com/api/admin/projects/project-good/videos/video-good/stream', { headers: { 'Sec-Fetch-Dest': dest } }), { ...env, DEV_ADMIN_BYPASS: 'true', DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: key })
    expect(response.status).toBe(403)
  })

  it('returns metadata for a valid video', async () => {
    const response = await app.fetch(new Request('https://example.com/api/admin/projects/project-good/videos/video-good'), { ...env, DEV_ADMIN_BYPASS: 'true', DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: key })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ id: 'video-good', name: 'Good.mp4', mimeType: 'video/mp4', projectId: 'project-good' })
  })

  it.each([
    ['project-outside', 'video-outside'],
    ['project-good', 'video-missing'],
  ])('returns 404 when %s does not authorize %s', async (projectId, fileId) => {
    const response = await app.fetch(new Request(`https://example.com/api/admin/projects/${projectId}/videos/${fileId}/stream`), { ...env, DEV_ADMIN_BYPASS: 'true', DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: key })
    expect(response.status).toBe(404)
  })

  it('returns a generic 502 for upstream errors without leaking the API key', async () => {
    upstreamStatus = 403
    const response = await app.fetch(new Request('https://example.com/api/admin/projects/project-good/videos/video-good/stream'), { ...env, DEV_ADMIN_BYPASS: 'true', DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: key })
    const body = await response.text()
    expect(response.status).toBe(502)
    expect(body).not.toContain('key=')
    expect([...response.headers.values()].join('\n')).not.toContain('key=')
    upstreamStatus = 206
  })
})
