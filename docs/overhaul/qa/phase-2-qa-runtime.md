# Phase 2 Exhaustive QA — Runtime & Automated-Gates Lane (SysCraft)

**Lane verdict: FAIL** — every executable gate and all five standalone certification scripts passed cleanly on a single run with zero retries, but the Phase 2 QA plan's required **200-node / 400-edge frame-time, particle-count, DOM-read and memory measurement has no automated harness**. Per the instruction that a gap is a FAIL to record (and that no frame-time/memory numbers may be fabricated), this required item is recorded as **PERF-GAP-01: FAIL** and the lane verdict is FAIL. This is a coverage gap, not an application regression: zero source failures, zero runtime errors, zero layout overflow were observed.

- **Approved baseline:** `docs/overhaul/reviews/phase-2-review.md` (APPROVE, 2026-11-28; 65 files / 677 Vitest tests).
- **QA plan:** `docs/overhaul/phase-2-qa-plan.md`; established reporting pattern: `docs/overhaul/qa/phase-1-qa.md`.
- **Execution date:** 2026-11-28 (evening IST; generated artifact UTC timestamps 14:20–14:25).
- **Working tree:** app source/test/script/config unchanged by this QA lane. Only generated QA artifacts and this report were written (see §6).
- **Retry policy:** zero retries everywhere. No command was re-run to mask a failure.

---

## 1. Exact commands, exit codes, counts

All commands were executed from `C:\Users\varun\Desktop\sysDesign` under PowerShell (the `PORT=… VAR=… cmd` POSIX prefix form was expressed as `$env:VAR='…'; cmd`).

| # | Command (logical / PowerShell literal) | Exit | Result |
|---|---|---:|---|
| 1 | `npx tsc --noEmit` | **0** | **PASS** — zero TypeScript diagnostics |
| 2 | `npm run lint` (`eslint .`) | **0** | **PASS** — zero errors, zero warnings |
| 3 | `npx vitest run --reporter=dot` | **0** | **PASS** — **65 test files / 677 tests passed**, 0 failed. Non-fatal Vite CJS API deprecation notice unchanged from baseline. Duration 7.56 s. |
| 4 | `npm run build` (`next build && node scripts/fix-segment-paths.js`) | **0** | **PASS** — Next 16.4.6 Turbopack, compiled in 13.7 s, TypeScript 28.6 s, **515 static pages generated** (15 workers, 9.9 s), **423 segment directories flattened**. No build errors or warnings. (Phase 1 baseline: 513 pages / 422 directories.) |
| 5 | `npx playwright test` (all three projects) | **0** | **PASS** — **117 scheduled, 112 passed, 0 failed, 5 skipped** in 49.2 s (4 workers, `retries: 0`). |
| 6a | `PORT=4173 HOST=127.0.0.1 node scripts/serve-static.mjs` → `$env:PORT='4173'; $env:HOST='127.0.0.1'; node scripts/serve-static.mjs` (background, PID 24376) | — | Server started, `HTTP_STATUS=200` on `/`. Stopped at end of lane; port 4173 verified free. |
| 6b | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-phase1.mjs` | **0** | **PASS** — `total=18 passed=18 failed=0`; `RUNTIME_TELEMETRY events=0 sameOriginFailures=0` |
| 6c | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-production.mjs` | **0** | **PASS** — 36 checks, 36/36 PASS; `Score: 100 / 100`, all seven categories full; 0 critical/non-critical failures |
| 6d | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-canvas.mjs` (plus positional `http://127.0.0.1:4173`) | **0** | **PASS** — `Results: 15/15 checks passed` |
| 6e | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-master.mjs` | **0** | **PASS** — 39 PASS lines; `P0=0 P1=0 P2=0 NOT_VERIFIED=0` |
| 6f | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-ui.mjs` | **0** | **PASS** — 9 PASS lines; "All browser QA checks passed with no console errors." |

**Script invocation note:** `scripts/qa-canvas.mjs:17` reads the base URL from `process.argv[2]`, not from `BASE_URL` (unlike the other four scripts, which read `BASE_URL` at `qa-phase1.mjs:23`, `qa-production.mjs:26`, `qa-ui.mjs:4`, `qa-master.mjs:36`). Setting `BASE_URL` alone would have silently targeted the production default `https://sys-craft.vercel.app` (`qa-canvas.mjs:5,17`). The run therefore set `BASE_URL` **and** passed the static-server URL positionally; the generated report confirms `Target: http://127.0.0.1:4173` (`docs/canvas-qa.md:5`).

