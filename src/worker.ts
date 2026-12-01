import { Hono } from 'hono'
import type { Context } from 'hono'
import { authConfigured, clearSessionCookie, createSession, passwordMatches, readSession, sessionCookie, validSession, isLockedOut, recordFailure, clearFailures, clientNetwork } from './auth'
import { CommentForbiddenError, CommentsDisabledError, CommentValidationError, countComments, createComment, deleteComment, isValidClientId, listComments, listUnresolvedTopLevelCounts, updateComment } from './comments'
import { assertVideoInRoot, DriveNotFoundError, listProjects, listVideos, streamVideo } from './drive'
import { create as createShare, list as listShares, parseExpiry, recordVisit, resolve as resolveShare, revoke as revokeShare, ShareValidationError, touch as touchShare, update as updateShare, visitStats } from './shares'

type WorkerEnv = Env & { GOOGLE_API_KEY?: string; ADMIN_PASSWORD?: string; DEV_ADMIN_BYPASS?: string }
type Scope = { projectId: string; fileId: string }
type Ctx = Context<{ Bindings: WorkerEnv }>
type ScopeResolver = (c: Ctx) => Promise<Scope>

const app = new Hono<{ Bindings: WorkerEnv }>().basePath('/api')

function driveConfigured(env: WorkerEnv): boolean {
  return Boolean(env.GOOGLE_API_KEY && env.DRIVE_ROOT_FOLDER_ID && !env.DRIVE_ROOT_FOLDER_ID.startsWith('REPLACE_WITH_'))
}

function sameOrigin(c: Ctx): boolean {
  const origin = c.req.header('Origin')
  if (!origin) return false
  try {
    return new URL(origin).host === new URL(c.req.url).host
  } catch {
    return false
  }
}

function authError(c: Ctx, error: unknown) {
  if (error instanceof DriveNotFoundError || (error instanceof CommentValidationError && error.field === 'not_found')) return c.json({ error: 'not_found' }, 404)
  if (error instanceof CommentForbiddenError) return c.json({ error: 'forbidden' }, 403)
  if (error instanceof CommentValidationError || error instanceof ShareValidationError) return c.json({ error: 'invalid', field: error.field }, 400)
  console.error('Request failed', error)
  return c.json({ error: 'server_error' }, 500)
}

function notFound(c: Ctx) {
  return c.json({ error: 'not_found' }, 404)
}

async function driveGuard(c: Ctx, next: () => Promise<void>) {
  if (!driveConfigured(c.env)) return c.json({ error: 'drive_not_configured' }, 503)
  await next()
}

app.use('/auth/*', async (c, next) => {
  if (!['GET', 'HEAD'].includes(c.req.method) && !sameOrigin(c)) return c.json({ error: 'forbidden' }, 403)
  await next()
})

app.use('/admin/*', async (c, next) => {
  if (!['GET', 'HEAD'].includes(c.req.method) && !sameOrigin(c)) return c.json({ error: 'forbidden' }, 403)
  if (c.env.DEV_ADMIN_BYPASS === 'true') return next()
  if (!authConfigured(c.env)) return c.json({ error: 'admin_auth_not_configured' }, 503)
  if (!(await validSession(readSession(c.req.raw), c.env.ADMIN_PASSWORD!))) return c.json({ error: 'unauthorized' }, 401)
  await next()
})

app.use('/admin/*', driveGuard)
app.use('/s/*', driveGuard)

app.get('/health', async (c) => {
  try {
    await c.env.DB.prepare('SELECT 1').first()
    return c.json({ ok: true, db: true })
  } catch {
    return c.json({ ok: false, db: false }, 503)
  }
})

