# Phase 3 Perfection Review Plan

## Security visualizer

- All seven layers render with correct threat/control semantics.
- Every attack profile advances deterministically through the correct layers.
- Prevention switches block at the expected layer/status and update blast radius.
- Payload/trace inspector, code/config pattern, and residual risk are accurate and clearly illustrative.
- Canonical primitive IDs and typed edge security metadata replace obsolete STRIDE assumptions.
- Directed-path evaluation prevents disconnected controls from producing false-green posture.
- Custom CVE feeds enforce HTTPS/private-network/redirect/byte/record/string bounds.

## Canvas red team

- The same attack profiles run against custom topologies.
- Unprotected edges and required defensive primitives are identified from real graph paths.
- Post-mitigation verification proves neutralization.
- No structural React Flow nodes are mutated at simulation frequency.

## War Room and labs

- All four required incidents have deterministic lifecycle, elapsed time, targets, invariants, bounded mitigations, error budget, recovery verification, and postmortem.
- Closing an incident stops scenario-owned timers/chaos explicitly.
- Existing 16 labs enforce target load, achieved RPS, evidence, trajectory, and SLO duration.
- Configurable chaos matches lab prose.
- Curveballs mutate constraints and re-grade automatically.
- Lowest Cost / Lowest p99 / Highest Availability reference diffs are real topology comparisons.
- Lab progress hydrates on direct index/brief visits.

## Regression and safety

- TypeScript, lint, full Vitest, static build, and Phase 1/2 Playwright suites pass.
- No stubs, missing client directives, browser-global leaks, or React Flow invariant regressions.
- Existing 7 tracks / 53 lessons / 16 labs / 48 primitives / blogs / tools / progress remain intact.

Write `docs/overhaul/reviews/phase-3-review.md` with APPROVE/REJECT and exact file:line evidence.
