# Phase 3 Exhaustive QA Plan

## Security visualizer

- Render all seven layers at desktop/laptop/mobile.
- Launch every attack and verify layer-by-layer compromise, payload/trace inspector, blast radius, and final impact.
- Toggle every prevention shield and verify exact block layer/status, residual risk, and re-run determinism.
- Verify canonical STRIDE/CVE findings against real seeded canvases and disconnected-control false-green cases.
- Fuzz custom feed URLs/payloads/redirects/size limits.

## Canvas red team

- Run each attack against starter and custom topologies.
- Verify unprotected-edge discovery, defensive primitive wiring, and post-mitigation neutralization.
- Confirm no node remounts or structural mutation at simulation tick rate.

## War Room

- Exercise all four incidents from start through mitigation/recovery/timeout.
- Verify elapsed time, error budget, bounded actions, trace snippets, SLO recovery, and postmortem cards.
- Close/pause/reopen incidents and verify no orphaned timers/chaos.

## Labs and curveballs

- Grade all 16 labs, including low-traffic false-pass rejection and target-RPS enforcement.
- Verify written-stage evidence, path/invariant checks, and configurable chaos.
- Inject each curveball and verify automatic re-grade.
- Toggle each reference architecture diff and verify topology/metrics.

## Regression and accessibility

- Full Vitest, static build, and Phase 1/2 Playwright suites.
- Desktop/laptop/mobile zero overflow and runtime errors.
- Keyboard operation for attack launch, shields, incident actions, curveballs, and diffs.
- Reduced motion preserves readable state and manual controls.

Write `docs/overhaul/qa/phase-3-qa.md` with exact commands, counts, viewport results, and final PASS/FAIL.
