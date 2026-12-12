# Route & full-surface regression sweep

- **Date:** 2026-12-06
- **Target:** production static build at `http://127.0.0.1:3210` (served from `out/`; dev server not running, no build run)
- **Browser:** real Brave (Chrome-family) via `browse` MCP; one dedicated tab, closed at the end
- **Viewport actually available:** `1536 × 679` CSS px, `devicePixelRatio 1.25`
- **Method:** per route, console capture started before navigation, `waitUntil: 'load'`, then an 800 ms hydration settle before measuring `document.title`, `document.body.innerText.length`, and `<h1>` count.

## 1. Route sweep

All 21 routes returned **HTTP 200** and rendered non-blank content. No `pageerror` and no uncaught exception on any route.

| Route | Status | Title | Content (chars) | Console errors | Result |
|---|---|---|---|---|---|
| `/` | 200 | SysCraft — Learn system design by running it | 6869 | none | PASS |
| `/paths` | 200 | Learning paths — SysCraft | 2898 | none | PASS |
| `/blogs` | 200 | Field notes — SysCraft | 3649 | none | PASS |
| `/labs` | 200 | System Design Labs — SysCraft | 9107 | none | PASS |
| `/map` | 200 | Knowledge map — SysCraft | 3184 | none | PASS |
| `/tools` | 200 | Tools — SysCraft | 8202 | none | PASS |
| `/quiz` | 200 | Recall quiz — SysCraft | 1056 | none | PASS |
| `/encyclopedia` | 200 | Encyclopedia moved — SysCraft knowledge map — SysCraft | 838 | none | PASS (title issue F2) |
| `/canvas` | 200 | Architecture sandbox — infinite canvas — SysCraft | 2290 | favicon 404 | PASS (a11y F1) |
| `/progress` | 200 | Progress — mastery map — SysCraft | 7831 | favicon 404 | PASS |
| `/wiki/primitives` | 200 | Primitives — wiki — SysCraft | 7237 | favicon 404 | PASS |
| `/reference/numbers` | 200 | Numbers & claims — the reference rack — SysCraft | 13209 | favicon 404 | PASS |
| `/settings` | 200 | Settings — learning, AI and data — SysCraft | 5114 | favicon 404 | PASS |
| `/catchup` | 200 | Catch Up — System Design Revision — SysCraft | 2660 | favicon 404 | PASS (a11y F4) |
| `/play` | 200 | Play — system design game modes — SysCraft | 3404 | favicon 404 | PASS |
| `/survival` | 200 | Server Survival — keep the site up — SysCraft | 690 | none | PASS |
| `/explainers` | 200 | Animated explainers — queueing, caching, consensus — SysCraft | 1135 | none | PASS |
| `/paths/foundations` | 200 | System Design Foundations — Learning path — SysCraft | 3220 | none | PASS |
| `/paths/foundations/single-server` | 200 | Single Server to Scale — SysCraft | 10707 | none | PASS |
| `/labs/bitly-url-shortener` | 200 | URL Shortener — Design lab — SysCraft | 8842 | none | PASS |
| `/blogs/database-melts-at-10k-rps` | 200 | Why Your Database Melts at 10,000 RPS (And How to Fix It) — SysCraft | 7064 | none | PASS |

Notes on the thin-looking pages (all confirmed as real rendered states, not stuck loading shells):
- `/quiz` shows the legitimate empty state "Nothing to review yet" (quiz draws only from lessons read in this browser profile) with 4 buttons and working links.
- `/survival` and `/explainers` are interactive canvases; their visible text is short but the games/players and controls are mounted (27 and 7 buttons respectively).

## 2. Link crawl from the home page

- Collected 35 unique same-origin `<a href>` targets (dedupe, hash stripped, external and hash-only skipped; cap of 60 not reached).
- GET-ed each from the page context: **all 35 returned 200**. No 404, no 5xx.
- Sample: `/paths`, `/canvas`, `/security`, `/labs`, `/paths/foundations`, `/paths/distributed`, `/paths/case-studies`, `/wiki/primitives`, `/wiki/graph`, `/learn`, `/topics`, `/roadmap`, `/practice`, `/progress`, `/pricing`, `/settings`, `/privacy`, `/labs?mode=war-room`, …

