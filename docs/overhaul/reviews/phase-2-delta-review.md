# Phase 2 DELTA Perfection Re-review — SysCraft

**Decision: APPROVE**

**Review date:** 2026-11-28
**Baseline:** `docs/overhaul/reviews/phase-2-review.md` (Decision: APPROVE).
**Scope:** Only source changes made after that verdict: (1) FO-05 `/s#` producer fix in `src/components/flowchart/FlowchartWizard.tsx` + `src/engine/__tests__/phase2ReviewFixes.test.ts`; (2) GAP-2 reduced-motion gate in `src/components/canvas/TrafficParticleLayer.tsx` + `src/components/canvas/TrafficParticleLayer.reducedMotion.test.ts`; (3) scale-performance optimization in `TrafficParticleLayer.tsx` / `src/components/canvas/ResourceNode.tsx` + `src/components/canvas/TrafficParticleLayer.test.ts`; (4) `scripts/qa-perf-scale.mjs` + `docs/canvas-scale-qa.md`. This document is the only file written by this review; no app source, test, script, or config was edited. Per instruction, `npm run build`, Playwright, and the perf harness were **not** run.

All four delta items are source-correct with encoded regression coverage. All 21 original blockers remain RESOLVED with no reverted or weakened fix. All permitted gates pass. `npm run build` and browser/perf execution remain the orchestrator's responsibility.

---

## Gate table

| Gate | Command / method | Result | Evidence |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** | `tsc exit=0`, zero diagnostics |
| Lint | `npm run lint` | **PASS** | `eslint .`, exit 0, zero errors/warnings |
| Unit/integration | `npx vitest run --reporter=dot` | **PASS** | exit 0 — **66 files / 683 tests** (baseline 65/677; +1 file / +6 tests) |
| Whitespace | `git diff --check` | **PASS** | exit 0, 0 whitespace errors; only benign LF→CRLF warnings |
| Component directive | text scan `src/components/**/*.tsx` | **PASS** | **187/187** files have `'use client';` on line 1, e.g. `FlowchartWizard.tsx:1`, `TrafficParticleLayer.tsx:1`, `ResourceNode.tsx:1`. `src/app/**` route pages and `src/lib/og.tsx` are server components and are not part of this invariant. |
| No new `.tsx` in delta | `git status --short` | **PASS** | Delta untracked tests are `.ts`; the three touched `.tsx` files already carry the directive |
| Module-scope browser API | grep + full read of delta files | **PASS** | 0 matches for `^(window\|document\|localStorage\|navigator\|AudioContext)` at column 0 in `src/**/*.{ts,tsx}`. All delta browser access is inside handlers/effects: `TrafficParticleLayer.tsx:248,255,264-271,507,574`; `FlowchartWizard.tsx:145-169`. Only the baseline's two benign interface declarations remain (`registry.ts:619`, `schema.ts:61`). |
| Legacy React Flow | grep `from 'reactflow'` / `require('reactflow')` | **PASS** | 0 matches; imports are from `@xyflow/react` (`ResourceNode.tsx:4`, `TrafficParticleLayer.tsx:5`) |
| `nodeTypes` placement | `SysCraftCanvas.tsx:35` | **PASS** | `const nodeTypes = { resource: ResourceNode, region: RegionGroupNode };` at module scope; used in render |
| Typed custom nodes | `ResourceNode.tsx:304`, `RegionGroupNode.tsx:22` | **PASS** | `NodeProps<Node<ResourceNodeData>>` / `NodeProps<Node<RegionGroupNodeData>>` |
| React Flow CSS | `src/app/layout.tsx:3` | **PASS** | `import "@xyflow/react/dist/style.css";` |
| Static export / images | `next.config.ts:4,6` | **PASS** | `output: "export"`, `images: { unoptimized: true }` |
| Client workspace boundary | `CleanWorkspaceLoader.tsx:1,6-9`; `src/app/canvas/page.tsx:32` | **PASS** | `'use client';`, `dynamic(..., { ssr: false })`, mounted by the `/canvas` route |
| Stub scan | grep TODO/FIXME/not-implemented | **PASS** | No implementation stubs; matches are UI `placeholder` props, prose, and test fixtures only |
| Particle ceiling constant | `src/types/simulation.ts:33-34` | **PASS** | `MAX_TOTAL_PARTICLES = 320`, `MAX_PARTICLES_PER_EDGE = 40` |

