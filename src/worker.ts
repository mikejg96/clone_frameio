import { Hono } from 'hono'
import type { Context } from 'hono'
import { accessConfigured, accessUnauthorized, verifyAccess } from './access'
import { CommentForbiddenError, CommentValidationError, createComment, deleteComment, listComments, listUnresolvedTopLevelCounts, updateComment } from './comments'
import { DriveNotFoundError, assertVideoInRoot, listProjects, listVideos, streamVideo } from './drive'
import { create as createShare, listActive as listActiveShares, resolve as resolveShare, revoke as revokeShare } from './shares'

type WorkerEnv = Env & { GOOGLE_API_KEY?: string; ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string; DEV_ADMIN_BYPASS?: string }
type Scope = { projectId: string; fileId: string }
type ScopeResolver = (c: Context<{ Bindings: WorkerEnv }>) => Promise<Scope>
const app = new Hono<{ Bindings: WorkerEnv }>().basePath('/api')

const driveConfigured = (env: WorkerEnv) => Boolean(env.GOOGLE_API_KEY && env.DRIVE_ROOT_FOLDER_ID && !env.DRIVE_ROOT_FOLDER_ID.startsWith('REPLACE_WITH_'))
const authConfigured = (env: WorkerEnv) => env.DEV_ADMIN_BYPASS === 'true' || accessConfigured(env)

app.use('/admin/*', async (c, next) => {
  if (!authConfigured(c.env)) return c.json({ error: 'admin_auth_not_configured' }, 503)
  if (c.env.DEV_ADMIN_BYPASS !== 'true' && !(await verifyAccess(c.req.raw, c.env))) return accessUnauthorized()
  await next()
})

app.get('/health', async (c) => {
  try { await c.env.DB.prepare('SELECT 1').first(); return c.json({ ok: true, db: true }) } catch { return c.json({ ok: false, db: false }, 503) }
})

function commentError(c: Context<{ Bindings: WorkerEnv }>, error: unknown) {
  if (error instanceof DriveNotFoundError || error instanceof CommentValidationError && error.field === 'not_found') return c.json({ error: 'not_found' }, 404)
  if (error instanceof CommentForbiddenError) return c.json({ error: 'forbidden' }, 403)
  if (error instanceof CommentValidationError) return c.json({ error: 'invalid', field: error.field }, 400)
  console.error('Comment operation failed', error)
  return c.json({ error: 'comment_error' }, 500)
}

async function projectInRoot(env: WorkerEnv, projectId: string) {
  const project = (await listProjects(env)).find((item) => item.id === projectId)
  if (!project) throw new DriveNotFoundError('Project not found')
  return project
}

const adminScope: ScopeResolver = async (c) => {
  const projectId = c.req.param('projectId'); const fileId = c.req.param('fileId')
  if (!projectId || !fileId) throw new DriveNotFoundError('Missing scope')
  await assertVideoInRoot(c.env, projectId, fileId)
  return { projectId, fileId }
}

const reviewerProject = async (c: Context<{ Bindings: WorkerEnv }>) => {
  const token = c.req.param('token'); if (!token) throw new DriveNotFoundError('Share link not found'); const projectId = await resolveShare(c.env.DB, token)
  if (!projectId) throw new DriveNotFoundError('Share link not found')
  return projectInRoot(c.env, projectId)
}

const reviewerScope: ScopeResolver = async (c) => {
  const project = await reviewerProject(c); const fileId = c.req.param('fileId')
  if (!fileId) throw new DriveNotFoundError('Missing scope')
  await assertVideoInRoot(c.env, project.id, fileId)
  return { projectId: project.id, fileId }
}

async function listCommentHandler(c: Context<{ Bindings: WorkerEnv }>, resolveScope: ScopeResolver) {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { return c.json(await listComments(c.env.DB, await resolveScope(c), c.req.header('X-Client-Id'))) } catch (error) { return commentError(c, error) }
}

async function createCommentHandler(c: Context<{ Bindings: WorkerEnv }>, resolveScope: ScopeResolver, admin: boolean) {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try {
    const scope = await resolveScope(c); const body = await c.req.json<Record<string, unknown>>().catch(() => ({}))
    const clientId = c.req.header('X-Client-Id') ?? (admin ? (body as Record<string, unknown>).clientId as string | undefined : undefined)
    return c.json(await createComment(c.env.DB, scope, { ...body, clientId }), 201)
  } catch (error) { return commentError(c, error) }
}

async function updateCommentHandler(c: Context<{ Bindings: WorkerEnv }>, resolveScope: ScopeResolver, admin: boolean) {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { const id = c.req.param('id'); if (!id) throw new CommentValidationError('not_found'); return c.json(await updateComment(c.env.DB, await resolveScope(c), id, await c.req.json(), c.req.header('X-Client-Id'), admin)) } catch (error) { return commentError(c, error) }
}

