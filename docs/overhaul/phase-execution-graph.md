# SysCraft Overhaul — Phase Execution Graph

Baseline: `d9811899ed2147c2b353403a49c8ed1cc997229c`  
Implementation model: `opencode-go/hy4-flash-free`  
Gate order: **Implementation → Perfection Review → Exhaustive QA → next phase**

```mermaid
flowchart TD
  P0[Phase 0\nAudit + file ownership] --> P1[Phase 1\nSaaS shell + landing]
  P1 --> R1[Review 1]
  R1 --> Q1[QA 1]
  Q1 --> P2[Phase 2\nMastery + simulation]
  P2 --> R2[Review 2]
  R2 --> Q2[QA 2]
  Q2 --> P3[Phase 3\nSecurity + labs]
  P3 --> R3[Review 3]
  R3 --> Q3[QA 3]
  Q3 --> P4[Phase 4\nRecall + BYOK]
  P4 --> R4[Review 4]
  R4 --> Q4[QA 4]
  Q4 --> P5[Phase 5\nFinal certification]
```

## Ownership rules

- Builders edit only their assigned files; shared interfaces are agreed before parallel work starts.
- Existing untracked files are treated as potential user work: inspect and preserve them unless their assigned owner has a concrete reason to change them.
- Every new `src/components/**/*.tsx` file starts with `'use client';`.
- Browser APIs stay inside effects or explicit `typeof window !== 'undefined'` guards.
- Interactive canvas/simulation code loads through a Client Component `next/dynamic(..., { ssr: false })` boundary.
- Builders run `npx tsc --noEmit` before handing off.
- Phase 1 QA establishes a real Playwright project (`playwright.config.ts`, `tests/e2e/**`, `test:e2e` script); later phases expand it.
- Reviewers and QA write only their assigned report files; implementation fixes return to the original builder.

---

## Phase 1 — SaaS shell and interactive landing

| Owner | Files to create/modify | Deliverable |
|---|---|---|
| UI & Motion / Design System | `src/app/globals.css`, `tailwind.config.ts`, `src/components/shell/ThemeBridge.tsx`, `src/store/useCanvasPrefsStore.ts`, `src/components/ui/AnimatedSection.tsx`, `src/components/ui/motion.tsx`, `src/components/ui/motion/primitives.tsx` | Semantic dark/light tokens, WCAG-safe contrast, focus/color-scheme tokens, reduced-motion-safe legacy primitives |
| UI & Motion / Shell & Navigation | `src/app/layout.tsx`, `src/components/platform/shell/PlatformRuntime.tsx`, `src/components/nav/SiteChrome.tsx`, `SiteHeader.tsx`, `SiteFooter.tsx`, `src/components/nav/ExplorePopover.tsx`, `LabsAnchor.tsx`, `src/components/platform/shell/UtilityDock.tsx`, `CommandPalette.tsx`, `canvasActions.ts`, `searchIndex.ts`, `src/components/workspace/CleanWorkspaceShell.tsx`, `src/components/labs/LabsPageContent.tsx` | Five-anchor IA, Explore popover, nested Library → Archive, one route-aware palette, focusable skip target, repaired dock/footer copy |
| Performance & Search Data | `src/learning/platform/storage.ts`, `src/content/platform/registry.ts`, `src/components/platform/shell/searchCatalog.ts`, `src/components/platform/shell/searchIndex.ts` *(existing untracked)*, `src/components/platform/shell/canvasActions.ts` *(existing untracked)*, `src/components/platform/shell/platformRoutes.ts`, `src/components/landing/TrackShowcase.tsx`, `src/components/landing/ResumePill.tsx`, `src/components/platform/player/PathsIndex.tsx`, lightweight catalog module *(new)* | Remove full curriculum registry from the global client graph while preserving instant fuzzy search, learner migration, track summaries, and resume fallback |
| UI & Motion / Landing & Onboarding | `src/app/page.tsx`, `src/components/landing/Hero.tsx`, `src/components/landing/HeroCanvasLoader.tsx` *(new)*, `src/components/landing/LessonAnatomy.tsx`, `ConceptRegistersContent.ts`, `SkillTriage.tsx`, `LiveSystemStrip.tsx`, `src/data/skillTriage.ts`, `src/store/useSkillTriageStore.ts` | Static server shell with client-only hero, four-register live preview, dismissible/persistent skill triage |
| Simulation & Canvas / Hero | `src/components/platform/hero/HeroMiniCanvas.tsx`, `heroModel.ts` *(new)*, `src/components/ui/telemetry/Sparkline.tsx`, hero model tests | Live p50/p99/error/RPS sparklines; Spike / Kill / Attack → Inspect → Apply Fix → Stabilize → Reset; offscreen pause and accessible announcements |

