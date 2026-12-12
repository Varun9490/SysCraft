# Phase 3 DELTA Review — REG-01 / REG-02 (SysCraft)

**Date:** 2026-11-29
**Reviewer:** Phase 3 DELTA reviewer (source-only, read-only on all source/test/config/report files)
**Scope:** only the two QA-regression fixes and their new tests — `src/components/labs/WarRoom.tsx`, `src/components/security/DefenseDepthVisualizer.tsx`, `src/components/labs/__tests__/warRoomAccessibility.test.ts`, `src/components/security/__tests__/defenseDepthVisualizer.test.ts`. This document is the **only** file written by this review.

**Method / deferral:** no `build`, Playwright, perf harness or Vitest command was executed by this reviewer (the orchestrator is running the gates and host contention would corrupt results). Every verdict below is derived from direct source inspection with exact `file:line` evidence; gate numbers are the orchestrator-reported results, explicitly labelled as such.

## Decision: APPROVE

No blocking finding. REG-01 and REG-02 are both genuinely fixed, each with a new reversion-sensitive regression guard; `tests/e2e/**` was not modified; previously approved Phase 3 behavior and all Phase 2 invariants remain intact; no new stub was introduced.

---

## 1. Orchestrator gate table (reported; not re-run by reviewer)

| Gate | Reported result | Reviewer stance |
|---|---|---|
| `npx tsc --noEmit` | clean | Reported PASS; not re-run |
| `npm run lint` | 0 errors (1 out-of-scope warning) | Reported PASS; not re-run |
| Vitest | 79 files / 830 tests | Reported PASS; includes the 2 new test files (7 new tests) |
| `npm run build` | 516 pages | Reported PASS; not re-run |
| `npx playwright test` | 112 passed / 0 failed / 5 skipped | Reported PASS — this is the gate REG-01 previously failed 3× |
| REG-02 React #418 reduced-motion pass | no page errors reported | Reported PASS; source-fix verified in §2 |

Note: the prior baseline was 77 files / 823 tests (`phase-3-review.md:18`). The reported 79 / 830 is +2 files / +7 tests, exactly the two new test files (2 tests + 5 tests).

---

## 2. Mandated delta verification

### REG-01 — War Room dialog accessible name

| # | Item | Verdict | Exact evidence |
|---|---|---|---|
| V1 | Dialog `aria-label` restored to exact test contract | **PASS** | `src/components/labs/WarRoom.tsx:231-233`: `role="dialog"`, `aria-modal="true"`, `aria-label="Incident arena"`. Consumer contract is `tests/e2e/labs-warroom.spec.ts:35`: `page.getByRole('dialog', { name: 'Incident arena' })`. The QA runtime report that motivated the fix (`docs/overhaul/qa/phase-3-qa-runtime.md:5,127-130`) recorded `0` matches for that name under `src/`; a fresh `src/**/*.tsx` grep now returns the literal `Incident arena` exactly once, at `WarRoom.tsx:233`. |
| V2 | Visible branding unchanged | **PASS** | No visible copy was renamed to the accessible name. The visible "War room" branding remains at `WarRoom.tsx:251` (`aria-label="Choose war room incident"`), `:263` (`aria-label="Close war room"`), `src/components/labs/LabsPageContent.tsx:105` ("Exit war room"), `src/components/nav/LabsAnchor.tsx:20` and `src/components/nav/SiteFooter.tsx:21`. The only `Incident arena` string under `src/` is the dialog's `aria-label` (`WarRoom.tsx:233`); feature copy such as `WarRoom.tsx:339` ("Start incident — chaos injects immediately") and `:263` ("Close war room") is untouched. |
| V3 | New Vitest guard pins both the name and the absence of the old label | **PASS** | `src/components/labs/__tests__/warRoomAccessibility.test.ts:16-19` asserts `/role="dialog"[\s\S]{0,200}aria-label="Incident arena"/` **and** `not.toContain('aria-label="War room"')`. Reverting `WarRoom.tsx:233` to the old value fails both assertions. |
| V4 | Both arena entry points route through that dialog | **PASS** (see non-blocking N1) | `src/components/games/IncidentArena.tsx:17` renders `<WarRoom open={open} onClose={onClose} />` (asserted at `warRoomAccessibility.test.ts:21-27`); `src/components/labs/LabsPageContent.tsx:99` renders `<WarRoom open={arenaOpen} onClose={...} />` for `/labs?mode=war-room`, exercised by the unchanged `tests/e2e/labs-warroom.spec.ts:33-46`. Both entry points share the single fixed `WarRoom` dialog, so both emit `Incident arena`. |
| V5 | `tests/e2e/**` untouched | **PASS** | `git status --short -- tests/e2e` and `git diff -- tests/e2e` both produced empty output. The certification spec at `tests/e2e/labs-warroom.spec.ts:35` remains the authoritative, unedited contract. |

### REG-02 — `/security` reduced-motion hydration (#418)

