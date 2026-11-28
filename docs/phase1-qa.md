# SysCraft — Phase 1 Mandatory QA Certification (final rerun)

**VERDICT: PASS** — Phase 1 is certified against the latest source under the zero-failure policy. All required gates, all five browser suites/scripts, and all three viewports are clean. The previously reported blocker B1 (reduced-motion hydration mismatch) is fixed and independently re-verified 3/3.

- Execution date: 2026-11-28 (full rerun after B1 fix and Perfection Reviewer approval)
- Working directory: `C:\Users\varun\Desktop\sysDesign`
- Browser: Chromium (Playwright 1.64.1, bundled `chromium-1248`), headless
- Static host: fresh `node scripts/serve-static.mjs` serving the newly built `out/` at `http://127.0.0.1:4173`
- Viewports: **1440×900**, **1280×800**, **390×844** (mobile context with `isMobile`/`hasTouch`); `qa-master` additionally covers 375×812 and 768×1024
- Motion modes: `no-preference` and `reduce`
- Application source was **not** edited by QA. Only QA scripts/tests/docs were updated.

---

## 1. Required gates — exact commands and results

| # | Command | Exit | Result |
|---|---|---:|---|
| 1 | `npx tsc --noEmit` | 0 | PASS — zero TypeScript errors |
| 2 | `npm run lint` | 0 | PASS — zero errors / zero warnings |
| 3 | `npm test` (`vitest run`) | 0 | PASS — **50 files / 530 tests** passed (one non-fatal Vite CJS deprecation notice) |
| 4 | `npm run build` | 0 | PASS — Turbopack compile OK, TypeScript OK, **515 static pages**, **423 segment directories** flattened |
| 5 | Fresh static server on `127.0.0.1:4173` | — | PASS — stale `serve-static.mjs` PID 33272 stopped (only that PID); new server returned HTTP 200 / 104,469 bytes for `/` |
| 6a | `node scripts/qa-production.mjs` | 0 | PASS — **100/100**, **38/38** checks |
| 6b | `node scripts/qa-canvas.mjs http://127.0.0.1:4173` | 0 | PASS — **15/15** checks |
| 6c | `node scripts/qa-master.mjs` | 0 | PASS — **P0=0, P1=0, P2=0, NOT_VERIFIED=0** |
| 6d | `node scripts/qa-phase1.mjs` | 0 | PASS — **18/18** checks; **0 runtime error events** |
| 6e | `npx playwright test` | 0 | PASS — 117 scheduled, **112 passed, 0 failed, 5 viewport-scoped skips** (41.9 s) |
| 7 | `npx playwright test tests/e2e/reduced-motion-hydration.spec.ts` (included in 6e) | 0 | PASS — **3/3** viewports; `RUNTIME-ERRORS` check in 6d reports zero events |

All heavy commands were run **sequentially**, one at a time.

### 1.1 QA-harness maintenance during this rerun

`qa-canvas.mjs` initially failed checks 5/6 (`locator.innerText: Timeout 30000ms exceeded`) twice. Instrumented diagnosis showed the canvas control now labels itself **“Resume”** after pausing (state is retained); the script's `/^(Run|Pause)$/` locator could not match it. This was a stale QA expectation, not a product defect — the control worked in isolation and check 7 used it successfully. The script now matches `/^(Run|Pause|Resume)$/` and treats `Run|Resume` as the paused/idle state. Re-run: **15/15 PASS**. No application source was changed.

The earlier stale selectors in `qa-production.mjs` (hero telemetry copy, dock search label), `qa-canvas.mjs` (stage `<aside>`), and `qa-master.mjs` (map selection `<aside>`) remain corrected and are still green.

---

## 2. `scripts/qa-phase1.mjs` — focused gap suite (18/18)

Isolated context per check, real UI interactions, no state injection, sequential execution. Final line: `PHASE1_QA_RESULT total=18 passed=18 failed=0`, `RUNTIME_TELEMETRY events=0 sameOriginFailures=0`.

