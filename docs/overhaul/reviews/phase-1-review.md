# Phase 1 Perfection Review

**Decision: APPROVE**

**Baseline:** `d9811899ed2147c2b353403a49c8ed1cc997229c`  
**Original review snapshot:** 2026-11-28 15:59 IST  
**Re-review snapshot:** 2026-11-28 16:15 IST  
**Final re-review snapshot:** 2026-11-28 16:26 IST  
**Final confirmation snapshot:** 2026-11-28 16:37 IST  
**Scope:** Complete working tree, including all tracked changes, untracked source, and concurrent shell work. The original nine findings are preserved below. The dated re-review sections record current resolution evidence.

All nine original blockers are now resolved. SN-02 has exact fixed fallback-to-catalogue geometry parity, and LO-03 retains 32/32 shared hero geometry-token parity. TypeScript, lint, and all 420 Vitest tests pass.

No implementation fixes were made. This report is the only file written by the reviewer.

## Gate summary

| Mandatory area | Result | Evidence |
|---|---|---|
| SaaS UI/motion craft | **FAIL** | DS-01, PS-01, LO-01, LO-03 |
| Hero loop | **FAIL** | HS-01, HS-02, LO-03 |
| Four-register preview | **FAIL** | LO-01 |
| Skill triage | **FAIL** | LO-02; persistence, malformed-data handling, cross-tab sync, and non-gating behavior otherwise pass source review |
| Shell/palette | **FAIL** | SN-01, SN-02; exactly one `/canvas` palette, global search coverage, focus return, and hydration-gated canvas requests otherwise pass |
| Performance/regression | **FAIL** | SN-01 route-entry regression; registry isolation and catalog/storage compatibility otherwise pass |
| Technical safety | **PASS** | Static export config, client-only boundaries, client directives, browser-API guards, React Flow invariants, worker/fallback structure, and stub scan |

## Verification commands

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **PASS**, zero errors |
| `npm run lint` | **PASS**, zero errors/warnings |
| `npx vitest run --reporter=dot` | **PASS**, 36 files / 412 tests |
| `git diff --check d9811899ed2147c2b353403a49c8ed1cc997229c` | **PASS**; Git emitted only LF→CRLF advisories |
| Client-directive scan | **PASS**, all 180 `src/components/**/*.tsx` files begin with `'use client';` |
| Changed/untracked source stub scan | **PASS**, 38 source files; no TODO/FIXME/not-implemented markers |
| Static import-graph walk from `src/learning/platform/storage.ts` | **PASS**, 6 local static imports, zero full-platform-registry modules |
| Static import-graph walk from `src/components/platform/shell/PlatformRuntime.tsx` | **PASS**, 23 local static imports, zero full-platform-registry modules |

Vitest emitted the existing non-fatal Vite CJS API deprecation warning. No production build or browser QA was run, as instructed.

## Blocking findings and builder routing

### DS-01 — Semantic accent/failure colors still fail WCAG AA in real consumers

**Owner:** Design System  
**Severity:** Blocker

- `src/app/globals.css:915` sets light-mode `--accent` to `138 101 48` (`#8A6530`). `src/app/globals.css:986-988` applies that color to selected `cmdk` items on `--surface-overlay` (`231 223 209`, `#E7DFD1`). Contrast is **3.98:1**, below the 4.5:1 requirement for the 13px result text in `src/components/platform/shell/CommandPalette.tsx:29`.
- The same light accent on `--surface-raised` (`240 234 223`, `#F0EADF`) is **4.40:1**, still failing normal-text AA for small brass labels such as `src/components/platform/shell/UtilityDock.tsx:51`.
- Dark-mode `--failure` is `190 95 88` (`#BE5F58`) at `src/app/globals.css:67`. It reaches only **3.94:1** on `--surface-raised` and **3.40:1** on `--surface-overlay`. The new 11px active-fault button at `src/components/platform/hero/HeroMiniCanvas.tsx:963-964` composites to approximately **3.85:1** on its layered `bg-app/50 → bg-app-raised/50 → bg-danger/10` background.
- The new `.state-failure` utility at `src/app/globals.css:271-274` is also only **4.00:1** on its own translucent soft surface.

The dark tertiary token was correctly lifted during review and now passes (6.28:1 on ink; 4.59:1 on overlay). The default light CTA also passes at 4.72:1. Those fixes do not resolve the accent-selection and failure-state failures above.

**Required outcome:** Every normal-size semantic/accent text state must reach at least 4.5:1 on its actual surface in both themes, including selected palette rows and active fault states.

### SN-01 — Required Explore hierarchy is incomplete, and existing route entry points regressed

**Owner:** Shell & Navigation  
**Severity:** Blocker

- `src/components/nav/ExplorePopover.tsx:217-224` contains the six requested Explore destinations but no nested **Library → Archive** entry, despite the Phase 1 brief explicitly requiring it inside Explore.
- The mobile menu compounds the ambiguity: `src/components/nav/SiteHeader.tsx:211-225` labels a flat four-link grid “Library” and mixes the primitive library with `/learn`, `/wiki`, and `/topics`; there is no Archive subgroup. `src/components/nav/SiteHeader.tsx:17-22` confirms the mixed source list.
- The desktop footer does implement a visible Library → Archive group at `src/components/nav/SiteFooter.tsx:96-116`, but that does not satisfy the specified Explore/mobile hierarchy.
- Regression: the current footer link sets at `src/components/nav/SiteFooter.tsx:9-43` omit both `/settings` and `/pricing`, which the baseline footer exposed. The palette destination set at `src/components/platform/shell/platformRoutes.ts:7-19` does not replace either entry. The route files still exist, but the required shell no longer provides a discoverable entry point.