| # | Item | Verdict | Exact evidence |
|---|---|---|---|
| V1 | `useSyncExternalStore` with a stable server/hydration snapshot | **PASS** | `DefenseDepthVisualizer.tsx:8` imports `useSyncExternalStore`; `:41` defines the module-stable `NOOP_SUBSCRIBE`; `:50-57` defines `useHydratedReducedMotion()` with `getSnapshot = () => preference` and `getServerSnapshot = () => false`. A boolean server snapshot is value-stable, so SSR and the first client (hydration) render both resolve to `false`; React adopts the live preference only after hydration. This removes the exact mismatch reported at `docs/overhaul/qa/phase-3-qa-runtime.md:6,136` (SSR `Play attack` vs reduced-motion client `Show final frame`). |
| V2 | Button label contract | **PASS** | `DefenseDepthVisualizer.tsx:252`: `{playing ? 'Pause' : reduce ? 'Show final frame' : 'Play attack'}`. Because `reduce` comes from `useHydratedReducedMotion()` (`:130`, `:84`), both SSR and first client render emit `Play attack`; reduced-motion users see `Show final frame` only post-mount. |
| V3 | Reduced motion switches label only after mount; static final-frame playback + manual controls preserved | **PASS** | `:144-156` gates the animation interval on `!reduce`, so reduced motion never animates; `:170-173` `handlePlay` sets `step` to `SECURITY_LAYERS.length` and `playing` to `false` when `reduce`, i.e. jumps directly to the static final frame; `:175-180` `handleReset` and `:158-163` profile switching remain intact. No state-update-in-effect cascade was introduced. |
| V4 | Five new tests, including stable SSR label for both preference values and post-mount switching | **PASS** | `src/components/security/__tests__/defenseDepthVisualizer.test.ts`: `:103-113` `it.each([true, false])` asserts `Play attack` and no `Show final frame` with `mounted = false` for **both** preference values (2 tests); `:115-123` asserts `Play attack` before mount then `Show final frame` (and no `Play attack`) after mount; `:125-132` keeps `Play attack` after mount when motion is allowed; `:134-146` asserts reduced-motion click leaves `step = SECURITY_LAYERS.length`, `playing = false`, with `Reset` still present (static final frame + manual control). Total = **5 tests**. The mock at `:39-44` selects `getServerSnapshot` while `mounted === false` and `getSnapshot` after, faithfully modeling React's hydration boundary. |
| V5 | No module-scope browser API; `'use client'` intact; no other hydration-sensitive `useReducedMotion()` render in the changed file | **PASS** | `DefenseDepthVisualizer.tsx:1` is `'use client';`. Lines `:3-42` contain only imports, `EMPTY_TOPOLOGY`, `STEP_MS`, `NOOP_SUBSCRIBE`, constants and pure helpers — no `window`/`document`/`localStorage`/`navigator`/`AudioContext` at module scope (grep over the file: 0 hits). The only `useReducedMotion()` invocation is `:51` **inside** `useHydratedReducedMotion()`; `:84` and `:130` consume the safe wrapper, never the raw hook in a render path. |
| V6 | War Room's browser use remains guarded | **PASS** | `WarRoom.tsx:1` is `'use client';`; the only `window`/`localStorage` access is inside functions at `:52-53` (guarded by `typeof window === "undefined"` / `typeof window.localStorage === "undefined"`) and `:64-65` (guarded by `typeof window !== "undefined"`). No module-scope browser API, no new stub markers (`TODO`/`FIXME`/`placeholder`/`not implemented`) in any changed file. |

---

## 3. Previously approved Phase 3 behavior — still intact

| Behavior | Verdict | Exact evidence |
|---|---|---|
| 7 attack profiles | **PASS** | `src/engine/securitySimulation.ts:20-27` (`AttackProfileId`), `:42,52,62,72,82,92,102` (credential-stuffing, SQL injection, DDoS, token theft, dependency confusion, prompt injection, data exfiltration), `:113` (`ATTACK_PROFILE_IDS`), `:285` (`SHIELDS_BY_PROFILE`); UI enumeration at `DefenseDepthVisualizer.tsx:239-244`. No profile was added/removed by this delta. |
| Path-aware defense + CVE guards | **PASS** | `securitySimulation.ts:459-486` (`findShieldOnPath`, virtual-credit flag at `:466,484`), `:500-507` (`TraversalConfig`), `:565-572` (shared traversal), `:693-769` (`checkPathDefense`, virtual shields forced off at `:726,769`); consumers `src/engine/cveScanner.ts:1111,1159,1189,1217`; feed bounds `cveScanner.ts:199,229,237,267,875,893,921`. Untouched by this delta. |
| War-room incidents | **PASS** | `src/data/warRoomIncidents.ts:13,88,163,238` (four named incidents with bounded mitigations at `:30-54,105-129,180-204,255-279`); lifecycle `src/engine/incidentCore.ts` as recorded at `phase-3-review.md:61-62`; rendered at `WarRoom.tsx:268-385`. The delta changed only the dialog's accessible name (`WarRoom.tsx:233`). |
| 16-lab trajectory grading | **PASS** | `src/data/guidedLabs.ts` has **16/16** `gradingPolicy.requireTrajectory: true` (e.g. `:22,124,227,251,275,299,323,427,560,584,609,752,776,800,825,928`) and **16/16** chaos stages (`:81,184,234,258,282,306,383,496,567,591,689,759,783,807,885,935`); enforcement in `src/engine/labGrading.ts:163-188` (`trajectoryVerified` with `requiredRps` at `:167,182`), `:247-248` (unconditional full-policy trajectory), `:286-288` (failure push). Schema default at `src/types/challenges.ts:62-74,107-138`. |

