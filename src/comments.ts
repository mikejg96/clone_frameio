export type CommentScope = { projectId: string; fileId: string }
export type Annotation = {
  v: 1
  shapes: Array<Record<string, unknown>>
}
export type CommentRecord = { id: string; parentId: string | null; authorName: string; body: string; timeMs: number | null; resolved: boolean; createdAt: string; updatedAt: string; mine: boolean; annotation: Annotation | null }
export type CreateCommentInput = { body?: unknown; timeMs?: unknown; parentId?: unknown; authorName?: unknown; clientId?: unknown; annotation?: unknown }
export type UpdateCommentInput = { body?: unknown; resolved?: unknown }

export function isValidClientId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length >= 8 && value.trim().length <= 100
}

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
  let annotation: Annotation | null = null
  if (typeof row.annotation === 'string' && row.annotation) {
    try { annotation = JSON.parse(row.annotation) as Annotation } catch { annotation = null }
  }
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
    annotation,
  }
}

const selectFields = 'id,parent_id,author_name,author_client_id,body,time_ms,resolved,created_at,updated_at,annotation'

const annotationColors = new Set(['#ff0000', '#000000', '#ffffff'])

function coordinate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new CommentValidationError('annotation')
  return value
}

function point(value: unknown): [number, number] {
  if (!Array.isArray(value) || value.length !== 2) throw new CommentValidationError('annotation')
  return [coordinate(value[0]), coordinate(value[1])]
}

function validateAnnotation(value: unknown, topLevel: boolean): string | null {
  if (value === undefined || value === null || value === '') return null
  if (!topLevel || typeof value !== 'object' || Array.isArray(value)) throw new CommentValidationError('annotation')
  const annotation = value as { v?: unknown; shapes?: unknown }
  if (annotation.v !== 1 || !Array.isArray(annotation.shapes) || annotation.shapes.length > 50) throw new CommentValidationError('annotation')
  const clean: Array<Record<string, unknown>> = []
  for (const shapeValue of annotation.shapes) {
    if (!shapeValue || typeof shapeValue !== 'object' || Array.isArray(shapeValue)) throw new CommentValidationError('annotation')
    const shape = shapeValue as Record<string, unknown>
    if (typeof shape.c !== 'string' || !annotationColors.has(shape.c) || typeof shape.w !== 'number' || !Number.isFinite(shape.w) || shape.w < 1 || shape.w > 8) throw new CommentValidationError('annotation')
    if (shape.t === 'pen') {
      if (!Array.isArray(shape.pts) || shape.pts.length > 500) throw new CommentValidationError('annotation')
      shape.pts.forEach(point)
      clean.push({ t: 'pen', c: shape.c, w: shape.w, pts: shape.pts })
      continue
    }
    if (shape.t === 'arrow') {
      point(shape.from)
      point(shape.to)
      clean.push({ t: 'arrow', c: shape.c, w: shape.w, from: shape.from, to: shape.to })
      continue
    }
    if (shape.t === 'rect') {
      coordinate(shape.x)
      coordinate(shape.y)
      coordinate(shape.w2)
      coordinate(shape.h)
      clean.push({ t: 'rect', c: shape.c, w: shape.w, x: shape.x, y: shape.y, w2: shape.w2, h: shape.h })
      continue
    }
    throw new CommentValidationError('annotation')
  }
  const serialized = JSON.stringify({ v: 1, shapes: clean })
  if (new TextEncoder().encode(serialized).byteLength > 20_000) throw new CommentValidationError('annotation')
  return serialized
}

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
  const annotation = validateAnnotation(input.annotation, !input.parentId)
  const body = annotation !== null && typeof input.body === 'string' && input.body.trim() === '' ? '' : trimString(input.body, 'body', 5000)
  const authorName = input.authorName === undefined || input.authorName === null ? '' : trimString(input.authorName, 'authorName', 80, 0)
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
    timeMs = input.timeMs === undefined || input.timeMs === null ? null : integerTime(input.timeMs)
  }
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  await db
    .prepare('INSERT INTO comments (id, project_id, file_id, parent_id, author_name, author_client_id, body, time_ms, resolved, created_at, updated_at, annotation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)')
    .bind(id, scope.projectId, scope.fileId, parentId, authorName, clientId, body, timeMs, now, now, annotation)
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
