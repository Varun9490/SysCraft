# Phase 1 Exhaustive QA — SysCraft

**Verdict: PASS** — Phase 1 is certified. Zero source failures, zero runtime errors, zero layout shift at every required viewport. Phase 2 may proceed.

- **Approved review baseline:** `docs/overhaul/reviews/phase-1-review.md` (APPROVE, 2026-11-28 16:37 IST)
- **QA plan:** `docs/overhaul/phase-1-qa-plan.md`
- **Execution date:** 2026-11-28
- **Working tree note:** App source is unchanged from the approved review snapshot. One additional Vitest-only file (`src/components/platform/hero/__tests__/HeroMiniCanvas.test.ts`, test-only) appeared concurrently, changing the suite from 37/420 to 38/424; it does not affect the static build.

---

## 1. Commands executed (exact)

All commands run from `C:\Users\varun\Desktop\sysDesign`.

| # | Command | Result |
|---|---|---|
| 1 | `npx tsc --noEmit` | **PASS**, exit 0, zero TypeScript errors (run twice: before and after adding tests) |
| 2 | `npm run lint` | **PASS**, exit 0, zero errors / zero warnings |
| 3 | `npx vitest run --reporter=dot` | **PASS**, exit 0 — 38 files / 424 tests (first run before the concurrent test-only addition: 37 files / 420 tests) |
| 4 | `npm run build` | **PASS**, exit 0 — Turbopack compile OK, TypeScript OK, 513 static pages generated, 422 segment directories flattened (run twice) |
| 5 | `npx playwright test --project="Desktop 1440x900"` | **PASS** (harness issues found and corrected in test files only, then re-run green) |
| 6 | `npx playwright test` (all three projects) | **PASS**, exit 0 — 114 scheduled, **109 passed, 0 failed, 5 viewport-scoped skips** |
| 7 | `npm run test:e2e` equivalent (`playwright test`) | Same command as #6; script added to `package.json` |
| 8 | `git status --short` | Only allowed QA paths added: `playwright.config.ts`, `tests/`, `package.json` (`test:e2e` only). `package-lock.json` untouched. No `test-results/` or `playwright-report/` in the repository. |

The non-fatal Vite CJS API deprecation warning from Vitest is unchanged from the review baseline and is not a failure.

---

## 2. Playwright certification setup

`playwright.config.ts`:

