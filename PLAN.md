# Frame.io clone — plan

Simple video review app. Videos live in Google Drive; comments live in Cloudflare D1.

## Decisions
- **Platform:** one Cloudflare Worker (Hono API + React/Vite SPA via static assets) + D1. Private GitHub repo; the owner pushes, Cloudflare Workers Builds deploys on push to `main`.
- **URL:** `*.workers.dev` for now; custom domain may be attached later in the dashboard. Code must not depend on the hostname.
- **Drive:** one root folder shared publicly (anyone with the link). The Worker uses a Google API key for read-only Drive API calls. Subfolder = project, video file = review item. Listing fetched live from Drive API, cached ~60s. Thumbnails/duration from Drive metadata.
- **Identity of a video:** Drive `fileId`. Rename/move inside root keeps comments. Deleted file → comments kept in D1, hidden. New cut = new file = fresh comments (no version stacks in v1).
- **Playback:** Worker proxies `files/{id}?alt=media` with HTTP Range support to an HTML5 `<video>`. Browser-playable MP4 (H.264/H.265) assumed.
- **Access:**
  - Reviewers: per-project share link (unguessable token), revocable/regenerable by admin. Reviewer types a name once (localStorage) and gets an opaque client id; may edit/delete only own comments. Anyone with the link can resolve.
  - Admin: `/admin/*` (UI + API) behind Cloudflare Access; admin can do anything.
  - Stream + API only serve files inside the share link's project folder. Never arbitrary Drive files.
- **v1 feedback:** timestamped comments, threaded replies, resolve/unresolve, timeline markers. Polling ~10s, no realtime. Out of v1: drawing, versions, notifications.
- **Secrets:** Google API key as Worker secret `GOOGLE_API_KEY`; Access domain/audience as vars `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`; root folder id as var `DRIVE_ROOT_FOLDER_ID`; locally in `.dev.vars` (gitignored). `DEV_ADMIN_BYPASS=true` is local-only.
- **Tests:** Vitest on the API.

## Slices (each ends deployable and verified)
1. Skeleton: Worker + Hono + React/Vite + D1 binding + migrations dir + health endpoint + tests + deploy config.
2. Drive listing: API-key auth, list projects/videos (admin).
3. Streaming player with Range/seek.
4. Comments: create/list/reply/resolve, timeline markers, polling.
5. Share links, Cloudflare Access on admin, reviewer identity.

Roles: Claude Code (orchestrator, reviews) · Codex (implements, commits locally) · owner (pushes, does GitHub/Cloudflare/Google setup).
