# Phase 1 Perfection Review Plan

The reviewer is independent of the builders and has veto power. Review the complete working tree, including pre-existing concurrent edits and new untracked files.

## Required checks

1. **Architecture**
   - `/` remains a Server Component.
   - Interactive hero uses a Client Component `next/dynamic(..., { ssr: false })` boundary.
   - No new module-scope browser API access.
   - Every new component starts with `'use client';`.
   - Static export config and React Flow invariants remain unchanged.

2. **SaaS craft**
   - Five-anchor navigation, Explore popover, and Library → Archive hierarchy are clear.
   - Semantic colors are restrained and consistent in dark/light themes.
   - Light-mode CTA and tertiary text meet WCAG AA.
   - Motion uses springs, respects reduced motion, and causes no layout shift.
   - Live metrics use tabular numerals.

3. **Hero loop**
   - Break → Inspect → Apply Fix → Stabilize → Reset is complete and deterministic.
   - Telemetry degrades and recovers visibly.
   - Demo-model disclosure and formulas are honest.
   - Offscreen/hidden animation pauses; live regions are meaningful.

4. **Four-register preview**
   - Story, Engineer, Visual, and Security are distinct views of the same concept.
   - Content is pedagogically accurate and jargon is explained.
   - Keyboard and reduced-motion behavior are correct.

5. **Skill triage**
   - Four requested starting points map to real tracks.
   - Selection and dismissal persist safely.
   - No content is gated.
   - Mobile placement does not block primary actions.

6. **Shell/palette**
   - Exactly one Cmd/Ctrl+K palette opens on `/canvas`.
   - Global search covers lessons, labs, primitives, security, and canvas actions.
   - Canvas actions execute after topology hydration.
   - Skip link moves focus; popovers return focus on Escape.

7. **Performance/regression**
   - Full curriculum registry is absent from the root learner-storage import graph.
   - Lightweight catalog matches full registries by contract tests.
   - Existing routes, content counts, learner migrations, and storage keys remain compatible.
   - TypeScript, lint, and full Vitest suite pass.

## Verdict format

Write `docs/overhaul/reviews/phase-1-review.md` with:

- Files reviewed.
- Approve/reject decision.
- Exact line-level findings for every rejection.
- Required builder routing for fixes.
- Verification commands and results.
