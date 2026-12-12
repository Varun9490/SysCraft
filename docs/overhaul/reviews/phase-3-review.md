# Phase 3 Perfection Review — Re-review

**Date:** 2026-11-29
**Decision: APPROVE**

This is the **re-review** of the current tree after the three REJECT blockers (A-01, A-02, C-01) were fixed. It overwrites the previous rejection report. Reviewer remained read-only on all source, test, script, config and other report files; only this report was written.

**Remaining blocker IDs: none.** All three previous blockers are verified fixed with file:line evidence and reversion-sensitive regression tests. Phase 3 QA **may begin**; the Review 3 → QA 3 gate is open.

---

## 1. Gate table (re-run by reviewer)

| Gate | Command / check | Result | Evidence / note |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS (exit 0)** | Re-run in this session. |
| Lint | `npm run lint` | **PASS (0 errors)** | Re-run in this session: 1 warning at `cloudflare-worker/catchup-ai-proxy.js:27` (`import/no-anonymous-default-export`), concurrent/out-of-scope; not a blocker. |
| Unit tests | `npx vitest run --reporter=dot` | **PASS** | Re-run in this session: **77 files / 823 tests**, 0 failures (was 811 before the fixes). |
| Static export | `next.config.ts` | **PASS** | `output: "export"` at `next.config.ts:4`; `images.unoptimized: true` at `:6`. |
| React Flow CSS | layout import | **PASS** | `src/app/layout.tsx:3`. |
| SSR-safe dynamic boundary | client-only canvas | **PASS** | `src/components/workspace/CleanWorkspaceLoader.tsx:6-9`, `src/components/landing/HeroCanvasLoader.tsx:146-149`, `src/components/labs/LabWorkspaceLoader.tsx:6-9`, `src/components/labs/LabsPageContent.tsx:86-92`. |
| `'use client'` on every component | full `src/components/**/*.tsx` scan | **PASS** | No violations; line 1 of every component is `'use client';` or `"use client";`. |
| React Flow v12 invariants | module-scope `nodeTypes`, typed props, no legacy import | **PASS** | `src/components/canvas/SysCraftCanvas.tsx:35,229`; `src/components/canvas/ResourceNode.tsx:304` (`NodeProps<Node<ResourceNodeData>>`); zero `from "reactflow"` imports. |
| No module-scope browser globals | grep + inspection | **PASS** | New code is pure/guarded: `src/engine/cveScanner.ts:250` (`typeof window === "undefined"` early return), `src/store/useLearningStore.ts:192-196`; all other hits are inside functions/effects. |
| No implementation stubs | TODO / FIXME / placeholder scan | **PASS** | No implementation stubs in Phase 3 sources. |
| Content counts | explicit assertions | **PASS** | `src/data/__tests__/platformCatalog.test.ts:76-124,165-175` (7 tracks / 53 lessons / 16 labs / 48 primitives / 8 blogs); `src/data/__tests__/encyclopedia.test.ts:106-115,147`; `src/data/contentSummary.ts:13-47`. |
| Progress / migration / tombstones | store + tests | **PASS** | `src/store/backup/registry.ts:74-84,118-147,534-536`; `src/store/backup/tombstones.test.ts:99-146`; `src/store/backup/legacyMigration.test.ts:31-105`; `src/store/useLearningStore.ts:96-117,135-175`. |
| Build / Playwright / perf harness | `npm run build`, `test:e2e`, perf harness | **NOT RUN BY REVIEWER** | QA-owned; deliberately not executed. This is a deferral, not a pass. |

---

## 2. Rejected findings re-verified