Vitest emitted only the pre-existing non-fatal Vite CJS API deprecation notice. No build, browser, or perf-harness command was executed in this review.

---

## Delta traceability

### FO-05 — second unbounded `/s#` share path (owner D)

| Verdict | Source evidence | Encoded check |
|---|---|---|
| **RESOLVED** | `FlowchartWizard.tsx:1` `'use client';`; `:59-84` `presetToSceneState(leaf)` builds a canonical `PersistedCanvasState` (typed nodes/edges, `sceneName`, `edgeStyle`, `semanticZoomLevel`); `:138-170` `copyShareLink()` calls `encodeSceneShare(scene)` at `:140`, gates on `if (!result.ok \|\| !result.encoded)` at `:141`, falls back to `buildSceneFileJson(scene)` + download at `:142-159`, and builds the URL **only** from `result.encoded` at `:162`. Failure sets `shareState='failed'` with a reason (`:154-158`), never a raw fragment. | `phase2ReviewFixes.test.ts:461-510` walks every `.ts/.tsx` under `src`, discovers all `/s#${` producers, and asserts each contains `encodeSceneShare(`, `/s#${result.encoded}`, and the `!result.ok` gate (`:483-499`), plus wizard-specific assertions at `:501-510`; `:512-546` proves a hostile 200-node / 2000-char-comment preset is rejected and cannot reach the clipboard. |

**No raw compressed link path:** the only `compressToEncodedURIComponent` call sites are the canonical codec (`canvasPersistence.ts:571`), the non-link scene serializer (`useCanvasStore.ts:961`, used for scene JSON/room sync), and tests. Producers are exactly `FloatingToolbar.tsx:333-338`, `CleanWorkspaceShell.tsx:132,147`, and `FlowchartWizard.tsx:140,162`. `encodeSceneShare()` itself bounds both decoded and encoded sizes and fails closed (`canvasPersistence.ts:562-579`: sanitize at `:563`, `MAX_SHARE_DECODED_CHARS` at `:568`, `MAX_SHARE_ENCODED_CHARS` at `:572`, `ok:false` reasons at `:564,569,573,577`). Custom-resource claims remain advisory-only (`canvasPersistence.ts:519-541`). No fix was reverted or weakened relative to the baseline entry for FO-05.

### GAP-2 — reduced-motion particle gate (owner: canvas rendering)

| Verdict | Source evidence | Encoded check |
|---|---|---|
| **RESOLVED** | `TrafficParticleLayer.tsx:1` `'use client';`; `:4` `useReducedMotion`; `:174` `const reducedMotion = useReducedMotion() === true`; `:525-561` dedicated branch. It paints exactly one frame via `renderStatic()` (`:541-545`) and never calls `requestAnimationFrame` — the sole `raf = requestAnimationFrame(frame)` is at `:563`, outside the branch. `:546-553` subscribes to `useSimStore` but repaints only when `manualSignature()` (`:529-538`: `selectedFrameIndex`, `replayTick`, `selectedPacketId`, `xRayArmed`, `running`) or snapshot presence changes; live 10 Hz telemetry ticks leave `replayTick` null while live (`useSimStore.ts:316,677,788`), so they do not repaint. Manual DVR/step/scrub/X-Ray/play remain live: `:192-209` effects repaint via `staticRenderRef.current?.()` on viewport/prefs/edge changes; `:572-589` pointer pick is gated by `xRayArmed` and `:596` toggles pointer events. Cleanup at `:555-560` unsubscribes and clears the static renderer; the non-reduced cleanup at `:565-569` cancels rAF. Effect is keyed on `[reducedMotion]` (`:570`), so toggling is clean. | `TrafficParticleLayer.reducedMotion.test.ts:199-209` asserts one `clearRect`, arcs drawn, and **zero** rAF/cancel calls; `:211-233` asserts repaint on DVR/X-Ray changes but not on telemetry ticks and still zero rAF; `:235-246` asserts a first-snapshot repaint; `:248-259` asserts continuous rAF is retained when reduced motion is off. |

