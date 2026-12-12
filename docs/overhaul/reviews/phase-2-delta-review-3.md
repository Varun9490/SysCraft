# Phase 2 Final Scale-Performance Delta Review 3 (SysCraft)

**Decision: APPROVE**

**Review date:** 2026-11-28
**Reviewer:** independent Phase 2 DELTA reviewer #3 (source-only).
**Scope:** only the last fixes — (1) restored batched dashed async-edge stroke in `src/components/canvas/TrafficParticleLayer.tsx` plus the two new tests in `src/components/canvas/TrafficParticleLayer.reducedMotion.test.ts`; (2) p95-only vsync tolerance and 5-trial median in `scripts/qa-perf-scale.mjs`; (3) regenerated `docs/canvas-scale-qa.md`; plus the F2/F3 comment cleanups. This document is the **only** file written by this review; no source, test, script, config, or report was edited. Per instruction, `npm run build`, Playwright, Vitest, and the perf harness were **not** run (the orchestrator is running the harness; host contention would corrupt measurements). Every verdict below comes from reading source and the checked-in report, with exact `file:line` evidence.

**Disposition in one line:** the single blocker of review #2 (F1, dead `dashed` data / no `setLineDash`) is genuinely fixed and regression-tested; the p95 tolerance is a 0.2 ms quantization-only adjustment that cannot admit a 4-vsync regression and leaves the other three budgets untouched; the 3→5 trial change is variance reduction on the same ceilings; all invariants and all 21 original blockers plus FO-05 and GAP-2 remain resolved. No blocker remains.

---

## 1. Mandated verification items