| Prior ID | Status | Implementation evidence (exact file:line) | Reversion-sensitive test evidence |
|---|---|---|---|
| **A-01** — false-green posture from disconnected controls | **FIXED** | `src/engine/securitySimulation.ts:459-486` (`findShieldOnPath` takes `allowVirtualShields`; virtual credit disabled for audits at `:484`), `:493-501` (`TraversalConfig.allowVirtualShields`), `:506-646` (shared `simulateTraversal`), `:648-666` (`runAttackProfile` keeps `allowVirtualShields: true` for playback), `:668-755` (new exported `checkPathDefense()`, no virtual fallback, requires `result.overall === 'blocked' && blockLayer?.shield` at `:731`), `:757-776` (residual risk from the same traversal). `src/engine/cveScanner.ts:1081-1094` builds one canonical directed topology; `:1101-1138` zero-trust checks call `checkPathDefense`; `:1140-1180` CVE badges use `checkPathDefense({ targetNodeId: node.id, ... })`, `mitigatedByTopology = verdict.passed`; `:1182-1222` STRIDE breakdown uses the same verdicts; `:1263-1270` score derives from those path-verified checks. UI consumes these values at `src/components/security/SecurityHubContent.tsx:209,218-219,325,567,612,650-651`. | `src/engine/__tests__/cveAndPlugins.test.ts:444-516`: `:464` off-path WAF → `passed:false`, `mitigatedByTopology:false`, score < 80; `:483` correctly ordered WAF → blocked at `waf-perimeter`, residual `none`; `:502` WAF after DB not credited; `:512` presence-only/no edges stays false. Reverting to the old `resourceIds.has(...)` presence logic would flip `:468`/`:514` to `true` and fail. |
| **A-02** — custom CVE feed lacked private-network bound | **FIXED** | `src/engine/cveScanner.ts:110-121` blocked hostnames, `:125-149` IPv4 ranges (loopback/RFC1918/link-local/metadata/CGNAT/reserved), `:151-195` IPv6 ranges incl. IPv4-mapped, `:198-216` exported `isBlockedCveFeedHost()`, `:229-242` `normalizeCveFeedUrl()` rejects blocked hosts at `:237`, `:244-270` browser-only bounded DoH preflight (`assertPublicDnsHost`, cases `A`/`AAAA`, fail-closed on any non-ok response or private answer), `:871-903` every request/hop calls the preflight at `:879-882` and re-validates the redirect target at `:893-895`. | `src/engine/__tests__/cveAndPlugins.test.ts:397-416` rejects http, localhost, 127/8, 10/8, 172.16/12, 192.168/16, 169.254 metadata, IPv6 loopback/ULA, metadata DNS name, plus `LOCALHOST.` and `::ffff:127.0.0.1`; `:418-428` private custom feed → `fetchSpy` never called and curated fallback returned; `:430-441` redirect to metadata host is rejected with only one fetch. Reverting `isBlockedCveFeedHost()` or the redirect re-check fails these tests. |
| **C-01** — only 6/16 labs enforced trajectory | **FIXED** | `src/types/challenges.ts:62-74` `requireTrajectory: z.literal(true).default(true)`, `:107-138` `GuidedLabSchema` default `true` at `:134`; `src/engine/labGrading.ts:156-188` `trajectoryVerified()` now takes `requiredRps` and requires the recovered sample to still serve target load at `:179-183`; `:204-264` unconditional `needsTrajectory = policyFor(...) === "full"` at `:247` and `hasTrajectory` at `:248`; `:267-289` failure pushed at `:286-288`. `src/data/guidedLabs.ts` now has **16/16** `requireTrajectory: true` and **16/16** `kind: "chaos"` stages (verified by full-file scan; representative `:20-22,81` and `:916-918,935`); no `requireTrajectory: false` remains. | `src/engine/__tests__/labGrading.test.ts` now has **12 tests**: `:103-124` enforces a high lab's `targetRps`; `:151-161` topology/chaos/review all fail on steady-state-only evidence; `:163-168` recovered-but-empty load fails; `:170-182` multiplier widens breach threshold. `src/data/__tests__/guidedLabs.test.ts:194-217` asserts every lab has `requireTrajectory === true`, at least one chaos stage with rules, no graded rule with `evidencePolicy: "structural"`, and that schema rejects `requireTrajectory: false`. Reverting any of these flips a test to red. |

### Owner B contract unchanged

The 7-profile API consumed by the red-team panel is intact: `src/engine/securitySimulation.ts:20-27` (profile IDs), `:40-111` (profiles), `:113-115` (`ATTACK_PROFILE_IDS`), `:285-305` (`SHIELDS_BY_PROFILE`, `PROFILE_BEHAVIOR`), `:648-666` (`runAttackProfile` signature and virtual-shield behavior), `:782-784` (`isAttackBlockedAfterMitigation`). Consumer: `src/components/canvas/redTeamIntegration.ts:17-27`. `src/engine/__tests__/securitySimulation.test.ts:48-97` still asserts exactly seven layers/profiles, determinism and compromise for every profile; `src/components/canvas/__tests__/redTeamIntegration.test.ts:48-86` still runs all seven against a custom canvas topology. No Owner B blocker or regression.

---

## 3. Review-plan checklist — all items still hold