**No command failed. No flake was observed. Nothing was re-run.**

---

## 2. Playwright suite — per-project counts and scope

`playwright.config.ts:14-15,38-72`: three Chromium projects — **Desktop 1440x900**, **Laptop 1280x800**, **Mobile 390x844** (touch + mobile). `retries: 0` (`:25`), 4 workers, 60 s test timeout, `reporter: [['list']]`, artifacts in OS temp, static server on port 4181 rooted at `out/`.

| Project | Viewport | Passed | Failed | Skipped |
|---|---|---:|---:|---:|
| Desktop 1440x900 | 1440×900 | 37 | 0 | 1 |
| Laptop 1280x800 | 1280×800 | 37 | 0 | 1 |
| Mobile 390x844 | 390×844 × touch/mobile | 38 | 0 | 3 |
| **Total** | | **112** | **0** | **5** |

The five skips are viewport applicability, not lost coverage: 2 skipped mobile-menu-only tests (Desktop/Laptop) and 3 skipped desktop-primary-bar/popover tests (Mobile). The equivalent mobile-menu test passes on Mobile; keyboard-only popover/palette navigation runs on all three viewports. (Phase 1 baseline: 114 scheduled / 109 passed / 5 skipped; the +3 tests are the new `reduced-motion-hydration.spec.ts` running in every project.)

---

## 3. Playwright coverage actually present

Spec inventory: `tests/e2e/{fixtures,utils}.ts` plus 8 specs — `navigation`, `hero`, `registers`, `triage`, `labs-warroom`, `accessibility`, `persistence`, and new `reduced-motion-hydration`.