app.post('/auth/login', async (c) => {
  if (!authConfigured(c.env)) return c.json({ error: 'admin_auth_not_configured' }, 503)
  const ip = clientNetwork(c.req.header('CF-Connecting-IP') ?? 'unknown')
  if (await isLockedOut(c.env.DB, ip)) return c.json({ error: 'rate_limited' }, 429)
  const body = await c.req.json<{ password?: unknown }>().catch(() => ({}) as { password?: unknown })
  if (typeof body.password !== 'string' || !(await passwordMatches(body.password, c.env.ADMIN_PASSWORD!))) {
    await recordFailure(c.env.DB, ip)
    return c.json({ error: 'invalid_password' }, 401)
  }
  await clearFailures(c.env.DB, ip)
  const response = new Response(null, { status: 204 })
  response.headers.set('Set-Cookie', sessionCookie(await createSession(c.env.ADMIN_PASSWORD!)))
  return response
})

app.post('/auth/logout', (c) => {
  const response = new Response(null, { status: 204 })
  response.headers.set('Set-Cookie', clearSessionCookie())
  return response
})

app.get('/auth/me', async (c) => {
  const admin = c.env.DEV_ADMIN_BYPASS === 'true' || Boolean(c.env.ADMIN_PASSWORD && await validSession(readSession(c.req.raw), c.env.ADMIN_PASSWORD))
  return c.json({ admin })
})

async function projectInRoot(env: WorkerEnv, projectId: string) {
  const project = (await listProjects(env)).find((item) => item.id === projectId)
  if (!project) throw new DriveNotFoundError('Project not found')
  return project
}

const adminScope: ScopeResolver = async (c) => {
  const projectId = c.req.param('projectId')
  const fileId = c.req.param('fileId')
  if (!projectId || !fileId) throw new DriveNotFoundError('Missing scope')
  await assertVideoInRoot(c.env, projectId, fileId)
  return { projectId, fileId }
}

async function reviewerContext(c: Ctx) {
  const token = c.req.param('token')
  if (!token) throw new DriveNotFoundError('Share not found')
  const link = await resolveShare(c.env.DB, token)
  if (!link) throw new DriveNotFoundError('Share not found')
  const project = await projectInRoot(c.env, link.projectId)
  return { token, link, project }
}

const reviewerScope: ScopeResolver = async (c) => {
  const { link, project } = await reviewerContext(c)
  const fileId = c.req.param('fileId')
  if (!fileId || (link.targetType === 'video' && link.fileId !== fileId)) throw new DriveNotFoundError('Video not shared')
  await assertVideoInRoot(c.env, project.id, fileId)
  return { projectId: project.id, fileId }
}

async function reviewerWriteScope(c: Ctx) {
  const context = await reviewerContext(c)
  if (!context.link.allowComments) throw new CommentsDisabledError()
  const scope = await reviewerScope(c)
  return { context, scope }
}

async function listCommentHandler(c: Ctx, resolveScope: ScopeResolver) {
  try {
    return c.json(await listComments(c.env.DB, await resolveScope(c), c.req.header('X-Client-Id')))
  } catch (error) {
    return authError(c, error)
  }
}

async function createCommentHandler(c: Ctx, resolveScope: ScopeResolver, admin: boolean) {
  try {
    const scope = await resolveScope(c)
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>)
    const clientId = c.req.header('X-Client-Id') ?? (admin ? body.clientId as string | undefined : undefined)
    return c.json(await createComment(c.env.DB, scope, { ...body, clientId }), 201)
  } catch (error) {
    return authError(c, error)
  }
}

async function updateCommentHandler(c: Ctx, resolveScope: ScopeResolver, admin: boolean) {
  try {
    const id = c.req.param('id')
    if (!id) return notFound(c)
    return c.json(await updateComment(c.env.DB, await resolveScope(c), id, await c.req.json(), c.req.header('X-Client-Id'), admin))
  } catch (error) {
    return authError(c, error)
  }
}

async function deleteCommentHandler(c: Ctx, resolveScope: ScopeResolver, admin: boolean) {
  try {
    const id = c.req.param('id')
    if (!id) return notFound(c)
    await deleteComment(c.env.DB, await resolveScope(c), id, c.req.header('X-Client-Id'), admin)
    return c.body(null, 204)
  } catch (error) {
    return authError(c, error)
  }
}