- **Projects:** `Desktop 1440x900`, `Laptop 1280x800`, `Mobile 390x844` (Chromium, Playwright 1.64.1, installed browser `chromium-1248`).
- **`webServer`:** `node scripts/serve-static.mjs`, rooted at `out/`, port `4181`, `reuseExistingServer: false`. Port 4173 was already occupied by a pre-existing process, so 4181 was used to keep the server exclusive.
- **`retries: 0`** — no flake retry mask.
- **Artifact policy:** `outputDir` is `C:\Users\varun\AppData\Local\Temp\opencode\syscraft-phase1-playwright`; reporter is `list`; trace/screenshot/video are `off`. Nothing is written into the repository.
- **Runtime capture:** `tests/e2e/fixtures.ts` installs an auto fixture on every page before navigation. It captures `console.error`, hydration-warning signatures (including React #418/#423/#425 and "text content does not match"), `pageerror`, and `window.unhandledrejection` (forwarded through an exposed binding so it survives navigations). A global `afterEach` asserts all four arrays are empty. No Phase 1 test opts out.

Spec files: `tests/e2e/navigation.spec.ts`, `hero.spec.ts`, `registers.spec.ts`, `triage.spec.ts`, `labs-warroom.spec.ts`, `accessibility.spec.ts`, `persistence.spec.ts`, plus `fixtures.ts` and `utils.ts`.

---

## 3. Pass/fail counts and viewport results

Two consecutive full runs were clean (no retries):

| Run | Scheduled | Passed | Failed | Skipped | Wall time |
|---|---:|---:|---:|---:|---:|
| Full run A | 114 | 109 | 0 | 5 | 47.5 s |
| Full run B (confirmation) | 114 | 109 | 0 | 5 | 43.4 s |

| Project | Viewport | Passed | Failed | Skipped | Notes |
|---|---|---:|---:|---:|---|
| Desktop | 1440×900 | 37 | 0 | 1 | Mobile-menu-only test skipped |
| Laptop | 1280×800 | 37 | 0 | 1 | Mobile-menu-only test skipped |
| Mobile | 390×844 | 35 | 0 | 3 | Desktop primary-bar / desktop popover tests skipped; equivalent mobile-menu tests pass |

The five skips are **viewport applicability**, not coverage gaps: the mobile menu test asserts the same five anchors, both Labs/Explore popovers, Library → Archive, and Settings / Free & pricing at 390px; the desktop projects assert the fixed primary bar and popovers. The keyboard-only open/navigate/select/Escape/focus-return test now runs on **all three** viewports.

---

## 4. Coverage matrix (all required areas)

| Required area | Evidence | Result |
|---|---|---|
| Build/static safety | Commands 1–4 above | PASS |
| Exactly five primary anchors | `navigation.spec.ts` — `nav[aria-label="Primary"]` direct children are `Paths, Labs, Canvas, Security, Explore` (Desktop/Laptop); mobile menu asserts the same five | PASS |
| Labs popover | Guided Labs `/labs` + War Room `/labs?mode=war-room`; Escape restores trigger focus; also asserted inside the mobile menu | PASS |
| Explore popover | Six top-level destinations (Blogs, Topic Map, Tools, Quiz, Primitive Library, Numbers & Claims) with exact hrefs, nested Library → Archive disclosure, More → Settings / Free & pricing; also asserted inside the mobile menu | PASS |
| Footer links | Library → Archive group, `/learn`, `/topics`, `/settings`, `/pricing` on every viewport | PASS |
| Mobile menu | Five anchors, both popovers, Archive disclosure, More links, Escape closes and restores focus | PASS |
| Cmd/Ctrl+K on `/canvas` | Exactly **one** `[cmdk-dialog]`, labelled `Search SysCraft` | PASS |
| Fuzzy search | Lesson ("single server"), lab ("bitly"), primitive ("redis"), security practice ("least privilege"), canvas action ("auto layout") all surface the expected result | PASS |
| Keyboard-only nav + focus return | Popover Enter/Arrow/Home/Escape and palette Enter/Arrow/Escape with focus returned to the utility launcher; all viewports | PASS |
| Hero baseline | p50 34 ms, p99 92 ms, error 0.2%, served 120 RPS; all finite, all `data-within-slo="true"`, "Demo model, not a benchmark" visible | PASS |
| Spike 3× / Kill API / Simulate attack | Each degrades error/latency; kill updates the diagram's accessible description to the offline-node state; attack enables the edge shield control | PASS |
| Inspect required | Inspect/Apply/Stabilize disabled at baseline; Apply stays disabled in Break; Inspect advances `aria-current="step"` to step 2 and enables Apply | PASS |
| Apply Fix restores SLOs | Three defense chips `data-on="true"`; all four telemetry cards return within SLO; live region announces "Applying fix" | PASS |
| Stabilize evidence gate | Evidence line starts at `0/2`; immediate Stabilize announces "Still stabilizing" and stays unverified; after ≥2 consecutive post-fix in-SLO samples the button becomes `aria-pressed="true"` / "SLOs verified" and announces "Recovery verified" | PASS |
| Reset | Baseline values restored, "Baseline stable", no active step, all faults `aria-pressed="false"`, live region announces "Demo reset. Baseline restored." | PASS |
| `aria-live` / reduced motion | Two polite hero regions asserted; reduced-motion hero is static, readable, and has no `.animate-dash` paths | PASS |
| Hero loader CLS | `PerformanceObserver` layout-shift, total **0.000** at all three viewports | PASS |
| Four registers | Distinct Story/Engineer/Visual/Security content, keyboard Arrow/Home/End tab navigation, shared phase clock verified across tab switches, reduced-motion static caption with opacity 1 and `animation-name: none` | PASS |
| Skill triage | Four choices, "nothing is locked", correct recommendation + reload persistence, dismissal + reload persistence, malformed `localStorage` safe, 390px card does not intersect utility launcher or War Room exit in either state | PASS |
| Labs JS-disabled fallback | Prerendered `/labs` and `/labs?mode=war-room` contain `aria-busy="true"` and **none** of `Exit war room`, `Incident arena`, `URL Shortener (Bitly)`, `Design real systems`, `Start designing` | PASS |
| War Room direct load | `?mode=war-room` mounts `Incident arena` dialog + `[data-canvas-shell]`; "Exit war room" returns to `/labs` catalogue | PASS |
| Fallback → catalogue CLS | **0.000** at all three viewports | PASS |
| Skip link / names / focus | Tab focuses skip link, Enter focuses `#main-content`; key controls have accessible names (utility launcher, hero buttons, tabs); focus paints a 2px outline | PASS |
| Horizontal overflow | All 11 major routes at all three viewports: `scrollWidth <= innerWidth + 1` | PASS |
| Route smoke | `/`, `/paths`, `/labs`, `/canvas`, `/security`, `/blogs`, `/map`, `/tools`, `/quiz`, `/settings`, `/pricing` — all HTTP 200 with non-empty rendered text on every viewport | PASS |
| Runtime cleanliness | Zero console errors, hydration warnings, page errors, unhandled rejections across all 109 passing tests | PASS |
| Legacy learner state | Seeded `syscanvas.learner.v1` + `syscraft.completedLessons.v1`; after boot `syscraft.learner.v1` contains both resolved completions and merged prefs; legacy key retained; survives reload | PASS |
| Catalog counts | Runtime footer shows 7 paths / 53 lessons / 16 labs / 48 primitives; `/paths` has exactly 7 track links; `/labs` has 16 lab cards; `/wiki/primitives` shows "All · 48"; existing Vitest catalog contract tests pass (424 total) | PASS |
| Homepage JS budget | 15 scripts, **999,415** uncompressed bytes vs documented pre-Phase-1 baseline **1,563,225** (−36.1%): full curriculum registry is not in the homepage graph | PASS |

---

## 5. CLS and performance observations

Measured with a pre-navigation `PerformanceObserver({ type: 'layout-shift', buffered: true })`, ignoring `hadRecentInput` shifts:

| Viewport | `/` hero loader swap | `/labs` fallback → catalogue |
|---|---:|---:|
| Desktop 1440×900 | 0.000 (0 entries) | 0.000 (0 entries) |
| Laptop 1280×800 | 0.000 (0 entries) | 0.000 (0 entries) |
| Mobile 390×844 | 0.000 (0 entries) | 0.000 (0 entries) |

Both certification tests assert `< 0.1`; the observed value is exactly zero, confirming the shared geometry tokens (hero) and fixed hero/stats/card boxes (labs) eliminate swap shifts.

Additional observations:

- Under `prefers-reduced-motion: reduce`, `AmbientField` renders its static gradient div (no `<canvas>` loop), hero dash animations are removed, and register transitions have zero duration.
- Focus treatment is `outline: 2px` with `outline-offset: 2px`, painted outside the box model, so keyboard focus causes no layout shift.
- Homepage initial JS is 999,415 bytes across 15 scripts, comfortably below the 1,563,225-byte documented baseline.

---

## 6. Failures, vetoes, and owner routing

**No source failures. No vetoes. No owner routing required.**

All failures encountered during test authoring were defects in the test harness itself (over-broad text matchers, an incorrect attack-RPS expectation, uppercase CSS `innerText`, a raw-HTML count selector, and a click racing React hydration). Every one was corrected **only inside `tests/e2e/**`; no application source was modified. No source file:line evidence was routed back because none was found.

The single intermittent register failure was traced to a pre-hydration click on the static tab button; the test now waits for the client-only hero boundary (`[data-hero-canvas-state="ready"]`) before interacting, which is a deterministic hydration signal. Two subsequent full runs were clean.

**Final disposition: PASS Phase 1 QA.** Zero failures under the zero-failure policy; Phase 2 is unblocked.
