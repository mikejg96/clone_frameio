const MAX_AGE = 2_592_000
const encoder = new TextEncoder()

function base64Url(value: ArrayBuffer | Uint8Array): string {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function decode(value: string): Uint8Array {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - value.length % 4) % 4))
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function hmac(keyText: string, value: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(keyText), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return crypto.subtle.sign('HMAC', key, encoder.encode(value))
}

export type AuthEnv = { ADMIN_PASSWORD?: string }

export function authConfigured(env: AuthEnv): boolean {
  return Boolean(env.ADMIN_PASSWORD)
}

export async function passwordMatches(input: string, secret: string): Promise<boolean> {
  const [actual, expected] = await Promise.all([
    hmac('reel-password-check-v1', input),
    hmac('reel-password-check-v1', secret),
  ])
  return crypto.subtle.timingSafeEqual(actual, expected)
}

export async function createSession(password: string): Promise<string> {
  const payload = base64Url(encoder.encode(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + MAX_AGE })))
  return `${payload}.${base64Url(await hmac(password, payload))}`
}

export async function validSession(cookie: string | null, password: string): Promise<boolean> {
  if (!cookie) return false
  try {
    const [payload, signature] = cookie.split('.')
    if (!payload || !signature) return false
    const expected = await hmac(password, payload)
    const actual = decode(signature)
    if (actual.byteLength !== expected.byteLength || !crypto.subtle.timingSafeEqual(actual, expected)) return false
    const data = JSON.parse(new TextDecoder().decode(decode(payload))) as { exp?: number }
    return typeof data.exp === 'number' && data.exp >= Math.floor(Date.now() / 1000)
  } catch {
    return false
  }
}

export function sessionCookie(value: string): string {
  return `reel_admin=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${MAX_AGE}`
}

export function clearSessionCookie(): string {
  return 'reel_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'
}

export function readSession(request: Request): string | null {
  return request.headers.get('cookie')?.match(/(?:^|;\s*)reel_admin=([^;]+)/)?.[1] ?? null
}

const MAX_FAILURES = 5
const MAX_GLOBAL_FAILURES = 50
const LOCKOUT_MS = 10 * 60_000

/**
 * Groups addresses by network so rotating addresses from one provider share a counter:
 * IPv4 by /24, IPv6 by /64.
 */
export function clientNetwork(ip: string): string {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip.split('.').slice(0, 3).join('.') + '.0/24'
  if (ip.includes(':')) {
    const [head] = ip.split('::')
    const groups = head.split(':').filter(Boolean)
    while (groups.length < 4) groups.push('0')
    return groups.slice(0, 4).join(':') + '::/64'
  }
  return ip
}

/** True when this network has used up its failed attempts, or the whole site has seen too many, within the window. */
export async function isLockedOut(db: D1Database, ip: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT count FROM login_failures WHERE ip = ? AND window_ends_at > ?')
    .bind(ip, new Date().toISOString())
    .first<{ count: number }>()
  if (row && row.count >= MAX_FAILURES) return true
  const total = await db
    .prepare('SELECT COALESCE(SUM(count), 0) AS total FROM login_failures WHERE window_ends_at > ?')
    .bind(new Date().toISOString())
    .first<{ total: number }>()
  return Number(total?.total ?? 0) >= MAX_GLOBAL_FAILURES
}

/** Counts a failed attempt; a fresh 10-minute window starts when the previous one has ended. */
export async function recordFailure(db: D1Database, ip: string): Promise<void> {
  const now = new Date()
  const windowEnd = new Date(now.getTime() + LOCKOUT_MS).toISOString()
  await db
    .prepare(
      `INSERT INTO login_failures (ip, count, window_ends_at) VALUES (?1, 1, ?2)
       ON CONFLICT(ip) DO UPDATE SET
         count = CASE WHEN window_ends_at > ?3 THEN count + 1 ELSE 1 END,
         window_ends_at = CASE WHEN window_ends_at > ?3 THEN window_ends_at ELSE ?2 END`,
    )
    .bind(ip, windowEnd, now.toISOString())
    .run()
}

export async function clearFailures(db: D1Database, ip: string): Promise<void> {
  await db.prepare('DELETE FROM login_failures WHERE ip = ?').bind(ip).run()
}
