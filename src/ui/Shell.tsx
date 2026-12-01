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

function EyeIcon() { return <svg className="active-share-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg> }
function CopyIcon() { return <svg className="active-share-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></svg> }
function RevokeIcon() { return <svg className="active-share-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></svg> }

export function ActiveShares() {
  const [shares, setShares] = useState<ActiveShare[]>([])
  const [open, setOpen] = useState(false)
  const load = () => { void fetch('/api/admin/share-links').then((response) => response.ok ? response.json() as Promise<ActiveShare[]> : []).then((items) => setShares(items.filter((item) => item.status === 'active'))).catch(() => setShares([])) }
  useEffect(() => { load(); const onChange = () => load(); addEventListener('reel-shares-changed', onChange); return () => removeEventListener('reel-shares-changed', onChange) }, [])
  async function revoke(token: string) { await fetch(`/api/admin/share-links/${encodeURIComponent(token)}`, { method: 'DELETE', headers: { Origin: location.origin } }); load(); dispatchEvent(new Event('reel-shares-changed')) }
  return <section className="active-shares"><h2><button className="active-shares-toggle" aria-expanded={open} onClick={() => setOpen((current) => !current)}>Active shares <span className="active-shares-count">{shares.length}</span></button></h2>{open && (shares.length === 0 ? <p className="active-shares-empty">None</p> : shares.map((share) => <div className="active-share-row" key={share.token}><span className="active-share-name" title={`${share.name} · ${share.fileName ?? share.projectName}`}>{share.name}</span><span className="active-share-visitors" title={`${share.visitors} people · ${share.opens} opens · last opened ${share.lastOpenedAt ? relativeTime(share.lastOpenedAt) : 'never'}`}><EyeIcon />{share.visitors}</span><button aria-label={`Copy link for ${share.name}`} title="Copy link" onClick={() => void navigator.clipboard?.writeText(`${location.origin}${share.urlPath}`)}><CopyIcon /></button><button aria-label={`Revoke ${share.name}`} title="Revoke" onClick={() => void revoke(share.token)}><RevokeIcon /></button></div>))}</section>
}

export function AppShell({ breadcrumb, children }: { breadcrumb: ReactNode; children: ReactNode }) {
  return <div className="app-shell"><header className="topbar"><nav className="breadcrumbs" aria-label="Breadcrumb">{breadcrumb}</nav><ThemeToggle /></header><main className="workspace">{children}</main></div>
}
