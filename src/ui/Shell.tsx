import type { ReactNode } from 'react'
import type { Project } from './types'
import { navigate } from './types'
import { ThemeToggle } from './ThemeToggle'

export function Link({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a className={className} href={href} onClick={(event) => { event.preventDefault(); navigate(href) }}>
      {children}
    </a>
  )
}

export function AppShell({ projects, activeProjectId, breadcrumb, hideSidebar = false, admin = false, onLogout, children }: { projects: Project[]; activeProjectId?: string; breadcrumb: ReactNode; hideSidebar?: boolean; admin?: boolean; onLogout?: () => void; children: ReactNode }) {
  return (
    <div className="app-shell">
      <header className="topbar">
        {admin ? <Link href="/admin" className="wordmark">Reel</Link> : <span className="wordmark">Reel</span>}
        <nav className="breadcrumbs" aria-label="Breadcrumb">{breadcrumb}</nav>
        <ThemeToggle />
        {admin && <button className="topbar-action" onClick={onLogout}>Log out</button>}
      </header>
      <div className="shell-body">
        <aside className={hideSidebar ? 'sidebar hidden' : 'sidebar'}>
          <div className="sidebar-label">Projects</div>
          <nav aria-label="Projects">
            {projects.map((project) => (
              <Link key={project.id} href={`/admin/projects/${encodeURIComponent(project.id)}`} className={project.id === activeProjectId ? 'sidebar-link active' : 'sidebar-link'}>
                {project.name}
              </Link>
            ))}
            {admin && <Link href="/admin/shares" className="sidebar-link sidebar-shares">Shares</Link>}
          </nav>
        </aside>
        <section className="workspace">{children}</section>
      </div>
    </div>
  )
}