async function streamHandler(c: Ctx, resolveScope: ScopeResolver) {
  // Only the page's <video> element may load the stream. Opening the URL in a tab
  // or fetching it from script is refused. Browsers send Sec-Fetch-Dest, and the page can't forge it.
  const dest = c.req.header('sec-fetch-dest')
  if (dest && dest !== 'video') return c.json({ error: 'forbidden' }, 403)
  try {
    const scope = await resolveScope(c)
    return await streamVideo(c.env, scope.projectId, scope.fileId, c.req.raw)
  } catch (error) {
    if (error instanceof DriveNotFoundError) return notFound(c)
    console.error('Failed to stream video', error)
    return c.json({ error: 'drive_error' }, 502)
  }
}

app.get('/admin/projects', async (c) => {
  try { return c.json(await listProjects(c.env)) } catch (error) { return authError(c, error) }
})
app.get('/admin/config', (c) => c.json({ driveFolderUrl: `https://drive.google.com/drive/folders/${encodeURIComponent(c.env.DRIVE_ROOT_FOLDER_ID)}` }))
app.get('/admin/projects/:projectId/videos', async (c) => {
  try { return c.json(await listVideos(c.env, c.req.param('projectId'))) } catch (error) { return authError(c, error) }
})
app.get('/admin/projects/:projectId/comment-counts', async (c) => {
  try {
    await projectInRoot(c.env, c.req.param('projectId'))
    return c.json(await listUnresolvedTopLevelCounts(c.env.DB, c.req.param('projectId')))
  } catch (error) { return authError(c, error) }
})
app.get('/admin/projects/:projectId/videos/:fileId', async (c) => {
  try { return c.json(await assertVideoInRoot(c.env, c.req.param('projectId'), c.req.param('fileId'))) } catch (error) { return authError(c, error) }
})
app.on(['GET', 'HEAD'], '/admin/projects/:projectId/videos/:fileId/stream', (c) => streamHandler(c, adminScope))
app.get('/admin/projects/:projectId/videos/:fileId/comments', (c) => listCommentHandler(c, adminScope))
app.post('/admin/projects/:projectId/videos/:fileId/comments', (c) => createCommentHandler(c, adminScope, true))
app.patch('/admin/projects/:projectId/videos/:fileId/comments/:id', (c) => updateCommentHandler(c, adminScope, true))
app.delete('/admin/projects/:projectId/videos/:fileId/comments/:id', (c) => deleteCommentHandler(c, adminScope, true))

async function shareDetails(c: Ctx, filter: { projectId?: string; fileId?: string } = {}) {
  const links = await listShares(c.env.DB, filter)
  const stats = await visitStats(c.env.DB, links.map((link) => link.token))
  const projects = await listProjects(c.env)
  const details = []
  for (const link of links) {
    const project = projects.find((item) => item.id === link.projectId)
    if (!project) continue
    const videos = await listVideos(c.env, link.projectId)
    const video = link.fileId ? videos.find((item) => item.id === link.fileId) : undefined
    const commentCount = await countComments(c.env.DB, link.projectId, link.fileId)
    const status = link.revokedAt ? 'revoked' : link.expiresAt && link.expiresAt <= new Date().toISOString() ? 'expired' : 'active'
    const visit = stats.get(link.token) ?? { visitors: 0, opens: 0 }
    details.push({ token: link.token, urlPath: `/s/${link.token}`, name: link.name, targetType: link.targetType, projectId: link.projectId, projectName: project.name, fileId: link.fileId, fileName: video?.name ?? null, allowComments: link.allowComments, expiresAt: link.expiresAt, createdAt: link.createdAt, lastOpenedAt: link.lastOpenedAt, visitors: visit.visitors, opens: visit.opens, commentCount, status })
  }
  return details
}

