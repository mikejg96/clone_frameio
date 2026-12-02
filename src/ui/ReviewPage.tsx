import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Comment, Project, VideoIdentity } from './types'
import { avatarColor, initials, relativeTime } from './types'
import { Link, ShareIcon } from './Shell'
import { ShareDialog } from './ShareDialog'

// Playback uses Google Drive's own embedded player: it streams Google's transcoded copies, so it
// adapts to the viewer's connection and avoids Drive's per-file download limit. The page cannot
// read the player's time (cross-origin iframe), so comments are plain notes without timestamps.
export function ReviewPage({ project, video, initialError, projectId, fileId, apiBase = '/api/admin', backHref = `/admin/projects/${encodeURIComponent(project.id)}`, canShare = false, commentsEnabled = true, showBack = true }: { project: Project; video: VideoIdentity | null; initialError: string | null; projectId: string; fileId: string; apiBase?: string; backHref?: string; canShare?: boolean; commentsEnabled?: boolean; showBack?: boolean }) {
  const viewerRef = useRef<HTMLDivElement>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [authorName, setAuthorName] = useState(() => localStorage.getItem('reviewerName') ?? '')
  const [nameEnabled, setNameEnabled] = useState(() => localStorage.getItem('reviewerNameEnabled') === 'true')
  const [composer, setComposer] = useState('')
  const [replyTarget, setReplyTarget] = useState<string | null>(null)
  const [replyText, setReplyText] = useState('')
  const [commentError, setCommentError] = useState<string | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const resourceBase = apiBase.startsWith('/api/s/') ? `${apiBase}/videos/${encodeURIComponent(fileId)}` : `${apiBase}/projects/${encodeURIComponent(projectId)}/videos/${encodeURIComponent(fileId)}`
  const commentUrl = `${resourceBase}/comments`
  const headers = () => ({ 'X-Client-Id': localStorage.getItem('reviewerClientId') ?? '' })
  const topLevel = comments.filter((comment) => !comment.parentId)
  const playerSrc = `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/preview`

  useEffect(() => { if (!localStorage.getItem('reviewerClientId')) localStorage.setItem('reviewerClientId', crypto.randomUUID()) }, [])
  useEffect(() => { if (!video) return; let active = true; const load = async () => { if (document.visibilityState !== 'visible') return; const response = await fetch(commentUrl, { headers: headers() }); if (response.ok && active) setComments(await response.json() as Comment[]) }; void load(); const timer = window.setInterval(() => void load(), 10000); return () => { active = false; window.clearInterval(timer) } }, [commentUrl, video])

  async function submitComment(body: string, timeMs: number | null, parentId?: string): Promise<boolean> {
    if (!body.trim()) return false
    const id = localStorage.getItem('reviewerClientId') ?? crypto.randomUUID(); localStorage.setItem('reviewerClientId', id)
    const response = await fetch(commentUrl, { method: 'POST', headers: { ...headers(), 'content-type': 'application/json' }, body: JSON.stringify({ body, timeMs, parentId, authorName: nameEnabled ? authorName.trim() : '', clientId: id }) })
    if (!response.ok) { setCommentError('Could not save comment'); return false }
    const created = await response.json() as Comment
    setComments((items) => [...items, created]); setCommentError(null)
    return true
  }
  async function sendComposer() {
    if (await submitComment(composer, null)) setComposer('')
  }
  async function sendReply(parentId: string) {
    if (await submitComment(replyText, null, parentId)) { setReplyText(''); setReplyTarget(null) }
  }
  async function removeComment(comment: Comment) { if (!comment.mine && apiBase !== '/api/admin') return; const response = await fetch(`${commentUrl}/${comment.id}`, { method: 'DELETE', headers: headers() }); if (response.ok) setComments((items) => items.filter((item) => item.id !== comment.id && item.parentId !== comment.id)) }

  if (initialError) return <div className="review-error"><p role="alert">{initialError}</p>{showBack && <Link href={backHref}>Back to directory</Link>}</div>
  if (!video) return <div className="review-loading">Loading review…</div>
  return <div className="review-page"><div className="review-body"><section className="viewer-column"><div className="viewer" ref={viewerRef} style={{ '--ratio': '16 / 9' } as CSSProperties}><div className="video-stage"><iframe className="drive-player" src={playerSrc} title={video.name} allow="autoplay; fullscreen" allowFullScreen /><span className="drive-popout-cover" aria-hidden="true" /></div></div></section>
<aside className="review-comments"><div className="comments-header"><div><strong>{comments.length} comments</strong><span className="comments-project">Review notes</span></div>{canShare && <button className="directory-share" aria-label="Share this video" title="Share" onClick={() => setShareOpen(true)}><ShareIcon /></button>}</div>{commentsEnabled ? <div className="composer"><label className="name-toggle"><input type="checkbox" checked={nameEnabled} onChange={(event) => { setNameEnabled(event.target.checked); localStorage.setItem('reviewerNameEnabled', String(event.target.checked)) }} /> Add name</label>{nameEnabled && <label className="name-field">Your name<input value={authorName} onChange={(event) => { setAuthorName(event.target.value); localStorage.setItem('reviewerName', event.target.value) }} placeholder="Name" /></label>}<div className="composer-box"><textarea value={composer} placeholder="Leave your comment…" onChange={(event) => setComposer(event.target.value)} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); void sendComposer() } }} /><div className="composer-tools"><button className="send-button" onClick={() => void sendComposer()}>Send</button></div></div>{commentError && <span className="error-text" role="alert">{commentError}</span>}</div> : <div className="comments-disabled">Comments are turned off for this link</div>}<div className="comment-feed">{topLevel.length === 0 ? <div className="comments-empty">No comments.</div> : topLevel.map((comment) => <CommentItem key={comment.id} comment={comment} replies={comments.filter((reply) => reply.parentId === comment.id)} own={comment.mine} canModerate={apiBase === '/api/admin'} canInteract={commentsEnabled} onDelete={removeComment} replyTarget={replyTarget} setReplyTarget={setReplyTarget} replyText={replyText} setReplyText={setReplyText} onReply={() => void sendReply(comment.id)} />)}</div></aside></div>{shareOpen && <ShareDialog projectId={projectId} fileId={fileId} defaultName={video.name} onClose={() => setShareOpen(false)} />}</div>
}

