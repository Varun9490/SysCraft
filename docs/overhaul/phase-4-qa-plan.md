# Phase 4 Exhaustive QA Plan

## Automated gates

- `npx tsc --noEmit`, `npm run lint`, `npx vitest run --reporter=dot`, `npm run build`, `npx playwright test`, `node scripts/qa-perf-scale.mjs`, standalone QA scripts.

## SM-2 retention

- Deterministic ease/repetition/interval/lapse/due-boundary fixtures at small, huge and hostile inputs.
- Both legacy FSRS stores migrate without identity loss; hydration precedes card creation on direct practice/quiz/lesson visits.
- Due queue resurfaces missed concepts, failed lab SLOs and breached layers; security triggers fire only after explicit red-team runs.
- Read-topic eligibility and answer shuffling unchanged.

## BYOK Socratic reviewer

- Mocked-fetch network-call assertion: zero requests before explicit invocation (mount, key entry, route change, timer) and exactly one on invocation.
- Invalid/short keys, `http://` or credentialed endpoints, oversized fields, abort/timeout, bounded responses and clear-key paths.
- Real `exportBackup()` proves credentials are excluded while normal keys survive.
- SettingsPanel shows "Saved" only on successful persistence with an accessible error otherwise.
- Privacy copy matches actual provider, speech and WebLLM network behavior.

## Regression and accessibility

- Three viewports: zero overflow and runtime errors; keyboard operation for practice, quiz, reviewer, settings and privacy; reduced motion preserves readable state and manual controls.
- Phase 1–3 Playwright suites and content counts remain green.

Write `docs/overhaul/qa/phase-4-qa.md` with exact commands, counts, viewport results and final PASS/FAIL.