**Required outcome:** Complete the specified Explore and mobile Library → Archive hierarchy and restore discoverable Settings and Free/Pricing entry points without returning to the old six-link primary navigation.

### SN-02 — War Room static-export fallback renders the wrong mode and causes a full-page swap

**Owner:** Shell & Navigation  
**Severity:** Blocker

`src/components/labs/LabsPageContent.tsx:93-103` reads `useSearchParams()` inside a Suspense boundary whose fallback is the complete interactive `<LabsIndex />`.

A static export cannot know the `?mode=war-room` query at prerender time. A direct War Room visit therefore emits the full lab catalogue first, then swaps to the fixed, full-screen workspace at `src/components/labs/LabsPageContent.tsx:77-90`. This is a wrong-mode flash and a large layout shift, not a neutral loading state.

**Required outcome:** The query-dependent boundary must use a neutral, dimensionally appropriate fallback; it must not prerender the opposite mode.

### PS-01 — Paths track labels are unreadable in light mode

**Owner:** Performance & Search Data  
**Severity:** Blocker

`src/components/platform/player/PathsIndex.tsx:31-36` assigns pale `text-*-300` colors to track slugs, rendered at 12px on solid `bg-app-raised` at `src/components/platform/player/PathsIndex.tsx:103-108`.

Using the actual configured colors from `tailwind.config.ts:55-75` (and Tailwind's default indigo) against light `--surface-raised` (`#F0EADF`):

| Track color | Hex | Contrast |
|---|---:|---:|
| Emerald 300 | `#AFC79B` | **1.53:1** |
| Amber 300 | `#E7C08A` | **1.43:1** |
| Rose 300 | `#E3A19C` | **1.78:1** |
| Indigo 300 | `#A5B4FC` | **1.67:1** |
| Cyan 400 | `#DBBB86` | **1.53:1** |

These are normal-size text labels, not decorative icons. All five fail AA by a wide margin.

**Required outcome:** Use theme-aware semantic text colors with at least 4.5:1 contrast on the raised card surface; decorative dots may retain the category colors.

### LO-01 — Four-register preview is not synchronized, and its new light-theme labels fail AA

**Owner:** Landing & Onboarding  
**Severity:** Blocker

- `src/components/landing/LessonAnatomy.tsx:27-38` starts a 1.5-second phase interval when the section mounts. That phase drives the Story highlight and Visual caption at `src/components/landing/LessonAnatomy.tsx:54-55` and `src/components/landing/LessonAnatomy.tsx:372-374`.
- The Visual diagram does not consume that phase. Its Framer Motion loops at `src/components/landing/LessonAnatomy.tsx:150-163`, `src/components/landing/LessonAnatomy.tsx:267-290`, and `src/components/landing/LessonAnatomy.tsx:309-345` each start their own six-second timeline only when the Visual register mounts at `src/components/landing/LessonAnatomy.tsx:386`.
- Switching to Visual at any time other than the coincident loop boundary makes the caption/Story phase disagree with the diagram's warm/expiry/queue/refill state. Reduced motion avoids the animation but does not repair the normal-motion synchronization contract.
- The new `text-brass/80` labels at `src/components/landing/LessonAnatomy.tsx:45`, `src/components/landing/LessonAnatomy.tsx:47`, and `src/components/landing/LessonAnatomy.tsx:519` composite to approximately **3.26:1** on light `--ink`, failing AA for 9–10px text.

**Required outcome:** Drive every register from one shared phase clock, including after tab switches, and bring the preview's small accent labels to AA in light mode.

### LO-02 — Skill triage covers the global utility launcher on mobile

**Owner:** Landing & Onboarding  
**Severity:** Blocker

`src/components/landing/SkillTriage.tsx:72` fixes the card to bottom-right with `z-[70]` and width `min(22rem, calc(100vw - 2rem))`. The global utility launcher is fixed bottom-left with `z-[60]` at `src/components/platform/shell/UtilityDock.tsx:188-190` and `src/components/platform/shell/UtilityDock.tsx:423-435`.

At 390px width:

- Triage card: 352px wide, left edge at 22px, bottom edge 16px above the viewport.
- Utility launcher: 44×44px, left edge at 16px, bottom edge 16px above the viewport.
- Overlap: approximately **38×44px**. Because the card has the higher stacking order, only about 6px of the launcher remains exposed.

This blocks a global primary action. A selected recommendation remains visible until explicit dismissal, so the collision is not limited to the initial 30-second state.

**Required outcome:** Triage must fit 390×844 without covering the utility launcher, War Room exit, or other primary actions in either unselected or selected state.

### LO-03 — Hero loading fallback does not reserve the loaded component's height

**Owner:** Landing & Onboarding  
**Severity:** Blocker

`src/components/landing/HeroCanvasLoader.tsx:11-13` claims the skeleton mirrors the real model exactly. It does not:

- Skeleton header is 34px at `src/components/landing/HeroCanvasLoader.tsx:27`; loaded header has a 52px minimum at `src/components/platform/hero/HeroMiniCanvas.tsx:627`.
- Skeleton derived-stat blocks are 34px at `src/components/landing/HeroCanvasLoader.tsx:82-89`; loaded row has a 46px minimum at `src/components/platform/hero/HeroMiniCanvas.tsx:888`.
- The skeleton omits the entire defenses row at `src/components/platform/hero/HeroMiniCanvas.tsx:926-940`.
- The skeleton's second action row only reserves two 92px placeholders at `src/components/landing/HeroCanvasLoader.tsx:110-119`; the loaded row has four controls at `src/components/platform/hero/HeroMiniCanvas.tsx:984-1023` and wraps differently.
- The skeleton omits the closed formulas `<details>` summary at `src/components/platform/hero/HeroMiniCanvas.tsx:1025-1048`.

The loaded component is necessarily substantially taller than its fallback. There is no fixed-height reservation around the dynamic boundary, so the chunk swap has a deterministic layout-shift risk.

**Required outcome:** Reserve the final component's full closed-state dimensions, including the defenses row, real action wrapping, and formulas summary, or otherwise prevent the dynamic swap from changing layout.

### HS-01 — Displayed API formula is mathematically false

**Owner:** Hero Simulation  
**Severity:** Blocker

`src/components/platform/hero/heroModel.ts:170` tells the learner:

> `(kill && !failover) ? seen / 0 : seen / 2`

The implementation at `src/components/platform/hero/heroModel.ts:236-237` actually assigns all traffic to API A and zero to API B. Dividing by zero is not the model's behavior. This exact expression is exposed to users through `src/components/platform/hero/HeroMiniCanvas.tsx:1038`.

**Required outcome:** The displayed formula must truthfully describe `A = seen, B = 0` for the failed-node branch and `A = B = seen / 2` otherwise.

### HS-02 — Hero state machine permits a recovery verdict without Inspect or a degraded sample

**Owner:** Hero Simulation  
**Severity:** Blocker

- Apply Fix does not require the Inspect stage: `src/components/platform/hero/heroModel.ts:480-501` accepts it whenever any fault exists. The UI enables it directly from Break at `src/components/platform/hero/HeroMiniCanvas.tsx:993-996`.
- Stabilize is enabled during the Apply stage at `src/components/platform/hero/HeroMiniCanvas.tsx:1001-1004`, not only after sustained recovery.
- History is prefilled with 24 baseline samples at `src/components/platform/hero/HeroMiniCanvas.tsx:140-150`, while live samples are only appended every 500ms at `src/components/platform/hero/HeroMiniCanvas.tsx:505-507`. A normal-motion fault toggle does not immediately append a degraded sample at `src/components/platform/hero/HeroMiniCanvas.tsx:562-565`.
- Stabilize counts those pre-existing trailing samples at `src/components/platform/hero/HeroMiniCanvas.tsx:593-598`, and the reducer verifies solely from the supplied current sample plus that count at `src/components/platform/hero/heroModel.ts:511-534`.

Consequently, the deterministic event sequence **fault → Apply Fix → Stabilize** can skip Inspect and return “Recovery verified” from baseline history before any degraded sample is recorded. The pure reducer and UI do not distinguish pre-fix history from post-fix evidence.

**Required outcome:** Enforce Break → Inspect → Apply Fix → Stabilize, and verify only consecutive samples recorded after the fix was applied. Reset must remain the clean-baseline exit.

## Verified strengths

- `/` remains a Server Component; `src/components/landing/HeroCanvasLoader.tsx:126-132` owns the client-only `next/dynamic(..., { ssr: false })` boundary.
- `next.config.ts:3-7` retains static export and unoptimized images; `src/app/layout.tsx:3` retains React Flow CSS.
- All 180 component files have the required line-1 client directive. No new module-scope browser API access was found.
- React Flow v12 imports, module-scope `nodeTypes` (`src/components/canvas/SysCraftCanvas.tsx:35`), typed node props, selective telemetry subscription (`src/components/canvas/ResourceNode.tsx:175-176`), and geometry-only Rough.js memoization (`src/components/canvas/ResourceNode.tsx:192-213`) remain intact.
- Worker construction remains guarded with the pure `stepSimulationTick` fallback; no Phase 1 change mutated structural React Flow nodes at simulation frequency.
- Exactly one Cmd/Ctrl+K palette is mounted. Canvas actions/additions are now queued until topology hydration and replayed in order (`src/components/workspace/CleanWorkspaceShell.tsx:539-621`, `src/components/workspace/CleanWorkspaceShell.tsx:692-704`).
- Global search covers tracks, all 53 active lessons, 8 blogs, 16 labs, 48 primitives, 10 security practices, tools, notation, and registered canvas actions. Catalog contract tests pass.
- Learner storage imports the lightweight catalog rather than the narrative registry; public storage keys and migration behavior remain compatible in source review.
- Skill triage has four real recommendations, defensive parsing, persisted selection/dismissal, cross-tab storage sync, and no content gating.
- Hero reset, visible fault controls, live p50/p99/error/RPS sparklines, tabular numerals, demo disclosure, polite live regions, reduced-motion handling, and main rAF cleanup are present.

## Files reviewed

All 38 changed/untracked source files were inspected, not merely summarized:

- **Design/motion:** `src/app/globals.css`, `tailwind.config.ts`, `src/components/shell/ThemeBridge.tsx`, `src/store/useCanvasPrefsStore.ts`, `src/components/ui/AnimatedSection.tsx`, `src/components/ui/motion.tsx`, `src/components/ui/motion/primitives.tsx`, `src/components/ui/telemetry/Sparkline.tsx`.
- **Shell/navigation:** `src/app/layout.tsx`, `src/components/nav/SiteHeader.tsx`, `src/components/nav/SiteFooter.tsx`, `src/components/nav/ExplorePopover.tsx`, `src/components/nav/LabsAnchor.tsx`, `src/components/platform/shell/PlatformRuntime.tsx`, `src/components/platform/shell/UtilityDock.tsx`, `src/components/platform/shell/CommandPalette.tsx`, `src/components/platform/shell/platformRoutes.ts`, `src/components/platform/shell/canvasActions.ts`, `src/components/platform/shell/searchIndex.ts`, `src/components/platform/shell/searchCatalog.ts`, `src/components/workspace/CleanWorkspaceShell.tsx`, `src/components/labs/LabsPageContent.tsx`.
- **Performance/data:** `src/learning/platform/storage.ts`, `src/data/platformCatalog.ts`, `src/data/__tests__/platformCatalog.test.ts`, `src/components/landing/TrackShowcase.tsx`, `src/components/landing/ResumePill.tsx`, `src/components/platform/player/PathsIndex.tsx`.
- **Landing/onboarding:** `src/app/page.tsx`, `src/components/landing/Hero.tsx`, `src/components/landing/HeroCanvasLoader.tsx`, `src/components/landing/LessonAnatomy.tsx`, `src/components/landing/ConceptRegistersContent.ts`, `src/components/landing/LiveSystemStrip.tsx`, `src/components/landing/SkillTriage.tsx`, `src/data/skillTriage.ts`, `src/store/useSkillTriageStore.ts`.
- **Hero:** `src/components/platform/hero/HeroMiniCanvas.tsx`, `src/components/platform/hero/heroModel.ts`, `src/components/platform/hero/__tests__/heroModel.test.ts`.

Additional unchanged dependencies/invariants inspected included `AGENTS.md`, `next.config.ts`, `src/app/canvas/page.tsx`, `src/app/labs/page.tsx`, `src/components/workspace/CleanWorkspaceLoader.tsx`, `src/components/nav/SiteChrome.tsx`, `src/components/canvas/SysCraftCanvas.tsx`, `src/components/canvas/ResourceNode.tsx`, `src/store/useCanvasStore.ts`, `src/store/useSimStore.ts`, `src/workers/simulation.worker.ts`, `src/content/platform/registry.ts`, `src/store/useLearnerPlatformStore.ts`, `src/learning/platform/quizSelect.ts`, `src/lib/lessonRoutes.ts`, `src/data/pathData.ts`, `src/data/contentSummary.ts`, `src/components/ui/interactive/useMotionPreferences.ts`, and representative interactive-motion consumers.

Governance reviewed: `docs/overhaul/phase-1-review-plan.md`, `docs/overhaul/gate-rubric.md`, `docs/overhaul/phase-0-audit.md`, `docs/overhaul/phase-execution-graph.md`, `docs/overhaul/phase-1-briefs.md`, `docs/overhaul/phase-1-qa-plan.md`, `docs/overhaul/phase-0-baseline.md`, `docs/overhaul/phase-status.md`, `docs/overhaul/qa-coverage-matrix.md`, `docs/overhaul/phase-2-briefs.md`, `docs/overhaul/phase-3-briefs.md`, `docs/overhaul/phase-4-briefs.md`, and `docs/overhaul/phase-5-plan.md`.

## Re-review — 2026-11-28 16:15 IST

**Re-review decision: REJECT.** Seven original blockers are resolved. SN-02 and LO-03 remain open with new line-level evidence below. No implementation files were changed by the reviewer.

### Re-review verification

| Check | Result |
|---|---|
| `npx tsc --noEmit` | **PASS**, zero errors |
| `npm run lint` | **PASS**, zero errors/warnings |
| `npx vitest run --reporter=dot` | **PASS**, 37 files / 420 tests |
| `git diff --check d9811899ed2147c2b353403a49c8ed1cc997229c` | **PASS**; only LF→CRLF advisories |
| Client-directive scan | **PASS**, all 180 component `.tsx` files begin with `'use client';` |
| Changed/untracked source scan | **PASS**, 40 source files; no TODO/FIXME/not-implemented markers |
| Learner-storage static import graph | **PASS**, zero full-platform-registry modules |
| Root platform-runtime static import graph | **PASS**, zero full-platform-registry modules |

No production build or browser QA was run, as instructed.

### Resolution evidence for all nine original IDs

| ID | Status | Current evidence |
|---|---|---|
| **DS-01** | **RESOLVED** | Actual token and composite contrast calculations now clear AA; details below. |
| **SN-01** | **RESOLVED** | Explore and mobile now contain Library → Archive; Settings and Free/Pricing are discoverable in Explore, mobile, footer, and palette. |
| **SN-02** | **OPEN** | Wrong-mode content is removed, but the neutral fallback still does not reserve the resolved Labs catalogue height. |
| **PS-01** | **RESOLVED** | Track slugs now use `text-content-secondary`; actual contrast is 6.56:1 dark / 6.64:1 light. |
| **LO-01** | **RESOLVED** | All four registers consume the same phase clock; independent repeating visual timelines are gone; label contrast now passes. |
| **LO-02** | **RESOLVED** | The triage card now clears both mobile shell controls by 20px or more and sits below their stacking order. |
| **LO-03** | **OPEN** | The loaded hero has fixed shared geometry, but the skeleton still uses different heights and layout algorithms. |
| **HS-01** | **RESOLVED** | The displayed routing formula now exactly matches the implementation. |
| **HS-02** | **RESOLVED** | Inspect is mandatory, and verification requires degraded fault evidence plus consecutive post-fix samples. |

#### DS-01 — Resolved

- Dark `--failure` is now `224 120 112` at `src/app/globals.css:69`: **5.62:1** on raised and **4.85:1** on overlay. The layered active-fault button at `src/components/platform/hero/HeroMiniCanvas.tsx:973-977` measures **5.32:1**.
- Dark state badges at `src/app/globals.css:261-282` measure at least **4.83:1** even when composited over overlay.
- Light `--accent` is now `124 90 42` at `src/app/globals.css:918`. Across all six accent themes in `src/store/useCanvasPrefsStore.ts:39-100`, the worst accent contrast is **4.73:1** on overlay and **5.23:1** on raised; the worst filled-CTA contrast is **5.61:1**.
- Dark tertiary remains **4.59:1** on overlay; light tertiary is **4.69:1**. The selected palette rule at `src/app/globals.css:989-992` therefore passes in both themes.

#### SN-01 — Resolved

- `src/components/nav/ExplorePopover.tsx:296-340` renders an explicit Library group with nested Archive `<details>` and a More group containing Settings and Free & pricing; `src/components/nav/ExplorePopover.tsx:370` mounts that footer in Explore.
- Mobile has separate Library and Archive data at `src/components/nav/SiteHeader.tsx:17-31`, an Archive disclosure at `src/components/nav/SiteHeader.tsx:255-269`, and Settings/Free & pricing at `src/components/nav/SiteHeader.tsx:271-275`.
- Footer entry points are restored at `src/components/nav/SiteFooter.tsx:126-130`; palette entry points are added at `src/components/platform/shell/CommandPalette.tsx:28-31` and `src/components/platform/shell/CommandPalette.tsx:200-204`.
- The desktop primary navigation remains exactly Paths, Labs, Canvas, Security, Explore at `src/components/nav/SiteHeader.tsx:171-180`.

#### SN-02 — Open: neutral fallback is not dimensionally appropriate

**Owner:** Shell & Navigation  
**Severity:** Blocker

The wrong-mode catalogue render is fixed: `src/components/labs/LabsPageContent.tsx:98-132` now suspends to the content-free `LabsModeFallback`, not `<LabsIndex />`.

The original height-reservation outcome is still unresolved:

- `src/components/labs/LabsPageContent.tsx:105-124` reserves only `min-h-[70vh]` and four fixed `h-44` placeholder cards.
- The resolved catalogue at `src/components/labs/LabsPageContent.tsx:203-205` maps all 16 labs into variable-height cards whose content runs through `src/components/labs/LabsPageContent.tsx:216-269`.
- There is no shared fixed-height shell or catalogue-height reservation around `src/components/labs/LabsPageContent.tsx:127-132`. On a direct `/labs` static-export visit, replacing the short fallback with the full catalogue necessarily expands the document substantially. The War Room view is fixed-position, so it does not make the fallback dimensionally valid for the Labs branch.

**Required outcome:** Preserve the neutral fallback, but reserve the resolved Labs catalogue geometry (or otherwise prevent the fallback-to-catalogue expansion) before this ID can close.

#### PS-01 — Resolved

`src/components/platform/player/PathsIndex.tsx:31-43` retains category colors only for decorative dots/hairlines. The slug at `src/components/platform/player/PathsIndex.tsx:112-115` now uses `text-content-secondary`.

Actual contrast on `bg-app-raised` is **6.56:1** dark and **6.64:1** light. `src/data/__tests__/pathsContrast.test.ts:47-71` guards both the semantic class and the ratios.

#### LO-01 — Resolved

- `src/components/landing/LessonAnatomy.tsx:21-41` owns the single 1.5-second phase clock above the tab panel.
- Story, Engineer, Visual, and Security all receive that phase at `src/components/landing/LessonAnatomy.tsx:535-540`; the diagram derives every animated value from it at `src/components/landing/LessonAnatomy.tsx:135-148` and `src/components/landing/LessonAnatomy.tsx:169-313`.
- All four registers remain mounted at `src/components/landing/LessonAnatomy.tsx:522-543`, so switching tabs cannot restart the Visual timeline.
- The former `text-brass/80` labels are now `text-brass-bright` at `src/components/landing/LessonAnatomy.tsx:48`, `src/components/landing/LessonAnatomy.tsx:50`, and `src/components/landing/LessonAnatomy.tsx:496`. The current light brass-bright token measures **6.57:1** on ink and **6.13:1** on raised.

#### LO-02 — Resolved

`src/components/landing/SkillTriage.tsx:78` now uses `bottom-20` and `z-[55]`. At 390×844 the card's lower edge is y=764, while the utility launcher occupies y=784–828 (`src/components/platform/shell/UtilityDock.tsx:188-190`, `src/components/platform/shell/UtilityDock.tsx:423-435`) and the War Room exit begins lower still (`src/components/labs/LabsPageContent.tsx:82-88`). The card therefore has at least 20px vertical clearance and cannot cover either control; the utility popover also stacks above it.

#### LO-03 — Open: hero skeleton still does not match loaded geometry

**Owner:** Landing & Onboarding  
**Severity:** Blocker

The loaded hero now consumes fixed shared geometry from `src/components/platform/hero/heroCanvasLayout.ts:6-56`, but `src/components/landing/HeroCanvasLoader.tsx:18-170` deliberately does not consume that helper and still uses different layout rules:

- Telemetry cards are `min-h-[74px]` in the skeleton at `src/components/landing/HeroCanvasLoader.tsx:94`, but fixed `h-[78px]` in the loaded hero at `src/components/platform/hero/heroCanvasLayout.ts:23-24`.
- The derived-stat row is `min-h-[46px]` at `src/components/landing/HeroCanvasLoader.tsx:103`, but fixed `h-[47px]` at `src/components/platform/hero/heroCanvasLayout.ts:25-26`.
- The skeleton defenses row is content-sized and wrapping at `src/components/landing/HeroCanvasLoader.tsx:128-135`; the loaded row is fixed `h-[40px]` with horizontal overflow and fixed chip widths at `src/components/platform/hero/heroCanvasLayout.ts:38-44`.
- The skeleton uses wrapping flex rows at `src/components/landing/HeroCanvasLoader.tsx:143-159`; the loaded hero uses container-query grids at `src/components/platform/hero/heroCanvasLayout.ts:47-53`. Below `@md`, the loaded fault controls form three rows while the skeleton wraps to content; the two action rows likewise use different layout algorithms.
- The skeleton shell omits the loaded shell's `@container` at `src/components/platform/hero/heroCanvasLayout.ts:7-8`, so the loaded container-query breakpoints are not part of the fallback's geometry contract.

These are deterministic height mismatches, not merely visual differences. The dynamic chunk swap still has layout-shift risk, especially at 390px where the skeleton defenses/fault rows wrap while the loaded rows are fixed/gridded.

**Required outcome:** Make the skeleton consume the same fixed layout geometry as the loaded hero, or wrap the dynamic boundary in a stable reserved-height container that covers every breakpoint and closed state.

#### HS-01 — Resolved

`src/components/platform/hero/heroModel.ts:187-191` now displays:

> `failed node, no failover: A = seen, B = 0 · otherwise: A = B = seen / 2`

That exactly matches `src/components/platform/hero/heroModel.ts:267-268`. The formula is rendered at `src/components/platform/hero/HeroMiniCanvas.tsx:1046-1051`, and `src/components/platform/hero/__tests__/heroModel.test.ts:116-132` rejects division-by-zero regressions.

#### HS-02 — Resolved

- Apply Fix is rejected unless the machine is in Inspect: `src/components/platform/hero/heroModel.ts:573-585`. UI gating matches at `src/components/platform/hero/HeroMiniCanvas.tsx:627-629` and `src/components/platform/hero/HeroMiniCanvas.tsx:996-1015`.
- Fault changes record an immediate target sample at `src/components/platform/hero/HeroMiniCanvas.tsx:563-573`, ensuring a fault-phase degraded sample exists before inspection.
- Evidence is phase-aware at `src/components/platform/hero/heroModel.ts:425-466`; baseline history is ignored and Apply Fix resets post-fix evidence at `src/components/platform/hero/heroModel.ts:598-604`.
- Stabilize requires the Apply stage, at least one degraded fault sample, and two consecutive post-fix in-SLO samples at `src/components/platform/hero/heroModel.ts:617-642`.
- Regression tests cover skipped Inspect, no degraded evidence, pre-fix-only evidence, valid recovery, baseline exclusion, and counter reset at `src/components/platform/hero/__tests__/heroModel.test.ts:258-399`.

### Re-review regression notes

- New support files `src/components/platform/hero/heroCanvasLayout.ts` and `src/data/__tests__/pathsContrast.test.ts` are substantive, not stubs.
- The full registry remains absent from both root import graphs; catalog parity and storage migration tests still pass.
- Exactly one global Cmd/Ctrl+K palette remains, and the revised shell preserves hydration-gated canvas action execution.
- No new module-scope browser API access, missing client directive, or TODO/FIXME/not-implemented marker was found.

## Final re-review — 2026-11-28 16:26 IST

**Final re-review decision: REJECT.** LO-03 is genuinely resolved. SN-02 is improved but remains open because the Labs hero and stats strip still lack exact fallback-to-catalogue geometry parity. No implementation files were changed by the reviewer.

### Final verification

| Check | Result |
|---|---|
| `npx tsc --noEmit` | **PASS**, zero errors |
| `npm run lint` | **PASS**, zero errors/warnings |
| `npx vitest run --reporter=dot` | **PASS**, 37 files / 420 tests |
| Hero geometry-token parity | **PASS**, 32/32 `HERO_CANVAS_LAYOUT` tokens consumed by both loader and live hero |
| Client-directive scan | **PASS**, all 180 component `.tsx` files begin with `'use client';` |
| Changed/untracked source scan | **PASS**, 40 source files; no TODO/FIXME/not-implemented markers |
| Root import-graph checks | **PASS**, full curriculum registry remains absent |
| `git diff --check` | **PASS**; only LF→CRLF advisories |

No production build or browser QA was run, as instructed.

### LO-03 — Resolved

- `src/components/landing/HeroCanvasLoader.tsx:4` and `src/components/platform/hero/HeroMiniCanvas.tsx:6` now import the same `HERO_CANVAS_LAYOUT`.
- A direct token-usage check found **32 of 32** geometry tokens in both implementations, with no missing token.
- The skeleton consumes the same fixed shell, 52px header, 52px steps, aspect-ratio diagram, 78px telemetry cards, 47px stats row, 46px shield and defenses rows, 16px evidence line, container-query control grids, and 34px closed disclosure (`src/components/landing/HeroCanvasLoader.tsx:22-140`; `src/components/platform/hero/heroCanvasLayout.ts:6-56`).
- The remaining element differences do not create independent outer geometry: skeleton chips/buttons are fixed-size grid/flex items, the live `<details>` is closed with the same fixed summary token, and live-region wrappers are `sr-only`/absolute. The prior wrapping-flex and minimum-height mismatches are gone.

### SN-02 — Open: shared minimums and card classes do not produce exact parity

**Owner:** Shell & Navigation  
**Severity:** Blocker

The revision correctly removes the wrong-mode content, uses 16 content-free placeholders (`src/components/labs/LabsPageContent.tsx:53`, `src/components/labs/LabsPageContent.tsx:151-159`), and shares the shell, catalogue grid, fixed card heights, and stats-section classes (`src/components/labs/LabsPageContent.tsx:41-53`, `src/components/labs/LabsPageContent.tsx:136-168`, `src/components/labs/LabsPageContent.tsx:192-264`). Card-count and card-box parity are no longer the issue.

Two intrinsic-height mismatches remain:

1. **The hero is minimum-height, not fixed-height.** `LABS_HERO_GEOMETRY_CLASS` is `min-h-[380px] md:min-h-[420px]` at `src/components/labs/LabsPageContent.tsx:45` and is applied to both branches at `src/components/labs/LabsPageContent.tsx:136` and `src/components/labs/LabsPageContent.tsx:197`. A shared minimum does not cap larger content.
   - Fallback left stack: 12 + 24 + 76 + 20 + 72 = **204px** before grid/padding (`src/components/labs/LabsPageContent.tsx:138-142`).
   - Live left stack at 390px: approximately 26.5px eyebrow + 24 + 75.6px two-line h1 + 20 + 73.1px three-line clamped paragraph = **219.2px** (`src/components/labs/LabsPageContent.tsx:199-210`; `.eyebrow` at `src/app/globals.css:197-199`).
   - With the shared 32px grid gap and 104px mobile section padding, both branches exceed the 380px minimum; the live branch is approximately **14–15px taller**, not 0px. Tablet geometry also differs because the live paragraph can wrap to two lines while the fallback paragraph remains a fixed 72px block.

2. **The stats children are not exact-height pairs.** Fallback children are fixed `h-12` = **48px** at `src/components/labs/LabsPageContent.tsx:161-165`. Live children combine `text-xl` (28px line-height), `mt-1` (4px), and 11px text at the inherited 1.5 line-height (16.5px) = **48.5px** at `src/components/labs/LabsPageContent.tsx:332-335`. `LABS_STATS_SECTION_CLASS` at `src/components/labs/LabsPageContent.tsx:51` has no fixed height, so the live strip can be 0.5px taller at every breakpoint.

**Required outcome:** Use a fixed hero height with internally reserved/clamped geometry (or identical intrinsic hero content), and give both stats branches the same fixed child/strip height. Then the 0px fallback-to-catalogue claim can be certified.

### Confirmation of previously resolved IDs

| ID | Final status | Confirmation |
|---|---|---|
| **DS-01** | **RESOLVED** | Current dark failure/state composites and all six light accent themes still clear AA; selected palette rows remain ≥4.73:1. |
| **SN-01** | **RESOLVED** | Explore/mobile Library → Archive and Settings/Free entry points remain present in `ExplorePopover.tsx:271-340`, `SiteHeader.tsx:249-275`, `SiteFooter.tsx:126-130`, and `CommandPalette.tsx:28-31,200-204`. |
| **PS-01** | **RESOLVED** | Track slugs still use `text-content-secondary` at `PathsIndex.tsx:112-115`; 6.56:1 dark / 6.64:1 light. |
| **LO-01** | **RESOLVED** | One phase clock remains at `LessonAnatomy.tsx:21-41`; all four mounted registers consume it at `LessonAnatomy.tsx:522-540`. |
| **LO-02** | **RESOLVED** | Triage remains `bottom-20 z-[55]` at `SkillTriage.tsx:78`, clearing the 390px utility and War Room controls. |
| **LO-03** | **RESOLVED** | 32/32 shared geometry-token parity verified above. |
| **HS-01** | **RESOLVED** | Truthful routing formula remains at `heroModel.ts:191-195`; no `/ 0` regression. |
| **HS-02** | **RESOLVED** | Inspect gating and phase-aware post-fix evidence remain at `heroModel.ts:577-644`; 31 hero tests pass. |

No new stub, missing client directive, module-scope browser API, duplicate palette, or full-registry root import regression was found.

## Final confirmation — 2026-11-28 16:37 IST

**Final confirmation decision: APPROVE.** SN-02 is genuinely closed. LO-03 and all previously resolved IDs remain resolved. No implementation files were changed by the reviewer.

### SN-02 — Resolved

The query boundary now has exact outer geometry parity:

- `src/components/labs/LabsPageContent.tsx:44-50` gives both branches the same fixed, overflow-hidden hero section: `h-[432px] md:h-[488px] lg:h-[384px]`.
- Both branches consume identical fixed child classes at `src/components/labs/LabsPageContent.tsx:52-58`: 27px eyebrow, 76/101px title, 74px clamped copy, and 72px filters. Fallback use is at `src/components/labs/LabsPageContent.tsx:152-165`; live use is at `src/components/labs/LabsPageContent.tsx:217-263`.
- The fixed inner stacks fit the reserved sections at each required breakpoint:

| Breakpoint | Section | Padding | Reserved inner stack | Spare |
|---|---:|---:|---:|---:|
| Mobile `<768px` | 432px | 104px | 221 left + 32 gap + 72 filters = 325px | **3px** |
| Tablet `768–1023px` | 488px | 136px | 246 left + 32 gap + 72 filters = 350px | **2px** |
| Desktop `≥1024px` | 384px | 136px | single-row `max(246 left, 72 filters)` = 246px | **2px** |

- Live title/copy content is constrained by the same fixed heights, `line-clamp-3`, and `overflow-hidden`; it cannot enlarge the section. The fallback remains content-free and uses the dependency-free count of 16 at `src/components/labs/LabsPageContent.tsx:67`, `src/components/labs/LabsPageContent.tsx:169-177`.
- Both stats branches now use the same `h-[49px]` child token at `src/components/labs/LabsPageContent.tsx:66`, `src/components/labs/LabsPageContent.tsx:178-184`, and `src/components/labs/LabsPageContent.tsx:343-354`. Live content is approximately 48.5px and fits the shared 49px box.
- Card count, responsive fixed card heights, catalogue grid, stats section, backdrop, and shell classes are shared. No fallback-to-catalogue document growth remains in the source geometry.

### LO-03 and other IDs — Confirmed

| ID | Status | Confirmation |
|---|---|---|
| **DS-01** | **RESOLVED** | Contrast tokens and all six light accent themes remain AA-safe; selected palette rows remain ≥4.73:1. |
| **SN-01** | **RESOLVED** | Explore/mobile Library → Archive and Settings/Free entry points remain present. |
| **SN-02** | **RESOLVED** | Fixed hero/stats/card parity verified above. |
| **PS-01** | **RESOLVED** | Track slugs remain `text-content-secondary`; 6.56:1 dark / 6.64:1 light. |
| **LO-01** | **RESOLVED** | One shared four-register phase clock remains; all registers stay mounted and synchronized. |
| **LO-02** | **RESOLVED** | Triage remains clear of the 390px utility and War Room controls. |
| **LO-03** | **RESOLVED** | Direct check confirms 32/32 `HERO_CANVAS_LAYOUT` tokens in loader and live hero. |
| **HS-01** | **RESOLVED** | API routing formula remains truthful and matches implementation. |
| **HS-02** | **RESOLVED** | Inspect gating, degraded-sample evidence, and post-fix consecutive verification remain intact. |

### Final confirmation checks

| Check | Result |
|---|---|
| `npx tsc --noEmit` | **PASS**, zero errors |
| `npm run lint` | **PASS**, zero errors/warnings |
| `npx vitest run --reporter=dot` | **PASS**, 37 files / 420 tests |
| Hero geometry-token parity | **PASS**, 32/32 |
| Client-directive scan | **PASS**, all 180 component `.tsx` files |
| Changed/untracked source scan | **PASS**, 40 files; no TODO/FIXME/not-implemented markers |
| Root import-graph checks | **PASS**, full curriculum registry remains absent |
| Palette ownership | **PASS**, one global Cmd/Ctrl+K palette |
| `git diff --check` | **PASS**; only LF→CRLF advisories |

No production build or browser QA was run, as instructed. This approval closes the Phase 1 perfection-review gate only.

## Final disposition

**APPROVE Phase 1.** All nine original blockers are resolved and no new source-level regression was found. Proceed to exhaustive Phase 1 QA; Phase 2 remains gated on that QA approval.