No module-scope browser API was introduced; the file's only browser reads are inside the effect/handler bodies cited in the gate table.

### Scale-performance optimization (owner: canvas rendering / perf)

| Verdict | Source evidence | Encoded check |
|---|---|---|
| **RESOLVED** | **Telemetry separation:** `TrafficParticleLayer.tsx:170,177-183,189` subscribes only to viewport, prefs, running/speed/xRayArmed/actions, and structural edges — never `nodeTelemetry`. The rAF loop at `:502-523` reads `simSnapshotRef.current` at `:514` and applies it in `paint()` (`:419-500`, snapshot read at `:424`); React Flow `nodes` state is only read at `:346` to resolve read/write `writeRatio`, and only inside the ~7.5 Hz `prepareDraws()` refresh (`:305-413`), never written per tick. **Cap & determinism:** `:131-151` ranks by RPS with `edgeId` tie-break and enforces `remaining = safeCap`, `count = Math.min(requested, remaining)`; called once per refresh at `:375`; constants at `:31-39` and `types/simulation.ts:33-34`. **Paused/replay:** `:106-112` `particlePhase` uses simulation time when not running; `:115-119` clock delta is zero when paused; `:516-520` paints with no `running` gate. **Edge semantics:** `:69-93` `applyEdgeCondition` handles cache_hit/miss/read/write/rate_limited/error; `:341-352` resolves condition + source telemetry + write ratio and marks `async` dashed; `:432-436` viewport transform; `:437,463,479-482` per-frame X-Ray packet identity/pick targets; `:273-297` path caching by `d` with `:402-412` bounded 240-entry pruning; `:219-222` WeakMap wrapper metadata. **ResourceNode:** `:145-180` bounded display-precision selector, `:305` the mandated per-node selective subscription `useSimStore((s) => selectDisplayTelemetry(id, s.nodeTelemetry?.[id]))`, `:156-171` signature covers every rendered value plus cpu/error tone thresholds and the saturation flag, `:177` bounded 512-entry cache; `:321-341` Rough.js memo keyed only on `[width, height, accent, fillStyle, sketchy]`; `:228-302,352-375` memoized identity/handles/frame and structural sizing keep telemetry out of geometry. | `TrafficParticleLayer.test.ts:36-119` (8 tests) covers condition math, error-rate fraction, replay phase/clock, all-status pick IDs, 400-edge→320 deterministic cap, hot-first allocation, and hostile/fractional caps/requests. `phase2ReviewFixes.test.ts:305-337` retains the SIM-04/SIM-05 assertions. The perf harness report supplies end-to-end evidence below. |

Telemetry is not dropped or corrupted: the selector returns a cached *row reference* only when every rendered value (including tone/saturation transitions) is byte-identical; a real badge change returns the new row immediately (`:174-179`). The in-flight colour threshold's saturation companion is included via `utilization >= 1` (`:167`) and co-varies with the Little's-Law concurrency cap in `simulationCore.ts:718-729`, so the narrowed dependency set still preserves tone transitions.

### Perf harness and report (owner: QA scripting)

