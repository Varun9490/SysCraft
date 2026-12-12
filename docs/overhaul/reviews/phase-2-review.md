# Phase 2 Perfection Re-review — SysCraft

**Decision: APPROVE**

**Re-review date:** 2026-11-28
**Scope:** Entire current working tree (tracked + untracked Phase 2 source, tests, QA scripts, worker code and config). This document is the only file written by the reviewer. No source, test, script, config, or documentation file other than this report was edited.

All 21 originally rejected findings (FS-01; SIM-01–SIM-08; FO-01–FO-06; LF-01–LF-05; QA-01, QA-02) are **RESOLVED** with source-level fixes and encoded regression coverage. No finding is PARTIAL or UNRESOLVED. The three required static gates, the full Vitest suite, `git diff --check`, and the Phase 1 invariant scans all pass. **Phase 2 may proceed to exhaustive QA (`npm run build` + Phase 1/Phase 2 Playwright), which was deliberately not run in this review per instruction.**

---

## Gate table

| Gate | Command | Result | Evidence |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** | exit 0, zero diagnostics |
| Lint | `npm run lint` | **PASS** | exit 0, zero errors/warnings |
| Unit/integration tests | `npx vitest run --reporter=dot` | **PASS** | exit 0 — **65 files / 677 tests** (was 53 files / 556 at rejection) |
| Whitespace | `git diff --check` | **PASS** | exit 0, 0 whitespace errors; only benign LF→CRLF replacement warnings |
| Component directive scan | AST/text scan of `src/components/**/*.tsx` | **PASS** | **187/187** files begin with `'use client';` on line 1 (e.g. `src/components/canvas/SysCraftCanvas.tsx:1`, `TrafficParticleLayer.tsx:1`) |
| Module-scope browser API scan | TypeScript AST scan over 428 `.ts/.tsx` files | **PASS** | 2 hits only, both interface property declarations: `src/store/backup/registry.ts:619 localStorage: string[];`, `src/store/backup/schema.ts:61 localStorage: Record<string, string>;`. No runtime top-level `window`/`document`/`localStorage`/`navigator`/`AudioContext` access. |
| Legacy React Flow imports | grep `from 'reactflow'` / `require('reactflow')` | **PASS** | 0 matches; all imports are from `@xyflow/react` |
| `nodeTypes` placement | `src/components/canvas/SysCraftCanvas.tsx:35` | **PASS** | `const nodeTypes = { resource: ResourceNode, region: RegionGroupNode };` at module scope; used at `:229` |
| Typed custom nodes | `ResourceNode.tsx:175`, `RegionGroupNode.tsx:22` | **PASS** | `NodeProps<Node<ResourceNodeData>>` / `NodeProps<Node<RegionGroupNodeData>>` |
| Stub scan | grep TODO/FIXME/not-implemented | **PASS** | No implementation stubs; only prose content, test fixtures, and the intentional legacy redirect note at `src/app/encyclopedia/page.tsx:8` |
| Static export / images | `next.config.ts:4-7` | **PASS** | `output: "export"`, `images: { unoptimized: true }` |
| Client workspace boundary | `src/components/workspace/CleanWorkspaceLoader.tsx:1,6-9` | **PASS** | `'use client';`, `dynamic(() => import("./CleanWorkspaceShell"), { ssr: false, ... })`; mounted by `src/app/canvas/page.tsx:32` |
| Content counts | catalog tests | **PASS** | 53 lessons (`src/data/__tests__/platformCatalog.test.ts:76-92`, `masteryContent.test.ts:37`), 16 labs (`encyclopedia.test.ts:147`, `platformCatalog.test.ts:115-121`), 48 primitives (`encyclopedia.test.ts:107-115`, `platformCatalog.test.ts:123-124`) |

Vitest emitted only the pre-existing non-fatal Vite CJS API deprecation notice. No `npm run build` and no Playwright execution was performed in this review.

---

## Traceability matrix — every rejected finding

All verdicts are based on **current source**, not test edits. A regression test is listed for each finding; source-text assertions are noted where the test environment is Node-without-DOM, but the underlying source was independently inspected and quoted below.

### Fanout / scale (owner B)

