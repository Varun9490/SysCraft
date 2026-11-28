# Phase 1 QA Plan

## Automated build gates

- `npx tsc --noEmit`
- `npm run lint`
- `npx vitest run --reporter=dot`
- `npm run build`

## Playwright project

Create `playwright.config.ts` with:

- Chromium projects for Desktop 1440×900, Laptop 1280×800, and Mobile 390×844.
- A static server rooted at `out/` after build.
- Zero retries for certification runs.
- Console error, page error, hydration warning, and unhandled rejection capture.
- No repository-dirtying report artifacts unless explicitly requested.

Add `test:e2e` to `package.json` and phase specs under `tests/e2e/`.

## Phase 1 functional matrix

### Navigation and palette

- Primary anchors are exactly Paths, Labs, Canvas, Security, Explore.
- Labs popover opens Guided Labs and War Room.
- Explore opens Blogs, Topic Map, Tools, Quiz, Primitive Library, Numbers & Claims.
- Footer Library → Archive links resolve.
- Cmd/Ctrl+K opens exactly one palette on `/canvas`.
- Fuzzy search finds a lesson, lab, primitive, security practice, and canvas action.
- Keyboard-only open, navigate, select, Escape, and focus return work.

### Hero loop

- Baseline p50/p99/error/RPS values are finite and labeled as a demo model.
- Spike, kill-node, and attack visibly degrade telemetry.
- Inspect exposes the active fault and affected path.
- Apply Fix installs defenses and restores SLOs.
- Stabilize verifies recovery; Reset restores the clean baseline.
- `aria-live` announces meaningful state changes.

### Four-register preview

- Story, Engineer, Visual, and Security tabs show distinct Cache Stampede content.
- Keyboard tab navigation and shared active indicator work.
- Visual state changes with the selected register.
- Reduced motion renders a readable static state.

### Skill triage

- Four choices are available and nothing is locked.
- Selection highlights the correct track and persists after reload.
- Dismissal persists after reload.
- Malformed localStorage data does not crash or block content.
- Mobile card fits 390×844 without overflow.

### Accessibility and performance

- Skip link moves focus to a meaningful target.
- All interactive controls have accessible names and visible focus.
- No horizontal overflow at any required viewport.
- Reduced motion disables continuous decorative motion.
- No console errors, hydration warnings, page errors, or unhandled rejections.
- Homepage initial JS no longer contains the full curriculum registry through learner storage.

## Evidence

Write results to `docs/overhaul/qa/phase-1-qa.md` with exact commands, pass/fail counts, viewport results, and any vetoed failures.
