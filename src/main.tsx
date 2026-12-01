import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AppShell, Link } from './ui/Shell'
import { ProjectPage } from './ui/ProjectPage'
import { ReviewPage } from './ui/ReviewPage'
import type { Project, Video, VideoIdentity } from './ui/types'
import './styles.css'

type Health = { ok: boolean; db: boolean }
type SharePayload = { project: Project; videos: Video[]; commentCounts: Record<string, number> }

function usePathname() { const [path, setPath] = useState(location.pathname); useEffect(() => { const onPopState = () => setPath(location.pathname); addEventListener('popstate', onPopState); return () => removeEventListener('popstate', onPopState) }, []); return path }
function clientHeaders() { const id = localStorage.getItem('reviewerClientId') ?? crypto.randomUUID(); localStorage.setItem('reviewerClientId', id); return { 'X-Client-Id': id } }
function useAdminProjects(enabled: boolean) { const [projects, setProjects] = useState<Project[]>([]); useEffect(() => { if (!enabled) return; fetch('/api/admin/projects', { headers: clientHeaders() }).then((response) => response.ok ? response.json() as Promise<Project[]> : []).then(setProjects).catch(() => setProjects([])) }, [enabled]); return projects }
function useShare(token: string | undefined) { const [data, setData] = useState<SharePayload | null>(null); const [error, setError] = useState(false); useEffect(() => { if (!token) return; fetch(`/api/s/${encodeURIComponent(token)}`, { headers: clientHeaders() }).then(async (response) => { if (!response.ok) throw new Error('inactive'); return response.json() as Promise<SharePayload> }).then(setData).catch(() => setError(true)) }, [token]); return { data, error } }