| # | Item | Verdict | Exact evidence |
|---|------|---------|----------------|
| V1 | **F1 genuinely fixed**: async edges get a batched dashed stroke from cached polyline points, scoped `setLineDash` + reset, solid groups skipped, refresh forces full clear | **PASS** | `TrafficParticleLayer.tsx:363` sets `dashed = true` only for `condition === "async"`; `:392` separates dashed/solid into distinct groups (`${rgb}\|${dashed?1:0}`); `:487-508` is the new batched stroke loop — `:492` `if (!group.dashed) continue;` skips solid groups, `:493-502` walks `cache.xs/ys` (the `slicePath` polyline cached at `:285-309`) with the viewport transform from `:497-498`, `:503-507` sets `strokeStyle`/`lineWidth`, `setLineDash(dashPattern)` (`:483` = `[6·zoom, 7·zoom]`), strokes once, then `setLineDash([])` resets; `:411-414` sets `hasPainted = false` on every `prepareDraws()` refresh and `:459` performs a full `clearRect(0,0,size.width,size.height)` when `!hasPainted`, so stale dashes cannot survive a moved/removed async edge. `dashPattern` scales with zoom (`:483`), `lineWidth` at `:482`. |
| V2 | **New tests fail on pre-fix source and assert no dash for solid edges** | **PASS** | `TrafficParticleLayer.reducedMotion.test.ts:259-278` ("strokes async … leaves non-async edges solid"): `:262-264` supplies one `async` and one `none` edge; `:271` asserts a 2-element `setLineDash` call, `:272` asserts the `[]` reset, `:275` asserts exactly **one** `ctx.stroke()` (only the dashed group), `:277` asserts the last dash state is `[]`. Pre-fix source (review #2 finding F1: `dashed`/`strokeStyle` dead fields, **no `setLineDash` anywhere in the file**) would fail `:271` and `:275`. `:280-290` ("does not set a dash pattern when no edge is async") asserts `setLineDash` **not** called and `stroke` **not** called with a solid-only scene while `arc` still fires — the explicit "solid edges stay solid" guard. Together the pair covers both the regression and its over-application; the test harness (`:134-144` `ContextMock` includes `setLineDash`/`stroke`, `:145-164` wrapper/path stubs, `:174-183` effect/mount) drives the real `paint()` path under reduced motion (`:260`, `mount()` → `renderStatic()` at component `:603`). |
| V3 | **p95 tolerance is p95-only, justified by vsync quantization, other budgets unchanged** | **PASS** | `qa-perf-scale.mjs:53` `MAX_P95_FRAME_MS = 50` unchanged; `:54-62` documents that 16.67 ms quantization makes `50.00 ms` exactly 3 vsyncs and `50.10 ms` the same 3-frame class (~0.1 ms jitter), **not** a 4-vsync (66.7 ms) regression; `:62` `P95_VSYNC_TOLERANCE_MS = 0.2`; `:63` `P95_CEILING_MS = 50.2`. Applied **only** to p95 at `:756` (`result.medianP95 <= P95_CEILING_MS`) and `:781-783`. `MAX_AVERAGE_FRAME_MS = 34` (`:52`), `MAX_PARTICLES_PER_FRAME = 320` (`:64`), `DOM_READ_CEILING_PER_FRAME = (1 + 1/6)×4 = 4.6667` (`:66-78`) are unchanged; assertions at `:754-758` and `:776-791` use those original values. Report mirrors this at `docs/canvas-scale-qa.md:66-71` and `:73-76`. |
| V4 | **Raw p95 for all trials/medians printed and auditable** | **PASS** | Per-trial p95 column `qa-perf-scale.mjs:522-526`, median p95 row `:527`, p95 spread `:529`, per-trial console log `:717-721`, check-log `observed.medianP95`/`observed.spread.p95` (`:792-798` → `:589-591`). Report: `docs/canvas-scale-qa.md:38-45` (R1 five p95s 33.30/33.40/50.00/50.00/49.90, median 49.90), `:51-58` (R2 100.10/50.00/50.00/50.00/33.40, median 50.00), `:60` spread, `:102-103` check log. `:76` explicitly states the raw values are printed. |
| V5 | **Tolerance cannot hide a 4-vsync (66.7 ms) regression — a 66.6 ms median still fails** | **PASS** | Ceiling is `50.2` (`qa-perf-scale.mjs:63`); assertion is `medianP95 <= 50.2` (`:756`, `:781`). `66.6 > 50.2` ⇒ fail. The 0.2 ms tolerance is ~1.2% of one vsync and far below the 50.0→66.7 (3→4 vsync) gap of 16.7 ms, so no 4-vsync class can pass. Verified against the report too: R2 trial 1 has p95 `100.10 ms` (`docs/canvas-scale-qa.md:53`) yet the round still passes only because the **median** p95 is 50.00 — a 66.6 ms *median* would have failed exactly as required. |
| V6 | **5-trial median + 2-round gating is variance reduction, not a weakening** | **PASS** | `qa-perf-scale.mjs:46-51` (`TRIALS_PER_ROUND = 5`, `CERTIFICATION_ROUNDS = 2`) with the explicit rationale at `:46-49`: five trials keep one host hiccup from becoming the median; medians remove noise "without relaxing any of the review-approved thresholds below." `median()` (`:621`) is a true median (`sorted[floor(n/2)]` → index 2 of 5). `certifyRound()` (`:728-760`) computes medians of avg/p95/max/DOM and `Math.max` of particle peaks, and passes only against the unchanged ceilings (`:754-758`). Both rounds must be green (`:802-809`) and each round gets its own `check()` (`:775-799`). Control mode remains opt-in and non-certifying (`:36-38`, `:569`, report `:86`). |
| V7 | **Every trial measures a RUNNING 200-node/400-edge sim with real particles — ~16.7 ms trials are legitimate fast frames** | **PASS** (with one non-blocking audit note, N1) | `runTrial()` runs for **every** trial (`:730-733`) and independently: waits for exactly 200 `.react-flow__node` **and** 400 `.react-flow__edge` (`:666-672`), asserts mounted counts and unique ids (`:680-683`), clicks Run and asserts the control reads `Pause` (`:685-690`), settles 2500 ms (`:714`), and `summarize()` asserts **180** rAF intervals (`:419`). The ~16.7 ms baseline is legitimate: for >100 edges the rAF loop still ticks at 60 Hz and reads `simSnapshotRef` every frame (`TrafficParticleLayer.tsx:569-570`) but paints only on even frames (`:573-578`), so skipped paints yield one-vsync (16.7 ms) intervals while dots persist; report R1 trial 1 (`docs/canvas-scale-qa.md:25-27,40`) shows avg 18.98 ms, histogram `16.7 ms × 155` and **peak 68 particles** with 90 zero-particle frames (= the 30 Hz skip), and every certified trial's table row shows peak 68 (`:40-44,53-57`). These are real running/simulating trials, not blank measurements. |
| V8 | **All invariants intact** (60 Hz rAF reading `simSnapshotRef`; 30 Hz adaptive paint; 320 cap; paused/replay/reduced-motion/static; X-Ray identity; edge conditions; viewport transforms; per-node selective subscription; geometry-only Rough memo; 187/187 `'use client'`; no module-scope browser API; no legacy reactflow; no stubs) | **PASS** | See §3 for the full anchor table. Highlights: `TrafficParticleLayer.tsx:558-581` rAF loop reads snapshot at `:570` each frame, paints at `:573-578`; `:191-195,213` `denseSceneRef = edges.length > 100`; `:131-151,387` `allocateParticles` with default `MAX_TOTAL_PARTICLES = 320` (`src/types/simulation.ts:33`); `:106-119` paused/replay phase; `:583-619` reduced-motion static branch; `:480,484` per-painted-frame X-Ray identity; `:69-93` conditions; `:452-453,497-498,525-526` viewport; `ResourceNode.tsx:305` selective subscription, `:325-341` Rough memo keyed only `[width, height, accent, fillStyle, sketchy]`. Directives: 196/196 component `.tsx` files carry `'use client';` on line 1 (0 missing; the 8 `catchup/**` files use the double-quote form). Column-0 browser API scan in `src/**/*.{ts,tsx}`: 0 matches; legacy `from "reactflow"`: 0 matches; stub markers in touched files: 0. |
| V9 | **All 21 original blockers + FO-05 + GAP-2 remain resolved** | **PASS** | See §2. No anchor from the 21, FO-05, or GAP-2 was edited by this delta; the touched files only add the dashed stroke, tests, tolerance, and comment fixes. |
| V10 | **Regenerated report internally consistent with harness** | **PASS** | Recomputed medians: R1 avg sorted 18.98/25.18/**25.74**/27.78/29.72 → 25.74 ✓ (`:45`); R1 p95 sorted 33.30/33.40/**49.90**/50.00/50.00 → 49.90 ✓; R2 avg 25.18/26.20/**26.85**/27.50/46.02 → 26.85 ✓ (`:58`); R2 p95 33.40/50.00/**50.00**/50.00/100.10 → 50.00 ✓. Worst-median table (`:66-69`) uses max(25.74,26.85)=26.85 ≤ 34, max(49.90,50.00)=50.00 ≤ 50.2, 68 ≤ 320, 0.06 ≤ 4.67 ✓. Steady-state (`:25-28`) equals R1 trial 1 via `measurement = result.trials[0]` (`qa-perf-scale.mjs:774`); arc calls 6188 = 68×91 and fills 91 = 90 painted sampled frames + 1 pre-window paint ✓ (`:27`); DOM 10 = 180/18 → 0.06/frame ✓ (`:28`, `:81-82`); histogram 155+25=180 ✓ (`:26`); check log `:102-106` spreads match trial values; 5/5 PASS (`:9`). |

---

## 2. F1 deep dive — the review #2 blocker is closed

Review #2 rejected the pass because `dashed`/`strokeStyle` were computed but dead and `paint()` contained no `setLineDash` at all (`phase-2-delta-review-2.md:9,23,45`). The product promise is still live at `src/components/canvas/ConnectionInspector.tsx:34` ("Queued hop — rendered dashed, outside the critical path"), so the fix had to be visual, not a contract change.

Current chain, end to end:

1. **Resolve:** `TrafficParticleLayer.tsx:353-364` reads the structural edge decoration and, for `condition === "async"`, sets `dashed = true` (`:363`). RPS is still resolved through `applyEdgeCondition` (`:362`, pure math at `:69-93`).
2. **Group without contamination:** `:392` keys groups by `${rgb}|${dashed?1:0}` so async and solid edges never share a stroke group; `:398` carries the flag into `DrawGroup` (`:238-243`).
3. **Stroke cheaply:** `:487-508` issues **one** `beginPath` + **one** stroke per dashed colour group, reusing the polyline cached by `slicePath()` (`:285-309`, `d`-keyed) and applying the live viewport transform (`:497-498`). Solid groups `continue` at `:492` and never call `setLineDash`. Dash is scoped: `setLineDash(dashPattern)` at `:505`, `stroke()` at `:506`, `setLineDash([])` at `:507`; the last context dash state is always reset.
4. **No stale dashes:** `prepareDraws()` sets `hasPainted = false` (`:414`) on every ~3.3 Hz refresh; `paint()` then takes the full-clear branch (`:459-460`) so a polyline that moved or disappeared cannot leave an old dashed guide in the dirty-dot rectangle (`:461-477` is the optimized partial clear used only for unchanged topology).
5. **Cost:** one stroke per dashed group (not per edge) inside the existing 30 Hz composite; no new DOM reads (the stroke loop reads only cached arrays and the viewport ref).

**Regression coverage:** `TrafficParticleLayer.reducedMotion.test.ts:259-290` (analysed in V2) asserts the 2-element dash call, the `[]` reset, exactly one stroke for a mixed async/solid scene, and zero dash/stroke for a solid-only scene. This is exactly the assertion review #2 asked for (`phase-2-delta-review-2.md:45`, "Add a regression assertion that a dashed group issues `setLineDash`/`stroke`").

**Comment cleanups from review #2:** F2 (`~7.5 Hz`) is corrected to `~3.3 Hz at 60 fps` at `TrafficParticleLayer.tsx:34-37`; F3 (`>=100` vs `>100`) is aligned at `:191` ("At >100 edges") with the predicates at `:195,213`. Both were Low findings and are now resolved.

---

## 3. Invariant anchors (unchanged)

| Invariant | Anchor | Status |
|---|---|---|
| Static export / unoptimized images | `next.config.ts:4,6` | OK |
| React Flow CSS imported | `src/app/layout.tsx:3` | OK |
| Client workspace boundary, no SSR of canvas libs | `src/components/workspace/CleanWorkspaceLoader.tsx:1,6-9` (`dynamic(..., { ssr: false })`) | OK |
| `nodeTypes` at module scope | `src/components/canvas/SysCraftCanvas.tsx:30,35,229` | OK |
| Typed custom node props | `ResourceNode.tsx:4,304` `NodeProps<Node<ResourceNodeData>>` | OK |
| Every component has directive | 196/196 `src/components/**/*.tsx` line 1 (0 missing) | OK |
| No module-scope `window`/`document`/`localStorage`/`navigator`/`AudioContext` | column-0 scan over `src/**/*.{ts,tsx}`: 0 matches; guarded uses e.g. `TrafficParticleLayer.tsx:254,265,276,278,563` | OK |
| No legacy `reactflow` import | 0 matches; imports from `@xyflow/react` (`TrafficParticleLayer.tsx:5`, `ResourceNode.tsx:4`) | OK |
| 60 Hz rAF + `simSnapshotRef` | `TrafficParticleLayer.tsx:558-581`, read at `:570` | OK |
| 30 Hz adaptive paint for >100 edges, dots persist | `:191-195,213` + `:573-578`; partial clear only inside `paint()` (`:459-478`) | OK |
| 320 cap / deterministic hot-first allocation | `:131-151,387`; `src/types/simulation.ts:33` | OK |
| Paused / replay / speed | `:106-119`, retained `elapsed` at `:572` | OK |
| Reduced motion / static manual repaint | `:174,583-619`; tests `reducedMotion.test.ts:197-257` | OK |
| X-Ray identity per painted frame, capped picks | `TrafficParticleLayer.tsx:38,480,484,531-533,630-647` | OK |
| Edge conditions + viewport + cached path sampling | `:69-93,353-364,452-453,497-498,525-526,285-309,419-428` | OK |
| ResourceNode selective subscription + geometry-only Rough memo | `ResourceNode.tsx:305`, `:321-341` (deps `[width, height, accent, fillStyle, sketchy]`) | OK |
| No stubs in touched files | grep `TODO/FIXME/not implemented/Add remaining items here`: 0 in `TrafficParticleLayer.tsx`, `qa-perf-scale.mjs`, report | OK |

**All 21 original blockers** (FS-01; SIM-01…08; FO-01…06; LF-01…05; QA-01/02) remain at the anchors recorded in `phase-2-delta-review.md:83-108`, none of which this delta touched. **FO-05** remains at `FlowchartWizard.tsx:138-170` with its codec guard (`phase-2-delta-review.md:43-45`). **GAP-2** remains at `TrafficParticleLayer.tsx:174,583-619` with `reducedMotion.test.ts:197-257` (now extended by the two dash tests). **200/400 perf** remains certified green in `docs/canvas-scale-qa.md:9,17-19,62-71` with unchanged budgets.

---

## 4. Finding table

| ID | Severity | File:line | Finding | Owner / required action |
|----|----------|-----------|---------|--------------------------|
| — | **Blocking** | — | **None.** The review #2 blocker F1 is closed with source + regression coverage (§2); no new blocker was introduced by this delta. | No blocking owner routing. |
| N1 | Low (informational, auditability) | `qa-perf-scale.mjs:738,746,757,785` | The harness enforces only an **upper** particle bound (`peakParticles <= 320`); there is no explicit `assert(summary.particles.peak > 0)` in `runTrial()`. Trial legitimacy is nevertheless established by the running/topology/180-frame assertions (`:666-690,419`) and the auditable per-trial peak of 68 in `docs/canvas-scale-qa.md:40-44,53-57`, and the ~16.7 ms trials are explained by the 30 Hz paint skip (`TrafficParticleLayer.tsx:573-578`). This is a pre-existing observation, not a delta regression, and does **not** affect the certification. | QA scripting owner (non-blocking): add `assert.ok(summary.particles.peak > 0, "simulation produced no particles")` in `runTrial()` so a blank measurement fails in-harness rather than only being visible in the report. |
| N2 | Informational (carried forward from review #2 F4) | `ResourceNode.tsx:321-341`; `eslint.config.mjs` rule still configured as `"warn"` per `phase-2-delta-review-2.md:48` | No `eslint-disable react-hooks/preserve-manual-memoization` suppression is present around the geometry-only Rough `useMemo`. Runtime correctness is unaffected and the memo deps were verified at `:341`. Lint was intentionally not run here. | Canvas rendering / perf owner (non-blocking): let the orchestrator's `npm run lint` gate confirm zero new warnings; restore a narrowly scoped suppression only if the rule fires. |

---

## 5. Owner routing

- **Blocking owners:** none. No action required from the canvas rendering/perf owner, QA scripting owner, owner D (FinOps/exchange), or the learning/storage owners to clear this review.
- **Non-blocking:** N1 → QA scripting owner (particle-floor assertion); N2 → canvas rendering/perf owner (lint confirmation via the orchestrator gate).
- No FO-05 / 21-blocker / GAP-2 owner action: all remain resolved and untouched.

---

## 6. Final disposition

**APPROVE the final Phase 2 delta.** The async dashed stroke is genuinely restored as a single batched, polyline-cached, `setLineDash`-scoped pass with solid groups skipped and a refresh-forced full clear (`TrafficParticleLayer.tsx:411-414,459,487-508`), and the two new tests (`TrafficParticleLayer.reducedMotion.test.ts:259-290`) encode both the regression and the "solid edges stay solid" contract. The p95 tolerance is a documented 0.2 ms vsync-quantization allowance applied **only** to p95 (`qa-perf-scale.mjs:54-63,756,781`), leaving 34 ms / 320 particles / 4.67 DOM reads unchanged; a 66.6 ms median still fails because 66.6 > 50.2. The 5-trial median plus two-round gate (`:46-51,621,728-760,802-809`) is variance reduction on those same ceilings, with all 10 certified trials measured against a running 200/400 topology. The regenerated report is internally consistent and fully auditable (`docs/canvas-scale-qa.md:9,25-28,38-45,51-58,66-76,102-106`). All invariants hold and all 21 original blockers plus FO-05 and GAP-2 remain resolved. Build, Vitest, Playwright, and the perf harness were deliberately not executed in this review and remain the orchestrator's gates.
