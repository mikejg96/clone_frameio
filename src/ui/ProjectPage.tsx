import { useState } from 'react'
import type { Project, Video } from './types'
import { formatDuration, formatSize, Link } from './index'

export function ProjectPage({ project, videos, commentCounts, error, apiBase = '/api/admin', routeBase = `/admin/projects/${encodeURIComponent(project.id)}`, canShare = false }: { project: Project; videos: Video[]; commentCounts: Record<string, number>; error: string | null; apiBase?: string; routeBase?: string; canShare?: boolean }) {
  return <div className="page-content"><div className="page-heading"><div><div className="eyebrow">Project</div><h1>{project.name}</h1></div>{canShare && <ShareControls apiBase={apiBase} projectId={project.id} />}</div>{error && <p className="error-text" role="alert">{error}</p>}{!error && videos.length === 0 ? <div className="empty-state">No videos in this project yet.</div> : <div className="asset-grid">{videos.map((video) => <Link key={video.id} href={`${routeBase}/videos/${encodeURIComponent(video.id)}`} className="asset-card"><div className="asset-thumb">{video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" referrerPolicy="no-referrer" /> : <span className="film-glyph" aria-hidden="true">▣</span>}{video.durationMs !== null && <span className="duration-badge">{formatDuration(video.durationMs)}</span>}</div><div className="asset-name" title={video.name}>{video.name}</div><div className="asset-meta">{commentCounts[video.id] ?? 0} comments · {formatSize(video.size)}</div></Link>)}</div>}</div>
}

function ShareControls({ apiBase, projectId }: { apiBase: string; projectId: string }) {
  const [open, setOpen] = useState(false); const [links, setLinks] = useState<Array<{ token: string; createdAt: string }>>([]); const [busy, setBusy] = useState(false)
  const headers = () => ({ 'X-Client-Id': localStorage.getItem('reviewerClientId') ?? '' })
  async function load() { const response = await fetch(`${apiBase}/projects/${encodeURIComponent(projectId)}/share-links`, { headers: headers() }); if (response.ok) setLinks(await response.json()) }
  async function createLink() { setBusy(true); const response = await fetch(`${apiBase}/projects/${encodeURIComponent(projectId)}/share-links`, { method: 'POST', headers: headers() }); if (response.ok) await load(); setBusy(false) }
  async function revoke(token: string) { await fetch(`${apiBase}/share-links/${encodeURIComponent(token)}`, { method: 'DELETE', headers: headers() }); await load() }
  return <div className="share-control"><button className="secondary-button" onClick={() => { setOpen(!open); if (!open) void load() }}>Share</button>{open && <div className="share-popover"><strong>Active links</strong>{links.map((link) => { const href = `${location.origin}/s/${link.token}`; return <div className="share-link-row" key={link.token}><input readOnly value={href} aria-label="Share link" /><button onClick={() => void navigator.clipboard?.writeText(href)}>Copy</button><button className="danger-button" onClick={() => void revoke(link.token)}>Revoke</button></div> })}<button className="primary-button" disabled={busy} onClick={() => void createLink()}>{busy ? 'Creating…' : 'Create link'}</button></div>}</div>
}
