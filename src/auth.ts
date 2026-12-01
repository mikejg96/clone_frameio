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
