import { StrictMode, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

type Health = { ok: boolean; db: boolean }
type Project = { id: string; name: string }
type Video = { id: string; name: string; size: number | null; durationMs: number | null; thumbnailUrl: string | null }
type VideoIdentity = { id: string; name: string; mimeType: string; projectId: string }

function navigate(path: string) { history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')) }
function formatDuration(durationMs: number | null): string { if (durationMs === null) return '—'; const seconds = Math.floor(durationMs / 1000); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }
function formatTime(seconds: number): string { const minutes = Math.floor(seconds / 60); const remainder = (seconds % 60).toFixed(2).padStart(5, '0'); return `${String(minutes).padStart(2, '0')}:${remainder}` }
function formatSize(size: number | null): string { if (size === null) return '—'; if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`; return `${(size / (1024 * 1024)).toFixed(1)} MB` }
function Link({ href, children }: { href: string; children: ReactNode }) { return <a href={href} onClick={(event) => { event.preventDefault(); navigate(href) }}>{children}</a> }

function Home() {
  const [health, setHealth] = useState<Health | null>(null); const [error, setError] = useState<string | null>(null)
  useEffect(() => { fetch('/api/health').then(async (response) => { if (!response.ok) throw new Error(`Health check failed (${response.status})`); return response.json() as Promise<Health> }).then(setHealth).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Health check failed')) }, [])
  return <main><h1>Frame.io Clone</h1><p>Video review, built on Cloudflare Workers.</p><section aria-live="polite"><strong>API health:</strong>{' '}{health ? JSON.stringify(health) : error ?? 'Checking…'}</section><p><Link href="/admin">Open admin</Link></p></main>
}

function AdminIndex() {
  const [projects, setProjects] = useState<Project[]>([]); const [error, setError] = useState<string | null>(null)
  useEffect(() => { fetch('/api/admin/projects').then(async (response) => { if (!response.ok) throw new Error((await response.json() as { error?: string }).error ?? 'Unable to load projects'); return response.json() as Promise<Project[]> }).then(setProjects).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load projects')) }, [])
  return <main><h1>Projects</h1>{error && <p role="alert">{error}</p>}<ul className="project-list">{projects.map((project) => <li key={project.id}><Link href={`/admin/projects/${encodeURIComponent(project.id)}`}>{project.name}</Link></li>)}</ul></main>
}

function ProjectPage({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project | null>(null); const [videos, setVideos] = useState<Video[]>([]); const [error, setError] = useState<string | null>(null)
  useEffect(() => { Promise.all([fetch('/api/admin/projects').then((response) => response.json() as Promise<Project[]>), fetch(`/api/admin/projects/${encodeURIComponent(projectId)}/videos`).then(async (response) => { if (!response.ok) throw new Error((await response.json() as { error?: string }).error ?? 'Unable to load videos'); return response.json() as Promise<Video[]> })]).then(([projects, nextVideos]) => { setProject(projects.find((item) => item.id === projectId) ?? { id: projectId, name: projectId }); setVideos(nextVideos) }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load project')) }, [projectId])
  return <main><p><Link href="/admin">← All projects</Link></p><h1>{project?.name ?? 'Project'}</h1>{error && <p role="alert">{error}</p>}<div className="video-grid">{videos.map((video) => <Link key={video.id} href={`/admin/projects/${encodeURIComponent(projectId)}/videos/${encodeURIComponent(video.id)}`}><article className="video-card">{video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" referrerPolicy="no-referrer" /> : <div className="thumbnail-fallback">Video</div>}<strong>{video.name}</strong><span>{formatDuration(video.durationMs)} · {formatSize(video.size)}</span></article></Link>)}</div></main>
}

function VideoPage({ projectId, fileId }: { projectId: string; fileId: string }) {
  const videoRef = useRef<HTMLVideoElement>(null); const [video, setVideo] = useState<VideoIdentity | null>(null); const [currentTime, setCurrentTime] = useState(0); const [error, setError] = useState<string | null>(null)
  useEffect(() => { fetch(`/api/admin/projects/${encodeURIComponent(projectId)}/videos/${encodeURIComponent(fileId)}`).then(async (response) => { if (!response.ok) throw new Error((await response.json() as { error?: string }).error ?? 'Unable to load video'); return response.json() as Promise<VideoIdentity> }).then(setVideo).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load video')) }, [projectId, fileId])
  useEffect(() => { const onKey = (event: KeyboardEvent) => { const target = event.target as HTMLElement | null; if (target?.matches('input,textarea,select,[contenteditable="true"]')) return; const element = videoRef.current; if (!element) return; if (event.key === ' ') { event.preventDefault(); void (element.paused ? element.play() : element.pause()) } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); element.currentTime = Math.max(0, element.currentTime + (event.key === 'ArrowLeft' ? -5 : 5)) } else if (!element.paused && (event.key === ',' || event.key === '.')) return; else if (event.key === ',' || event.key === '.') { event.preventDefault(); element.currentTime = Math.max(0, element.currentTime + (event.key === ',' ? -1 / 30 : 1 / 30)) } }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [])
  return <main><p><Link href={`/admin/projects/${encodeURIComponent(projectId)}`}>← Back to project</Link></p>{error ? <p role="alert">{error}</p> : video && <><h1>{video.name}</h1><video ref={videoRef} controls preload="metadata" playsInline title={video.name} src={`/api/admin/projects/${encodeURIComponent(projectId)}/videos/${encodeURIComponent(video.id)}/stream`} onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)} /><p className="timecode">{formatTime(currentTime)}</p></>}</main>
}

function usePathname() { const [path, setPath] = useState(location.pathname); useEffect(() => { const onPopState = () => setPath(location.pathname); addEventListener('popstate', onPopState); return () => removeEventListener('popstate', onPopState) }, []); return path }
function App() { const path = usePathname(); const parts = path.split('/').filter(Boolean); if (parts[0] !== 'admin') return <Home />; if (parts[1] === 'projects' && parts[2] && parts[3] === 'videos' && parts[4]) return <VideoPage projectId={decodeURIComponent(parts[2])} fileId={decodeURIComponent(parts[4])} />; if (parts[1] === 'projects' && parts[2]) return <ProjectPage projectId={decodeURIComponent(parts[2])} />; return <AdminIndex /> }

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