**Gate:** Review 1 → QA 1.

---

## Phase 2 — Noob-to-Pro mastery and next-generation canvas

| Owner | Files to create/modify | Deliverable |
|---|---|---|
| Curriculum & Mastery | `src/components/learning/MasteryDepthDial.tsx` *(new)*, `src/components/platform/player/LessonPlayer.tsx`, `src/components/wiki/ConceptReader.tsx`, `src/components/wiki/PrimitivesBrowser.tsx`, `src/learning/platform/types.ts`, `src/learning/platform/storage.ts`, mastery content/adapters *(new)* | Persistent Noob → Builder → Senior → Pro depth across active lessons, concepts, and primitives; migrated preference/progress state |
| Curriculum & Mastery | `src/components/learning/ConceptFanout.tsx` *(new)*, `src/components/learning/FanoutCompare.tsx` *(new)*, `src/components/learning/ScaleScrubber.tsx` *(new)*, `src/components/topics/simCore.ts`, `src/components/topics/TopicSimulator.tsx`, `src/components/topics/predictionSpec.ts`, `src/data/topics.ts`, `src/data/topicExperiments.ts`, `src/engine/scaleModel.ts` *(new)* | Fanout-on-write/read/hybrid explorers and 100 → 100M DAU scrubber with deterministic saturation math |
| Simulation & Canvas / Core DVR | `src/types/simulation.ts`, `src/workers/simulation.worker.ts`, `src/engine/simulationCore.ts`, `src/engine/traceGenerator.ts`, `src/store/useSimStore.ts`, `src/engine/simulationHistory.ts` *(new)*, `src/components/telemetry/TimeTravelScrubber.tsx`, `src/components/telemetry/PacketXRayDrawer.tsx` *(new)*, `src/components/canvas/TrafficParticleLayer.tsx`, `src/components/telemetry/PostMortemModal.tsx`, workspace transport controls | State-retaining pause/resume, custom-resource worker metadata, honest metric semantics, global scale factor, deterministic 300-tick DVR, packet X-Ray, fault markers, bounded particle work |
| Simulation & Canvas / FinOps & Exchange | `src/engine/costModel.ts` *(new)*, `src/components/telemetry/FinOpsHud.tsx` *(new)*, `src/components/canvas/CostAnalysisPanel.tsx`, `src/store/canvasPersistence.ts`, `src/components/share/ShareViewer.tsx`, `src/components/canvas/FloatingToolbar.tsx`, `src/engine/iacCompiler.ts`, `src/engine/designDoc.ts` *(new)*, `src/components/studio/IaCExportModal.tsx`, `src/components/platform/settings/LearnerDataPanel.tsx` | One cost/token model, bounded LZ-string sharing, deterministic Mermaid design-doc export, individual canvas JSON round trip |
| Local-First Data | `src/store/backup/schema.ts`, `src/store/backup/validation.ts`, `src/store/backup/browserDatabase.ts`, `src/store/db.ts`, `src/components/settings/SettingsPanel.tsx`, `public/sw.js`, owned-key/deletion registry *(new)* | Per-key validation, explicit merge/replace restore, conflict-safe migration, complete deletion registry, honest wipe failures, WebLLM cache preservation |

