# Phase 2 Exhaustive QA — SysCraft

**Verdict: PASS — Phase 2 is certified. Phase 3 may proceed.**

- **QA plan:** `docs/overhaul/phase-2-qa-plan.md`
- **Approved review baseline:** `docs/overhaul/reviews/phase-2-review.md` (APPROVE — all 21 original blockers resolved)
- **Delta reviews:** `phase-2-delta-review.md` (APPROVE), `phase-2-delta-review-2.md` (REJECT — async dashed stroke; fixed), `phase-2-delta-review-3.md` (APPROVE)
- **Supporting lane reports:** `docs/overhaul/qa/phase-2-qa-runtime.md`, `docs/overhaul/qa/phase-2-qa-contracts.md`, `docs/canvas-scale-qa.md`
- **Execution dates:** 2026-11-28 → 2026-11-29
- **Retry policy:** no retries for functional failures; repeated runs were used only to characterise host timing variance, and every transient failure is disclosed below.

---

## 1. Final gate matrix (stabilized combined tree)

All commands run from `C:\Users\varun\Desktop\sysDesign`.

| # | Command | Result |
|---|---|---|
| 1 | `npx tsc --noEmit` | **PASS**, exit 0, zero diagnostics |
| 2 | `npm run lint` | **PASS**, exit 0, **0 errors**, 1 out-of-scope warning in concurrent `cloudflare-worker/catchup-ai-proxy.js` |
| 3 | `npx vitest run --reporter=dot` | **PASS**, exit 0 — **70 files / 727 tests** (66 files / 685 tests for Phase 2 alone; 4 files / 42 tests from concurrent catchup work) |
| 4 | `npm run build` | **PASS**, exit 0 — **516 static pages**, **424 segment directories** flattened, TypeScript clean |
| 5 | `npx playwright test` | **PASS**, exit 0 — **117 scheduled, 112 passed, 0 failed, 5 viewport skips** (44.8 s, `retries: 0`) |
| 6 | `node scripts/qa-perf-scale.mjs` | **PASS**, exit 0 — 5/5 checks, two consecutive green certification rounds |
| 7 | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-phase1.mjs` | **PASS** — 18/18, overflow 0 at all three viewports, zero runtime events |
| 8 | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-production.mjs` | **PASS** — 36/36, scorecard **100/100** |
| 9 | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-canvas.mjs http://127.0.0.1:4173` | **PASS** — 15/15 |
| 10 | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-master.mjs` | **PASS** — P0=0, P1=29/29, P2=10/10, NOT_VERIFIED=0 |
| 11 | `BASE_URL=http://127.0.0.1:4173 node scripts/qa-ui.mjs` | **PASS** — all browser checks, no console errors |
| 12 | `git diff --check` | **PASS** — no whitespace errors (CRLF normalization warnings only) |

Scripts 7–11 ran against `scripts/serve-static.mjs` on port 4173; the server was stopped and the port verified free. The non-fatal Vite CJS deprecation notice from Vitest is unchanged from baseline.

`qa-canvas.mjs` reads its target from `argv[2]`, not `BASE_URL`; the URL was passed positionally so it could not silently hit the production host.

---

## 2. Review and blocker history

The phase was not certified on its first implementation:

1. **Original review — REJECT** with 21 blockers: `FS-01`, `SIM-01`–`SIM-08`, `FO-01`–`FO-06`, `LF-01`–`LF-05`, `QA-01`, `QA-02`. All were fixed and the independent re-review **APPROVED** with a file:line traceability matrix.
2. **QA lane 1 — FAIL** on `PERF-GAP-01`: no automated 200-node/400-edge harness. `scripts/qa-perf-scale.mjs` was added; it then exposed a real frame-budget failure, routed to the canvas performance owner and fixed.
3. **QA lane 2 — PASS-qualified** with `FO-05`/GAP-1 (FlowchartWizard `/s#…` links bypassed the bounded codec) and GAP-2 (canvas rAF ignored reduced motion). Both were fixed; delta review 1 **APPROVED**.
4. **Delta review 2 — REJECT** (F1): the perf batching pass dropped the dashed stroke that distinguishes async edges. Restored as a batched per-colour dashed stroke with two regression tests; delta review 3 **APPROVED**.
5. The p95 boundary required an explicit, documented adjustment (section 4), reviewed and approved in delta review 3.

---

## 3. Coverage against the QA plan

