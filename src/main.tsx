import { StrictMode, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ActiveShares, AppShell, Link, ShareIcon } from './ui/Shell'
import { ProjectPage } from './ui/ProjectPage'
import { ReviewPage } from './ui/ReviewPage'
import { ThemeToggle } from './ui/ThemeToggle'
import { ShareDialog } from './ui/ShareDialog'
import type { Project, Video, VideoIdentity } from './ui/types'
import './styles.css'

type SharePayload = { link: { name: string; targetType: 'project' | 'video'; allowComments: boolean }; project: Project; videos: Video[] }
function clientHeaders() { const id = localStorage.getItem('reviewerClientId') ?? crypto.randomUUID(); localStorage.setItem('reviewerClientId', id); return { 'X-Client-Id': id } }
function usePathname() { const [path, setPath] = useState(location.pathname); useEffect(() => { const onPopState = () => setPath(location.pathname); addEventListener('popstate', onPopState); return () => removeEventListener('popstate', onPopState) }, []); return path }
function useAdminProjects(enabled: boolean) { const [projects, setProjects] = useState<Project[]>([]); useEffect(() => { if (!enabled) return; fetch('/api/admin/projects', { headers: clientHeaders() }).then((response) => response.ok ? response.json() as Promise<Project[]> : []).then(setProjects).catch(() => setProjects([])) }, [enabled]); return projects }
function useShare(token: string | undefined) { const [data, setData] = useState<SharePayload | null>(null); const [error, setError] = useState(false); useEffect(() => { if (!token) return; fetch(`/api/s/${encodeURIComponent(token)}`, { headers: clientHeaders() }).then(async (response) => { if (!response.ok) throw new Error('inactive'); return response.json() as Promise<SharePayload> }).then(setData).catch(() => setError(true)) }, [token]); return { data, error } }
function useAuth(enabled: boolean) { const [state, setState] = useState<boolean | null>(null); useEffect(() => { if (!enabled) return; fetch('/api/auth/me').then((response) => response.json() as Promise<{ admin: boolean }>).then((data) => setState(data.admin)).catch(() => setState(false)) }, [enabled]); return state }

// Anything that isn't a share link opens the admin sign-in.
if (!/^\/(admin|s)(\/|$)/.test(location.pathname)) history.replaceState(null, '', '/admin')
function LoginPage() { const [password, setPassword] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); async function login(event: FormEvent) { event.preventDefault(); setBusy(true); const response = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', Origin: location.origin }, body: JSON.stringify({ password }) }); setBusy(false); if (response.status === 204) location.reload(); else if (response.status === 429) setError('Too many attempts. Try again in a minute.'); else if (response.status === 401) setError('Incorrect password.'); else setError('Admin login is not configured.') } return <div className="login-page"><form className="login-card" onSubmit={login}><input autoFocus type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter password" aria-label="Password" />{error && <div className="error-text" role="alert">{error}</div>}<button className="primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form></div> }
function ShareInvalid() { return <div className="share-invalid"><h1>This link is no longer active.</h1><p>Ask Mike for a new one.</p></div> }
function AdminIndex() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const hideTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => clearTimeout(hideTimer.current), [])
  useEffect(() => { const reveal = () => setSpot((current) => current ?? { x: innerWidth / 2, y: innerHeight / 2 }); addEventListener('keydown', reveal); return () => removeEventListener('keydown', reveal) }, [])
  const [driveFolderUrl, setDriveFolderUrl] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/admin/config', { headers: clientHeaders() })
      .then((response) => response.ok ? response.json() as Promise<{ driveFolderUrl: string }> : null)
      .then((config) => setDriveFolderUrl(config?.driveFolderUrl ?? null))
      .catch(() => setDriveFolderUrl(null))
  }, [])

  return <div className="admin-home" onClick={(event) => { if ((event.target as HTMLElement).closest('.admin-home-group')) return; setMenuOpen(false); clearTimeout(hideTimer.current); setLeaving(false); setSpot({ x: Math.min(Math.max(event.clientX, 120), innerWidth - 120), y: Math.min(Math.max(event.clientY, 40), innerHeight - 120) }) }}>{spot && <div key={`${spot.x},${spot.y}`} style={{ left: spot.x, top: spot.y }} className={`admin-home-group${leaving ? ' leaving' : ''}`} onAnimationEnd={(event) => { if (event.animationName === 'admin-home-leave') { setSpot(null); setLeaving(false) } }} onMouseEnter={() => { clearTimeout(hideTimer.current); setLeaving(false); setMenuOpen(true) }} onMouseLeave={() => { setMenuOpen(false); clearTimeout(hideTimer.current); hideTimer.current = window.setTimeout(() => setLeaving(true), 1000) }} onFocusCapture={() => setMenuOpen(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setMenuOpen(false) }}>
    <div className={`admin-home-menu ${menuOpen ? 'open' : ''}`}>
      <Link className="admin-home-option admin-home-left" tabIndex={menuOpen ? 0 : -1} href="/admin/directories">mike</Link>
      <span className="admin-home-line admin-home-line-left" aria-hidden="true" />
      <button className="admin-home-dot" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((current) => !current)} />
      <span className="admin-home-line admin-home-line-right" aria-hidden="true" />
      {driveFolderUrl ? <a className="admin-home-option admin-home-right" tabIndex={menuOpen ? 0 : -1} href={driveFolderUrl} target="_blank" rel="noopener noreferrer">drive</a> : <span className="admin-home-option admin-home-right muted">drive</span>}
      <span className="admin-home-line admin-home-line-down" aria-hidden="true" />
      <button className="admin-home-option admin-home-logout" tabIndex={menuOpen ? 0 : -1} aria-label="Log out" title="Log out" onClick={() => { void fetch('/api/auth/logout', { method: 'POST', headers: { Origin: location.origin } }).then(() => location.reload()) }}>×</button>
    </div>
  </div>}</div>
}