app.get('/admin/share-links', async (c) => {
  try { return c.json(await shareDetails(c, { projectId: c.req.query('projectId'), fileId: c.req.query('fileId') })) } catch (error) { return authError(c, error) }
})
app.post('/admin/share-links', async (c) => {
  try {
    const body = await c.req.json<{ targetType?: string; projectId?: string; fileId?: string; name?: string; allowComments?: boolean; expiresAt?: string | null }>()
    if (body.targetType !== 'project' && body.targetType !== 'video') throw new CommentValidationError('targetType')
    if (!body.projectId) throw new CommentValidationError('projectId')
    await projectInRoot(c.env, body.projectId)
    const videos = await listVideos(c.env, body.projectId)
    if (body.targetType === 'video' && (!body.fileId || !videos.some((video) => video.id === body.fileId))) throw new DriveNotFoundError('Video not found')
    if (body.name !== undefined && typeof body.name !== 'string') throw new ShareValidationError('name')
    const name = (body.name ?? '').trim().slice(0, 120) || (body.targetType === 'video' ? videos.find((video) => video.id === body.fileId)?.name ?? '' : (await projectInRoot(c.env, body.projectId)).name)
    return c.json(await createShare(c.env.DB, { targetType: body.targetType, projectId: body.projectId, fileId: body.fileId, name, allowComments: body.allowComments !== false, expiresAt: parseExpiry(body.expiresAt) ?? null }), 201)
  } catch (error) { return authError(c, error) }
})
app.patch('/admin/share-links/:token', async (c) => {
  try { const link = await updateShare(c.env.DB, c.req.param('token'), await c.req.json()); return link ? c.json(link) : notFound(c) } catch (error) { return authError(c, error) }
})
app.delete('/admin/share-links/:token', async (c) => {
  try { return (await revokeShare(c.env.DB, c.req.param('token'))) ? c.body(null, 204) : notFound(c) } catch (error) { return authError(c, error) }
})

app.get('/s/:token', async (c) => {
  try {
    const context = await reviewerContext(c)
    const isAdmin = Boolean(c.env.ADMIN_PASSWORD && await validSession(readSession(c.req.raw), c.env.ADMIN_PASSWORD))
    if (!isAdmin) {
      const visitorId = c.req.header('X-Client-Id')
      if (isValidClientId(visitorId)) await recordVisit(c.env.DB, context.token, visitorId.trim())
      await touchShare(c.env.DB, context.token)
    }
    const allVideos = await listVideos(c.env, context.project.id)
    const videos = context.link.targetType === 'video' ? allVideos.filter((video) => video.id === context.link.fileId) : allVideos
    return c.json({ link: { name: context.link.name, targetType: context.link.targetType, allowComments: context.link.allowComments }, project: context.project, videos })
  } catch (error) {
    if (error instanceof DriveNotFoundError) return notFound(c)
    return authError(c, error)
  }
})
app.get('/s/:token/videos/:fileId', async (c) => {
  try { const scope = await reviewerScope(c); return c.json(await assertVideoInRoot(c.env, scope.projectId, scope.fileId)) } catch (error) { if (error instanceof DriveNotFoundError) return notFound(c); return authError(c, error) }
})
app.on(['GET', 'HEAD'], '/s/:token/videos/:fileId/stream', (c) => streamHandler(c, reviewerScope))
app.get('/s/:token/videos/:fileId/comments', (c) => listCommentHandler(c, reviewerScope))

async function reviewerWrite(c: Ctx, handler: () => Promise<Response>) {
  try {
    await reviewerWriteScope(c)
    return await handler()
  } catch (error) {
    return error instanceof CommentsDisabledError ? c.json({ error: 'comments_disabled' }, 403) : authError(c, error)
  }
}

app.post('/s/:token/videos/:fileId/comments', (c) => reviewerWrite(c, () => createCommentHandler(c, reviewerScope, false)))
app.patch('/s/:token/videos/:fileId/comments/:id', (c) => reviewerWrite(c, () => updateCommentHandler(c, reviewerScope, false)))
app.delete('/s/:token/videos/:fileId/comments/:id', (c) => reviewerWrite(c, () => deleteCommentHandler(c, reviewerScope, false)))

export { app }
export default app