**Sequence:** curriculum workstreams run in parallel with the simulation core; FinOps/Exchange starts after the core telemetry and cost-field handoff.  
**Gate:** Review 2 → QA 2, including a 200-node/400-edge performance check.

---

## Phase 3 — Defense-in-depth visualizer, red team, and signature labs

| Owner | Files to create/modify | Deliverable |
|---|---|---|
| Security & Breach | `src/data/securityLayers.ts` *(new)*, `src/engine/securitySimulation.ts` *(new)*, `src/engine/threatModel.ts`, `src/engine/cveScanner.ts`, `src/components/security/DefenseDepthVisualizer.tsx` *(new)*, `src/components/security/SecurityHubContent.tsx`, `src/components/studio/ThreatModelPanel.tsx`, `src/app/security/page.tsx`, lesson security-panel integration | Canonical IDs and edge security metadata, path-aware posture, bounded feeds, seven animated layers, attack playback, payload/blast-radius inspector, prevention shields, exact block status and residual risk |
| Security & Breach / Canvas | `src/components/canvas/RedTeamPanel.tsx` *(new)*, `src/components/workspace/CleanWorkspaceShell.tsx`, `src/components/canvas/FloatingToolbar.tsx`, `src/engine/threatModel.ts` | Attack profiles against custom topologies; defensive primitive wiring neutralizes attacks |
| Curriculum & Labs | `src/types/challenges.ts`, `src/data/guidedLabs.ts`, `src/data/warRoomIncidents.ts` *(new)*, `src/engine/incidentCore.ts` *(new)*, `src/components/labs/WarRoom.tsx` *(new)*, `src/components/labs/LabWorkspace.tsx`, `src/app/labs/page.tsx`, `src/components/games/GuidedLabRunner.tsx`, `src/components/games/IncidentArena.tsx`, `src/store/useLearningStore.ts`, lab curveball/reference-diff modules *(new)* | Enforced target load and evidence grading, configurable chaos, hydrated progress, deterministic incident lifecycle/scoring, four War Room incidents, bounded mitigations, postmortems, curveballs, reference topology diffs |

**Gate:** Review 3 → QA 3.

---

## Phase 4 — Spaced repetition and optional BYOK critic

| Owner | Files to create/modify | Deliverable |
|---|---|---|
| Curriculum & Retention | `src/engine/sm2Scheduler.ts` *(new)*, `src/components/practice/PracticeRunner.tsx`, `src/components/platform/player/QuizDeck.tsx`, `src/components/wiki/ConceptReader.tsx`, `src/store/useLearningStore.ts`, `src/learning/platform/quizSelect.ts`, `src/learning/platform/storage.ts`, `src/app/quiz/page.tsx`, scheduler/migration tests | Hydrate before card creation, preserve both legacy FSRS stores, add local SM-2 scheduling tied to missed concepts, failed SLOs, and breached layers |
| UI & Motion / Privacy | `src/components/workbench/SocraticReviewer.tsx` *(new)*, `src/engine/aiClient.ts`, `src/components/workspace/CleanWorkspaceShell.tsx`, `src/components/privacy/PrivacyPageContent.tsx`, `src/app/privacy/page.tsx`, AI key storage/validation helpers | Disabled-by-default BYOK drawer, direct browser-only invocation, topology-specific Staff questions, bounded config validation, complete optional-network/speech disclosure, graceful errors |

**Gate:** Review 4 → QA 4.

---

## Phase 5 — Final certification

| Owner | Scope |
|---|---|
| Perfection Review | Whole-app cohesion, motion, responsive ergonomics, copy, dead links, TypeScript/lint/build, privacy and regression audit |
| Exhaustive QA | Full Vitest + Playwright matrix, all routes and viewports, storage/security edge cases, reduced motion, console/hydration/network checks, bundle budgets, release headers, final QA certification report |
