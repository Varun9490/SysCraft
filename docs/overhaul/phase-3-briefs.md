# Phase 3 Implementation Briefs

## A — Security and Breach Visualizer

**Own:** `src/data/securityLayers.ts` *(new)*, `src/engine/securitySimulation.ts` *(new)*, `threatModel.ts`, `cveScanner.ts`, `DefenseDepthVisualizer.tsx` *(new)*, `SecurityHubContent.tsx`, `ThreatModelPanel.tsx`, `src/app/security/page.tsx`, lesson security-panel integration.

- Seven animated layers: DNS/Edge, WAF/Perimeter, API Gateway, AuthN/AuthZ/Mesh, App/AI, Cache/Queue/Workers, Database/Storage/Secrets.
- Five-plus deterministic attack profiles with layer-by-layer compromise, payload/trace inspector, blast radius, exact block status, code/config pattern, and residual risk.
- Prevention toggles install visible shields and re-run deterministically.
- Replace obsolete STRIDE IDs with canonical primitive IDs; add typed edge security metadata.
- Evaluate directed paths and control ordering, not primitive presence.
- Bound custom CVE feed URLs, redirects, bytes, records, and strings.

## B — Canvas Red Team

**Own:** `RedTeamPanel.tsx` *(new)*, `CleanWorkspaceShell.tsx`, `FloatingToolbar.tsx`, security/threat integration files assigned by the core handoff.

- Run the same attack profiles against custom topologies.
- Show unprotected edges and required defensive primitives.
- Verify post-mitigation attack neutralization against live topology.
- Keep attacks deterministic, defensive, and honest about demo-model limits.

## C — War Room and Labs

**Own:** `src/types/challenges.ts`, `guidedLabs.ts`, `warRoomIncidents.ts` *(new)*, `incidentCore.ts` *(new)*, `WarRoom.tsx` *(new)*, `LabWorkspace.tsx`, `LabsPageContent.tsx`, `GuidedLabRunner.tsx`, `IncidentArena.tsx`, `useLearningStore.ts`, curveball/reference-diff modules *(new)*.

- Enforce `targetRps`, achieved load, evidence, trajectory, and SLO duration in grading.
- Add configurable chaos multiplier/duration so lab prose and engine behavior match.
- Four incidents: Black Friday Retry Storm, Silent Replication Lag Corruption, Thundering Herd Cold Restart, LLM KV-Cache OOM Cascade.
- Deterministic incident lifecycle, elapsed time, bounded mitigations, error budget, recovery verification, and postmortem cards.
- Closing an incident must stop scenario-owned chaos/timers explicitly.
- Add post-pass curveballs and Lowest Cost / Lowest p99 / Highest Availability reference topology diffs.
- Hydrate lab progress before direct index/brief visits.

## Gate

Review 3 → QA 3. Every attack, shield, incident, action, curveball, and reference toggle requires automated evidence.
