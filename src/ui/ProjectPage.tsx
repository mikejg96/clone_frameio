import { useState } from 'react'
import type { Project, Video } from './types'
import { formatDuration, Link } from './index'
import { ShareDialog } from './ShareDialog'

export function ProjectPage({ project, videos, commentCounts, error, apiBase = '/api/admin', routeBase = `/admin/projects/${encodeURIComponent(project.id)}`, canShare = false }: { project: Project; videos: Video[]; commentCounts: Record<string, number>; error: string | null; apiBase?: string; routeBase?: string; canShare?: boolean }) {
  const [shareTarget, setShareTarget] = useState<{ fileId?: string; name: string } | null>(null)
  void apiBase

  return <div className="page-content"><div className="page-heading"><div><div className="eyebrow">Directory</div><h1>{project.name}</h1></div>{canShare && <button className="secondary-button" onClick={() => setShareTarget({ name: project.name })}>Share</button>}</div>{error && <p className="error-text" role="alert">{error}</p>}{!error && videos.length === 0 ? <div className="empty-state">No videos in this directory yet.</div> : <div className="asset-list">{videos.map((video) => <AssetRow key={video.id} video={video} href={`${routeBase}/videos/${encodeURIComponent(video.id)}`} commentCount={commentCounts[video.id] ?? 0} canShare={canShare} onShare={() => setShareTarget({ fileId: video.id, name: video.name })} />)}</div>}{shareTarget && <ShareDialog projectId={project.id} fileId={shareTarget.fileId} defaultName={shareTarget.name} onClose={() => setShareTarget(null)} />}</div>
}

function AssetRow({ video, href, commentCount, canShare, onShare }: { video: Video; href: string; commentCount: number; canShare: boolean; onShare: () => void }) {
  return <div className="asset-row"><Link href={href} className="asset-row-link"><span className="asset-row-name" title={video.name}>{video.name}</span><span className="asset-row-duration">{formatDuration(video.durationMs)}</span><span className="asset-row-comments">{commentCount} comments</span></Link>{canShare && <button className="asset-menu" aria-label={`Share ${video.name}`} onClick={onShare}>⋯</button>}</div>
}