| ID | Verdict | Source fix (current file:line + quote) | Regression test |
|---|---|---|---|
| **FS-01** — superseded components active forever | **RESOLVED** | `src/components/learning/scaleMath.ts:32-44` adds `introducedAtDau`, `retiredAtDau`, `supersededBy`; `:299-317`: `isComponentActive(...)` returns `component.introducedAtDau <= v && (component.retiredAtDau === null || v < component.retiredAtDau)` and `firstSaturatedAt` does `if (!isComponentActive(component, dau)) continue;`; `:341-351` publishes `retiredComponents` and derives `nextConstraint` from `firstSaturatedAt(nextPeakRps, nextDau) ?? tightestActiveAt(nextDau)`. `ScaleScrubber.tsx:114-115` computes `activeComponents = model.components.filter((c) => c.active)` and `:234` renders only those; `:253-265` renders the retired list. At 100M DAU active set is `["edge", "cells"]` and first saturated is `edge`, not the retired 200-RPS app server. | `src/components/learning/__tests__/scaleMath.test.ts:100-117` "retires superseded components instead of keeping every historical component active"; `:130-140` "never marks a retired component as saturated" asserts `firstSaturated?.id === "edge"` and `nextBottleneck !== "Single app server"`; `:158-176` sweep changes bottleneck; `:190-197` default-assumption 100M case. |

### Simulation / DVR (owner C, except noted)

