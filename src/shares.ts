export type ShareLink = { token: string; projectId: string; createdAt: string }

function encodeToken(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export async function create(db: D1Database, projectId: string): Promise<ShareLink> {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const token = encodeToken(bytes)
  const createdAt = new Date().toISOString()
  await db.prepare('INSERT INTO share_links (token, project_id, created_at) VALUES (?, ?, ?)').bind(token, projectId, createdAt).run()
  return { token, projectId, createdAt }
}

export async function listActive(db: D1Database, projectId: string): Promise<ShareLink[]> {
  const result = await db.prepare('SELECT token, project_id, created_at FROM share_links WHERE project_id = ? AND revoked_at IS NULL ORDER BY created_at DESC').bind(projectId).all<{ token: string; project_id: string; created_at: string }>()
  return result.results.map((row) => ({ token: row.token, projectId: row.project_id, createdAt: row.created_at }))
}

export async function revoke(db: D1Database, token: string): Promise<boolean> {
  const result = await db.prepare('UPDATE share_links SET revoked_at = ? WHERE token = ? AND revoked_at IS NULL').bind(new Date().toISOString(), token).run()
  return Boolean(result.meta.changes)
}

export async function resolve(db: D1Database, token: string): Promise<string | null> {
  const row = await db.prepare('SELECT project_id FROM share_links WHERE token = ? AND revoked_at IS NULL').bind(token).first<{ project_id: string }>()
  return row?.project_id ?? null
}