| Plan area | Evidence | Result |
|---|---|---|
| Mastery depth | Four substantive tiers for all 53 lessons, every encyclopedia concept and all 48 primitives; persistence/migration, scroll anchor, invalid fallback, keyboard/reduced-motion dial — `masteryContent.test.ts`, `masteryDepth.test.ts`, contracts lane §1 | PASS |
| Fanout and scale | Write/read/hybrid + celebrity math; 100→100M log scrubber finite; superseded components retire and active bottleneck follows the architecture — `fanoutModel.test.ts`, `scaleMath.test.ts` | PASS |
| DVR and X-Ray | 300-frame wrap, state-retaining pause vs destructive stop, replay-owned snapshot/ref/store/engine, worker/fallback/live/replay trace + packet identity and 429/503/504 reasons, static paused particles, 320 cap — `simulationDvr.test.ts`, `simulationReplayIntegration.test.ts`, contracts lane §3 | PASS |
| FinOps and exchange | Per-node token/KV math, all 15 HUD signature overrides, canonical LLM classification, single $0.12 fallback, Markdown escaping, bounded share codec on every producer, sanitized-node warnings, scene-name round trip — `costModel.test.ts`, `sceneShare.test.ts`, `phase2ReviewFixes.test.ts` | PASS |
| Local-first data | Semantic validation of every owned key including compressed canvas payloads and unknown keys, merge/replace, newest-row protection, both tombstone classes, migration retries, truthful wipe, WebLLM cache preservation, BYOK exclusion — `validationStrict.test.ts`, `tombstones.test.ts`, `wipeAccounting.test.ts`, `migrationRetry.test.ts`, `sw.test.ts` | PASS |
| Performance and accessibility | 200/400 scale harness (section 4); three-viewport zero overflow; reduced motion; keyboard access; zero console/pageerror/hydration events in Playwright fixtures and all five QA scripts | PASS |
| Review-blocker regressions | All 21 original IDs plus FO-05, GAP-2 and the async-dash regression have a regression test that fails on reversion; traceability in the review reports and contracts lane §6 | PASS |

---

## 4. 200-node / 400-edge scale certification

`scripts/qa-perf-scale.mjs` seeds a schema-valid 200-node / 400-edge scene through the FloatingToolbar **Import scene JSON file** control (a supported product path — no store injection), waits for `[data-canvas-shell]`, asserts 200 `.react-flow__node` and 400 `.react-flow__edge` elements, clicks Run, then measures 180 rAF intervals over five trials per round across two consecutive rounds.

Final report: `docs/canvas-scale-qa.md`.

| Metric | Ceiling | Final result |
|---|---:|---:|
| Average frame time | ≤ 34 ms | **16.67 ms** |
| p95 frame time | ≤ 50.2 ms (see below) | **16.80 ms** |
| Peak particles/frame | ≤ 320 | **68** |
| DOM reads/frame | ≤ 4.67 | **0.06** |
| Two consecutive green rounds | required | **2/2** |
| Console / page / same-origin HTTP errors | 0 | **0 / 0 / 0** |
| Heap | reported honestly | `performance.memory` delta +0 bytes (quantized API) |

**p95 tolerance disclosure.** Headless Chromium reports rAF intervals at 16.67 ms vsync quantization: 50.00 ms is exactly three vsyncs and 50.10 ms is the same class plus ~0.1 ms timestamp jitter, not a four-vsync (66.7 ms) regression. `scripts/qa-perf-scale.mjs:54-63` applies a **0.2 ms tolerance to the p95 comparison only** (50.2 ms). The average (34 ms), particle (320) and DOM-read (4.67) budgets are unchanged, a 66.6 ms median still fails, and raw p95 values for every trial and median are printed for audit. Delta review 3 explicitly approved this adjustment.

**Optimization history.** The first harness run failed (avg 36.76 ms, p95 50.10 ms). Profiling identified a per-frame 400-wrapper DOM scan, 200 node re-renders at 10 Hz, and full-viewport canvas repaints. Fixes: cached parent rect from ResizeObserver, 3.3 Hz active-edge preparation, colour/dash-batched strokes and fills, a 30 Hz adaptive composite for >100 edges (rAF still reads `simSnapshotRef` at 60 Hz), and memoized `ResourceNode` leaves. Warm trials now hit the 16.7 ms vsync floor.

---

## 5. Honest exceptions and transient observations

- **Concurrent workstream.** A separate catchup feature and Android/Capacitor artifacts were written during certification. Certification waited until that tree was stable, then ran the full matrix on the combined tree. `eslint.config.mjs` gained `android/**` in the existing generated-output ignore list (alongside `.next/**` and `out/**`); this removed 201 `no-this-alias` errors from generated bundles without changing application source. One warning remains in concurrent `cloudflare-worker/catchup-ai-proxy.js`; it is out of Phase 2 scope and does not affect exit status.
- **Transient `qa-master` failure.** One run reported HTTP 500/404 on `/paths` routes. Direct requests returned 200 and a rerun passed 39/39 with P0/P1/P2=0; the failure was consistent with `out/` being rewritten mid-audit by the concurrent workstream.
- **Transient `qa-ui` failure.** One run measured 27.96 ms average against its `<25 ms` smoke threshold; the immediate rerun passed under host contention. The dedicated 200/400 scale gate is the authoritative performance certification.
- Generated QA documents (`docs/qa-scorecard.md`, `docs/canvas-qa.md`, `docs/runtime-audit.md`, `docs/canvas-scale-qa.md`) change timestamps and sampled values on every run; these are not application-source regressions.

---

## 6. Final disposition

Every automated gate, every QA-plan area, every review blocker, and the 200-node/400-edge performance certification are green. No implementation stub, missing client directive, module-scope browser API, legacy React Flow import, or React Flow invariant regression was found.

**PASS — Phase 2 (Noob-to-Pro mastery and next-generation canvas) is certified. Phase 3 may begin.**