| ID | Verdict | Source fix (current file:line + quote) | Regression test |
|---|---|---|---|
| **SIM-01** — destructive stop leaves stale telemetry | **RESOLVED** | `src/store/useSimStore.ts:80-100` `emptyMetrics()` now includes `tick`, `nodeTelemetry`, `edgeFlows`, every aggregate, `latestTrace`, `packetEvents`; `:812-865` `stopSimulation()` calls `set({ ...emptyMetrics(), running:false, started:false, ... history:[], frames:[], selectedFrameIndex:null, selectedPacketId:null, recording:false, recordedCount:0 })`, clears `simSnapshotRef.current = null` (`:827`), engines, `framesBuffer`, `recordedTicks`; `:75-78` `simulationStatusLabel(false, ...)` returns `"stopped"`. HUD at `src/components/workspace/CleanWorkspaceShell.tsx:171-197` renders that label with tooltip "Simulation stopped — no live telemetry" vs "paused with engine state retained"; separate explicit Reset button at `:996-1004`. | `src/engine/__tests__/phase2ReviewFixes.test.ts:119-181` asserts tick/telemetry/metrics/trace/packets/history/frames/ref all zeroed and distinct stopped/paused/live labels; `simulationReplayIntegration.test.ts:279` destructive reset. |
| **SIM-02** — replay/live engine & snapshot coherence | **RESOLVED** | `src/store/useSimStore.ts:310-320` `publishFrameState()` owns `simSnapshotRef.current = frame.snapshot` plus forced `set(...)` with `snapshotMetrics`, `liveTick`/`replayTick`, frame trace/packets; `:331-332` replay guard `if (get().selectedFrameIndex !== null) return;` now precedes every snapshot write (`:357`); `:680-700` step-from-replay sets `selectedFrameIndex: nextIndex` then calls `publishFrameState(next, true)`; `:770-791` `returnToLive()` restores `engineState` from `liveEngineStateRef` **before** `set({ selectedFrameIndex:null, ... })`, posts worker `restore`, publishes the live frame, then resumes. | `phase2ReviewFixes.test.ts:183-249` in-flight snapshot rejected, live-head restore (tick 3 not rewind to 1), coherent step; `simulationReplayIntegration.test.ts:142-298`. |
| **SIM-03** — trace/packet identity across worker/fallback/replay | **RESOLVED** | One pipeline: `src/engine/traceGenerator.ts:70-81` `traceIdFor(sessionId, tick, entryId, topology, salt)`; `:271-409` `generateFrameTelemetry()` samples trace and packets together with shared chaos/circuits; `src/engine/simulationHistory.ts:29-42` `sampleFrameTelemetry()`; worker `src/workers/simulation.worker.ts:163-185` calls it with real `sessionId`, `chaos`, `engineState.edgeCircuits`; fallback `useSimStore.ts:367-388` uses the same context; frames store chaos-aware packets (`:190-200`) and `packetsForFrame`/`traceForFrame` regenerate from frame-owned inputs (`simulationHistory.ts:296-315`). X-Ray filter (`PacketXRayDrawer.tsx:32-35`) now receives matching IDs. | `phase2ReviewFixes.test.ts:251-303` session/trace identity, byte-for-byte chaos-aware replay, deterministic sampling; `simulationReplayIntegration.test.ts:381-397` worker/fallback parity. |
| **SIM-04** — paused/replay particles blank | **RESOLVED** | `src/components/canvas/TrafficParticleLayer.tsx:98-111` `particlePhase(isRunning, elapsed, simulationTimeMs)` returns simulation time when not running; `particleClockDelta()` returns 0 when not running; `:265-276` uses `snapshot = simSnapshotRef.current`, `elapsed += particleClockDelta(...)`, `phaseSeconds = particlePhase(...)`; `:279-384` draws from the snapshot with **no `running` gate**, so pause/replay render a static frame. | `TrafficParticleLayer.test.ts:51-62`; `phase2ReviewFixes.test.ts:305-310`. |
| **SIM-05** — 400-edge cap violated | **RESOLVED** | `TrafficParticleLayer.tsx:123-143` `allocateParticles()` ranks by RPS and enforces `remaining = safeCap` with `count = Math.min(requested, remaining)`, breaking at zero; `:332-340` renderer uses the allocation (no `Math.max(1, ...)` per edge); `MAX_TOTAL_PARTICLES = 320` at `src/types/simulation.ts:33`. | `TrafficParticleLayer.test.ts:78-91`; `phase2ReviewFixes.test.ts:312-337` 400 edges → 320 particles, coldest excluded. |
| **SIM-06** — Space destructively stopped | **RESOLVED** (D's `FloatingToolbar.tsx` portion also fixed) | `src/components/canvas/FloatingToolbar.tsx:472-482` `toggleRunning()` calls `sim.pauseSimulation()` / `sim.resumeSimulation()` / `sim.startSimulation(...)` — never `stopSimulation()`; `:606-609` Space routes to `toggleRunning()`. Header transport at `CleanWorkspaceShell.tsx:930-942` uses state-retaining `toggleTransport`; destructive Reset is separate at `:996-1004`. | `floatingToolbarTransport.test.ts:23-33`; `simulationUiContract.test.ts:10-16,27-34`. |
| **SIM-07** — stale custom-resource metadata | **RESOLVED** | `src/store/customResourceRegistry.ts:45-65` revision + `notifyCustomResourceRegistry()` on `registerCustomResource()` (`:86-89`) and at the end of hydration (`133-164`, even with zero/corrupt rows); `useSimStore.ts:247-253` invalidates cache when registry revision changes; `:803-810` `setCustomResourcesHydrated(true)` forces invalidation + `syncTopology()`; `:867-893` resyncs worker with the resolved `resources` envelope. `SysCraftCanvas.tsx:50-52,69-91` gates clock boot on `resourcesReady` set only in `hydrateCustomResourcesFromDb().finally(...)`. | `phase2ReviewFixes.test.ts:340-393` revision/notify/cache invalidation, worker `topology` resync, and hydration gating. |
| **SIM-08** — topology revision omits config/edge identity | **RESOLVED** | `src/engine/simulationHistory.ts:68-126` `computeTopologyRevision()` hashes `DVR_INPUT_SCHEMA_VERSION`, every node config field (resourceId, clientRps, replication, throughput, concurrency, cache, rate limit, write ratio, VRAM, prompt/output tokens, latencies, region, LB, cost override), edge `id`/circuit/error ticks, `scaleFactor`, and full resolved `resourceMetadata` incl. `revision`. `useSimStore.ts:867-877` partitions history/frames when revision changes. | `phase2ReviewFixes.test.ts:395-428`; `simulationPerfection.test.ts:192-271`. |

### FinOps / exchange (owner D, except noted)

| ID | Verdict | Source fix (current file:line + quote) | Regression test |
|---|---|---|---|
| **FO-01** — double-counted replicas / averaged incompatible nodes | **RESOLVED** | `src/engine/costModel.ts:375-414` `computeTokenCost()` computes per node: `inputTokens += cap(rps * prompt * SECONDS_PER_HOUR, MAX_TOKENS)` with comment "rps is already fleet-wide … multiplying by replicas again would double-count"; `:479-523` `computeLlmEconomics()` uses `replicas` only for `kvCapacityBytes = cap(vramGb * replicas * 1e9, ...)`; `:547-570` `computeNodeLlmEconomics()` per-node shape; `:608-661` `aggregateNodeLlmEconomics()` sums throughput/token totals and capacity-weight KV instead of averaging shapes. HUD uses `computeTopologyLlmEconomics` at `FinOpsHud.tsx:100-101`. | `costModel.test.ts:254-335` and `:392-473`. |
| **FO-02** — stale HUD topology / missing `ai_llm` tiers | **RESOLVED** | `costModel.ts:321-373` `TOPOLOGY_SIGNATURE_OVERRIDE_KEYS` enumerates all 15 `ResourceOverrides` fields (incl. VRAM, prompt/output tokens, vCPU, memory, throughput, concurrency, cost) and `canvasTopologySignature()` hashes them; `FinOpsHud.tsx:62-85` subscribes to that signature and rebuilds topology. `costModel.ts:310-315` `isLlmResource()` classifies by seed/custom `category === "ai_llm"` or positive VRAM; `:674-697` `computeTopologyLlmEconomics()` filters with `isLlmNode`, so zero-VRAM `agent_orchestrator` is included. | `costModel.test.ts:474-...` ("includes every simulation/cost/token override", "classifies agent_orchestrator as LLM with zero default VRAM"); `finOpsDisplay.test.ts`. |
| **FO-03** — two unknown-resource prices (C fallback portion also fixed) | **RESOLVED** | New canonical `src/engine/resourceDefaults.ts:12-25` exports `UNKNOWN_RESOURCE_COST_PER_HOUR_USD = 0.12` and `resolveResourceHourlyCostUsd()`. Consumed by `costModel.ts:75-101`, `simulationCore.ts:124,146,154,161` (old `$0.10` removed), and `customResourceRegistry.ts:1,122`; `iacCompiler.ts:3,59` routes export estimates through `computeTopologyCost`. | `phase2ReviewFixes.test.ts:430-439`; `costModel.test.ts:381-391`. |
| **FO-04** — unescaped title/author | **RESOLVED** | `src/engine/designDoc.ts:79-92` new `escapeMarkdownText()` collapses whitespace then escapes backslash/&/</>/Markdown punctuation; `:196-197` applies it to `title` and `author`; `:217,219` interpolate the escaped values into `# Design document:` and `Author:`. | `designDoc.test.ts:195-231` "escapes design-doc title and author outside table cells". |
| **FO-05** — second unbounded share path | **RESOLVED** | `CleanWorkspaceShell.tsx:113-160` `workspaceSceneState()` + `copyShareLink()` use `encodeSceneShare()`, handle oversized scenes with canonical JSON-file fallback and the id-only custom-resource warning; `:493-494` still calls `copyShareLink()`. Toolbar path unchanged at `FloatingToolbar.tsx:332-352`. | `phase2ReviewFixes.test.ts:441-458` "routes the workspace share action through the bounded codec" (asserts no `serializeScene()`); `sceneShare.test.ts:52-214`. |
| **FO-06** — untrusted custom-resource claims suppress warnings | **RESOLVED** | `src/store/canvasPersistence.ts:472-486` `customResourceIdsFromScene()` derives IDs from **sanitized nodes**; `:519-541` `envelopeFromUnknown()` ignores the payload claim (`customResourceIds: []`, canonical policy); `:620-626` and `:658-664` warn from `customResourceIdsFromScene(scene)`. | `sceneShare.test.ts:92-125`, `:304-331` including under-reported IDs. |

### Local-first data (owner E)

| ID | Verdict | Source fix (current file:line + quote) | Regression test |
|---|---|---|---|
| **LF-01** — legacy migration recreates deleted keys | **RESOLVED** | `src/store/db.ts:115-144` `runLocalStorageMigrations()` checks `isLocalStorageTombstoned(nextKey, storage)` then removes the stale legacy key and continues; `src/learning/platform/storage.ts:291-318` does the same. Tombstone helpers at `src/store/backup/registry.ts:141-196`; replace/wipe write tombstones only after commit (`db.ts:488-495`, `:625-631`). | `tombstones.test.ts:117-138` ("stops the db.ts … / learner-platform … migration from recreating a deleted key"); `:146`. |
| **LF-02** — deleted Dexie rows recovered | **RESOLVED** | `src/store/backup/browserDatabase.ts:111-144` `rowsToCopy()` skips `tombstonedKeys.has(key)`; `:209-246` `copyLegacyDatabase()` builds `blocked = new Set(tombstones.databaseKeys[table.name] ?? [])`; `db.ts:204-214` marks a deleted blueprint row; `replace` marks all removed row keys (`:492-494`). | `tombstones.test.ts:140-151`; `restoreModes.test.ts`. |
| **LF-03** — non-semantic per-key validation | **RESOLVED** | `registry.ts:426-458` `isCanvasPrefs()` enforces enum/range semantics for grid/edge/theme/snap/density; `:501-511` `isCanvasPayload()` runs bounded scene decode + sanitizer on compressed and Zustand-wrapped canvas values; `:545-572` `isRegisteredStorageKey()`/`validateStorageValue()` reject unregistered `syscraft.*` keys; `:608-610` explicit "unregistered SysCraft key" failure; `validation.ts:221-225` validates before mutation. | `validationStrict.test.ts:27-97`; `registry.test.ts:78-117`. |
| **LF-04** — swallowed / memoized migration failures | **RESOLVED** | `browserDatabase.ts:184-194` report carries `failedDatabases`/`failedTables`; `:236-240` pushes table failures; `:258-259` pushes database failures; `:265-293` clears `migrationPromise` on any failure and offers `resetLegacyMigrationState()`; `db.ts:88-106` sets `legacyMigrationRan = true` only when `failures === 0` and resets it in `catch`; `:150-178` bounded retries. | `migrationRetry.test.ts:77-109`; `legacyMigration.test.ts`. |
| **LF-05** — delete-all accounting inaccurate | **RESOLVED** | `db.ts:519-529` single `deleteOwnedDatabasesOnce()` plan; `browserDatabase.ts:306-328` `deleteOwnedDatabases()` covers `OWNED_DATABASE_NAMES` (current `syscraft_db_v1` + legacy, per `registry.ts:47-54`) once; `db.ts:608-616` increments `databaseTablesCleared` only for confirmed `clear()` calls, resets to 0 on rollback (`:639`); `:656-664` reports actual `databases.deleted`/failures or "IndexedDB unavailable"; `SettingsPanel.tsx:67-80` displays actual counts. | `wipeAccounting.test.ts:93-140`; `migrationRetry.test.ts:101-109`. |

### Legacy QA-script integrity (owner: legacy QA-script maintenance)

| ID | Verdict | Source fix (current file:line + quote) | Encoded check |
|---|---|---|---|
| **QA-01** — viewport check before hydration | **RESOLVED** | `scripts/qa-phase1.mjs:164-196` `waitForRouteHydration()` waits `[data-canvas-shell]` for `/canvas`, and for `/labs` waits until no `[role="status"][aria-busy="true"]` fallback remains and either ≥16 `a[href^="/labs/"]` links or the war-room dialog exists; `:693-703` invokes it before measuring `scrollWidth` for every viewport/route. Labs fallback contract at `src/components/labs/LabsPageContent.tsx:144,193-195`. | `qa-phase1.mjs:687-711` (`VIEWPORTS` check itself); no build/Playwright run in review. |
| **QA-02** — kill check proves no delta | **RESOLVED** | `scripts/qa-production.mjs:889-933` adds `telemetrySnapshot()` + `waitForTelemetryDelta()`/`assertTelemetryDelta()` requiring error%, p50, p99 to rise and served RPS to fall relative to the *previous fault's* published values; `:952-966` kill requires `killDelta = { errorPct:10, p50Latency:50, p99Latency:100, servedRps:25 }`; `:968-978` attack requires its own delta. The stale second `waitForErrorAbove(1)` was removed. | `qa-production.mjs:838-979` (`spike, kill-node, and attack controls update aria-pressed and telemetry`); no build/Playwright run in review. |

---

## Regression-test integrity note

The review explicitly distinguishes source fixes from test-only edits. Every finding above was verified against the **implementation** cited in the matrix; the cited tests only encode the already-correct behavior. Several UI wiring tests use source-text assertions because the unit environment is Node without a DOM (`floatingToolbarTransport.test.ts:5-9`, `simulationUiContract.test.ts:5-7`, `phase2ReviewFixes.test.ts:387-392,441-445`); those assertions were cross-checked by direct inspection of the referenced source, and no defect was merely relocated into a test. The 65-file/677-test suite passes in full.

---

## Remaining blockers and owners

**None.** All former blockers are RESOLVED, so no owner routing (B fanout/scale, C simulation/DVR, D FinOps/exchange, E local-first, or legacy QA-script maintenance) is required.

---

## Final disposition

**APPROVE Phase 2.** The integrated tree is source-correct for every rejected finding, all required gates and static invariants pass, and the QA-plan "Review-blocker regressions" are encoded in tests. **Phase 2 may proceed to exhaustive QA** (`npm run build`, the full Phase 1 Playwright suite, and the new Phase 2 specs) under `docs/overhaul/phase-2-qa-plan.md`; those build/browser gates remain the QA owner's responsibility and were intentionally not executed during this review.
