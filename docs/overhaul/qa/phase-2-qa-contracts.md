# Phase 2 Exhaustive QA — Contracts & Data-Layer Lane

**Agent role:** Phase 2 QA subagent — contracts and data-layer lane (QA only; no app source, test, script, config, or product-doc edits were made).
**Date:** 2026-11-28
**Inputs read first:** `docs/overhaul/phase-2-qa-plan.md`, `docs/overhaul/reviews/phase-2-review.md` (Decision: APPROVE).
**Only file written by this agent:** this report.

**Explicitly NOT run (owned by another agent):** `npm run build`, Playwright, static server. No ports or build outputs were touched.

---

## 1. Method, commands, and counts

All verification used source inspection plus targeted `npx vitest run <path> --reporter=verbose` (and one full-suite confirmation). File paths and line numbers below are from the current working tree.

| Run | Command (abridged; all from workspace root) | Result |
|---|---|---|
| A — mastery | `npx vitest run src/data/__tests__/masteryContent.test.ts src/data/__tests__/platformCatalog.test.ts src/data/__tests__/encyclopedia.test.ts src/data/__tests__/contentCounts.test.ts src/learning/platform/__tests__/masteryDepth.test.ts src/components/learning/__tests__/lessonExplorerIntegration.test.ts src/components/landing/LessonAnatomy.test.ts --reporter=verbose` | **7 files / 59 tests passed** |
| B — fanout/scale | `npx vitest run src/components/learning/__tests__/scaleMath.test.ts src/components/topics/__tests__/fanoutModel.test.ts src/components/topics/__tests__/simCoreLab.test.ts src/engine/__tests__/queuingMath.test.ts --reporter=verbose` | **4 files / 60 tests passed** |
| C — DVR/X-Ray | `npx vitest run src/engine/__tests__/simulationDvr.test.ts src/engine/__tests__/simulationPerfection.test.ts src/engine/__tests__/simulationReplayIntegration.test.ts src/engine/__tests__/packetTrace.test.ts src/components/canvas/TrafficParticleLayer.test.ts src/engine/__tests__/simulationCore.test.ts src/engine/__tests__/simKernel.test.ts --reporter=verbose` | **7 files / 95 tests passed** |
| D — FinOps/exchange | `npx vitest run src/engine/__tests__/costModel.test.ts src/engine/__tests__/designDoc.test.ts src/engine/__tests__/iacCompiler.test.ts src/store/__tests__/sceneShare.test.ts src/store/__tests__/canvasSceneSanitizer.test.ts src/components/telemetry/__tests__/finOpsDisplay.test.ts src/lib/__tests__/boundedLz.test.ts --reporter=verbose` | **7 files / 67 tests passed** |
| E — local-first | `npx vitest run src/store/backup/registry.test.ts src/store/backup/validationStrict.test.ts src/store/backup/restoreModes.test.ts src/store/backup/legacyMigration.test.ts src/store/backup/tombstones.test.ts src/store/backup/migrationRetry.test.ts src/store/backup/wipeAccounting.test.ts src/store/backup/sw.test.ts src/store/backup/backup.test.ts src/store/backup/ssr.test.ts --reporter=verbose` | **10 files / 79 tests passed** |
| F — review-blocker regressions | `npx vitest run src/engine/__tests__/phase2ReviewFixes.test.ts src/engine/__tests__/simulationUiContract.test.ts src/components/canvas/__tests__/floatingToolbarTransport.test.ts src/store/__tests__/sharePrivacy.test.ts src/store/__tests__/canvasPersistence.test.ts src/store/__tests__/canvasDeepLink.test.ts src/learning/platform/__tests__/learnerPlatform.test.ts --reporter=verbose` | **7 files / 108 tests passed** |
| G — full confirmation | `npx vitest run --reporter=dot` | **65 files / 677 tests passed** (exit 0; matches review's gate table) |

Runs A–F overlap on some files, so their counts must not be summed. Vitest emitted only the pre-existing non-fatal Vite CJS API deprecation notice. No test was edited, skipped, or added by this agent.

---

## 2. Area 1 — Mastery depth

**Verdict: PASS.**

### Four substantive tiers for all 53 active lessons, encyclopedia concepts, 48 primitives

- Tier model is exactly four named values with a safe default and invalid-value fallback: `src/learning/platform/types.ts:10-34` (`MASTERY_DEPTHS` at `:12`, `isMasteryDepth` at `:25-27`, `getMasteryDepth` at `:30-34`, `DEFAULT_MASTERY_DEPTH = "builder"` at `:13`).
- Resolvers derive each tier from **different authored registers**, not generic filler:
  - Lessons: `src/learning/mastery/masteryContent.ts:168-237` (Noob story/visual `:186-196`, Builder engineer `:198-207`, Senior threat/control/trade-off `:209-220`, Pro verification/decision/math `:222-236`; quantitative anchors extracted from authored text at `:177-184`).
  - Concepts: `masteryContent.ts:243-342` (encyclopedia body, flows, definitions, key numbers, quiz — Pro internals at `:308-341`; source-provenance strings on every section).
  - Primitives: `masteryContent.ts:355-464` (article/trade-offs/defaults; Pro derived fleet RPS, Little's Law, cost/million, error budget, origin RPS at `:407-461`).
- Contract tests are exhaustive, not sampled:
  - `src/data/__tests__/masteryContent.test.ts:15-33` `expectFourTiers()` checks depth, title, lede, nonempty sections, section id/title/body/source, no placeholder text, and **four distinct serialized tiers**.
  - `:36-45` "resolves four nonempty, distinct tiers for every active lesson and every step" — asserts `lessons.length === 53` at `:37` and loops **every step** of every lesson.
  - `:47-55` Pro sections `failure-physics` + `decision-review`; `:57-69` each tier contains the corresponding authored register.
  - `:73-77` and `:80-109` cover **every** encyclopedia module; Builder/Pro prose is proven to come from `bodyMarkdown`, not generic copy.
  - `:113-117` asserts `SEED_RESOURCES.length === 48` and covers every primitive; `:120-139` proves Pro math uses canonical defaults; `:141-159` proves Builder/Senior derive from article and trade-off matrix.
- Content-count cross-checks: `src/data/__tests__/platformCatalog.test.ts:76-92` (53 lessons + canonical hrefs), `:115-121` (16 labs), `:123-124` (48 primitives); `src/data/__tests__/encyclopedia.test.ts:105-116` (48 unique primitives with encyclopedia prose > 250 chars, ≥2 uses, ≥1 anti-use); `contentCounts.test.ts` tests "counts are derived, not declared".

### Persistence / migration / invalid-value fallback / scroll / keyboard / reduced motion

- Persistence is a single field updater on learner state: `src/learning/mastery/useMasteryDepth.ts:26-45` hydrates from `loadLearnerState().prefs` in `useEffect`, subscribes to cross-tab writes, and guards `setDepth` with `isMasteryDepth` (`:39`); `src/learning/platform/storage.ts:474-484` `setMasteryDepth()` coerces invalid input to `DEFAULT_MASTERY_DEPTH` before commit; `storage.ts:206` salvage during validation.
- Tests: `src/learning/platform/__tests__/masteryDepth.test.ts` — "recognizes exactly the four named depths and defaults safely", "treats a missing depth as legacy rather than invalidating the preference", "salvages a corrupt depth without discarding unrelated progress", "round-trips a valid depth through export and import", "coerces an invalid imported depth to the default instead of rejecting the file", "migrates a legacy learner by adding depth without touching progress or legacy keys", "is idempotent and lets invalid input fall back without corrupting saved depth".
- Scroll preservation: `useMasteryDepth.ts:16` module-level pending offset captured in `setDepth` (`:40`) and restored in `useMasteryScrollAnchor()` (`:53-59`, guarded by `typeof window`). Wired on all three surfaces: `PrimitivesBrowser.tsx:104-105`, `ConceptReader.tsx:385-386`, `LessonPlayer.tsx:211-212`.
- Keyboard + reduced motion: `src/components/learning/MasteryDepthDial.tsx:37-53` implements Arrow/Home/End with wrap and focus, `:30-35` collapses pill animation to `duration: 0` under `useReducedMotion`, `:57-93` uses `role="radiogroup"`/`role="radio"`, `aria-checked`, and roving `tabIndex`.
- Explorer wiring: `lessonExplorerIntegration.test.ts` "keeps the mastery dial, scroll anchor, and mode switch intact". SSR safety: `LessonAnatomy.test.ts` "prerenders the same static reduced-motion caption used during hydration".

---

## 3. Area 2 — Fanout and scale

**Verdict: PASS.**

### Write / read / hybrid formulas and celebrity handling

- Source: `src/components/topics/fanoutModel.ts:126-196`. Write amplification `inboxWritesFor()` at `:126-130`; per-strategy average follower count and celebrity follower share at `:136-152`; read fan-in for read/hybrid at `:157-164` (hybrid assembles only above-threshold followees, i.e. celebrity posts stay on the read path); storage copies `:153`; latency/fanout delay `:166-178`.
- Saturating arithmetic and clamps: `fanoutModel.ts:61-96` (`finite`, `clamp`, `mul`, `saturate`, `queueDelayMs`) and normalization `:109-124` clamp celebrity share to 0–0.2 and multiplier to 1–100,000.
- Tests (`src/components/topics/__tests__/fanoutModel.test.ts`): "write strategy amplifies by the average follower count" (`:50-56`), "read strategy stores once and merges every followee on read" (`:59-65`), "hybrid keeps celebrity writes on the read path" (`:73-85`, celebrity follower share > 0.9), "threshold extremes collapse hybrid into pure write or pure read" (`:87-90`), "celebrity share increases write amplification on write and read fan-in on read" (`:111-120`), "never emits NaN, Infinity, or negative values at hostile bounds" (`:122-149`), plus determinism, monotonicity, grading and topic-integration tests.

### 100 → 100M DAU scrubber: finite, no NaN/Infinity/overflow, active bottleneck

- Log mapping and sanitization: `src/components/learning/scaleMath.ts:15-17` (100 → 100M, 6 decades), `:253-288` (`finite`, `clamp`, saturating `mul`, `dauFromSlider`, `sliderFromDau`), `:325-334` peak RPS derivation.
- Superseded components carry `introducedAtDau`/`retiredAtDau`/`supersededBy` (`:32-44`, catalog `:101-212`); `isComponentActive()` (`:299-303`) uses inclusive introduction / exclusive retirement; `firstSaturatedAt()` skips inactive components (`:309-317`); `computeScaleModel()` publishes `retiredComponents` and derives the next bottleneck from `firstSaturatedAt(nextPeakRps, nextDau) ?? tightestActiveAt(nextDau)` (`:330-403`, especially `:341-351`). At 100M DAU the active set is `["edge","cells"]`.
- UI renders only active components and lists retired ones: `src/components/learning/ScaleScrubber.tsx:95` (memoized model), `:114-116`, `:233-265`; native range input with `aria-valuetext` at `:141-143`. The scrubber keeps `dau` in local component state — it never writes canvas nodes. `simulationDvr.test.ts:297-304` proves scale is applied through topology metadata without mutating nodes.
- Tests (`src/components/learning/__tests__/scaleMath.test.ts`): "maps the slider endpoints to exactly 100 and 100M", "clamps out-of-range slider positions and round-trips values", "uses inclusive introduction and exclusive retirement bounds", "retires superseded components instead of keeping every historical component active" (`:100-117`), "never marks a retired component as saturated" (`:130-140`, asserts `firstSaturated.id === "edge"` and `nextBottleneck !== "Single app server"`), "changes the bottleneck across the 100 → 100M DAU sweep" (`:158-176`, five distinct bottlenecks), "reports the saturated edge at 100M DAU under default assumptions" (`:190-197`), "never emits NaN or Infinity at hostile inputs", "sanitises assumptions and formats hostile numbers safely".
- Hostile numeric totality is independently covered by `src/engine/__tests__/queuingMath.test.ts` ("caps overflow in capacity, queueing, CPU, LLM, and replica planning", "saturates positive Infinity instead of treating overloaded resources as free", "keeps every queueing result finite across a hostile scalar matrix") and `simulationCore.test.ts` hostile-scalar matrix.

---

## 4. Area 3 — DVR and X-Ray

**Verdict: PASS.**

### 300-tick ring wrap, pause/stop, replay ownership

- Ring capacity `HISTORY_RING_CAPACITY = 300` at `src/types/simulation.ts:23`; bounded append at `src/engine/simulationHistory.ts:205-209` and `src/store/useSimStore.ts:963-966`.
- Test `src/engine/__tests__/simulationDvr.test.ts:227-252` "wraps at 300 frames and seeks by tick through simSnapshotRef": after 310 ticks `frames.length === 300`, `frames[0].tick === 11`, last tick 310; `seekToTick(100)` yields `selectedFrameIndex === 89`, `simSnapshotRef.current.tick === 100`, telemetry tick 100; out-of-range seek clamps to 310; `returnToLive()` resumes beyond 310. `simulationDvr.test.ts:275-293` tests pure bounded appends and `frameIndexAtTick`/`frameAtTick`.
- Pause/stop semantics: `src/store/useSimStore.ts:656-678` (`pauseSimulation` retains state; `resumeSimulation` syncs topology and restarts engine without resetting), `:680-740` (step and speed 0.25/1/2), `:75-100` (`simulationStatusLabel` and `emptyMetrics()` covering tick, telemetry, flows, aggregates, trace, packets), `:812-865` (`stopSimulation()` clears engines, `framesBuffer`, `simSnapshotRef.current = null` at `:827`, history/frames/selected frame/packet/trace/recording and session identity). Tests in `simulationDvr.test.ts` "retains tick and engine state across pause/resume (fallback)", "steps exactly one tick while paused and does not auto-resume", "changes the fallback cadence for 0.25x and 2x speeds", "stops destructively: worker terminated and snapshot cleared".
- Replay ownership: `publishFrameState()` at `useSimStore.ts:310-320` writes snapshot/ref/store/trace/packets together; the replay guard `if (get().selectedFrameIndex !== null) return;` at `:332` precedes every in-flight snapshot mutation; step-from-replay `:689-700`; `selectFrameIndex` `:753-768`; `returnToLive()` `:770-791` restores `liveEngineStateRef` **before** clearing the selected frame and posts `restore` to the worker. Tests: `phase2ReviewFixes.test.ts:200-248` (in-flight snapshot rejected, live-head restore, coherent stepping) and `simulationReplayIntegration.test.ts` "rejects stale epochs, revisions, duplicate ticks and replay-in-flight snapshots", "restores the exact live head in the worker on return-to-live", "force-publishes a paused worker step even between 10Hz UI syncs", "destructive reset clears live/replay cursors and every session surface".

### Worker / fallback / live / replay packet and trace IDs, 429/503/504

- One pipeline: `src/engine/traceGenerator.ts:70-81` `traceIdFor(sessionId, tick, entryId, topology, salt)`; `:226-258` status/reason classification (429 rate_limit `:244`, 503 circuit/dependency/packet_loss/overload `:236,247,253,256,258`, 504 timeout `:250`); `:271-409` `generateFrameTelemetry()` samples trace and packets from one context. Worker path `src/workers/simulation.worker.ts:163-185`; fallback path `useSimStore.ts:367-388`; frame-owned packet/trace regeneration `simulationHistory.ts:296-315`; X-Ray filter `src/components/telemetry/PacketXRayDrawer.tsx:32-41,174-181` requires `latestTrace.traceId === packet.traceId` and renders `packet.httpStatus`/`dropReason` with the documented vocabulary at `:51-52`.
- Tests: `phase2ReviewFixes.test.ts:268-302` ("live samples share the session ID and trace identity with packets", "replay reproduces the live chaos-aware packet set byte for byte", "samples deterministic telemetry from one context"); `packetTrace.test.ts` "reports 429 for throttling, 503 for circuit/dependency/overload and 504 for timeouts", "uses one circuit-aware outcome for both the trace span and packet", "replays packet-loss evidence from frame chaos instead of current defaults"; `simulationReplayIntegration.test.ts:381-397` worker/fallback parity "matches snapshot, session, trace, span and HTTP outcome for the same 20 ticks".

### Paused/replay particles, global cap, Space, registry, topology revision

- `src/components/canvas/TrafficParticleLayer.tsx:98-111` `particlePhase()` returns simulation time when not running and `particleClockDelta()` returns 0; renderer at `:259-384` draws from `simSnapshotRef.current` with **no `running` gate** (static paused/replay frame). Allocation at `:123-143` enforces the cap with `count = Math.min(requested, remaining)` and breaks at zero; renderer consumes that allocation at `:332-340` (no `Math.max(1, ...)`). `MAX_TOTAL_PARTICLES = 320` at `src/types/simulation.ts:33`.
- Tests: `TrafficParticleLayer.test.ts` "uses simulation time for static frames and rAF time only while live", "caps 400 minimum-one edges to the 320 hottest edges deterministically", "fills hot edges first and assigns zero to colder edges", "handles zero, fractional and hostile caps/requests without exceeding budget"; `phase2ReviewFixes.test.ts:305-337`.
- Space: `src/components/canvas/FloatingToolbar.tsx:472-481` `toggleRunning()` calls only `pauseSimulation`/`resumeSimulation`/`startSimulation`; `:606-609` Space routes to it; header transport `CleanWorkspaceShell.tsx:930-942` likewise; destructive Reset is separate at `:996-1004`. Tests: `floatingToolbarTransport.test.ts:23-33`, `simulationUiContract.test.ts:10-16,27-34`.
- Registry invalidation: `src/store/customResourceRegistry.ts:45-65,86-89,133-164` revision + notify on registration and hydration; `useSimStore.ts:247-253` invalidates cached physics on revision change, `:803-810` hydration invalidation, `:867-893` worker `topology` resync with resolved `resources`. Tests: `phase2ReviewFixes.test.ts:358-392` including source-level check that `SysCraftCanvas` awaits hydration before booting the clock.
- Topology revision: `src/engine/simulationHistory.ts:68-126` hashes schema version, all node config (resourceId, clientRps, replication, throughput, concurrency, cache, rate limit, write ratio, VRAM, prompt/output tokens, p50/p95/p99, region, load balancer, cost override), edge id/source/target/weight/circuit/error ticks, scaleFactor, and full resolved metadata + revision. Tests: `phase2ReviewFixes.test.ts:395-428`, `simulationPerfection.test.ts:192-271` ("hashes client RPS, resource identity, scale and resolved metadata", "rejects seek/resume across session or topology revision boundaries") and revision-partition tests in `simulationReplayIntegration.test.ts`.

---

## 5. Area 4 — FinOps and exchange

**Verdict: PASS for verified contracts; one GAP recorded (GAP-1) against the "single bounded codec on every entry point" wording.**

### Per-node token/KV math, HUD signature, canonical classification, unknown cost

- `src/engine/costModel.ts:375-414` `computeTokenCost()` sums per-node `rps * tokens * 3600`; comment at `:388-391` explicitly rejects replica double-counting. `:479-523` `computeLlmEconomics()` uses replicas only for `kvCapacityBytes = cap(vramGb * replicas * 1e9, ...)` (`:500`); `:547-570` per-node shape; `:608-661` `aggregateNodeLlmEconomics()` sums throughput/token totals and derives KV pressure from summed bytes / summed capacity, preserving `nodes: [...rows]`.
- HUD signature: `costModel.ts:321-373` enumerates all 15 `ResourceOverrides` fields (`ResourceOverridesSchema` at `src/types/resource.ts:150-169` confirms the same 15) and hashes id/resourceId/overrides plus edge identity; `FinOpsHud.tsx:58-101` subscribes to that signature and rebuilds topology/cost; telemetry subscriptions at `:72-80`.
- Canonical LLM classification: `costModel.ts:305-319` `isLlmResource()` checks positive VRAM, seed category `ai_llm`, or custom category `ai_llm`; `computeTopologyLlmEconomics()` filters with it.
- Tests (`costModel.test.ts`): `:255-273` token totals identical across 1 vs 3 replicas and exact hourly volumes; `:392-414` FO-01 per-node replica invariant + KV capacity scaling; `:416-471` heterogeneous tiers preserve per-node prompt/output shapes, sum throughput, and reject the naive 59.5% KV average; `:474-...` FO-02 "includes every simulation/cost/token override in the cache key" (loops every key) and "classifies agent_orchestrator as LLM with zero default VRAM".
- One unknown-resource price: `src/engine/resourceDefaults.ts:12-25` (`UNKNOWN_RESOURCE_COST_PER_HOUR_USD = 0.12`, `resolveResourceHourlyCostUsd()`); consumed by `costModel.ts:75-101`, `simulationCore.ts:124,146,154,161`, `customResourceRegistry.ts:1,122`, and `iacCompiler.ts:3,59` (routes estimates through `computeTopologyCost`). No local `$0.10` remains in engine source. Tests: `phase2ReviewFixes.test.ts:431-439`, `costModel.test.ts:382-389`.

### Markdown heading/author escaping, bounded share codec, custom warnings, scene-name round trip

- `src/engine/designDoc.ts:79-92` `escapeMarkdownText()` collapses whitespace then escapes backslash, `&`, `<`, `>`, Markdown punctuation; applied to title and author at `:196-197` and interpolated into `# Design document:` / `Author:` at `:217,219`. Tests `designDoc.test.ts:195-239` ("escapes design-doc title and author outside table cells", "escapes RFC title/author/date and user-controlled table cells", "escapes ampersands in table cells without breaking existing escapes") plus Mermaid escaping/id-collision/determinism tests.
- Bounded codec: `src/store/canvasPersistence.ts:561-579` `encodeSceneShare()` sanitizes, checks both raw JSON and encoded length against caps, and returns a JSON-file hint instead of a huge URL; `:582-633` `decodeSceneShare()` applies encoded cap, bounded LZ expansion (`boundedDecompressFromEncodedURIComponent`), decoded cap, JSON-string-count cap, version check, raw node/edge count caps, and sanitization; `:635-...` `buildSceneFileJson()`/`parseSceneFileJson()` use the same bounds. `CleanWorkspaceShell.tsx:113-160` and `FloatingToolbar.tsx:332-352` both route through `encodeSceneShare`.
- Tests: `sceneShare.test.ts` "round-trips a scene through one bounded LZ-string fragment", "caps encoded size before decompression", "caps decoded size even for highly compressible hostile payloads", "caps node and edge counts before sanitizing or rendering", "rejects truncated/corrupt and unbounded strings safely", "caps string-field count before JSON.parse", "falls back to a JSON hint instead of emitting a huge URL", "round-trips name + topology deterministically without a clock" (`:216`), "rejects a compressible zip bomb without expanding it"; `boundedLz.test.ts` "aborts a zip bomb before materialising the expanded output"; `canvasSceneSanitizer.test.ts` "round-trips a valid compressed scene without losing user data".
- Custom warnings derive from sanitized nodes: `canvasPersistence.ts:472-500` `customResourceIdsFromScene()` walks sanitized `scene.nodes` and ignores the payload claim; `envelopeFromUnknown()` sets `customResourceIds: []` at `:519-541`; warnings computed at `:620-626`. Tests `sceneShare.test.ts:92-125` and `:318-331` ("derives the portability warning even when a payload under-reports custom ids").
- `phase2ReviewFixes.test.ts:441-458` asserts the workspace share action calls `encodeSceneShare(workspaceSceneState())`, calls `buildSceneFileJson(...)`, and contains no `serializeScene()`.

### GAP-1 — third share-link entry point bypasses the bounded codec

- **Evidence:** `src/components/flowchart/FlowchartWizard.tsx:92-101`:
  `const encoded = compressToEncodedURIComponent(JSON.stringify(presetToScenePayload(leaf)));`
  `const url = \`${window.location.origin}/s#${encoded}\`;`
  This is a live, user-reachable `/s#…` share entry point (`src/app/flowchart/page.tsx:10-15` mounts `FlowchartWizard`) that does **not** call `encodeSceneShare`, does not apply `MAX_SHARE_ENCODED_CHARS`/`MAX_SHARE_DECODED_CHARS`, does not emit the canonical `customResourcePolicy`, and does not use the JSON-file fallback.
- **Mitigating facts:** the payload comes from a fixed 16-pattern preset built only from seed primitives (`FlowchartWizard.tsx:20-48`), documented as < ~30 KB by design (`:24`), so no hostile user canvas can flow through it and no custom-resource warning is required.
- **Coverage gap:** `phase2ReviewFixes.test.ts:441-458` checks only `CleanWorkspaceShell.tsx`; no test enumerates all `/s#` link producers. Reverting the workspace fix would fail that test, but the literal contract "one bounded share codec on every entry point" is not met in source. Recorded as GAP, not fixed by this agent.

---

## 6. Area 5 — Local-first data

**Verdict: PASS.**

- **Semantic validators:** `src/store/backup/registry.ts:518-543` `JSON_KEY_RULES` covers learner state/meta/legacy completions, predictions, incident scores, practice history/settings, play scores, skill triage, plugins, canvas prefs/presets, start steps, room config and tombstones; `:539-543` `PLAIN_KEY_RULES` covers start banner, room name, rail width; `:549-572` accepts canvas-autosave prefixes only via `isCanvasPayload()` and rejects unregistered `syscraft.*` keys; `:426-458` `isCanvasPrefs()` enforces enums/ranges; `:501-511` `isCanvasPayload()` runs the bounded scene decoder **and** sanitizer on compressed and Zustand-wrapped values. Import-time enforcement before mutation: `src/store/backup/validation.ts:205-227`.
- Tests: `validationStrict.test.ts:27-97` — "validates compressed canvas scenes through the bounded scene codec" (including a compressed payload that expands past the decoded cap), "rejects unregistered owned keys", "import rejects unregistered keys before mutation", "enforces canvas preference enums and numeric ranges", "enforces ranges on other structured keys"; `registry.test.ts:76-125` per-key accept/reject tests.
- **Merge / replace restore:** `restoreModes.test.ts` "merge keeps existing records that are absent from the backup", "replace restores exactly the file and preserves credentials and unrelated data", "replace rolls back both stores when a localStorage write fails", "replace reports an incomplete localStorage rollback honestly", plus malformed-payload rejection before mutation.
- **Legacy newest-row protection:** `legacyMigration.test.ts` "does not overwrite newer current rows", "copies missing rows and strictly newer legacy rows", "never overwrites existing FSRS review state", "compares recording start timestamps rather than insertion order", "ignores equal timestamps and invalid rows"; `restoreModes.test.ts` "never overwrites a newer current key with legacy progress".
- **Deletion tombstones (localStorage + Dexie):** helpers at `src/store/backup/registry.ts:141-196`; `src/store/db.ts:115-144` checks `isLocalStorageTombstoned` before rebrand migration; `src/learning/platform/storage.ts:291-318` does the same; `src/store/backup/browserDatabase.ts:111-144,209-246` filters tombstoned Dexie rows; tombstones written only after commit (`db.ts:488-495,625-631`). Tests `tombstones.test.ts:117-138` (db.ts migration), `:128` (learner-platform migration), `:140-151` (Dexie rows excluded), `:146` (row/key tombstones on wipe and replace).
- **Migration retries:** `browserDatabase.ts:184-194,236-259,265-293` records `failedDatabases`/`failedTables`, clears `migrationPromise` on failure, exposes `resetLegacyMigrationState()`; `db.ts:88-106,150-178` sets `legacyMigrationRan = true` only on success and retries boundedly. Tests `migrationRetry.test.ts:78-109` ("preserves failed table details and retries on the next boot", "retries transient IndexedDB failures with a bounded attempt count", "returns honest skipped entries when IndexedDB is unavailable") and `legacyMigration.test.ts` transient/permanent/bounded-attempt tests.
- **Truthful wipe accounting:** `db.ts:519-529` single deletion plan, `:608-616` counts only confirmed `clear()` calls and resets on rollback (`:639`), `:656-664` reports actual deletions/failures; `browserDatabase.ts:306-328` covers `OWNED_DATABASE_NAMES` once; `SettingsPanel.tsx:67-80` displays real counts. Tests `wipeAccounting.test.ts:93-140` ("runs the database deletion plan once and counts actual table clears", "never claims tables cleared when IndexedDB is unavailable", "reports database failures instead of hiding them", "the simple wipe facade also deletes databases exactly once") and `migrationRetry.test.ts:101-109`.
- **Service-worker WebLLM cache preservation:** `sw.test.ts:63-127` — "deletes only stale namespaced shell caches on activation", "deletes WebLLM caches only when explicitly asked and reports failures", "delete-all message includes both shell and WebLLM caches", "keeps the registry predicates and worker implementation in agreement"; `restoreModes.test.ts` "preserves WebLLM caches when delete-all does not request them".
- **BYOK/secrets excluded from backups:** `schema.ts:77-95` (`SECRET_STORAGE_KEYS`, `isSysCraftBackupStorageKey` excludes secrets); `registry.ts:248-249,638` separates secrets; `db.ts` export uses the backupable predicate; `validation.ts:217-225` skips restoring secret keys even from legacy v1 backups. Tests `backup.test.ts:194` ("exports main and lab canvases, all tables, and non-secret SysCraft keys") and `:264` ("ignores BYOK credentials in older v1 backups without overwriting the secret"); `registry.test.ts:128-141`; `restoreModes.test.ts:150` ("replace restores exactly the file and preserves credentials and unrelated data").
- Minor source/comment mismatch (not functional): `validation.ts:217-219` comment says secret shape is "validated for compatibility", but the code `continue`s before `storageValueError`; secrets are simply skipped and never restored, which satisfies the contract.

---

## 7. Review-blocker regressions — all 21 finding IDs

A regression test is counted as **strong** when its assertion is behavioral and would fail if the cited fix were reverted; **source-text** when it asserts implementation text (still fails on revert, but does not mount the component); **script-encoded** when the check lives in a QA script that was not executed in this lane.

| ID | Regression test (file:line + name) | Form | Would fail if fix reverted? |
|---|---|---|---|
| FS-01 | `src/components/learning/__tests__/scaleMath.test.ts:100-117` "retires superseded components instead of keeping every historical component active"; `:130-140` "never marks a retired component as saturated"; `:158-176` "changes the bottleneck across the 100 → 100M DAU sweep"; `:190-197` "reports the saturated edge at 100M DAU under default assumptions" | strong | **Yes** |
| SIM-01 | `src/engine/__tests__/phase2ReviewFixes.test.ts:136-174` "zeroes telemetry, metrics, traces, packets, history and DVR frames"; `:176-180` "labels stopped, paused and live distinctly"; `simulationDvr.test.ts` "stops destructively: worker terminated and snapshot cleared" | strong | **Yes** |
| SIM-02 | `phase2ReviewFixes.test.ts:200-218` "rejects an in-flight worker snapshot while a frame is selected"; `:220-231` "return-to-live resumes from the live-head engine state, not the selected frame"; `:233-248` "stepping from replay publishes a coherent new selected frame"; `simulationReplayIntegration.test.ts:142-298` | strong | **Yes** |
| SIM-03 | `phase2ReviewFixes.test.ts:268-302` (session/trace identity, byte-for-byte chaos-aware replay, deterministic sampling); `packetTrace.test.ts` 429/503/504 + one circuit-aware outcome; `simulationReplayIntegration.test.ts:381-397` parity | strong | **Yes** |
| SIM-04 | `phase2ReviewFixes.test.ts:306-310` "uses simulation time for static frames and rAF time only while live"; `TrafficParticleLayer.test.ts` "uses simulation time for static frames and rAF time only while live" | strong | **Yes** |
| SIM-05 | `phase2ReviewFixes.test.ts:312-337` "caps 400 minimum-one edges to 320 hot edges deterministically", "keeps within budget after per-edge minimums and trims coldest first"; `TrafficParticleLayer.test.ts` global-cap tests | strong | **Yes** |
| SIM-06 | `src/components/canvas/__tests__/floatingToolbarTransport.test.ts:23-33` "pauses/resumes without calling destructive stop", "routes the Space key through that state-retaining toggle"; `simulationUiContract.test.ts:10-16,27-34` | source-text | **Yes** (text changes on revert); not a mounted-DOM behavioral test |
| SIM-07 | `phase2ReviewFixes.test.ts:358-374` revision/notify/cache invalidation; `:376-385` worker topology resync; `:387-392` hydration gating | strong + source-text for hydration | **Yes**; hydration assertion is static text only |
| SIM-08 | `phase2ReviewFixes.test.ts:396-406` "hashes config, edge identity and metadata revision"; `:408-427` "partitions the DVR ring when a config sync changes the revision"; `simulationPerfection.test.ts:192-271` | strong | **Yes** |
| FO-01 | `src/engine/__tests__/costModel.test.ts:255-273` "does not multiply aggregate LLM RPS by replica count"; `:305-333` KV consistency; `:392-414` "never multiplies fleet RPS by replicas; replicas only expand KV capacity"; `:416-471` "aggregates heterogeneous tiers without averaging incompatible shapes" | strong | **Yes** |
| FO-02 | `costModel.test.ts:474-...` "includes every simulation/cost/token override in the cache key", "classifies agent_orchestrator as LLM with zero default VRAM"; `finOpsDisplay.test.ts` | strong | **Yes** |
| FO-03 | `phase2ReviewFixes.test.ts:431-439` "uses one $0.12/hour unknown-resource default everywhere"; `costModel.test.ts:382-389` | strong | **Yes** |
| FO-04 | `src/engine/__tests__/designDoc.test.ts:195-239` "escapes design-doc title and author outside table cells", "escapes RFC title/author/date and user-controlled table cells", "escapes ampersands in table cells without breaking existing escapes" | strong | **Yes** |
| FO-05 | `phase2ReviewFixes.test.ts:441-458` "routes the workspace share action through the bounded codec"; `sceneShare.test.ts` codec bounds | source-text + strong | **Yes for the workspace path**; see GAP-1 for the untested FlowchartWizard path |
| FO-06 | `src/store/__tests__/sceneShare.test.ts:92-125` "FO-06: derives custom references from sanitized nodes, never the claimed list"; `:318-331` under-reported ids | strong | **Yes** |
| LF-01 | `src/store/backup/tombstones.test.ts:117-138` "stops the db.ts rebrand migration from recreating a deleted key"; `:128` learner-platform equivalent | strong | **Yes** |
| LF-02 | `tombstones.test.ts:140-151` "preserves first-migration behavior but excludes tombstoned Dexie rows"; `:146` tombstone writes; `restoreModes.test.ts` | strong | **Yes** |
| LF-03 | `src/store/backup/validationStrict.test.ts:27-97` (compressed canvas + unknown keys + ranges); `registry.test.ts:76-125` | strong | **Yes** |
| LF-04 | `src/store/backup/migrationRetry.test.ts:78-109` "preserves failed table details and retries on the next boot", "retries transient IndexedDB failures with a bounded attempt count"; `legacyMigration.test.ts` retry tests | strong | **Yes** |
| LF-05 | `src/store/backup/wipeAccounting.test.ts:93-140` four accounting tests; `migrationRetry.test.ts:101-109` | strong | **Yes** |
| QA-01 | `scripts/qa-phase1.mjs:164-196` `waitForRouteHydration()` + `:687-711` VIEWPORTS check calls it before measuring `scrollWidth` for every route/viewport | script-encoded | **Yes** (removing the call removes the hydration gate); script not executed in this lane |
| QA-02 | `scripts/qa-production.mjs:882-978` `telemetrySnapshot()`/`waitForTelemetryDelta()`/`assertTelemetryDelta()` with kill-specific `{errorPct:10,p50:50,p99:100,servedRps:25}` at `:959-962` and attack delta at `:973-976` | script-encoded | **Yes** (stale threshold check would pass trivially); script not executed in this lane |

**Conclusion for section 7:** all 21 former blockers have a regression assertion that would fail on revert. Four entries rely on source-text or script-encoded checks rather than mounted behavior; this is a test-form caveat, not a missing regression.

---

## 8. Additional GAPs / caveats recorded (not fixed)

1. **GAP-1 (contract-level, FinOps/exchange):** `FlowchartWizard.tsx:92-101` emits `/s#…` links with raw `compressToEncodedURIComponent`, bypassing the single bounded share codec. See section 5. Literal "single bounded share codec on every entry point" is not satisfied; no test enumerates all share producers.
2. **GAP-2 (reduced-motion particle gating; QA plan line 52):** the only reduced-motion handling found for the canvas/DVR particle surface is CSS (`src/app/globals.css:20-29` and `:847`), which affects CSS animations/transitions only. `TrafficParticleLayer.tsx:166-185,259-384` has no `matchMedia`/reduced-motion gate, and `DEFAULT_CANVAS_PREFS.showParticles` is `true` (`useCanvasPrefsStore.ts:142-143`). No Vitest assertion was found for "reduced motion disables DVR/particle-heavy animation while preserving manual controls". This item belongs to the Performance/Accessibility lane; recorded here for completeness because it touches DVR rendering.
3. **Caveat — QA-01/QA-02 not executed:** both fixes are encoded in `scripts/*.mjs`; no browser run was performed in this lane by instruction. Their assertions were verified by source inspection only.
4. **Caveat — exhaustive validator enumeration is structural, not test-enumerated:** `validateStorageValue()` dispatches every backupable owned key through explicit rule tables (`registry.ts:518-543`) or canvas-prefix validation, but no test iterates the full owned-key set to assert "one validator per key".
5. **Caveat — mastery dial scroll anchor uses a single module-level offset:** `useMasteryDepth.ts:16,38-43,53-59` is correct for one dial per page (verified on the three surfaces) but is not keyed per dial id; no multi-dial contention test exists.

---

## 9. Lane verdict

**PASS (qualified), with GAP-1 and GAP-2 recorded and the caveats above noted.**

- All six assigned QA areas are substantively verified by passing source-level and targeted Vitest evidence; the full suite is 65 files / 677 tests green, matching the approval review.
- Every one of the 21 review-blocker finding IDs (FS-01, SIM-01–08, FO-01–06, LF-01–05, QA-01, QA-02) has a regression assertion that would fail if its fix were reverted.
- GAP-1 is the only defect that contradicts a literal contract statement inside my assigned areas ("single bounded share codec on every entry point"); it is low severity because the bypassing producer only exports fixed seed-based presets. If the orchestrator treats that wording strictly, route GAP-1 to the FinOps/exchange owner and downgrade this lane to **FAIL on FO-05** — this QA agent did not modify source.
- GAP-2 and the QA-script caveats are outside the strict contracts/data-layer scope; they are recorded so the Performance/Accessibility and browser-QA owners can decide disposition.