| Required area | Actual coverage (file:line) | Result |
|---|---|---|
| Console / pageerror / hydration / rejection | `tests/e2e/fixtures.ts:11-23,38-71,73-85` — auto fixture installs listeners before navigation, catches `console.error`, 8 hydration patterns (incl. React #418/#423/#425, "text content does not match"), `pageerror`, and `window.unhandledrejection` via exposed binding; `afterEach` hard-fails on any entry. `@runtime-errors-expected` escape hatch exists but no certification test uses it. Explicit re-assertion at `accessibility.spec.ts:81-93`; separate own-context capture at `reduced-motion-hydration.spec.ts:20-29`. | PASS |
| Reduced motion | `accessibility.spec.ts:59-79` (no `.animate-dash`, no `<canvas>`, `.animate-pulse` animation-name none); `hero.spec.ts:158` (readable static hero); `registers.spec.ts:94` (static register); `triage.spec.ts` reduced-motion context; `reduced-motion-hydration.spec.ts:13-36` (no React #418 text mismatch under `prefers-reduced-motion: reduce`, static caption visible). | PASS |
| Keyboard access | `accessibility.spec.ts:19-27` (skip link → `#main-content`), `:29-45` (accessible names + visible focus outline); `navigation.spec.ts:160-195` (Enter/ArrowDown/Home/Escape + focus return, all viewports); `registers.spec.ts:23-42` (ArrowRight/End/Home tabs); `hero.spec.ts:72` (Inspect gate); `triage.spec.ts` focus geometry. | PASS |
| Persistence | `persistence.spec.ts:35-93` (legacy `syscanvas.learner.v1` + `syscraft.completedLessons.v1` merged, survives reload, legacy key retained); `triage.spec.ts:38,55` (selection/dismissal survive reload, malformed localStorage safe); `hero.spec.ts:137` (Reset baseline); `navigation.spec.ts` deep links/palette state. | PASS |
| Three-viewport overflow | `accessibility.spec.ts:4-16,47-57` — 11 major routes × 3 viewports, `scrollWidth <= innerWidth + 1`; `labs-warroom.spec.ts:48` CLS on fallback→catalogue; `hero.spec.ts:180` CLS on loader swap (both 0.000 in Phase 1); `triage.spec.ts:84,99` 390px card geometry. | PASS |
| Route smoke / catalogue | `accessibility.spec.ts:81-88` (all 11 routes HTTP 200 + non-empty text), `persistence.spec.ts:95-119` (7 tracks / 53 lessons / 16 labs / 48 primitives; 7 track links, 16 lab cards, "All · 48"), `:121-134` (homepage JS < 1,563,225-byte baseline). | PASS |
| Phase 2 interaction depth (DVR/X-Ray, fanout slider, FinOps formulas, local-first export/import, share codec) | **Not in Playwright specs.** Covered by 65-file Vitest suite (`phase2ReviewFixes`, `simulationReplayIntegration`, `simulationPerfection`, `scaleMath`, `costModel`, `sceneShare`, `tombstones`, `validationStrict`, `wipeAccounting`, etc.) and by the standalone certification scripts in §1. Recorded as an observation, not a source failure. | PASS via other lanes |

---

## 4. QA-01 / QA-02 file:line verification (review-blocker regressions)

### QA-01 — viewport check waited for deterministic hydration — **RESOLVED / VERIFIED**

- `scripts/qa-phase1.mjs:164` defines `HYDRATION_TIMEOUT = 30000`.
- `scripts/qa-phase1.mjs:166-173` documents why a fixed sleep is insufficient (dynamic imports can introduce overflow after `domcontentloaded`).
- `scripts/qa-phase1.mjs:174-177`: for `/canvas`, waits `[data-canvas-shell]` `state: 'attached'` — the deterministic client-only workspace signal.
- `scripts/qa-phase1.mjs:178-189`: for `/labs`, `waitForFunction` rejects while `[role="status"][aria-busy="true"]` fallback remains, then requires **≥16 `a[href^="/labs/"]` links or the `role="dialog"[aria-label="Incident arena"]` war-room signal**.
- `scripts/qa-phase1.mjs:190-195`: `/` waits `[data-hero-canvas-state="ready"]`; other routes wait for the level-1 heading.
- `scripts/qa-phase1.mjs:693-703`: `waitForRouteHydration(page, route)` is invoked **before** `document.documentElement.scrollWidth` is read, for every route × every viewport; the failure message names which signal completed (`after ${hydrated}`).
- **Runtime confirmation:** `qa-phase1.mjs` run returned `PASS VIEWPORTS — … (1440x900:0 1280x800:0 390x844:0)`, exit 0.

### QA-02 — kill check proves a kill-specific telemetry delta — **RESOLVED / VERIFIED**

- `scripts/qa-production.mjs:882-887` `telemetrySnapshot()` reads error %, p50, p99 and served RPS.
- `scripts/qa-production.mjs:889-933` `waitForTelemetryDelta()` / `assertTelemetryDelta()` require all four published values to move relative to the **previous fault's** snapshot (error/p50/p99 up, RPS down), with an explicit comment at `:890-894` explaining that a reused `waitForErrorAbove(1)` proves nothing once a spike has breached the SLO.
- `scripts/qa-production.mjs:935-950`: spike uses `waitForErrorAbove(1)` and publishes `spikeTelemetry`.
- `scripts/qa-production.mjs:952-966`: kill requires its own `killDelta = { errorPct: 10, p50Latency: 50, p99Latency: 100, servedRps: 25 }`, waits for it, asserts it, then checks the offline-node accessible SVG and the aria-live announcement. The stale second threshold check is gone.
- `scripts/qa-production.mjs:968-978`: attack has its own `attackDelta = { errorPct: 10, p50Latency: 100, p99Latency: 100, servedRps: 10 }`, with the same reasoning documented at `:971-972`.
- **Runtime confirmation:** `PASS landing — spike, kill-node, and attack controls update aria-pressed and telemetry`, exit 0, scorecard 100/100.

---

## 5. Performance evidence (honest inventory)

### PERF-GAP-01 — required 200-node / 400-edge harness: **FAIL (gap, not a regression)**

`docs/overhaul/phase-2-qa-plan.md:50` requires: "200 nodes / 400 edges: measure frame time, particle count, DOM reads, and memory behavior". No automated harness implementing this exists in this repository:

- All scripts were searched: the only rAF frame-timing harnesses are `scripts/qa-production.mjs:992-1042` (180 frames on the **landing page**), `scripts/qa-canvas.mjs:626-664` (90 frames on the **starter canvas**, which `docs/canvas-qa.md:14` records as **4 nodes / 3 edges**), `scripts/qa-ui.mjs:55-58` (landing smoke), and `scripts/qa-master.mjs:271` (an rAF used for effect sequencing, not measurement).
- No script seeds 200 nodes / 400 edges; no harness reads `performance.memory`, `usedJSHeapSize`, particle counts or DOM-read counts (repository-wide grep found zero `performance.memory` / `usedJSHeapSize` hits outside prose).
- No frame-time, particle-count or memory numbers were generated at 200/400 scale. **No such numbers are reported here, because none were measured.** Per instruction, this gap is recorded as FAIL rather than extrapolated from small-topology runs.

### Closest real evidence actually measured (all from this lane's runs)

| Measurement | Source | Numbers |
|---|---|---|
| Landing page, 180 steady-state rAF frames | `scripts/qa-production.mjs:992-1042`; regenerated `docs/qa-scorecard.md` | average **18.05 ms**, p95 **33.30 ms** (thresholds ≤34 / ≤50 ms) — PASS. Also printed by the script itself. |
| Canvas simulation, 90 rAF frames, starter topology (4 nodes / 3 edges) | `scripts/qa-canvas.mjs:626-664`; regenerated `docs/canvas-qa.md:26,93` | average **22.22 ms**, p95 **33.40 ms**, max **50.00 ms** (report-only ceilings ≤50 / ≤80 ms) — PASS. |
| Landing animation smoke | `scripts/qa-ui.mjs` console output | average **18.15 ms**, p95 **33.40 ms** — PASS. |
| Bounded particle allocation, 400 edges → 320 particles | `src/components/canvas/TrafficParticleLayer.test.ts:78-91` (8-test file passed in the full Vitest run) | 400 minimum-one edges allocate exactly **320** particles (`MAX_TOTAL_PARTICLES = 320`, `src/types/simulation.ts:33`); coldest edge excluded, hottest kept, deterministic. Also encoded at `src/engine/__tests__/phase2ReviewFixes.test.ts:312-337`. |
| Paused/replay particle clock, hostile caps | `src/components/canvas/TrafficParticleLayer.test.ts:51-62,105-118` | Static frames use simulation time; NaN/Infinity caps never exceed budget. |

These are **bounded-particle and small-topology facts**, not 200/400-scale frame-time or memory evidence. CLS measurements remain 0.000 in the Phase 1 specs (hero loader swap and labs fallback→catalogue, all viewports).

---

## 6. Generated artifacts / working-tree changes

Allowed generated-doc changes produced by the certification scripts (diff verified; timestamps, sampled IDs, dock geometry and frame numbers only — **no app source or test edits**):

| File | Change | Source |
|---|---|---|
| `docs/qa-scorecard.md` | generated timestamp `12:00:08Z` → `14:20:33Z`; frame timing 16.67/16.80 → **18.05/33.30 ms**; failed-requests-all-origins 250 → 209; score 100/100 unchanged | `qa-production.mjs:448` |
| `docs/canvas-qa.md` | generated timestamp `12:09:07Z` → `14:21:29Z`; randomized canvas node IDs; frame timing 16.67/16.80/16.80 → **22.22/33.40/50.00 ms**; 15/15 unchanged | `qa-canvas.mjs:834` |
| `docs/runtime-audit.md` | generated timestamp `12:11:13Z` → `14:24:49Z`; RSP-03 dock geometry sample; aborted-by-harness 784 → 782; 39/39 PASS unchanged | `qa-master.mjs:2280` |
| `docs/overhaul/qa/phase-2-qa-runtime.md` | this report — the only file authored by this QA lane | — |

Pre-existing (not caused by this lane): `docs/overhaul/phase-2-qa-plan.md`, `docs/overhaul/phase-status.md`, `docs/overhaul/reviews/phase-2-review.md` plus all Phase 2 source/test modifications listed by `git status --short` at lane start. `qa-ui.mjs` writes no file. No `test-results/`, `playwright-report/`, `.env`, or source file changed.

Static server was started on 127.0.0.1:4173 for the five scripts and then explicitly stopped (`Stop-Process -Id 24376 -Force`); `PORT_4173_FREE=yes` after shutdown. The background shell exited with 4294967295 as a direct consequence of that forced stop, with output `SysCraft static export: http://127.0.0.1:4173`.

---

## 7. Failures, flakes, vetoes

- **Command failures:** none (all 10 gate/script invocations exit 0).
- **Flakes:** none observed; no retries used anywhere.
- **Runtime failures:** zero console errors, hydration warnings, page errors, unhandled rejections or same-origin HTTP ≥400 across Playwright and all five certification scripts.
- **Coverage gap:** PERF-GAP-01 (§5) — no automated 200-node/400-edge frame-time/particle/DOM/memory harness. Recorded as FAIL; owner: whoever owns Phase 2 performance QA. Not fixed by this lane.
- **Final disposition:** all executable gates PASS; **lane verdict FAIL solely because of PERF-GAP-01**. No source defect was found and no owner routing for an application regression is required.
