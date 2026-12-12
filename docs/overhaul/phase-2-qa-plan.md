# Phase 2 Exhaustive QA Plan

## Automated gates

- `npx tsc --noEmit`
- `npm run lint`
- `npx vitest run --reporter=dot`
- `npm run build`
- Full Phase 1 Playwright suite plus new Phase 2 specs.

## Mastery depth

- Switch Noob → Builder → Senior → Pro on representative lessons and primitives.
- Verify distinct substantive content, persistent selection, scroll preservation, and invalid-value fallback.
- Contract-test all 53 lessons and 48 primitives for four-tier coverage.

## Fanout and scale

- Verify write/read/hybrid graphs and math at small, medium, celebrity-heavy, and maximum inputs.
- Drag ScaleScrubber 100 → 100M DAU; verify saturation and architecture evolution.
- Assert no NaN/Infinity/overflow and no canvas node mutation from slider input.

## DVR and X-Ray

- Run simulation beyond 300 ticks; verify ring wrap and stable selected tick.
- Pause/resume preserves queues/cache/circuits/tick; stop resets explicitly.
- Step back/forward, speed 0.25/1/2, scrub, and fault markers synchronize every surface.
- Click packets; verify metadata, hop waterfall, and 429/503/timeout reasons.
- Verify deterministic traces and custom-resource worker/fallback parity.

## FinOps and exchange

- Validate cost/token formulas against known fixtures.
- Verify HUD values update with topology/telemetry and remain finite.
- Round-trip small/large/custom-resource share links; hostile payloads are bounded.
- Export Markdown/Mermaid and parse/validate syntax, escaping, collisions, and determinism.
- Round-trip canvas JSON including scene name.

## Local-first data

- Export/import merge and replace modes preserve expected state.
- Malformed non-learner keys and oversized files are rejected before mutation.
- Legacy collisions preserve newer rows; deletion prevents migration resurrection.
- Delete-all removes current/legacy keys, Dexie, and WebLLM caches; failures are reported.
- Service-worker update preserves WebLLM cache.
- BYOK/bridge secrets never appear in backups.

## Performance and accessibility

- 200 nodes / 400 edges: measure frame time, particle count, DOM reads, and memory behavior.
- Desktop/laptop/mobile zero overflow and zero runtime errors.
- Reduced motion disables DVR/particle-heavy animation while preserving manual controls.
- Keyboard access for dial, scrubber, timeline, X-Ray, HUD, sharing, and restore controls.

## Review-blocker regressions

- Scale stages retire superseded components and report the active bottleneck correctly.
- Destructive stop clears all telemetry/DVR/packet/trace state and is visually distinct from pause.
- Replay owns snapshot/ref/store/engine state; in-flight snapshots cannot overwrite selected frames.
- Worker/fallback/live/replay packet and trace IDs/statuses match.
- Paused/replay particles remain visible and static; global cap holds at 400 edges.
- Space pauses/resumes without destroying state.
- Custom-resource registry mutations invalidate metadata and resynchronize the worker.
- DVR topology revision includes all physics/config/edge identity changes.
- FinOps token/KV math is per-node, HUD signatures include all overrides, unknown fallback cost matches simulation.
- Markdown titles/authors are escaped; every share entry uses the bounded codec; custom warnings derive from sanitized nodes.
- Deletion tombstones prevent legacy resurrection for localStorage and Dexie.
- Compressed canvas payloads and unknown keys are semantically validated.
- Migration retries and wipe database accounting are truthful.
- QA waits for hydration and proves kill-specific telemetry deltas.

Write `docs/overhaul/qa/phase-2-qa.md` with exact commands, counts, viewport/performance results, and final PASS/FAIL.
