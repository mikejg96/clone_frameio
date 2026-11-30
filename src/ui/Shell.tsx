import type { ReactNode } from 'react'
import type { Project } from './types'
import { navigate } from './types'

export function Link({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return <a className={className} href={href} onClick={(event) => { event.preventDefault(); navigate(href) }}>{children}</a>
}

export function AppShell({ projects, activeProjectId, breadcrumb, hideSidebar = false, children }: { projects: Project[]; activeProjectId?: string; breadcrumb: ReactNode; hideSidebar?: boolean; children: ReactNode }) {
  return <div className="app-shell"><header className="topbar"><Link href="/admin" className="wordmark">Reel</Link><nav className="breadcrumbs" aria-label="Breadcrumb">{breadcrumb}</nav></header><div className="shell-body"><aside className={hideSidebar ? 'sidebar hidden' : 'sidebar'}><div className="sidebar-label">Projects</div><nav aria-label="Projects">{projects.map((project) => <Link key={project.id} href={`/admin/projects/${encodeURIComponent(project.id)}`} className={project.id === activeProjectId ? 'sidebar-link active' : 'sidebar-link'}>{project.name}</Link>)}</nav></aside><section className="workspace">{children}</section></div></div>
}
