import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { navigate, relativeTime } from './types'
import { ThemeToggle } from './ThemeToggle'

type ActiveShare = { token: string; urlPath: string; name: string; projectName: string; fileName: string | null; status: string; visitors: number; opens: number; lastOpenedAt: string | null }

export function Link({ href, children, className = '', tabIndex }: { href: string; children: ReactNode; className?: string; tabIndex?: number }) {
  return <a className={className} href={href} tabIndex={tabIndex} onClick={(event) => { event.preventDefault(); navigate(href) }}>{children}</a>
}

export function ShareIcon() {
  return <svg className="share-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12" /><path d="m7 8 5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>
}

export function ActiveShares() {
  const [shares, setShares] = useState<ActiveShare[]>([])
  const load = () => { void fetch('/api/admin/share-links').then((response) => response.ok ? response.json() as Promise<ActiveShare[]> : []).then((items) => setShares(items.filter((item) => item.status === 'active'))).catch(() => setShares([])) }
  useEffect(() => { load(); const onChange = () => load(); addEventListener('reel-shares-changed', onChange); return () => removeEventListener('reel-shares-changed', onChange) }, [])
  async function revoke(token: string) { await fetch(`/api/admin/share-links/${encodeURIComponent(token)}`, { method: 'DELETE', headers: { Origin: location.origin } }); load(); dispatchEvent(new Event('reel-shares-changed')) }
  return <section className="active-shares"><h2>Active shares</h2>{shares.length === 0 ? <p className="active-shares-empty">None</p> : shares.map((share) => <div className="active-share-row" key={share.token}><span className="active-share-name" title={`${share.name} · ${share.fileName ?? share.projectName}`}>{share.name}</span><span className="active-share-target">· {share.fileName ?? share.projectName}</span><span className="active-share-visitors" title={`${share.opens} opens · last opened ${share.lastOpenedAt ? relativeTime(share.lastOpenedAt) : 'never'}`}>· {share.visitors} people</span><button onClick={() => void navigator.clipboard?.writeText(`${location.origin}${share.urlPath}`)}>Copy</button><button onClick={() => void revoke(share.token)}>Revoke</button></div>)}</section>
}

export function AppShell({ breadcrumb, admin = false, onLogout, children }: { breadcrumb: ReactNode; admin?: boolean; onLogout?: () => void; children: ReactNode }) {
  return <div className="app-shell"><header className="topbar"><nav className="breadcrumbs" aria-label="Breadcrumb">{breadcrumb}</nav><ThemeToggle />{admin && <button className="topbar-action" onClick={onLogout}>Log out</button>}</header><main className="workspace">{children}</main></div>
}
