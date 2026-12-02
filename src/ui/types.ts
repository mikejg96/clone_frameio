export type Project = { id: string; name: string }
export type Video = { id: string; name: string; size: number | null; durationMs: number | null; thumbnailUrl: string | null }
export type VideoIdentity = { id: string; name: string; mimeType: string; projectId: string }
export type AnnotationShape = { t: 'pen'; c: string; w: number; pts: [number, number][] } | { t: 'arrow'; c: string; w: number; from: [number, number]; to: [number, number] } | { t: 'rect'; c: string; w: number; x: number; y: number; w2: number; h: number }
export type Annotation = { v: 1; shapes: AnnotationShape[] }
export type Comment = { id: string; parentId: string | null; authorName: string; body: string; timeMs: number | null; resolved: boolean; createdAt: string; updatedAt: string; mine: boolean; annotation: Annotation | null }

export function navigate(path: string) {
  history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function formatSize(size: number | null): string {
  if (size === null) return '—'
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

export function formatDuration(durationMs: number | null): string {
  if (durationMs === null) return '—'
  const seconds = Math.floor(durationMs / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

// A time typed by a reviewer: "83", "1:23", "01:23" or "1:02:03". Empty means no time.
export function parseStamp(text: string): number | null | 'invalid' {
  const value = text.trim()
  if (!value) return null
  if (!/^\d+(:\d{1,2}){0,2}$/.test(value)) return 'invalid'
  const parts = value.split(':').map(Number)
  if (parts.slice(1).some((part) => part > 59)) return 'invalid'
  return parts.reduce((total, part) => total * 60 + part, 0) * 1000
}

// Shows a time the way people type it: 1:23, or 1:02:03 past an hour.
export function formatStamp(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000)
  const hours = Math.floor(total / 3600), minutes = Math.floor(total / 60) % 60, seconds = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

export function formatTime(seconds: number): string {
  const minutes = Math.floor(Math.max(0, seconds) / 60)
  const remainder = Math.max(0, seconds) % 60
  return `${String(minutes).padStart(2, '0')}:${remainder.toFixed(2).padStart(5, '0')}`
}

export function relativeTime(value: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 1000))
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86400)}d ago`
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2).map((part) => part.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)
  return parts.map((part) => part[0]?.toUpperCase() ?? '').join('') || '?'
}

export function avatarColor(name: string): string {
  let hash = 0
  for (const character of name) hash = (hash * 31 + character.charCodeAt(0)) | 0
  return `avatar-${Math.abs(hash) % 6}`
}