async function deleteCommentHandler(c: Context<{ Bindings: WorkerEnv }>, resolveScope: ScopeResolver, admin: boolean) {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { const id = c.req.param('id'); if (!id) throw new CommentValidationError('not_found'); await deleteComment(c.env.DB, await resolveScope(c), id, c.req.header('X-Client-Id'), admin); return c.body(null, 204) } catch (error) { return commentError(c, error) }
}

async function streamHandler(c: Context<{ Bindings: WorkerEnv }>, resolveScope: ScopeResolver) {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  try { const scope = await resolveScope(c); return await streamVideo(c.env, scope.projectId, scope.fileId, c.req.raw) } catch (error) { if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404); console.error('Failed to stream Drive video', error); return c.json({ error: 'drive_error' }, 502) }
}

app.get('/admin/projects', async (c) => { if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503); try { return c.json(await listProjects(c.env)) } catch (error) { console.error('Failed to list Drive projects', error); return c.json({ error: 'drive_error' }, 500) } })
app.get('/admin/projects/:projectId/videos', async (c) => { if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503); try { return c.json(await listVideos(c.env, c.req.param('projectId'))) } catch (error) { if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404); console.error('Failed to list Drive videos', error); return c.json({ error: 'drive_error' }, 500) } })
app.get('/admin/projects/:projectId/comment-counts', async (c) => { if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503); try { await projectInRoot(c.env, c.req.param('projectId')); return c.json(await listUnresolvedTopLevelCounts(c.env.DB, c.req.param('projectId'))) } catch (error) { return commentError(c, error) } })
app.get('/admin/projects/:projectId/videos/:fileId', async (c) => { if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503); try { return c.json(await assertVideoInRoot(c.env, c.req.param('projectId'), c.req.param('fileId'))) } catch (error) { if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404); console.error('Failed to inspect Drive video', error); return c.json({ error: 'drive_error' }, 500) } })
app.on(['GET', 'HEAD'], '/admin/projects/:projectId/videos/:fileId/stream', (c) => streamHandler(c, adminScope))
app.get('/admin/projects/:projectId/videos/:fileId/comments', (c) => listCommentHandler(c, adminScope))
app.post('/admin/projects/:projectId/videos/:fileId/comments', (c) => createCommentHandler(c, adminScope, true))
app.patch('/admin/projects/:projectId/videos/:fileId/comments/:id', (c) => updateCommentHandler(c, adminScope, true))
app.delete('/admin/projects/:projectId/videos/:fileId/comments/:id', (c) => deleteCommentHandler(c, adminScope, true))

app.get('/admin/projects/:projectId/share-links', async (c) => { if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503); try { await projectInRoot(c.env, c.req.param('projectId')); return c.json(await listActiveShares(c.env.DB, c.req.param('projectId'))) } catch (error) { return commentError(c, error) } })
app.post('/admin/projects/:projectId/share-links', async (c) => { if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503); try { const projectId = c.req.param('projectId'); await projectInRoot(c.env, projectId); return c.json(await createShare(c.env.DB, projectId), 201) } catch (error) { return commentError(c, error) } })
app.delete('/admin/share-links/:token', async (c) => { try { if (!(await revokeShare(c.env.DB, c.req.param('token')))) return c.json({ error: 'not_found' }, 404); return c.body(null, 204) } catch (error) { console.error('Failed to revoke share link', error); return c.json({ error: 'share_error' }, 500) } })

app.get('/s/:token', async (c) => { if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503); try { const project = await reviewerProject(c); const videos = await listVideos(c.env, project.id); const commentCounts = await listUnresolvedTopLevelCounts(c.env.DB, project.id); return c.json({ project, videos, commentCounts }) } catch (error) { if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404); console.error('Failed to load share link', error); return c.json({ error: 'share_error' }, 500) } })
app.get('/s/:token/videos/:fileId', async (c) => { if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503); try { const scope = await reviewerScope(c); return c.json(await assertVideoInRoot(c.env, scope.projectId, scope.fileId)) } catch (error) { if (error instanceof DriveNotFoundError) return c.json({ error: 'not_found' }, 404); console.error('Failed to inspect shared video', error); return c.json({ error: 'share_error' }, 500) } })
app.on(['GET', 'HEAD'], '/s/:token/videos/:fileId/stream', (c) => streamHandler(c, reviewerScope))
app.get('/s/:token/videos/:fileId/comments', (c) => listCommentHandler(c, reviewerScope))
app.post('/s/:token/videos/:fileId/comments', (c) => createCommentHandler(c, reviewerScope, false))
app.patch('/s/:token/videos/:fileId/comments/:id', (c) => updateCommentHandler(c, reviewerScope, false))
app.delete('/s/:token/videos/:fileId/comments/:id', (c) => deleteCommentHandler(c, reviewerScope, false))

export { app }
export default app