| Verdict | Source evidence | Consistency check |
|---|---|---|
| **RESOLVED** | Thresholds unchanged in `scripts/qa-perf-scale.mjs:44-47` (`FRAME_SAMPLES=180`, `MAX_AVERAGE_FRAME_MS=34`, `MAX_P95_FRAME_MS=50`, `MAX_PARTICLES_PER_FRAME=320`); DOM ceiling unchanged at `:48-60` (`(1 + 1/6) × 4 = 4.67` reads/frame); assertions unchanged at `:650-678`. Instrumentation lightening is confined to `:365-383`: `particlesThisFrame` is still sampled/reset per frame, while cumulative DOM counters are read once after the window (`:383`) — no assertion was removed or relaxed. Control mode remains opt-in and explicitly non-certifying (`:34-36`, `:655-660`, `:517-518`). | `docs/canvas-scale-qa.md:24-27,31-39,59` reports avg 33.24 ms ≤ 34, p95 50.00 ms ≤ 50, peak 68 particles ≤ 320, 23 DOM reads/180 frames = 0.13 ≤ 4.67 — internally consistent with the check log at `:59` (33.2394 ms, p95 50, max 66.7). Histogram buckets at `:25` sum to 180. `totalArcs=12308` and `overlayFills=181` are exactly one 68-particle frame above the 180 sampled frames (68×180=12240; +68=12308, 180+1=181), consistent with the pre-window paint. Ceiling derivation at `:45` (840 reads over 180 frames) matches 4.6667×180. The control-mode numbers at `:74` (34.44/50.10) are disclosed as a failed A/B probe, not the certifying run (`:8`, `:76`). |

---

## Regression-test integrity

As in the baseline, verdicts rest on **current source**, not test edits. Several checks are source-text assertions (e.g. `phase2ReviewFixes.test.ts:483-499,503-509,540-545`); the referenced sources were read in full and quoted above. The reduced-motion test drives the effect through mocked hooks (`TrafficParticleLayer.reducedMotion.test.ts:32-93,118-188`) but asserts the real branch behaviour (rAF queue, `clearRect`/`arc` counts, store subscription). The full 66-file / 683-test suite passes.

## Regressions and owners

**None.** No owner routing (D FinOps/exchange, canvas rendering/perf, QA scripting, or the baseline owners B/C/E) is required.

**Non-blocking observation (informational, canvas-rendering/perf owner):** there is no dedicated unit test exporting/exercising `selectDisplayTelemetry`; its correctness is covered indirectly by the 683-test suite and the scale harness. If a future change widens the rendered badge set (e.g. adds a new telemetry-derived colour), the signature at `ResourceNode.tsx:156-171` must be extended in the same commit. This does not affect the current verdict.

---

## Original 21 blockers — still resolved (no revert / weakening)

