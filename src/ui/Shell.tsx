import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Project } from './types'
import { navigate } from './types'
import { ShareDialog } from './ShareDialog'
import { ThemeToggle } from './ThemeToggle'

type ActiveShare = { token: string; urlPath: string; name: string; targetType: 'project' | 'video'; projectName: string; fileName: string | null; status: string }

export function Link({ href, children, className = '', tabIndex }: { href: string; children: ReactNode; className?: string; tabIndex?: number }) {
  return <a className={className} href={href} tabIndex={tabIndex} onClick={(event) => { event.preventDefault(); navigate(href) }}>{children}</a>
}

function SidebarShares() {
  const [shares, setShares] = useState<ActiveShare[]>([])
  const load = () => { void fetch('/api/admin/share-links').then((response) => response.ok ? response.json() as Promise<ActiveShare[]> : []).then((items) => setShares(items.filter((item) => item.status === 'active'))).catch(() => setShares([])) }
  useEffect(() => { load(); const onChange = () => load(); addEventListener('reel-shares-changed', onChange); return () => removeEventListener('reel-shares-changed', onChange) }, [])
  async function revoke(token: string) { await fetch(`/api/admin/share-links/${encodeURIComponent(token)}`, { method: 'DELETE', headers: { Origin: location.origin } }); load(); dispatchEvent(new Event('reel-shares-changed')) }
  return <div className="sidebar-shares-list"><div className="sidebar-label">Active shares</div>{shares.length === 0 ? <div className="sidebar-empty">None</div> : shares.map((share) => <div className="sidebar-share" key={share.token}><div className="sidebar-share-name" title={share.name}>{share.name}</div><div className="sidebar-share-target" title={share.fileName ?? share.projectName}>{share.fileName ?? share.projectName}</div><div className="sidebar-share-actions"><button onClick={() => void navigator.clipboard?.writeText(`${location.origin}${share.urlPath}`)}>Copy</button><button onClick={() => void revoke(share.token)}>Revoke</button></div></div>)}</div>
}

export function AppShell({ projects, activeProjectId, breadcrumb, hideSidebar = false, admin = false, onLogout, children }: { projects: Project[]; activeProjectId?: string; breadcrumb: ReactNode; hideSidebar?: boolean; admin?: boolean; onLogout?: () => void; children: ReactNode }) {
  const [shareProject, setShareProject] = useState<Project | null>(null)
  return <div className="app-shell"><header className="topbar"><nav className="breadcrumbs" aria-label="Breadcrumb">{breadcrumb}</nav><ThemeToggle />{admin && <button className="topbar-action" onClick={onLogout}>Log out</button>}</header><div className="shell-body"><aside className={hideSidebar ? 'sidebar hidden' : 'sidebar'}><div className="sidebar-label">Directories</div><nav aria-label="Directories">{projects.map((project) => <div className="sidebar-project" key={project.id}><Link href={`/admin/projects/${encodeURIComponent(project.id)}`} className={project.id === activeProjectId ? 'sidebar-link active' : 'sidebar-link'}>{project.name}</Link>{admin && <button className="sidebar-share-button" aria-label={`Share directory ${project.name}`} onClick={() => setShareProject(project)}>♧</button>}</div>)}</nav>{admin && <SidebarShares />}</aside><section className="workspace">{children}</section></div>{shareProject && <ShareDialog projectId={shareProject.id} defaultName={shareProject.name} onClose={() => setShareProject(null)} />}</div>
}
