export type ShareTargetType = 'project' | 'video'
export type ShareLink = {
  token: string
  targetType: ShareTargetType
  projectId: string
  fileId: string | null
  name: string
  allowComments: boolean
  expiresAt: string | null
  createdAt: string
  revokedAt?: string | null
  lastOpenedAt: string | null
}
export type CreateShareInput = { targetType: ShareTargetType; projectId: string; fileId?: string | null; name: string; allowComments: boolean; expiresAt?: string | null }
export type UpdateShareInput = { name?: string; allowComments?: boolean; expiresAt?: string | null }

export class ShareValidationError extends Error {
  constructor(readonly field: string) {
    super(`Invalid share ${field}`)
    this.name = 'ShareValidationError'
  }
}

function encodeToken(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function rowToLink(row: Record<string, unknown>): ShareLink {
  return {
    token: String(row.token),
    targetType: row.target_type as ShareTargetType,
    projectId: String(row.project_id),
    fileId: row.file_id === null ? null : String(row.file_id),
    name: String(row.name ?? ''),
    allowComments: Number(row.allow_comments) === 1,
    expiresAt: row.expires_at === null ? null : String(row.expires_at),
    createdAt: String(row.created_at),
    revokedAt: row.revoked_at === null ? null : String(row.revoked_at),
    lastOpenedAt: row.last_opened_at === null ? null : String(row.last_opened_at),
  }
}

const fields = 'token,target_type,project_id,file_id,name,allow_comments,expires_at,created_at,revoked_at,last_opened_at'

export function parseExpiry(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw new ShareValidationError('expiresAt')
  return new Date(value).toISOString()
}

export async function create(db: D1Database, input: CreateShareInput): Promise<ShareLink> {
  const token = encodeToken(crypto.getRandomValues(new Uint8Array(32)))
  const createdAt = new Date().toISOString()
  await db.prepare('INSERT INTO share_links (token, project_id, file_id, target_type, name, allow_comments, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(token, input.projectId, input.targetType === 'video' ? input.fileId ?? null : null, input.targetType, input.name.trim(), input.allowComments ? 1 : 0, input.expiresAt ?? null, createdAt).run()
  return { token, targetType: input.targetType, projectId: input.projectId, fileId: input.targetType === 'video' ? input.fileId ?? null : null, name: input.name.trim(), allowComments: input.allowComments, expiresAt: input.expiresAt ?? null, createdAt, lastOpenedAt: null }
}

export async function list(db: D1Database, filters: { projectId?: string; fileId?: string } = {}): Promise<ShareLink[]> {
  const clauses: string[] = []
  const bindings: string[] = []
  if (filters.projectId) {
    clauses.push('project_id = ?')
    bindings.push(filters.projectId)
  }
  if (filters.fileId) {
    clauses.push('file_id = ?')
    bindings.push(filters.fileId)
  }
  const sql = `SELECT ${fields} FROM share_links${clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''} ORDER BY created_at DESC`
  const result = await db.prepare(sql).bind(...bindings).all<Record<string, unknown>>()
  return result.results.map(rowToLink)
}

export async function listActive(db: D1Database, projectId: string): Promise<ShareLink[]> {
  const now = new Date().toISOString()
  const links = await list(db, { projectId })
  return links.filter((link) => !link.revokedAt && (!link.expiresAt || link.expiresAt > now))
}

export async function listAll(db: D1Database): Promise<ShareLink[]> {
  return list(db)
}

export async function update(db: D1Database, token: string, input: UpdateShareInput): Promise<ShareLink | null> {
  const existing = await db.prepare(`SELECT ${fields} FROM share_links WHERE token = ?`).bind(token).first<Record<string, unknown>>()
  if (!existing) return null
  if (input.name !== undefined && typeof input.name !== 'string') throw new ShareValidationError('name')
  if (input.allowComments !== undefined && typeof input.allowComments !== 'boolean') throw new ShareValidationError('allowComments')
  const name = input.name === undefined ? String(existing.name) : input.name.trim().slice(0, 120)
  const allow = input.allowComments === undefined ? Number(existing.allow_comments) : input.allowComments ? 1 : 0
  const parsedExpiry = parseExpiry(input.expiresAt)
  const expires = parsedExpiry === undefined ? existing.expires_at : parsedExpiry
  await db.prepare('UPDATE share_links SET name = ?, allow_comments = ?, expires_at = ? WHERE token = ?').bind(name, allow, expires, token).run()
  const row = await db.prepare(`SELECT ${fields} FROM share_links WHERE token = ?`).bind(token).first<Record<string, unknown>>()
  return row ? rowToLink(row) : null
}

export async function revoke(db: D1Database, token: string): Promise<boolean> {
  const result = await db.prepare('UPDATE share_links SET revoked_at = COALESCE(revoked_at, ?) WHERE token = ?').bind(new Date().toISOString(), token).run()
  return Boolean(result.meta.changes)
}

export async function resolve(db: D1Database, token: string): Promise<ShareLink | null> {
  const row = await db.prepare(`SELECT ${fields} FROM share_links WHERE token = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`).bind(token, new Date().toISOString()).first<Record<string, unknown>>()
  return row ? rowToLink(row) : null
}

export async function touch(db: D1Database, token: string): Promise<void> {
  const cutoff = new Date(Date.now() - 60_000).toISOString()
  await db.prepare('UPDATE share_links SET last_opened_at = ? WHERE token = ? AND (last_opened_at IS NULL OR last_opened_at < ?)').bind(new Date().toISOString(), token, cutoff).run()
}

export async function recordVisit(db: D1Database, token: string, visitorId: string): Promise<void> {
  const now = new Date()
  const nowText = now.toISOString()
  const existing = await db.prepare('SELECT last_seen_at, opens FROM share_visits WHERE token = ? AND visitor_id = ?').bind(token, visitorId).first<{ last_seen_at: string; opens: number }>()
  if (!existing) {
    await db.prepare('INSERT INTO share_visits (token, visitor_id, first_seen_at, last_seen_at, opens) VALUES (?, ?, ?, ?, 1)').bind(token, visitorId, nowText, nowText).run()
    return
  }
  const opens = Date.parse(existing.last_seen_at) <= now.getTime() - 30 * 60_000 ? Number(existing.opens) + 1 : Number(existing.opens)
  await db.prepare('UPDATE share_visits SET last_seen_at = ?, opens = ? WHERE token = ? AND visitor_id = ?').bind(nowText, opens, token, visitorId).run()
}

export type ShareVisitStats = { visitors: number; opens: number }

export async function visitStats(db: D1Database, tokens: string[]): Promise<Map<string, ShareVisitStats>> {
  if (!tokens.length) return new Map()
  const placeholders = tokens.map(() => '?').join(', ')
  const result = await db.prepare(`SELECT share_links.token, COUNT(share_visits.visitor_id) AS visitors, COALESCE(SUM(share_visits.opens), 0) AS opens FROM share_links LEFT JOIN share_visits ON share_visits.token = share_links.token WHERE share_links.token IN (${placeholders}) GROUP BY share_links.token`).bind(...tokens).all<{ token: string; visitors: number; opens: number }>()
  return new Map(result.results.map((row) => [row.token, { visitors: Number(row.visitors), opens: Number(row.opens) }]))
}