function FolderIcon({ open }: { open: boolean }) { return <svg className="tree-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">{open ? <path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1H7.5a2 2 0 0 0-1.9 1.4L3 19V7Zm0 12 2.6-7.6A2 2 0 0 1 7.5 10H21l-2.6 7.6a2 2 0 0 1-1.9 1.4H3Z" /> : <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />}</svg> }
function FileIcon() { return <svg className="tree-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m10 9 5 3-5 3V9Z" /></svg> }

function HomeDot() { return <Link href="/admin" className="home-dot" aria-label="Home"><span /></Link> }

function DirectoryIndex({ projects }: { projects: Project[] }) {
  const [shareTarget, setShareTarget] = useState<{ projectId: string; fileId?: string; name: string } | null>(null)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [videos, setVideos] = useState<Record<string, Video[] | 'loading' | 'error'>>({})
  function toggle(project: Project) {
    const next = new Set(open)
    if (next.has(project.id)) next.delete(project.id); else next.add(project.id)
    setOpen(next)
    if (videos[project.id] && videos[project.id] !== 'error') return
    setVideos((current) => ({ ...current, [project.id]: 'loading' }))
    fetch(`/api/admin/projects/${encodeURIComponent(project.id)}/videos`, { headers: clientHeaders() })
      .then((response) => response.ok ? response.json() as Promise<Video[]> : Promise.reject(new Error('load failed')))
      .then((items) => setVideos((current) => ({ ...current, [project.id]: items })))
      .catch(() => setVideos((current) => ({ ...current, [project.id]: 'error' })))
  }
  return <div className="directory-page"><div className="directory-box"><header className="directory-bar"><HomeDot /><ThemeToggle /></header>{projects.length === 0 ? <p className="empty-state">No directories available.</p> : <ul className="tree" aria-label="Directories">{projects.map((project) => { const expanded = open.has(project.id); const items = videos[project.id]; return <li key={project.id}><div className="tree-row"><button className="tree-folder" aria-expanded={expanded} onClick={() => toggle(project)}><FolderIcon open={expanded} />{project.name}</button><button className="directory-share" aria-label={`Share ${project.name}`} title="Share" onClick={() => setShareTarget({ projectId: project.id, name: project.name })}><ShareIcon /></button></div>{expanded && <ul className="tree-children">{items === 'loading' || items === undefined ? <li className="tree-note">loading…</li> : items === 'error' ? <li className="tree-note">couldn't load</li> : items.length === 0 ? <li className="tree-note">empty</li> : items.map((video) => <li key={video.id} className="tree-row"><Link className="tree-file" href={`/admin/projects/${encodeURIComponent(project.id)}/videos/${encodeURIComponent(video.id)}`}><FileIcon />{video.name}</Link><button className="directory-share" aria-label={`Share ${video.name}`} title="Share" onClick={() => setShareTarget({ projectId: project.id, fileId: video.id, name: video.name })}><ShareIcon /></button></li>)}</ul>}</li> })}</ul>}<ActiveShares /></div>{shareTarget && <ShareDialog projectId={shareTarget.projectId} fileId={shareTarget.fileId} defaultName={shareTarget.name} onClose={() => setShareTarget(null)} />}</div>
}

function ProjectRoute({ project, projectId, apiBase, routeBase, canShare, initialVideos }: { project: Project; projectId: string; apiBase: string; routeBase: string; canShare: boolean; initialVideos?: Video[] }) { const [videos, setVideos] = useState<Video[]>(initialVideos ?? []); const [counts, setCounts] = useState<Record<string, number>>({}); const [error, setError] = useState<string | null>(null); useEffect(() => { if (initialVideos) return; Promise.all([fetch(`/api/admin/projects/${encodeURIComponent(projectId)}/videos`, { headers: clientHeaders() }), fetch(`/api/admin/projects/${encodeURIComponent(projectId)}/comment-counts`, { headers: clientHeaders() })]).then(async ([videoResponse, countResponse]) => { if (!videoResponse.ok) throw new Error('Unable to load directory'); setVideos(await videoResponse.json() as Video[]); if (countResponse.ok) setCounts(await countResponse.json() as Record<string, number>) }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load directory')) }, [projectId, initialVideos]); return <ProjectPage project={project} videos={videos} commentCounts={counts} error={error} apiBase={apiBase} routeBase={routeBase} canShare={canShare} /> }
function ReviewRoute({ project, projectId, fileId, apiBase, backHref, onLoaded, canShare, commentsEnabled, showBack }: { project: Project; projectId: string; fileId: string; apiBase: string; backHref: string; onLoaded: (video: VideoIdentity) => void; canShare: boolean; commentsEnabled: boolean; showBack: boolean }) { const [video, setVideo] = useState<VideoIdentity | null>(null); const [error, setError] = useState<string | null>(null); const resource = apiBase.startsWith('/api/s/') ? `${apiBase}/videos/${encodeURIComponent(fileId)}` : `${apiBase}/projects/${encodeURIComponent(projectId)}/videos/${encodeURIComponent(fileId)}`; useEffect(() => { fetch(resource, { headers: clientHeaders() }).then(async (response) => { if (!response.ok) throw new Error('Unable to load video'); return response.json() as Promise<VideoIdentity> }).then((nextVideo) => { setVideo(nextVideo); onLoaded(nextVideo) }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Unable to load video')) }, [resource, onLoaded]); return <ReviewPage project={project} video={video} initialError={error} projectId={projectId} fileId={fileId} apiBase={apiBase} backHref={backHref} canShare={canShare} commentsEnabled={commentsEnabled} showBack={showBack} /> }

function App() {
  const path = usePathname(); const parts = path.split('/').filter(Boolean); const isAdmin = parts[0] === 'admin'; const auth = useAuth(isAdmin); const projects = useAdminProjects(isAdmin && auth === true); const isShare = parts[0] === 's'; const token = isShare ? parts[1] : undefined; const share = useShare(token); const [reviewVideo, setReviewVideo] = useState<VideoIdentity | null>(null)
  useEffect(() => setReviewVideo(null), [path])
  if (isAdmin && auth === null) return <div className="review-loading">Loading…</div>
  if (isAdmin && auth === false) return <LoginPage />
  if (isShare && share.error) return <ShareInvalid />
  if (isShare && !share.data) return <div className="review-loading">Loading review…</div>
  const project = isShare ? share.data!.project : projects.find((item) => item.id === (parts[2] ? decodeURIComponent(parts[2]) : ''))
  if (!project) {
    if (isAdmin && parts[1] === 'directories') return <div className="app-shell"><main className="workspace"><DirectoryIndex projects={projects} /></main></div>
    return <AdminIndex />
  }
  const projectId = project.id; const isVideoLink = isShare && share.data!.link.targetType === 'video'; const isReview = isShare ? (parts[2] === 'videos' && Boolean(parts[3])) || (isVideoLink && parts.length === 2) : parts[1] === 'projects' && Boolean(parts[2]) && parts[3] === 'videos' && Boolean(parts[4]); const fileId = isShare ? (parts[2] === 'videos' ? decodeURIComponent(parts[3]) : share.data!.videos[0]?.id ?? '') : (isReview ? decodeURIComponent(parts[4]) : '')
  const apiBase = isShare ? `/api/s/${encodeURIComponent(token!)}` : '/api/admin'; const routeBase = isShare ? `/s/${encodeURIComponent(token!)}` : `/admin/projects/${encodeURIComponent(project.id)}`; const adminRoot = <><HomeDot /><Link href="/admin/directories">directories</Link><span>/</span></>
  const breadcrumb = isReview ? (isVideoLink ? <strong>{reviewVideo?.name ?? project.name}</strong> : isShare ? <><Link href={routeBase}>{project.name}</Link><span>/</span><strong>{reviewVideo?.name ?? 'Loading…'}</strong></> : <Link href="/admin/directories" className="back-link">‹ Back</Link>) : isShare ? <><Link href={routeBase}>‹</Link><span>/</span><strong>{project.name}</strong></> : <>{adminRoot}<strong>{project.name}</strong></>
  if (isShare && isReview && fileId) {
    return <div className="reviewer-review"><ThemeToggle /><ReviewRoute project={project} projectId={projectId} fileId={fileId} apiBase={apiBase} backHref={routeBase} onLoaded={setReviewVideo} canShare={false} commentsEnabled={share.data!.link.allowComments} showBack={!isVideoLink} /></div>
  }
  return <AppShell breadcrumb={breadcrumb}>{isReview && fileId ? <ReviewRoute project={project} projectId={projectId} fileId={fileId} apiBase={apiBase} backHref={routeBase} onLoaded={setReviewVideo} canShare={!isShare} commentsEnabled={isShare ? share.data!.link.allowComments : true} showBack={!isVideoLink} /> : <ProjectRoute project={project} projectId={projectId} apiBase={apiBase} routeBase={routeBase} canShare={!isShare} initialVideos={isShare ? share.data!.videos : undefined} />}</AppShell>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
