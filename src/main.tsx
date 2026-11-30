import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AppShell, Link } from './ui/Shell'
import { ProjectPage } from './ui/ProjectPage'
import { ReviewPage } from './ui/ReviewPage'
import type { Project, Video, VideoIdentity } from './ui/types'
import './styles.css'

type Health = { ok: boolean; db: boolean }

function usePathname() {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => { const onPopState = () => setPath(location.pathname); addEventListener('popstate', onPopState); return () => removeEventListener('popstate', onPopState) }, [])
  return path
}

function useProjects() {
  const [projects, setProjects] = useState<Project[]>([])
  useEffect(() => { fetch('/api/admin/projects').then((response) => response.ok ? response.json() as Promise<Project[]> : []).then(setProjects).catch(() => setProjects([])) }, [])
  return projects
}

function Home() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { fetch('/api/health').then(async (response) => { if (!response.ok) throw new Error(`Health check failed (${response.status})`); return response.json() as Promise<Health> }).then(setHealth).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Health check failed')) }, [])
  return <div className="home-page"><header className="topbar"><Link href="/" className="wordmark">Reel</Link></header><main className="home-card"><div className="eyebrow">Review workspace</div><h1>Keep every cut moving.</h1><p>Simple, focused video review for teams.</p><div className="health-status"><span className={health?.ok ? 'status-dot online' : 'status-dot'} />{health ? 'Workspace online' : error ?? 'Connecting…'}</div><Link href="/admin" className="primary-button">Open projects</Link></main></div>
}

function AdminIndex({ projects }: { projects: Project[] }) {
  return <div className="page-content"><div className="page-heading"><div><div className="eyebrow">Workspace</div><h1>Projects</h1></div></div>{projects.length === 0 ? <div className="empty-state">No projects available.</div> : <div className="project-list-grid">{projects.map((project) => <Link key={project.id} href={`/admin/projects/${encodeURIComponent(project.id)}`} className="project-tile"><span className="project-tile-mark">{project.name.slice(0, 1).toUpperCase()}</span><strong>{project.name}</strong><span>Open project</span></Link>)}</div>}</div>
}

function ProjectRoute({ project, projectId }: { project: Project; projectId: string }) {
  const [videos, setVideos] = useState<Video[]>([])
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { Promise.all([fetch(`/api/admin/projects/${encodeURIComponent(projectId)}/videos`), fetch(`/api/admin/projects/${encodeURIComponent(projectId)}/comment-counts`)]).then(async ([videoResponse, countResponse]) => { if (!videoResponse.ok) throw new Error('Unable to load project'); setVideos(await videoResponse.json() as Video[]); if (countResponse.ok) setCommentCounts(await countResponse.json() as Record<string, number>) }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load project')) }, [projectId])
  return <ProjectPage project={project} videos={videos} commentCounts={commentCounts} error={error} />
}

function ReviewRoute({ project, projectId, fileId, onLoaded }: { project: Project; projectId: string; fileId: string; onLoaded: (video: VideoIdentity) => void }) {
  const [video, setVideo] = useState<VideoIdentity | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { fetch(`/api/admin/projects/${encodeURIComponent(projectId)}/videos/${encodeURIComponent(fileId)}`).then(async (response) => { if (!response.ok) throw new Error('Unable to load video'); return response.json() as Promise<VideoIdentity> }).then((nextVideo) => { setVideo(nextVideo); onLoaded(nextVideo) }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load video')) }, [projectId, fileId, onLoaded])
  return <ReviewPage project={project} video={video} initialError={error} projectId={projectId} fileId={fileId} />
}

function App() {
  const path = usePathname(); const projects = useProjects(); const parts = path.split('/').filter(Boolean); const [reviewVideo, setReviewVideo] = useState<VideoIdentity | null>(null)
  useEffect(() => { setReviewVideo(null) }, [path])
  if (parts[0] !== 'admin') return <Home />
  const projectId = parts[2] ? decodeURIComponent(parts[2]) : undefined
  const project = projects.find((item) => item.id === projectId)
  const isReview = parts[1] === 'projects' && projectId && parts[3] === 'videos' && parts[4]
  const fileId = isReview ? decodeURIComponent(parts[4]) : undefined
  const breadcrumb = isReview && project ? <><Link href={`/admin/projects/${encodeURIComponent(project.id)}`}>‹ {project.name}</Link><span>/</span><strong>{reviewVideo?.name ?? 'Loading…'}</strong></> : project ? <><Link href="/admin">Projects</Link><span>/</span><strong>{project.name}</strong></> : <strong>Projects</strong>
  return <AppShell projects={projects} activeProjectId={projectId} hideSidebar={Boolean(isReview)} breadcrumb={breadcrumb}>{isReview && project && fileId ? <ReviewRoute project={project} projectId={project.id} fileId={fileId} onLoaded={setReviewVideo} /> : project && parts[1] === 'projects' ? <ProjectRoute project={project} projectId={project.id} /> : <AdminIndex projects={projects} />}</AppShell>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