| Area | Checklist item | Verdict | Exact file:line evidence |
|---|---|---|---|
| Security visualizer | Seven layers with correct threat/control semantics | **PASS** | `src/data/securityLayers.ts:9-16,25-75`; `src/components/security/DefenseDepthVisualizer.tsx:63-90,241-283`; `src/components/platform/player/SecurityAndNotes.tsx:83-95`; tested at `securitySimulation.test.ts:48-58`. |
| Security visualizer | Every attack profile deterministic through correct layers | **PASS** | `securitySimulation.ts:20-27,40-111,295-305,506-646,648-666`; all 7 profiles at `securitySimulation.test.ts:75-97`; ordering/block-layer cases at `:100-188`. |
| Security visualizer | Prevention switches block at expected layer/status, update blast radius | **PASS** | `DefenseDepthVisualizer.tsx:159-175,295-310`; `securitySimulation.ts:459-486,506-646`; tests `securitySimulation.test.ts:100-118,118-122,155-162,179-188`. |
| Security visualizer | Payload/trace inspector, code pattern, residual risk, illustrative labeling | **PASS (caveat)** | `DefenseDepthVisualizer.tsx:315-321,340-349,271-277`; explicit "Illustrative payload"/"Demo model only" at `RedTeamPanel.tsx:134,284,380`; residual-risk logic `securitySimulation.ts:450-453` and tests `securitySimulation.test.ts:165-197`. Caveat: the hub visualizer does not itself repeat the "illustrative" label; the red-team panel does. |
| Security visualizer | Canonical primitive IDs + typed edge metadata replace STRIDE assumptions | **PASS** | `src/engine/threatModel.ts:74-91,43-54,117-156,159-203`; tests `threatModel.test.ts:81-167`. |
| Security visualizer | Directed-path/control-ordering evaluation prevents disconnected false-green | **PASS** | A-01 evidence above: `securitySimulation.ts:459-486,506-646,668-755`; `cveScanner.ts:1081-1278`; tests `cveAndPlugins.test.ts:444-516`. |
| Security visualizer | Custom CVE feed HTTPS/private/redirect/byte/record/string bounds | **PASS (caveat)** | A-02 evidence above; bounds also at `cveScanner.ts:90-99`, `:696-716` (bytes), `:790-792` (records), `:119-121,408-409` (strings); tests `cveAndPlugins.test.ts:313-441`. Caveat: browser-only DoH preflight is not exercised by Vitest (see §4). |
| Canvas red team | Same profiles against custom topologies | **PASS** | `RedTeamPanel.tsx:88-92`; `useCanvasRedTeam.ts:66-91`; `redTeamIntegration.ts:70-94`; test `redTeamIntegration.test.ts:48-86`. |
| Canvas red team | Unprotected edges and required defenses from real paths | **PASS** | `redTeamIntegration.ts:147-198,211-242`; UI `RedTeamPanel.tsx:314-361`; tests `redTeamIntegration.test.ts:89-116,169-187`. |
| Canvas red team | Post-mitigation neutralization verified, not just installed | **PASS** | `redTeamIntegration.ts:325-410`; `useCanvasRedTeam.ts:119-168`; test `redTeamIntegration.test.ts:118-167`. |
| Canvas red team | No structural node mutation at tick rate; Space/share intact | **PASS (caveat)** | `useCanvasRedTeam.ts:1-12,44-64,71-112`; `ResourceNode.tsx:305`; `useSimStore.ts:51-52,293`; Space pause/resume `FloatingToolbar.tsx:477,479,607` and `CleanWorkspaceShell.tsx:854-865`; share codec `FloatingToolbar.tsx:334` / `CleanWorkspaceShell.tsx:141`; panel wiring `FloatingToolbar.tsx:777,781`, `CleanWorkspaceShell.tsx:1227`. Caveat: assertions in `floatingToolbarTransport.test.ts:10-53` and `redTeamIntegration.test.ts:189-235` are source-text-only. |
| War room / labs | Four incidents with deterministic lifecycle, elapsed time, targets, invariants, bounded mitigations, budget, recovery, postmortem | **PASS** | `src/data/warRoomIncidents.ts:11-312,314-316`; `src/types/challenges.ts:219-261`; `src/engine/incidentCore.ts:104-274,276-308,310-353`; `WarRoom.tsx:268-385`; tests `incidentCore.test.ts:49-200`. |
| War room / labs | Closing stops scenario-owned timers/chaos explicitly | **PASS (caveat)** | `WarRoom.tsx:113-126,145-169,210-215`; `incidentCore.ts:255-274`; test `incidentCore.test.ts:161-172`. Caveat: no component-level close test. |
| War room / labs | All 16 labs enforce target load, achieved RPS, evidence, trajectory, SLO duration | **PASS** | C-01 evidence above; `labGrading.ts:224-289`; `types/challenges.ts:62-74,107-138`; `guidedLabs.ts` 16/16 chaos + trajectory; tests `labGrading.test.ts:103-124,151-182` and `guidedLabs.test.ts:186-217`. |
| War room / labs | Configurable chaos matches lab prose | **PASS (caveat)** | `types/challenges.ts:76-94,117-129`; `GuidedLabRunner.tsx:111-124,177-179,215-219`; `LabWorkspace.tsx:429-450`; every lab now has a chaos stage (16/16). Caveat: `guidedLabs.ts:383` still says "50x for 3 minutes" while that lab's knob is ×1/180s, and `GuidedLabRunner.tsx:112` hardcodes `cache_flush` for chaos stages; not a blocker because the knob/duration are enforced and duration matches. |
| War room / labs | Curveballs mutate constraints and re-grade | **PASS** | `src/engine/labCurveballs.ts:60-136`; `LabWorkspace.tsx:174-203,528-569`; tests `labCurveballs.test.ts:22-71`. |
| War room / labs | Three reference diffs are real topology comparisons | **PASS** | `src/engine/referenceTopologyDiff.ts:107-146,149-202,208-242`; `LabWorkspace.tsx:198-203,541-558`; tests `referenceTopologyDiff.test.ts:27-76`. |
| War room / labs | Lab progress hydrates on direct index/brief visits | **PASS (caveat)** | `useLearningStore.ts:135-175,187-212`; `LabsPageContent.tsx:184-185,255`; `LabWorkspace.tsx:149-155,205-219,423-427`; tests `learningHydration.test.ts:28-85`. Caveat: `LabBrief.tsx:45-46` reads progress without a `hydrated` gate, so a direct brief visit can briefly show "Start" before the deferred hydration resolves. |
| Regression / safety | TypeScript, lint, Vitest | **PASS** | Gate table §1. |
| Regression / safety | Static export, CSS, client directives, nodeTypes, typed props, no legacy imports, no browser globals, no stubs | **PASS** | Gate table §1. |
| Regression / safety | 7 tracks / 53 lessons / 16 labs / 48 primitives / 8 blogs preserved; progress/migration/tombstones intact | **PASS** | Gate table §1; lab IDs pinned at `guidedLabs.test.ts:147-166`. |