## 4. Phase 2 invariants — untouched and verified

| Invariant | Evidence | Status |
|---|---|---|
| Static export + unoptimized images | `next.config.ts:4` (`output: "export"`), `:6` (`unoptimized: true`) | OK |
| React Flow CSS imported | `src/app/layout.tsx:3` | OK |
| Client-only canvas boundary (`ssr: false`) | `src/components/workspace/CleanWorkspaceLoader.tsx:6-9`; `src/components/labs/LabsPageContent.tsx:86-92`; loading boundary at `src/app/page.tsx:9-19` composed via loaders | OK |
| `'use client'` on changed components | `WarRoom.tsx:1`, `DefenseDepthVisualizer.tsx:1` | OK |
| `nodeTypes` at module scope / typed props / no legacy import | `src/components/canvas/SysCraftCanvas.tsx:35,229`; `ResourceNode.tsx:304` (`NodeProps<Node<ResourceNodeData>>`); zero `from "reactflow"` imports | OK |
| No module-scope browser API in changed files | `WarRoom.tsx:52-65` guarded; `DefenseDepthVisualizer.tsx:1-42` clean | OK |
| No new stubs | grep for `TODO`/`FIXME`/`placeholder`/`not implemented`/`Add remaining items here` in both changed files and both new tests: 0 matches | OK |
| Perf/telemetry separation (60 Hz rAF + `simSnapshotRef`, selective subscription, geometry-only Rough memo) | Anchors unchanged at `TrafficParticleLayer.tsx:558-581`, `ResourceNode.tsx:304-341` per `phase-2-delta-review-3.md:24,60-67`; not touched by this delta | OK |

---

## 5. Finding table

| ID | Severity | File:line | Finding | Required action |
|---|---|---|---|---|
| — | **Blocking** | — | **None.** Both regressions are fixed with source and regression evidence (§2). Phase 2 invariants and Phase 3 behavior remain intact. | No blocking owner routing. |
| N1 | Low (informational, test-name precision) | `warRoomAccessibility.test.ts:21-27`; `LabsPageContent.tsx:99`; `tests/e2e/labs-warroom.spec.ts:35` | The second Vitest case is titled "routes **both** arena entry points through that dialog" but its only assertion reads `IncidentArena.tsx:17`. The other entry (`/labs?mode=war-room` at `LabsPageContent.tsx:99`) is covered by the untouched Playwright spec, and both render the same fixed `WarRoom`, so there is **no coverage gap** — the title simply overstates what the single static assertion checks. | Non-blocking: optionally add a `LabsPageContent.tsx` source assertion (`<WarRoom open={arenaOpen}`) or reword the test title. |
| N2 | Low (informational, test fidelity) | `defenseDepthVisualizer.test.ts:7-8,39-44,115-123` | The hydration boundary is simulated by flipping a mock `hooks.mounted` flag rather than performing a real React hydration; it is a source-contract guard, not a browser-level proof. Runtime behavior is covered by the orchestrator's Playwright reduced-motion pass reported in §1. | Non-blocking: no action needed for certification; a jsdom/browser mount test could be added later. |

---

## 6. Final decision

**Decision: APPROVE.**

REG-01 is closed by restoring the exact accessible name at `src/components/labs/WarRoom.tsx:233` while leaving all visible "War room" branding intact and leaving `tests/e2e/**` untouched; the new Vitest guard (`warRoomAccessibility.test.ts:16-19,21-27`) fails on reversion. REG-02 is closed by routing reduced motion through `useSyncExternalStore` with a `false` server snapshot (`DefenseDepthVisualizer.tsx:41,50-57`), so SSR and first client render both emit `Play attack` (`:252`) and the `Show final frame` label appears only post-mount, with static final-frame playback and manual controls preserved (`:144-180`); five new tests cover both preference values, the mount transition and playback behavior. No blocker was introduced; all previously approved Phase 3 behavior (7 profiles, path-aware defense/CVE guards, four war-room incidents, 16-lab trajectory grading) and all Phase 2 invariants remain intact; no new stubs.

**Phase 3 QA certification may be finalized.** This conclusion relies on the orchestrator-reported gates in §1 (TypeScript clean, 0 lint errors, 79/830 Vitest, 516-page build, 112 passed / 0 failed / 5 skipped Playwright); the reviewer did not re-run any gate or harness, so no build/timing artifact was produced here.
