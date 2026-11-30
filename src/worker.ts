import { Hono } from 'hono'
import type { Context } from 'hono'
import { DriveNotFoundError, assertVideoInRoot, listProjects, listVideos, streamVideo } from './drive'
import { CommentValidationError, createComment, deleteComment, listComments, listUnresolvedTopLevelCounts, updateComment } from './comments'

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

async function verifiedCommentScope(c: Context<{ Bindings: WorkerEnv }>) {
  const projectId = c.req.param('projectId')
  const fileId = c.req.param('fileId')
  if (!projectId || !fileId) throw new DriveNotFoundError('Missing video scope')
  await assertVideoInRoot(c.env, projectId, fileId)
  return { projectId, fileId }
}

function commentError(c: Context<{ Bindings: WorkerEnv }>, error: unknown) {
  if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404)
  if (error instanceof CommentValidationError) return error.field === 'not_found' ? c.json({ error: 'not_found' }, 404) : c.json({ error: 'invalid', field: error.field }, 400)
  console.error('Comment operation failed', error)
  return c.json({ error: 'comment_error' }, 500)
}

app.get('/admin/projects/:projectId/videos/:fileId/comments', async (c) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { return c.json(await listComments(c.env.DB, await verifiedCommentScope(c))) } catch (error) { return commentError(c, error) }
})

app.get('/admin/projects/:projectId/comment-counts', async (c) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try {
    const projectId = c.req.param('projectId')
    if (!(await listProjects(c.env)).some((project) => project.id === projectId)) return c.json({ error: 'not_found' }, 404)
    return c.json(await listUnresolvedTopLevelCounts(c.env.DB, projectId))
  } catch (error) { return commentError(c, error) }
})

app.post('/admin/projects/:projectId/videos/:fileId/comments', async (c) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try {
    const scope = await verifiedCommentScope(c)
    let input: unknown
    try { input = await c.req.json() } catch { throw new CommentValidationError('body') }
    return c.json(await createComment(c.env.DB, scope, (input && typeof input === 'object' ? input : {}) as Record<string, unknown>), 201)
  } catch (error) { return commentError(c, error) }
})

app.patch('/admin/projects/:projectId/videos/:fileId/comments/:id', async (c) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try {
    const scope = await verifiedCommentScope(c)
    let input: unknown
    try { input = await c.req.json() } catch { throw new CommentValidationError('body') }
    return c.json(await updateComment(c.env.DB, scope, c.req.param('id'), (input && typeof input === 'object' ? input : {}) as Record<string, unknown>))
  } catch (error) { return commentError(c, error) }
})

app.delete('/admin/projects/:projectId/videos/:fileId/comments/:id', async (c) => {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { await deleteComment(c.env.DB, await verifiedCommentScope(c), c.req.param('id')); return c.body(null, 204) } catch (error) { return commentError(c, error) }
})

export { app }
export default app
