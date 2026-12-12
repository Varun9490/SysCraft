# Phase 4 Perfection Review Plan

Review all Phase 4 changes (SM-2 retention and BYOK Socratic reviewer) after both owners and the two integration fixers have handed off.

## SM-2 retention

- Standard SM-2 ease factor (floor 1.3), repetitions, 1 → 6 → interval × EF progression, lapse reset, due-date math, bounded/clamped hostile inputs, and pure Node-safe functions.
- Both legacy FSRS stores, card identities, notes, quiz history, lab progress and existing answer shuffling / read-topic eligibility remain intact.
- IndexedDB hydration completes before card creation or due-queue rendering; no newer row is overwritten and deletion tombstones still hold.
- Missed concepts, failed lab SLOs and breached security layers resurface through deterministic trigger helpers; the security trigger has a real call site in the explicit-action red-team flow (never on mount/effect/tick).
- Scheduler, migration, due-queue and linkage tests are deterministic and would fail on reversion.

## BYOK Socratic reviewer

- Disabled by default; explicit provider/key setup and explicit invocation only. Zero network request on mount, key entry, route change or background timer.
- API key stays in `syscraft.byok` localStorage, is sent only in the provider header to the configured HTTPS endpoint from the browser, and is excluded from every backup/export path.
- Live canvas JSON is serialized at invocation; 2–3 topology-specific Staff-level questions; bounded config, endpoint, response bytes/strings, timeouts with AbortController, graceful errors and clear-key action.
- SettingsPanel reports "Saved" only when persistence actually succeeds and shows an accessible validation error otherwise.
- Privacy page discloses optional provider network calls, speech recognition and WebLLM behavior accurately.
- Mocked-fetch tests prove zero transmission before invocation; validation, abort/timeout, clear-key, backup exclusion and topology-specificity are covered.

## Regression and safety

- TypeScript, lint, full Vitest, static build and Phase 1–3 Playwright suites pass.
- No stubs, missing client directives, module-scope browser APIs, legacy React Flow imports, or React Flow invariant regressions.
- Existing 7 tracks / 53 lessons / 16 labs / 48 primitives / 8 blogs and local-first progress remain intact.

Write `docs/overhaul/reviews/phase-4-review.md` with APPROVE/REJECT and exact file:line evidence.
