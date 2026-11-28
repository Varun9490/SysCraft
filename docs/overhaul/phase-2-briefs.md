# Phase 2 Implementation Briefs

All builders use `opencode-go/hy4-flash-free`, preserve existing curriculum/engine behavior, and run TypeScript plus targeted tests before handoff.

## A — Mastery Depth

**Own:** `src/components/learning/MasteryDepthDial.tsx` *(new)*, `src/components/platform/player/LessonPlayer.tsx`, `src/components/wiki/ConceptReader.tsx`, `src/components/wiki/PrimitivesBrowser.tsx`, `src/learning/platform/types.ts`, `src/learning/platform/storage.ts`, mastery content/adapters *(new)*.

- Add optional Noob/Builder/Senior/Pro content adapters for active lessons, concepts, and primitives.
- Persist depth in learner preferences with safe migration.
- Preserve Story/Engineer/Visual/Security registers and scroll position.
- Use existing rich lesson/encyclopedia/primitive sources; do not generate generic filler.
- Add contract tests for depth coverage and migration.

## B — Fanout and Scale

**Own:** `src/components/learning/ConceptFanout.tsx` *(new)*, `FanoutCompare.tsx` *(new)*, `ScaleScrubber.tsx` *(new)*, `src/components/topics/simCore.ts`, `TopicSimulator.tsx`, `predictionSpec.ts`, `src/data/topics.ts`, `topicExperiments.ts`, `src/engine/scaleModel.ts` *(new)*.

- Implement deterministic fanout-on-write/read/hybrid models with follower skew, post/read rates, amplification, and latency.
- Implement log-scale 100 → 100M DAU scrubber with saturation threshold and architecture evolution.
- No NaN/Infinity/overflow at bounds; reduced-motion and keyboard accessible.
- Add pure math tests and topic integration tests.

## C — Simulation Core and DVR

**Own:** `src/types/simulation.ts`, `src/workers/simulation.worker.ts`, `src/engine/simulationCore.ts`, `src/engine/traceGenerator.ts`, `src/store/useSimStore.ts`, `src/engine/simulationHistory.ts` *(new)*, `TimeTravelScrubber.tsx`, `PacketXRayDrawer.tsx` *(new)*, `TrafficParticleLayer.tsx`, `PostMortemModal.tsx`, workspace transport controls.

- Split state-retaining pause/resume from destructive stop.
- Send versioned custom-resource metadata to the worker and invalidate caches.
- Define honest aggregate metric semantics and global scale factor.
- Implement typed 300-tick history frames with session/topology revision and fault markers.
- Synchronize play/pause/step/speed/seek across nodes, particles, traces, and HUDs.
- Add deterministic packet events, X-Ray metadata/waterfall/drop reasons, and bounded particle work.
- Mount expensive panels only while open.

## D — FinOps and Exchange

**Own:** `src/engine/costModel.ts` *(new)*, `FinOpsHud.tsx` *(new)*, `CostAnalysisPanel.tsx`, `canvasPersistence.ts`, `ShareViewer.tsx`, `FloatingToolbar.tsx`, `iacCompiler.ts`, `designDoc.ts` *(new)*, `IaCExportModal.tsx`, `LearnerDataPanel.tsx`.

- One canonical hourly/monthly/per-million/egress/token cost model.
- TTFT, TPOT, token throughput/cost, and KV-pressure HUD with three-axis gauge.
- Bounded share codec reused by preview/import; practical URL budget and custom-resource policy.
- Deterministic escaped Mermaid and Markdown design doc with SLO/security checklist.
- Individual canvas JSON export/import round trip including scene name.

## E — Local-First Data

**Own:** `src/store/backup/schema.ts`, `validation.ts`, `browserDatabase.ts`, `src/store/db.ts`, `src/components/settings/SettingsPanel.tsx`, `public/sw.js`, owned-key/deletion registry *(new)*.

- Per-key validators for every owned backup key.
- Explicit merge versus replace restore behavior, preflight file-size checks, and honest partial failures.
- Conflict-safe legacy migration and retry behavior.
- Complete deletion registry covering current/legacy keys, Dexie databases, and WebLLM caches.
- Preserve WebLLM caches on service-worker activation unless explicitly deleting them.

## Sequence and gate

Curriculum/fanout work runs in parallel with the simulation core. FinOps starts after the core telemetry/cost-field handoff. Local-first data runs independently. Review 2 and QA 2 must pass, including 200-node/400-edge performance evidence.
