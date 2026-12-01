# Journal

## 2026-12-01: Landing sphere, Directories page, Active shares

### What changed (live at https://frameio-clone.mikejgonie-352.workers.dev)

**Landing (/admin)**
- The page starts blank. Click anywhere and the sphere grows in **at the click point**. It is kept clear of the screen edges so its options fit. Pressing any key shows it in the centre.
- Hover the sphere and it shrinks (scale .45, it stays a solid sphere). Then **mike** slides out to the left, **drive** to the right and **×** (log out) downward, all at once. Short lines grow from the sphere to each option and stop a few pixels short of it.
- Hovering one option fades the other two to 20% (`:has(.admin-home-option:hover)`).
- Every transition uses `ease-in-out` (.3s). The hover area is tight: 12px × 16px padding.
- When the mouse is off the sphere for more than 1s, it fades out and unmounts. Click again to bring it back. Coming back within 1s cancels the fade.

**Directories (/admin/directories)**
- No top bar and no "Directories" heading. The home dot (left) and theme toggle (right) sit on the edges of the folder tree, so the toggle is directly above the share buttons. Together they form one borderless box.
- Active shares sits in the same column, aligned left. It stays collapsed until you click its title, which shows a count. Each row shows only the share title, then an eye icon with the number of people, a copy icon and a revoke icon. Hover a row for full details.

**Elsewhere**
- The tab title is "Private Space" (was "Frame Space").
- In the comment box, the "Add name" checkbox is clearly visible, and thin lines separate the name field from the comment box.
- Video caching was already in place, so nothing changed: `preload="auto"`, range requests and `cache-control: private, max-age=86400` on `/stream`. Scrubbing parts that have already loaded is instant. Parts not loaded yet are fetched when you jump to them.

Commits: `1db8ef5` → `d48911c`.

### How we worked
- Claude plans and reviews. **Pi** (the local Qwen model in herdr terminal `t1b`) makes every code change, then runs the checks, commits, pushes and deploys. Claude does not edit code.
- Each task Claude sends Pi lists exact line-for-line replacements, the checks to run (`tsc` → `vitest` → `build`) and the exact git and deploy commands. Claude then checks the commit diff and `wrangler deployments list`.

### Lessons
- `npm run deploy` does **not** build. Run `npm run build` first, or a stale `dist/` gets deployed. (Possible fix: `"deploy": "npm run build && …"`.)
- Pi's context is only 66k. Long sessions overflow it ("Context size has been exceeded"). Typing `/new` through `hc send` arrives as an ordinary message, not a command, so start a fresh session from Pi's terminal. Tell Pi to keep tool output small and to skip checking the live site.
- Pi won't accept a rule change passed on by another agent (for example, "you may run git now"). The user has to confirm to Pi directly, or quote their words exactly.
- Moving the menu options changed the shape of the hover area, which looked like a change to the animation. When restyling, keep the trigger area and the animation separate.

### Skills needed
- **CSS:** grid placement, transitions and keyframes, `transform-origin`, `:has()` for "fade the others", `color-mix()` for theme-aware lines, `position: fixed` with a translate offset so the click lands on the sphere's centre.
- **React:** small UI state machines (spot / menuOpen / leaving), timers in `useRef` with cleanup, `onAnimationEnd` for removing an element after it animates out, keyed remounts to replay an animation.
- **Accessibility:** keyboard reveal, `aria-label` and `title` on icon-only buttons, `tabIndex` set by whether the menu is open.
- **Cloudflare Workers:** `wrangler deploy` and D1 migrations, `wrangler deployments list`, checking the live CSS bundle with `curl --compressed`.
- **Orchestration:** herdr `hc send` / `hc wait` / `hc read`, writing specs small enough for a small local model to follow, reviewing diffs, background waits to queue tasks.

## 2026-12-01 (later): Phone player

- **Fullscreen on iPhone:** Safari has no `requestFullscreen` on `<video>`, so the enlarge button did nothing. It now falls back to `video.webkitEnterFullscreen()`, Safari's native player. That player shows the video only, without drawings. A `fullscreenchange` listener keeps the button's state correct after Esc.
- **No timestamps on phones:** below 700px the timecode is hidden entirely and the control row becomes two columns, so the enlarge button always fits. We first tried a seconds countdown, but long videos showed values like "-1000s", so the timecode was dropped on phones.
- Pi (now on herdr `t19`) also audited the repo on its own and wrote `BUGS.md` (untracked). It lists 7 bugs: timeline markers can't be clicked, bad JSON returns 500, any reviewer can resolve others' comments, unmute stays silent, a failed send clears typed text, clicking the reply box seeks the video, and housekeeping. Fullscreen sync from #7 is fixed. The rest wait for Mike's go-ahead.

### Lessons
- Check whether the platform has the API before calling it. iOS Safari lacks fullscreen for video elements.
- Pi's terminal can change (t1b → t19). Run `hc ls` before sending a task.