| ID | Verdict | Current source anchor (file:line) | Regression coverage |
|---|---|---|---|
| FS-01 | RESOLVED | `scaleMath.ts:300-302` `isComponentActive`, `:313` guard in `firstSaturatedAt`, `:341-344` `retiredComponents`; `ScaleScrubber.tsx:115,234,253-256` | `scaleMath.test.ts:100-197` |
| SIM-01 | RESOLVED | `useSimStore.ts:80-100` `emptyMetrics`, `:812-865` destructive `stopSimulation`; `CleanWorkspaceShell.tsx:175` label, `:998` separate Reset | `phase2ReviewFixes.test.ts:119-181` |
| SIM-02 | RESOLVED | `useSimStore.ts:311-332` `publishFrameState` + replay guard, `:697-698` step, `:770-791` `returnToLive` | `phase2ReviewFixes.test.ts:183-249`; `simulationReplayIntegration.test.ts:142-298` |
| SIM-03 | RESOLVED | `traceGenerator.ts:70-81,271-409`; `simulationHistory.ts:30-41,300-310`; `simulation.worker.ts:166`; `useSimStore.ts:371,925` | `phase2ReviewFixes.test.ts:251-303`; `packetTrace.test.ts:96,216`; `simulationReplayIntegration.test.ts:467` |
| SIM-04 | RESOLVED | `TrafficParticleLayer.tsx:106-119,516-520` and un-gated `paint()` at `:419-500` | `TrafficParticleLayer.test.ts:51-62`; `phase2ReviewFixes.test.ts:305-310`; `reducedMotion.test.ts:199-259` |
| SIM-05 | RESOLVED | `TrafficParticleLayer.tsx:131-151,375`; `types/simulation.ts:33` | `TrafficParticleLayer.test.ts:78-119`; `phase2ReviewFixes.test.ts:312-337` |
| SIM-06 | RESOLVED | `FloatingToolbar.tsx:472-482,574,608`; `CleanWorkspaceShell.tsx:998` | `floatingToolbarTransport.test.ts:23-33`; `simulationUiContract.test.ts:10-34` |
| SIM-07 | RESOLVED | `customResourceRegistry.ts:52-65,88,159-162`; `useSimStore.ts:803-810,867-893`; `SysCraftCanvas.tsx:52,87-104` | `phase2ReviewFixes.test.ts:340-393` |
| SIM-08 | RESOLVED | `simulationHistory.ts:68-126`; `useSimStore.ts:601,871` | `phase2ReviewFixes.test.ts:395-428`; `simulationPerfection.test.ts:192-271` |
| FO-01 | RESOLVED | `costModel.ts:375-414,608-661`; `FinOpsHud.tsx:100-101` | `costModel.test.ts:254-335,392-473` |
| FO-02 | RESOLVED | `costModel.ts:310-318,322-373,672-697`; `FinOpsHud.tsx:62-85` | `costModel.test.ts:474-500`; `finOpsDisplay.test.ts` |
| FO-03 | RESOLVED | `resourceDefaults.ts:12-25`; `costModel.ts:80-84`; `simulationCore.ts:124,146,154,161`; `customResourceRegistry.ts:1,122`; `iacCompiler.ts:3` | `phase2ReviewFixes.test.ts:430-439`; `costModel.test.ts:383-388` |
| FO-04 | RESOLVED | `designDoc.ts:85-92,196-197`; `iacCompiler.ts:300-303` | `designDoc.test.ts:195-231` |
| FO-05 | RESOLVED | `FlowchartWizard.tsx:59-84,138-170`; see delta table above | `phase2ReviewFixes.test.ts:430-546`; `sceneShare.test.ts:52-214` |
| FO-06 | RESOLVED | `canvasPersistence.ts:478-486,502-545,616-658` | `sceneShare.test.ts:92-125,304-331` |
| LF-01 | RESOLVED | `db.ts:21,132`; `learning/platform/storage.ts:3,307`; `registry.ts:196` | `tombstones.test.ts:117-146` |
| LF-02 | RESOLVED | `browserDatabase.ts:113-131`; `db.ts:628` | `tombstones.test.ts:140-151`; `restoreModes.test.ts` |
| LF-03 | RESOLVED | `registry.ts:426-458,501-511,559-572,605`; `db.ts:138` | `validationStrict.test.ts:27-97`; `registry.test.ts:78-117` |
| LF-04 | RESOLVED | `browserDatabase.ts:192-193,257-259,274-291`; `db.ts:65,99-104` | `migrationRetry.test.ts:77-109`; `legacyMigration.test.ts` |
| LF-05 | RESOLVED | `db.ts:520-529,561,614,639,657-661`; `browserDatabase.ts:306-328` | `wipeAccounting.test.ts:93-140`; `migrationRetry.test.ts:101-109` |
| QA-01 | RESOLVED | `qa-phase1.mjs:173-196,687-711` (`waitForRouteHydration` before viewport measurement) | Script check itself; no Playwright run in this review |
| QA-02 | RESOLVED | `qa-production.mjs:895-933,959-976` (`waitForTelemetryDelta`/`assertTelemetryDelta`, kill/attack deltas) | Script check itself; no Playwright run in this review |

---

## Final disposition

**APPROVE the Phase 2 delta.** The FO-05 producer, GAP-2 reduced-motion gate, scale-performance optimization, and perf harness/report are all source-correct, internally consistent, and covered by regression tests; all 21 original blockers remain resolved. The certifying instrumented perf run is green with unchanged budgets (avg 33.24 ≤ 34 ms, p95 50.00 ≤ 50 ms, peak 68 ≤ 320 particles, 0.13 ≤ 4.67 DOM reads/frame). `npm run build`, the Phase 1/Phase 2 Playwright suites, and the perf harness were intentionally not executed here and remain the orchestrator's gates.
