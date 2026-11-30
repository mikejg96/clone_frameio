import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

type Health = { ok: boolean; db: boolean }
type Project = { id: string; name: string }
type Video = { id: string; name: string; size: number | null; durationMs: number | null; thumbnailUrl: string | null }

function formatDuration(durationMs: number | null): string {
  if (durationMs === null) return '—'
  const totalSeconds = Math.floor(durationMs / 1000)
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`
}

function formatSize(size: number | null): string {
  if (size === null) return '—'
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function Home() {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/health').then(async (response) => {
      if (!response.ok) throw new Error(`Health check failed (${response.status})`)
      return response.json() as Promise<Health>
    }).then(setHealth).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Health check failed'))
  }, [])
  return <main><h1>Frame.io Clone</h1><p>Video review, built on Cloudflare Workers.</p><section aria-live="polite"><strong>API health:</strong>{' '}{health ? JSON.stringify(health) : error ?? 'Checking…'}</section></main>
}

function Admin() {
  const [projects, setProjects] = useState<Project[]>([])
  const [videos, setVideos] = useState<Video[]>([])
  const [selected, setSelected] = useState<Project | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/admin/projects').then(async (response) => {
      if (!response.ok) throw new Error((await response.json() as { error?: string }).error ?? 'Unable to load projects')
      return response.json() as Promise<Project[]>
    }).then(setProjects).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load projects'))
  }, [])
  async function openProject(project: Project) {
    setSelected(project); setVideos([]); setError(null)
    try {
      const response = await fetch(`/api/admin/projects/${encodeURIComponent(project.id)}/videos`)
      if (!response.ok) throw new Error((await response.json() as { error?: string }).error ?? 'Unable to load videos')
      setVideos(await response.json() as Video[])
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to load videos') }
  }
  return <main><h1>Projects</h1>{error && <p role="alert">{error}</p>}{selected ? <><button onClick={() => setSelected(null)}>← All projects</button><h2>{selected.name}</h2><div className="video-grid">{videos.map((video) => <article className="video-card" key={video.id}>{video.thumbnailUrl ? <img src={video.thumbnailUrl} alt="" referrerPolicy="no-referrer" /> : <div className="thumbnail-fallback">Video</div>}<strong>{video.name}</strong><span>{formatDuration(video.durationMs)} · {formatSize(video.size)}</span></article>)}</div></> : <ul className="project-list">{projects.map((project) => <li key={project.id}><button onClick={() => void openProject(project)}>{project.name}</button></li>)}</ul>}</main>
}

function App() { return location.pathname.startsWith('/admin') ? <Admin /> : <Home /> }

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