---

## 4. Residual evidence caveats (non-blocking)

- The browser-only DoH preflight (`cveScanner.ts:244-270`) returns early in Node (`cveScanner.ts:250`), and `cveAndPlugins.test.ts` contains no `window` stub for `dns-query`. Vitest therefore does not exercise mediated-host DNS resolution in the browser path; QA should confirm it in-browser. The literal-host guard and redirect re-check are fully tested, so this is defense-in-depth coverage, not a blocker.
- `floatingToolbarTransport.test.ts:10-53` and `redTeamIntegration.test.ts:189-235` read source text as strings. They would fail on revert but do not prove runtime behavior; QA should exercise Space/share/red-team panel in the browser.
- No component-level tests mount `DefenseDepthVisualizer`, `SecurityHubContent`, `RedTeamPanel`, `WarRoom`, `LabWorkspace` or `GuidedLabRunner`; UI wiring is verified by source inspection plus passing engine/store tests.
- The security-hub visualizer's payload/code block (`DefenseDepthVisualizer.tsx:315-321`) lacks the visible "illustrative" label present in `RedTeamPanel.tsx:284,380`.
- Lab prose/chaos-kind coupling remains loose (`guidedLabs.ts:383` vs `GuidedLabRunner.tsx:112`); duration and schema bounds are enforced.

None of these are equivalent to the previously rejected blockers: all three blockers now have implementation evidence and tests that fail on reversion.

---

## 5. Final decision

**Decision: APPROVE.**

Three prior blockers — **A-01**, **A-02**, **C-01** — are fixed and verified. No new blockers were introduced; Owner B's red-team contract and Phase 2 invariants remain intact. **Phase 3 QA may begin now.** Static build, Playwright suites and the performance harness were not run by the reviewer and remain QA-owned; no build or timing artifacts were produced here.