function Home() { const [health, setHealth] = useState<Health | null>(null); const [error, setError] = useState<string | null>(null); useEffect(() => { fetch('/api/health').then(async (response) => { if (!response.ok) throw new Error(`Health check failed (${response.status})`); return response.json() as Promise<Health> }).then(setHealth).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Health check failed')) }, []); return <div className="home-page"><header className="topbar"><Link href="/" className="wordmark">Reel</Link></header><main className="home-card"><div className="eyebrow">Review workspace</div><h1>Keep every cut moving.</h1><p>Simple, focused video review for teams.</p><div className="health-status"><span className={health?.ok ? 'status-dot online' : 'status-dot'} />{health ? 'Workspace online' : error ?? 'Connecting…'}</div><Link href="/admin" className="primary-button">Open projects</Link></main></div> }
function ShareInvalid() { return <div className="share-invalid"><div className="wordmark">Reel</div><h1>This link is no longer active</h1><p>Ask the project owner for a new review link.</p></div> }
function AdminIndex({ projects }: { projects: Project[] }) { return <div className="page-content"><div className="page-heading"><div><div className="eyebrow">Workspace</div><h1>Projects</h1></div></div>{projects.length === 0 ? <div className="empty-state">No projects available.</div> : <div className="project-list-grid">{projects.map((project) => <Link key={project.id} href={`/admin/projects/${encodeURIComponent(project.id)}`} className="project-tile"><span className="project-tile-mark">{project.name.slice(0, 1).toUpperCase()}</span><strong>{project.name}</strong><span>Open project</span></Link>)}</div>}</div> }

function ProjectRoute({ project, projectId, apiBase, routeBase, canShare, initialVideos, initialCounts }: { project: Project; projectId: string; apiBase: string; routeBase: string; canShare: boolean; initialVideos?: Video[]; initialCounts?: Record<string, number> }) { const [videos, setVideos] = useState<Video[]>(initialVideos ?? []); const [counts, setCounts] = useState<Record<string, number>>(initialCounts ?? {}); const [error, setError] = useState<string | null>(null); useEffect(() => { if (initialVideos) return; Promise.all([fetch(`${apiBase}/projects/${encodeURIComponent(projectId)}/videos`, { headers: clientHeaders() }), fetch(`${apiBase}/projects/${encodeURIComponent(projectId)}/comment-counts`, { headers: clientHeaders() })]).then(async ([videoResponse, countResponse]) => { if (!videoResponse.ok) throw new Error('Unable to load project'); setVideos(await videoResponse.json() as Video[]); if (countResponse.ok) setCounts(await countResponse.json() as Record<string, number>) }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load project')) }, [apiBase, projectId, initialVideos]); return <ProjectPage project={project} videos={videos} commentCounts={counts} error={error} apiBase={apiBase} routeBase={routeBase} canShare={canShare} /> }

function ReviewRoute({ project, projectId, fileId, apiBase, backHref, onLoaded }: { project: Project; projectId: string; fileId: string; apiBase: string; backHref: string; onLoaded: (video: VideoIdentity) => void }) { const [video, setVideo] = useState<VideoIdentity | null>(null); const [error, setError] = useState<string | null>(null); const resource = apiBase.startsWith('/api/s/') ? `${apiBase}/videos/${encodeURIComponent(fileId)}` : `${apiBase}/projects/${encodeURIComponent(projectId)}/videos/${encodeURIComponent(fileId)}`; useEffect(() => { fetch(resource, { headers: clientHeaders() }).then(async (response) => { if (!response.ok) throw new Error('Unable to load video'); return response.json() as Promise<VideoIdentity> }).then((nextVideo) => { setVideo(nextVideo); onLoaded(nextVideo) }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load video')) }, [resource, onLoaded]); return <ReviewPage project={project} video={video} initialError={error} projectId={projectId} fileId={fileId} apiBase={apiBase} backHref={backHref} /> }

function App() {
  const path = usePathname(); const parts = path.split('/').filter(Boolean); const isShare = parts[0] === 's'; const token = isShare ? parts[1] : undefined; const share = useShare(token); const projects = useAdminProjects(parts[0] === 'admin'); const [reviewVideo, setReviewVideo] = useState<VideoIdentity | null>(null)
  useEffect(() => { setReviewVideo(null) }, [path])
  if (!isShare && parts[0] !== 'admin') return <Home />
  if (isShare && share.error) return <ShareInvalid />
  if (isShare && !share.data) return <div className="review-loading">Loading review…</div>
  const project = isShare ? share.data!.project : projects.find((item) => item.id === (parts[2] ? decodeURIComponent(parts[2]) : ''))
  const projectId = project?.id ?? (parts[2] ? decodeURIComponent(parts[2]) : '')
  const isReview = isShare ? parts[2] === 'videos' && Boolean(parts[3]) : parts[1] === 'projects' && Boolean(parts[2]) && parts[3] === 'videos' && Boolean(parts[4])
  const fileId = isShare ? (isReview ? decodeURIComponent(parts[3]) : '') : (isReview ? decodeURIComponent(parts[4]) : '')
  if (!project) return <AdminIndex projects={projects} />
  const apiBase = isShare ? `/api/s/${encodeURIComponent(token!)}` : '/api/admin'
  const routeBase = isShare ? `/s/${encodeURIComponent(token!)}` : `/admin/projects/${encodeURIComponent(project.id)}`
  const breadcrumb = isReview ? <><Link href={routeBase}>‹ {project.name}</Link><span>/</span><strong>{reviewVideo?.name ?? 'Loading…'}</strong></> : <><Link href={isShare ? routeBase : '/admin'}>{isShare ? '‹' : 'Projects'}</Link><span>/</span><strong>{project.name}</strong></>
  return <AppShell projects={isShare ? [] : projects} activeProjectId={project.id} hideSidebar={isShare || isReview} breadcrumb={breadcrumb}>{isReview && fileId ? <ReviewRoute project={project} projectId={project.id} fileId={fileId} apiBase={apiBase} backHref={routeBase} onLoaded={setReviewVideo} /> : <ProjectRoute project={project} projectId={project.id} apiBase={apiBase} routeBase={routeBase} canShare={!isShare} initialVideos={isShare ? share.data!.videos : undefined} initialCounts={isShare ? share.data!.commentCounts : undefined} />}</AppShell>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
