# SysCraft Overhaul Quality Gates

Every implementation phase must pass these gates in order:

1. **Implementation** — focused builders running only on `opencode-go/hy4-flash-free` (the requested HungerQ Free model is not available in this environment).
2. **Perfection review** — independent reviewer with veto power.
3. **Exhaustive QA** — independent automated verification and report.

A rejected phase returns to the original builder with line-level feedback. The next phase does not start until review and QA both approve.

## Perfection review rubric

- SaaS UI and motion craft: intentional hierarchy, crisp borders, stable layout, spring motion, consistent semantic tokens, tabular live metrics.
- Pedagogical clarity: Noob intuition through Pro internals, with jargon explained and trade-offs explicit.
- Technical accuracy: deterministic math, realistic security controls, stable simulation, strict TypeScript.
- Regression guard: preserve all existing tracks, lessons, labs, primitives, blogs, tools, routes, and local progress.
- Static export safety: browser APIs guarded, Client Component directives present, simulation/canvas code excluded from prerendering.
- Privacy: no tracking, no required account, no implicit network transmission.

## QA certification checklist

- `npx tsc --noEmit`, `npm run lint`, and `npm run build`.
- Full Vitest suite with no failures.
- Playwright keyboard and pointer flows at 1440×900, 1280×800, and 390×844.
- No console errors, hydration warnings, unhandled rejections, dead links, or horizontal overflow.
- Reduced-motion behavior verified.
- Local persistence, migration, backup/restore, and sharing round trips verified.
- Every phase-specific feature and state transition covered by automated tests.

## Required reports

- `docs/overhaul/reviews/phase-N-review.md`
- `docs/overhaul/qa/phase-N-qa.md`

Each report must record commands, results, failures, fixes, and a final approve/reject decision.