function CommentItem({ comment, replies, own, canModerate, canInteract, onDelete, replyTarget, setReplyTarget, replyText, setReplyText, onReply }: { comment: Comment; replies: Comment[]; own: boolean; canModerate: boolean; canInteract: boolean; onDelete: (comment: Comment) => void; replyTarget: string | null; setReplyTarget: (id: string | null) => void; replyText: string; setReplyText: (text: string) => void; onReply: () => void }) {
  const name = comment.authorName || 'Anonymous'
  return <article className="review-comment"><div className="comment-author"><span className={`avatar ${comment.authorName ? avatarColor(comment.authorName) : 'avatar-anonymous'}`}>{comment.authorName ? initials(comment.authorName) : '♙'}</span><strong className={!comment.authorName ? 'anonymous-name' : ''}>{name}</strong><span className="comment-relative">{relativeTime(comment.createdAt)}</span></div><p>{comment.body}</p>{canInteract && <div className="comment-actions"><button onClick={(event) => { event.stopPropagation(); setReplyTarget(replyTarget === comment.id ? null : comment.id) }}>Reply</button>{(own || canModerate) && <button onClick={(event) => { event.stopPropagation(); onDelete(comment) }}>Delete</button>}</div>}{canInteract && replyTarget === comment.id && <div className="reply-box" onClick={(event) => event.stopPropagation()}><textarea autoFocus value={replyText} onChange={(event) => setReplyText(event.target.value)} placeholder="Reply…" onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); onReply() } }} /><button onClick={onReply}>Reply</button></div>}{replies.map((reply) => <div className="reply-item" key={reply.id}><div className="comment-author"><span className={`avatar small ${reply.authorName ? avatarColor(reply.authorName) : 'avatar-anonymous'}`}>{reply.authorName ? initials(reply.authorName) : '♙'}</span><strong className={!reply.authorName ? 'anonymous-name' : ''}>{reply.authorName || 'Anonymous'}</strong><span className="comment-relative">{relativeTime(reply.createdAt)}</span></div><p>{reply.body}</p>{canInteract && (reply.mine || canModerate) && <button onClick={(event) => { event.stopPropagation(); onDelete(reply) }}>Delete</button>}</div>)}</article>
}
