# Phase 1 Implementation Briefs

All builders use `opencode-go/hy4-flash-free`, edit only their owned files, preserve existing routes/data, and run `npx tsc --noEmit` before handoff.

A concurrent process has already changed shell, design-system, canvas-action, skill-triage, and War Room entry files. Builders must inspect the current working tree and treat those edits as existing work; do not revert or recreate them.

## A — Design System & Motion

**Own:** `src/app/globals.css`, `tailwind.config.ts`, `src/components/shell/ThemeBridge.tsx`, `src/store/useCanvasPrefsStore.ts`, `src/components/ui/AnimatedSection.tsx`, `src/components/ui/motion.tsx`.

**Acceptance criteria**

- Add semantic healthy/warning/failure/security/focus tokens with dark and light values.
- Preserve the existing brass visual identity but separate it from state colors.
- Fix light-mode CTA contrast and tertiary text to WCAG AA.
- Add `color-scheme`, focus-visible, glass-surface, hairline-border, and tabular-number utilities.
- Ensure legacy Framer Motion primitives respect reduced motion and do not hide static/no-JS content.
- Do not change navigation, landing composition, or canvas behavior.

## B — Shell & Navigation

**Own:** `src/app/layout.tsx`, `src/components/platform/shell/PlatformRuntime.tsx`, `src/components/nav/SiteChrome.tsx`, `SiteHeader.tsx`, `SiteFooter.tsx`, `src/components/nav/ExplorePopover.tsx`, `LabsAnchor.tsx`, `src/components/platform/shell/UtilityDock.tsx`, `CommandPalette.tsx`, `canvasActions.ts`, `searchIndex.ts`, `src/components/workspace/CleanWorkspaceShell.tsx`, `src/components/labs/LabsPageContent.tsx`.

**Acceptance criteria**

- Primary navigation is exactly Paths, Labs, Canvas, Security, Explore.
- Explore contains Blogs, Topic Map, Tools, Quiz, Primitive Library, Numbers & Claims, and nested Library → Archive.
- Use shared-layout spring active indicators and an animated, keyboard-accessible Explore popover.
- Make the skip-link target focusable without creating nested `<main>` landmarks.
- Eliminate the double Cmd/Ctrl+K palette on `/canvas` with one global palette that includes registered canvas actions while preserving global content search.
- Repair footer/dock copy so every claimed action exists.
- Preserve mobile menu behavior and zero horizontal overflow.

## C — Performance & Search Data

**Own:** `src/learning/platform/storage.ts`, `src/content/platform/registry.ts`, `src/components/platform/shell/searchCatalog.ts`, `src/components/platform/shell/searchIndex.ts` *(existing untracked; inspect before editing)*, `src/components/platform/shell/canvasActions.ts` *(existing untracked; inspect before editing)*, `src/components/platform/shell/platformRoutes.ts`, `src/components/landing/TrackShowcase.tsx`, `src/components/landing/ResumePill.tsx`, `src/components/platform/player/PathsIndex.tsx`, and one lightweight catalog module if needed.

**Acceptance criteria**

- Remove the full seven-track/blog registry from the root client graph.
- Keep all existing learner-state migrations and public storage APIs compatible.
- Keep fuzzy search coverage for all tracks, lessons, labs, primitives, tools, and security content.
- Use lightweight static indexes or on-demand loading without delaying first keystroke perceptibly.
- Keep track summary counts derived and make the resume fallback resolve saved lesson IDs.
- Add pure tests for index completeness and storage migration where appropriate.
- Do not change palette UI, navigation components, hero composition, or lesson anatomy.

## D — Landing & Onboarding

**Own:** `src/app/page.tsx`, `src/components/landing/Hero.tsx`, `src/components/landing/HeroCanvasLoader.tsx` *(new)*, `src/components/landing/LessonAnatomy.tsx`, `src/components/landing/SkillTriage.tsx` *(new)*, `src/data/skillTriage.ts` *(existing untracked; inspect before editing)*.

**Acceptance criteria**

- Keep `/` as a Server Component; load only the interactive hero through a Client Component `next/dynamic(..., { ssr: false })` boundary.
- Turn the existing four tabs into a synchronized Cache Stampede preview with distinct Story, Engineer, Visual, and Security states.
- Add a subtle four-option skill triage: Complete Beginner, Interview Prep, AI/LLM Infra, Security & Resilience.
- Persist recommendation and dismissal locally; never lock content.
- Make the resume fallback resolve the saved lesson instead of dropping users on an unhandled query string.
- Preserve fixed layout dimensions to avoid CLS and support keyboard/reduced-motion use.

## E — Hero Simulation

**Own:** `src/components/platform/hero/HeroMiniCanvas.tsx` and one pure hero-model module if needed.

**Acceptance criteria**

- Deterministic demo model with explicit “Demo model, not a benchmark” disclosure.
- Live p50, p99, error %, and RPS sparklines with tabular numerals.
- Spike 3×, Kill API, and Simulate attack visibly degrade metrics and node state.
- Add Inspect, Apply Fix, Stabilize verification, and Reset controls.
- Apply Fix restores SLOs through explicit defensive mechanisms; Reset restores the clean baseline.
- Pause animation offscreen/hidden; clean up all timers/rAF.
- Expose changing state through `aria-live="polite"` and honor reduced motion.
