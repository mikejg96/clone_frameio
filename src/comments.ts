export type CommentScope = { projectId: string; fileId: string }
export type CommentRecord = { id: string; parentId: string | null; authorName: string; body: string; timeMs: number | null; resolved: boolean; createdAt: string; updatedAt: string; mine: boolean }
export type CreateCommentInput = { body?: unknown; timeMs?: unknown; parentId?: unknown; authorName?: unknown; clientId?: unknown }
export type UpdateCommentInput = { body?: unknown; resolved?: unknown }

export class CommentValidationError extends Error {
  constructor(readonly field: string) {
    super(`Invalid comment ${field}`)
    this.name = 'CommentValidationError'
  }
}
export class CommentForbiddenError extends Error {
  constructor() {
    super('Forbidden')
    this.name = 'CommentForbiddenError'
  }
}
export class CommentsDisabledError extends Error {
  constructor() {
    super('Comments disabled')
    this.name = 'CommentsDisabledError'
  }
}

const trimString = (value: unknown, field: string, max: number, min = 1): string => {
  if (typeof value !== 'string') throw new CommentValidationError(field)
  const result = value.trim()
  if (result.length < min || result.length > max) throw new CommentValidationError(field)
  return result
}

const integerTime = (value: unknown): number => {
  if (!Number.isInteger(value) || (value as number) < 0) throw new CommentValidationError('timeMs')
  return value as number
}

function mapRow(row: Record<string, unknown>, clientId?: string): CommentRecord {
  return {
    id: String(row.id),
    parentId: row.parent_id === null ? null : String(row.parent_id),
    authorName: String(row.author_name),
    body: String(row.body),
    timeMs: row.time_ms === null ? null : Number(row.time_ms),
    resolved: Number(row.resolved) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    mine: Boolean(clientId && row.author_client_id === clientId),
  }
}

const selectFields = 'id,parent_id,author_name,author_client_id,body,time_ms,resolved,created_at,updated_at'

export async function listComments(db: D1Database, scope: CommentScope, clientId?: string): Promise<CommentRecord[]> {
  const result = await db
    .prepare(`SELECT ${selectFields} FROM comments WHERE file_id = ? AND deleted_at IS NULL AND (parent_id IS NULL OR parent_id IN (SELECT id FROM comments WHERE file_id = ? AND parent_id IS NULL AND deleted_at IS NULL)) ORDER BY time_ms IS NULL, time_ms, created_at`)
    .bind(scope.fileId, scope.fileId)
    .all<Record<string, unknown>>()
  return result.results.map((row) => mapRow(row, clientId))
}

export async function listUnresolvedTopLevelCounts(db: D1Database, projectId: string): Promise<Record<string, number>> {
  const result = await db
    .prepare('SELECT file_id, COUNT(*) AS count FROM comments WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL AND resolved = 0 GROUP BY file_id')
    .bind(projectId)
    .all<{ file_id: string; count: number }>()
  return Object.fromEntries(result.results.map((row) => [row.file_id, Number(row.count)]))
}

export async function countComments(db: D1Database, projectId: string, fileId?: string | null): Promise<number> {
  const query = fileId
    ? db
        .prepare('SELECT COUNT(*) AS count FROM comments WHERE project_id = ? AND file_id = ? AND parent_id IS NULL AND deleted_at IS NULL')
        .bind(projectId, fileId)
    : db
        .prepare('SELECT COUNT(*) AS count FROM comments WHERE project_id = ? AND parent_id IS NULL AND deleted_at IS NULL')
        .bind(projectId)
  const row = await query.first<{ count: number }>()
  return Number(row?.count ?? 0)
}

export async function createComment(db: D1Database, scope: CommentScope, input: CreateCommentInput): Promise<CommentRecord> {
  const body = trimString(input.body, 'body', 5000)
  const authorName = trimString(input.authorName, 'authorName', 80)
  const clientId = trimString(input.clientId, 'clientId', 100, 8)
  const parentId = input.parentId === undefined || input.parentId === null || input.parentId === '' ? null : trimString(input.parentId, 'parentId', 100)
  let timeMs: number | null
  if (parentId) {
    if (input.timeMs !== undefined && input.timeMs !== null) throw new CommentValidationError('timeMs')
    const parent = await db
      .prepare('SELECT id FROM comments WHERE id = ? AND file_id = ? AND parent_id IS NULL AND deleted_at IS NULL')
      .bind(parentId, scope.fileId)
      .first()
    if (!parent) throw new CommentValidationError('parentId')
    timeMs = null
  } else {
    timeMs = integerTime(input.timeMs)
  }
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  await db
    .prepare('INSERT INTO comments (id, project_id, file_id, parent_id, author_name, author_client_id, body, time_ms, resolved, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)')
    .bind(id, scope.projectId, scope.fileId, parentId, authorName, clientId, body, timeMs, now, now)
    .run()
  const row = await db.prepare(`SELECT ${selectFields} FROM comments WHERE id = ?`).bind(id).first<Record<string, unknown>>()
  if (!row) throw new Error('Comment insert failed')
  return mapRow(row, clientId)
}

export async function updateComment(db: D1Database, scope: CommentScope, id: string, input: UpdateCommentInput, clientId?: string, isAdmin = false): Promise<CommentRecord> {
  const existing = await db
    .prepare(`SELECT ${selectFields} FROM comments WHERE id = ? AND file_id = ? AND deleted_at IS NULL`)
    .bind(id, scope.fileId)
    .first<Record<string, unknown>>()
  if (!existing) throw new CommentValidationError('not_found')
  if (!isAdmin && input.body !== undefined && existing.author_client_id !== clientId) throw new CommentForbiddenError()
  const body = input.body === undefined ? String(existing.body) : trimString(input.body, 'body', 5000)
  const resolved = input.resolved === undefined ? Number(existing.resolved) : input.resolved === true ? 1 : input.resolved === false ? 0 : (() => { throw new CommentValidationError('resolved') })()
  const now = new Date().toISOString()
  await db
    .prepare('UPDATE comments SET body = ?, resolved = ?, updated_at = ? WHERE id = ? AND file_id = ? AND deleted_at IS NULL')
    .bind(body, resolved, now, id, scope.fileId)
    .run()
  const row = await db.prepare(`SELECT ${selectFields} FROM comments WHERE id = ?`).bind(id).first<Record<string, unknown>>()
  if (!row) throw new Error('Comment update failed')
  return mapRow(row, clientId)
}

export async function deleteComment(db: D1Database, scope: CommentScope, id: string, clientId?: string, isAdmin = false): Promise<void> {
  if (!isAdmin) {
    const owner = await db
      .prepare('SELECT author_client_id FROM comments WHERE id = ? AND file_id = ? AND deleted_at IS NULL')
      .bind(id, scope.fileId)
      .first<{ author_client_id: string }>()
    if (!owner) throw new CommentValidationError('not_found')
    if (owner.author_client_id !== clientId) throw new CommentForbiddenError()
  }
  const now = new Date().toISOString()
  const result = await db
    .prepare('UPDATE comments SET deleted_at = ?, updated_at = ? WHERE id = ? AND file_id = ? AND deleted_at IS NULL')
    .bind(now, now, id, scope.fileId)
    .run()
  if (!result.meta.changes) throw new CommentValidationError('not_found')
}
