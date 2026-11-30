import { env } from 'cloudflare:test'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { listProjects, listVideos, setDriveFetch } from '../src/drive'
import { app } from '../src/worker'

const root = 'root-folder'
const apiKey = 'test-api-key'
const requestedUrls: string[] = []

function jsonResponse(value: unknown): Response { return new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } }) }

beforeAll(() => {
  setDriveFetch(async (input) => {
    const url = new URL(input.toString())
    requestedUrls.push(url.toString())
    if (url.pathname.endsWith('/files/project-1')) return jsonResponse({ id: 'project-1', parents: [root], mimeType: 'application/vnd.google-apps.folder', trashed: false })
    if (url.pathname.endsWith('/files/outside')) return jsonResponse({ id: 'outside', parents: ['other-root'], mimeType: 'application/vnd.google-apps.folder', trashed: false })
    if (url.pathname.endsWith('/files')) {
      const query = url.searchParams.get('q') ?? ''
      if (query.includes('mimeType =')) return jsonResponse({ files: [{ id: 'project-2', name: 'Zeta' }, { id: 'project-1', name: 'Alpha' }] })
      if (query.includes('mimeType contains')) {
        if (url.searchParams.has('pageToken')) return jsonResponse({ files: [{ id: 'video-2', name: 'Second.mp4', mimeType: 'video/mp4', size: '2048', modifiedTime: '2026-01-02T00:00:00Z', videoMediaMetadata: { durationMillis: '61000', width: 1920, height: 1080 } }] })
        return jsonResponse({ nextPageToken: 'page-2', files: [{ id: 'video-1', name: 'First.mp4', mimeType: 'video/mp4', size: '1024', modifiedTime: '2026-01-01T00:00:00Z', thumbnailLink: 'https://thumb.test/1', videoMediaMetadata: { durationMillis: '90000', width: 1280, height: 720 } }] })
      }
    }
    return new Response('not found', { status: 404 })
  })
})

afterAll(() => setDriveFetch(fetch))
const driveEnv = () => ({ DRIVE_ROOT_FOLDER_ID: root, GOOGLE_API_KEY: apiKey })

describe('Google Drive client', () => {
  it('sends the API key on Drive calls and never exposes it in result data', async () => {
    await expect(listProjects(driveEnv())).resolves.toEqual([{ id: 'project-1', name: 'Alpha' }, { id: 'project-2', name: 'Zeta' }])
    expect(requestedUrls.some((url) => url.includes(`key=${apiKey}`))).toBe(true)
    expect(JSON.stringify(await listProjects(driveEnv()))).not.toContain(apiKey)
  })

  it('lists videos across pages and maps metadata to clean shapes', async () => {
    await expect(listVideos(driveEnv(), 'project-1')).resolves.toEqual([
      { id: 'video-1', name: 'First.mp4', mimeType: 'video/mp4', size: 1024, durationMs: 90000, width: 1280, height: 720, thumbnailUrl: 'https://thumb.test/1', modifiedTime: '2026-01-01T00:00:00Z' },
      { id: 'video-2', name: 'Second.mp4', mimeType: 'video/mp4', size: 2048, durationMs: 61000, width: 1920, height: 1080, thumbnailUrl: null, modifiedTime: '2026-01-02T00:00:00Z' },
    ])
    expect(requestedUrls.filter((url) => url.includes('key=')).length).toBeGreaterThan(0)
  })

  it('rejects folders outside the configured root', async () => {
    const response = await app.fetch(new Request('https://example.com/api/admin/projects/outside/videos'), { ...env, ...driveEnv() })
    expect(response.status).toBe(404)
  })

  it('returns 503 when the API key is not configured', async () => {
    const response = await app.fetch(new Request('https://example.com/api/admin/projects'), { ...env, DRIVE_ROOT_FOLDER_ID: root })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'drive_not_configured' })
  })
})
