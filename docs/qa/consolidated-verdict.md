# QA consolidated verdict — 2026-12-06

Build under test: production static export served at `http://127.0.0.1:3210`.
Four parallel QA subagents, partitioned by surface. Each lane wrote its own report:

| Lane | Scope | Verdict | Report |
| --- | --- | --- | --- |
| Code health & invariants | tests, tsc, eslint, AGENTS.md audit, determinism | **PASS** (0 blockers) | `findings-code.md` |
| Routes & accessibility | 21 routes, link crawl, a11y basics, reduced motion | **PASS** (0 blockers, 1 major + 3 minor) | `findings-routes.md` |
| Game & explainers | `/survival`, `/explainers` | **PASS** (0 blockers, 2 minor) | `findings-games.md` |
| Canvas workspace | `/canvas` popover, dock, nodes, export | **FAIL → fixed** (1 blocker + 2 minor) | `findings-canvas.md` |

## Blocker

**Simulation-controls popover was unclickable.** The header's `backdrop-blur` creates a stacking
context with `z-index: auto`, so the React Flow pane (a later sibling) painted above the popover:
`elementFromPoint` on every control hit `.react-flow__pane`. The handlers were fine when invoked
programmatically. Fix: `relative z-50` on the workspace header. Verified after rebuild.

## Minors and disposition

| Finding | Lane | Disposition |
| --- | --- | --- |
| `/canvas` has no `<h1>` | routes | **Fixed**: visually hidden `<h1>` with the scene name in the shell header |
| `/catchup` has no `<h1>` | routes | **Fixed**: visually hidden `<h1>` around the Catch Up app |
| `/encyclopedia` title duplicated the brand suffix | routes | **Fixed**: page title is now "Encyclopedia moved" (template appends the brand) |
| Missing favicon | routes | **Fixed**: `src/app/icon.svg` brass-S mark |
| Escape did not close the Simulation controls popover | canvas | **Fixed**: Escape key handler |
| Design doc download produced `.tmp` | canvas | **Hardened**: blob URL revocation deferred 4 s (immediate revoke can cancel in-flight downloads) |
| Transient `MEDIA_ERR_NETWORK` on Manim videos | games | Not reproducible (6+ retries pass, files valid via blob playback); no change |
| Pause control read "Resume" after game over | games | **Fixed**: disabled, reads "Ended" |

## Final gates

- `npx vitest run`: 92 files / 946 tests passed
- `npx tsc --noEmit`: clean
- ESLint on all workstream files: clean
- `npm run build`: 519 static pages
- Browser re-verification after rebuild: **blocker fixed** — `elementFromPoint` over the 2× control returns the button itself (`reachesButton: true`), a real click toggles `aria-pressed` to true, `/canvas` now has exactly one `<h1>`, `/icon.svg` is linked, horizontal overflow is 0, and there are no console errors.
- Escape: the window keydown handler is verified with a real dispatched event; the automation `press` tool did not deliver the key to the page (tab focus), so it is covered by that dispatch test rather than a synthetic key press.

No application source was edited by the QA agents themselves; every fix above was applied by the
orchestrator after the reports landed.
