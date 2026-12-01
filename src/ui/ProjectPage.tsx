import { useState } from 'react'
import type { Project, Video } from './types'
import { formatDuration, formatSize, Link } from './index'
import { ShareDialog } from './ShareDialog'

export function ProjectPage({ project, videos, commentCounts, error, apiBase = '/api/admin', routeBase = `/admin/projects/${encodeURIComponent(project.id)}`, canShare = false }: { project: Project; videos: Video[]; commentCounts: Record<string, number>; error: string | null; apiBase?: string; routeBase?: string; canShare?: boolean }) {
  const [shareTarget, setShareTarget] = useState<{ fileId?: string; name: string } | null>(null); return <div className="page-content"><div className="page-heading"><div><div className="eyebrow">Project</div><h1>{project.name}</h1></div>{canShare && <button className="secondary-button" onClick={() => setShareTarget({ name: project.name })}>Share</button>}</div>{error && <p className="error-text" role="alert">{error}</p>}{!error && videos.length === 0 ? <div className="empty-state">No videos in this project yet.</div> : <div className="asset-grid">{videos.map((video) => <AssetCard key={video.id} video={video} href={`${routeBase}/videos/${encodeURIComponent(video.id)}`} commentCount={commentCounts[video.id] ?? 0} canShare={canShare} onShare={() => setShareTarget({ fileId: video.id, name: video.name })} />)}</div>}{shareTarget && <ShareDialog projectId={project.id} fileId={shareTarget.fileId} defaultName={shareTarget.name} onClose={() => setShareTarget(null)} />}</div>
}

function AssetCard({ video, href, commentCount, canShare, onShare }: { video: Video; href: string; commentCount: number; canShare: boolean; onShare: () => void }) {
  return <div className="asset-card-wrap"><Link href={href} className="asset-card"><div className="asset-thumb">{video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" referrerPolicy="no-referrer" /> : <span className="film-glyph" aria-hidden="true">▣</span>}{video.durationMs !== null && <span className="duration-badge">{formatDuration(video.durationMs)}</span>}</div><div className="asset-name" title={video.name}>{video.name}</div><div className="asset-meta">{commentCount} comments · {formatSize(video.size)}</div></Link>{canShare && <button className="asset-menu" aria-label={`Share ${video.name}`} onClick={onShare}>⋯</button>}</div>
}
