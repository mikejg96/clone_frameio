import { Hono } from 'hono'
import type { Context } from 'hono'
import { DriveNotFoundError, assertVideoInRoot, listProjects, listVideos, streamVideo } from './drive'

type WorkerEnv = Env & { GOOGLE_API_KEY?: string }
const app = new Hono<{ Bindings: WorkerEnv }>().basePath('/api')

app.get('/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT 1').first()
    return c.json({ ok: true, db: true })
  } catch {
    return c.json({ ok: false, db: false }, 503)
  }
})

function driveConfigured(env: WorkerEnv): boolean {
  return Boolean(env.GOOGLE_API_KEY && env.DRIVE_ROOT_FOLDER_ID && !env.DRIVE_ROOT_FOLDER_ID.startsWith('REPLACE_WITH_'))
}

app.get('/admin/projects', async (c) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { return c.json(await listProjects(c.env)) } catch (error) {
    console.error('Failed to list Drive projects', error)
    return c.json({ error: 'drive_error' }, 500)
  }
})

app.get('/admin/projects/:projectId/videos', async (c) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { return c.json(await listVideos(c.env, c.req.param('projectId'))) } catch (error) {
    if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404)
    console.error('Failed to list Drive videos', error)
    return c.json({ error: 'drive_error' }, 500)
  }
})

app.get('/admin/projects/:projectId/videos/:fileId', async (c) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { return c.json(await assertVideoInRoot(c.env, c.req.param('projectId'), c.req.param('fileId'))) } catch (error) {
    if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404)
    console.error('Failed to inspect Drive video', error)
    return c.json({ error: 'drive_error' }, 500)
  }
})

const streamHandler = async (c: Context<{ Bindings: WorkerEnv }>) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  const fileId = c.req.param('fileId')
  const projectId = c.req.param('projectId')
  if (!fileId || !projectId) return c.json({ error: 'not_found' }, 404)
  try { return await streamVideo(c.env, projectId, fileId, c.req.raw) } catch (error) {
    if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404)
    console.error('Failed to stream Drive video', error)
    return c.json({ error: 'drive_error' }, 502)
  }
}

app.on(['GET', 'HEAD'], '/admin/projects/:projectId/videos/:fileId/stream', streamHandler)

export { app }
export default app