| Check | Result | Evidence |
|---|---|---|
| PAL-COUNT | PASS | 16 groups; **48 primitives**, **10 security practices**, **23 canvas actions** |
| PAL-FUZZY | PASS | 5 queries matched (kafka stream, patch edge, share design, pastebin, ml math) |
| PAL-FOCUS | PASS | Escape restored focus to header `Explore` and to `[data-utility-launcher]` |
| LEGACY-ROUTES | PASS | 9 legacy routes live; footer Archive → `/learn` by real click |
| CANVAS-DEEP | PASS | `?add=` → 2 nodes; `?action=reset-canvas` → 0 nodes, survives reload; re-add → 1 |
| CANVAS-SAME-PAGE | PASS | Palette Run/Pause, add and reset dispatched as same-page events; URL stayed `/canvas` |
| TRIAGE-CTA | PASS | 4 choices publish correct title, CTA and href |
| TRIAGE-NONMODAL | PASS | `role=status`, no dialog/backdrop, Tab escapes the card |
| TRIAGE-ESCAPE | PASS | Escape on palette/dock/Labs popover never dismisses triage |
| TRIAGE-MOBILE | PASS | Launcher usable at 390×844 with triage visible; 0 px overflow |
| HERO-SPARK | PASS | 4/4 sparklines redraw after Spike 3× |
| HERO-INSPECT | PASS | Inspect reports p50 232 / p99 801 / errors 38.6 — identical to published cards |
| HERO-CAPACITY | PASS | 4 finite cards at baseline + 3 faults + reset; no NaN/Infinity; RPS 0–1000; CPU ≤ 500% |
| REGISTER-CLS | PASS | Panel 659.34 × 640 px unchanged across 4 tab switches; CLS 0.000 (0 entries) |
| THEME-TABULAR | PASS | `tabular-nums` on ≥4 values; h1 contrast dark 16.41:1, light 14.85:1 |
| VIEWPORTS | PASS | 0 px overflow at all three viewports on `/`, `/canvas`, `/labs`, `/paths` |
| REDUCED-MOTION | PASS | Static hero, no decorative canvas, static register, readable triage |
| **RUNTIME-ERRORS** | **PASS** | **0 captured console/page/HTTP events, 0 same-origin failures** |

### Palette inventory (empty query, `/`)

| Group | Items | Group | Items |
|---|---:|---|---:|
| Destinations | 11 | Notation | 48 |
| More | 2 | **Canvas primitives** | **48** |
| Paths | 7 | **Security practices** | **10** |
| Lessons | 53 | Canvas commands | 3 |
| Blogs | 8 | Simulation | 1 |
| Labs | 16 | Chaos drills | 4 |
| Tools | 5 | Workspace panels | 9 |
| — | — | Share & export / Review & access | 3 / 3 |
| — | — | **Canvas actions (sum)** | **23** |

The brief's “12 canvas actions” is a subset of the shipped 23-action catalog (14 core + 9 panel openers); all registered actions are present and executable.

---

## 3. Required Phase 1 feature coverage

| Feature | Result | Evidence |
|---|---|---|
| 5-anchor header + Labs (Guided/War Room) + Explore popovers + mobile menu, keyboard-only | PASS | `navigation.spec.ts` on all three viewports (112 passing specs) |
| Footer Library → Archive + legacy routes live | PASS | `qa-phase1.mjs` LEGACY-ROUTES; `navigation.spec.ts` |
| Cmd+K single palette on `/canvas`; counts; fuzzy search; arrow/Enter/Escape; focus restoration from dock and header | PASS | `navigation.spec.ts`, `qa-phase1.mjs`, `qa-master.mjs` PAL-01..03 |
| Canvas deep links, same-page action/add events, run/pause/reset/spike/kill/attack/share/export where present, hydration gating, no stale reset or lost additions | PASS | `qa-canvas.mjs` 15/15, `qa-phase1.mjs` CANVAS-DEEP/CANVAS-SAME-PAGE |
| Skill triage 4 choices, recommended CTA, persistence, non-modal, mobile launcher reachable, Escape ownership | PASS | `triage.spec.ts`, `qa-phase1.mjs` TRIAGE-* |
| Hero Spike 3× / Kill API / Simulate attack degrade p50/p99/error/RPS sparklines; Inspect parity; Apply Fix restores; Reset restores baseline | PASS | `hero.spec.ts`, `qa-phase1.mjs` HERO-SPARK/INSPECT/CAPACITY |
| Four registers (Story/Engineer/Visual/Security): same Cache Stampede concept, distinct content, keyboard tabs, stable dimensions/no CLS | PASS | `registers.spec.ts`, `qa-phase1.mjs` REGISTER-CLS |
| Dark/light contrast, reduced motion, tabular telemetry, 3 viewports, zero console/hydration/page errors | PASS | `qa-master.mjs` THM-01..03 / RSP-01, `qa-phase1.mjs` THEME-TABULAR/VIEWPORTS/REDUCED-MOTION/RUNTIME-ERRORS, 3/3 reduced-motion hydration spec |