## 3. Accessibility basics

Viewport: **1536 × 679** CSS px (dpr 1.25). No `<img>` exists on any of the four pages (0 images), and every `<button>` had an accessible name (aria-label, labelled text, or title).

| Page | `<h1>` count | imgs without alt | unnamed buttons | horizontal overflow (`scrollWidth` vs `clientWidth`) |
|---|---|---|---|---|
| `/` | 1 | 0 of 0 imgs | 0 of 15 | none (1526 vs 1526) |
| `/canvas` | **0** | 0 of 0 imgs | 0 of 52 | none (1536 vs 1536) |
| `/survival` | 1 | 0 of 0 imgs | 0 of 27 | none (1536 vs 1536) |
| `/explainers` | 1 | 0 of 0 imgs | 0 of 7 | none (1526 vs 1526) |

## 4. Reduced motion

- Emulated with `browse.emulate({ reducedMotion: 'reduce' })`; verified in-page with `matchMedia('(prefers-reduced-motion: reduce)').matches === true`.
- `/explainers` and `/canvas` were re-loaded under the emulation: both render normally (h1 "Animated explainers", canvas workspace shell with 2290 chars of content), **no crash, no pageerror**. Only the favicon 404 appears. Emulation reset afterwards.

## Findings

### F1 · MAJOR · Accessibility · `/canvas` has no `<h1>`
- **Steps:** open `/canvas`, wait for hydration (800 ms), run `document.querySelectorAll('h1').length`.
- **Expected:** exactly one `<h1>` describing the page. **Actual:** `0` — the workspace shell has no top-level heading (it renders 2290 chars of text and 52 named buttons, so it is not blank).
- **Console errors:** favicon 404 only. **Evidence (DOM):** `h1Count: 0`; body begins "Skip to main content / SysCraft / Checkout starter / Search… / Live / req/s 1.0k / p99 111ms …".

### F2 · MINOR · Metadata · `/encyclopedia` title doubles the brand suffix
- **Steps:** open `/encyclopedia`, read `document.title`.
- **Expected:** `Encyclopedia moved — SysCraft`. **Actual:** `Encyclopedia moved — SysCraft knowledge map — SysCraft` (the redirect page inherits the map page's title and appends the root template again).
- **Console errors:** none. The page itself is a deliberate redirect stub with working links to `/map` and the wiki.

### F3 · MINOR · Assets/console · `/favicon.ico` 404s and no icon is declared
- **Steps:** open any route and read the console; then `fetch('/favicon.ico')`.
- **Expected:** a favicon resource, or at least no failed request. **Actual:** `/favicon.ico` returns **404** and no `<link rel="icon">` is declared, so the browser logs `Failed to load resource: the server responded with a status of 404 (Not Found)` on several loads (`/canvas`, `/progress`, `/wiki/primitives`, `/reference/numbers`, `/settings`, `/catchup`, `/play`).
- **Why it is not a route FAIL:** per the task, favicon 404s are ignored. Verified it is the favicon (not app code): no failed entries in `performance` resource timing, no broken images, icon link is `null`. Fixing it is a one-file asset addition.

### F4 · MINOR · Accessibility · `/catchup` has no `<h1>`
- **Steps:** open `/catchup`, wait, count headings.
- **Expected:** one `<h1>` ("Catch Up"). **Actual:** `0` `<h1>` elements even though the page renders 2660 chars, 14 buttons and the full catch-up feed. Not in the required a11y page set, reported for completeness.

## Verdict

No blockers: every route returns 200 with real content, no route throws or logs a non-favicon error, all crawled links resolve, and reduced motion does not break anything. One major a11y defect (F1, missing `<h1>` on `/canvas`) and three minor issues remain as follow-ups.

VERDICT: PASS
