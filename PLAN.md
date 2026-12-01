# Frame.io clone — plan

Simple video review app. Videos live in Google Drive; comments live in Cloudflare D1.

## Decisions
- **Platform:** one Cloudflare Worker (Hono API + React/Vite SPA via static assets) + D1. Private GitHub repo; the owner pushes, Cloudflare Workers Builds deploys on push to `main`.
- **URL:** `*.workers.dev` for now; custom domain may be attached later in the dashboard. Code must not depend on the hostname.
- **Drive:** one root folder shared publicly (anyone with the link). The Worker uses a Google API key for read-only Drive API calls. Subfolder = project, video file = review item. Listing fetched live from Drive API, cached ~60s. Thumbnails/duration from Drive metadata.
- **Identity of a video:** Drive `fileId`. Rename/move inside root keeps comments. Deleted file → comments kept in D1, hidden. New cut = new file = fresh comments (no version stacks in v1).
- **Playback:** Worker proxies `files/{id}?alt=media` with HTTP Range support to an HTML5 `<video>`. Browser-playable MP4 (H.264/H.265) assumed.
- **Access:**
  - Owner ("Mike's Reel"): one admin password (Worker secret `ADMIN_PASSWORD`). `/admin` shows a login page; success sets an HttpOnly/Secure/SameSite=Strict signed session cookie for 30 days, signed with a key derived from the password (changing it logs everyone out). Logout button. Login lockout: 5 wrong passwords per network (IPv4 /24, IPv6 /64) within 10 min blocks that network, and 50 failures site-wide pause all logins, until the window ends (counted in D1 table login_failures; the Workers Rate Limiting binding proved unreliable). No Cloudflare Access, no custom domain required.
  - Share links: unguessable token targeting ONE video or ONE project; settings: name, comments allowed on/off, optional expiry; revocable. Video link opens straight to that video's review page; project link shows that project's grid only. No navigation out (no home/sidebar). Revoked/expired/unknown → identical "This link is no longer active. Ask Mike for a new one." page.
  - One comment thread per video shared by all links. Reviewers type a name once; may edit/delete only own comments; can resolve if comments are allowed.
  - Share UI: Share dialog (review page, video card menu, project header) to create + list that target's links; "Shares" sidebar page listing all links (name, target, created, last opened, comment count, status, Copy/Revoke).
  - `/` (and any non-share path) redirects to `/admin`, the password sign-in.
  - Every API request is scoped server-side: admin API needs the session cookie; reviewer API only serves the link's target.
- **v1 feedback:** timestamped comments, threaded replies, resolve/unresolve, timeline markers. Polling ~10s, no realtime. Out of v1: drawing, versions, notifications.
- **Secrets:** Google API key as Worker secret `GOOGLE_API_KEY`; admin password as Worker secret `ADMIN_PASSWORD`; root folder id as var `DRIVE_ROOT_FOLDER_ID`; locally in `.dev.vars` (gitignored). `DEV_ADMIN_BYPASS=true` is local-only.
- **Tests:** Vitest on the API.

## Slices (each ends deployable and verified)
1. Skeleton: Worker + Hono + React/Vite + D1 binding + migrations dir + health endpoint + tests + deploy config.
2. Drive listing: API-key auth, list projects/videos (admin).
3. Streaming player with Range/seek.
4. Comments: create/list/reply/resolve, timeline markers, polling.
5. Share links, Cloudflare Access on admin, reviewer identity.

Roles: Claude Code (orchestrator, reviews) · Codex (implements, commits locally) · owner (pushes, does GitHub/Cloudflare/Google setup).