### Hero telemetry snapshots (deterministic demo model)

| State | p50 | p99 | Error % | RPS |
|---|---:|---:|---:|---:|
| Baseline / after Reset | 34 ms | 92 ms | 0.2% | 120 |
| Spike 3× | 232 ms | 801 ms | 38.6% | 200 |
| Kill an API node | 349 ms | 1217 ms | 62.6% | 100 |
| Simulate attack | 605 ms | 2167 ms | 92.0% | 40 |

All values finite; `data-within-slo` flips to `false` on breach and returns to `true` after Apply Fix; `aria-live="polite"` announces each transition; “Demo model, not a benchmark” stays visible.

---

## 4. CLS and performance

Pre-navigation `PerformanceObserver({ type: 'layout-shift', buffered: true })`, ignoring `hadRecentInput`:

| Viewport | `/` hero loader swap | `/labs` fallback → catalogue | Register tab switching |
|---|---:|---:|---:|
| 1440×900 | 0.000 | 0.000 | 0.000 (0 entries) |
| 1280×800 | 0.000 | 0.000 | — |
| 390×844 | 0.000 | 0.000 | — |

- Register panel geometry fixed at **659.34 × 640 px** across all four registers (Δ ≤ 0.5 px).
- Hero steady-state frame timing (`qa-production`, 180 rAF frames): average **16.67 ms**, p95 **16.80 ms** (thresholds 34/50 ms).
- Canvas simulation frame timing (`qa-canvas`): within 50/80 ms thresholds.
- Homepage initial JS: 15 scripts / **999,415** uncompressed bytes vs 1,563,225-byte pre-Phase-1 baseline (−36.1%).

---

## 5. Console / runtime telemetry (final rerun)

| Source | Console errors | Hydration warnings | Page errors | HTTP ≥ 400 |
|---|---:|---:|---:|---:|
| `qa-production.mjs` | 0 | 0 | 0 | 0 |
| `qa-canvas.mjs` (final) | 0 | 0 | 0 | 0 |
| `qa-master.mjs` ERR-01 | 0 | 0 | 0 | 0 (778 harness-generated `ERR_ABORTED` excluded) |
| Playwright 112 passing specs (auto fixture) | 0 | 0 | 0 | n/a |
| `scripts/qa-phase1.mjs` | 0 | 0 | 0 | 0 |
| Reduced-motion hydration spec, 3 viewports | 0 | 0 | 0 | 0 |

### B1 resolution (previously reported blocker)

- **Fix observed in source (read-only):** `src/components/landing/LessonAnatomy.tsx:407` now uses the SSR-safe `useMotionPreferences()` snapshot (`{ reducedMotion: reduced }`) instead of framer-motion's client-only `useReducedMotion()` at first render. Server and client therefore render the same caption text; line 341 still selects `Static sequence — …` for reduced motion, but only after hydration-safe state.
- **Verification:** `qa-phase1.mjs` `REDUCED-MOTION` + `RUNTIME-ERRORS` PASS with 0 events; `tests/e2e/reduced-motion-hydration.spec.ts` PASS on 1440×900, 1280×800 and 390×844; `qa-master.mjs` ERR-01 PASS. No `React #418` reproduced anywhere in this rerun.

---

## 6. QA-only files changed in this rerun

| Path | Change |
|---|---|
| `scripts/qa-canvas.mjs` | Recognize the new `Resume` label for the Run/Pause control (3 selectors + helper semantics) |
| `docs/phase1-qa.md` | This final PASS report |
| `docs/qa-scorecard.md`, `docs/canvas-qa.md`, `docs/runtime-audit.md` | Regenerated by the existing QA scripts |

Carried over from the prior QA pass (still green): `scripts/qa-production.mjs`, `scripts/qa-master.mjs`, `scripts/qa-phase1.mjs`, `tests/e2e/reduced-motion-hydration.spec.ts`. Temporary diagnostic scripts were removed. No `src/**` application source was modified by QA.

**Final disposition: PASS — Phase 1 certified. Zero failures, zero runtime errors, zero CLS, zero horizontal overflow at all required viewports.**
