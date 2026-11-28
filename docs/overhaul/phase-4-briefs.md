# Phase 4 Implementation Briefs

## A — SM-2 Retention

**Own:** `src/engine/sm2Scheduler.ts` *(new)*, `PracticeRunner.tsx`, `QuizDeck.tsx`, `ConceptReader.tsx`, `useLearningStore.ts`, `quizSelect.ts`, learner storage, quiz route, scheduler/migration tests.

- Implement standard SM-2 ease factor, repetition, interval, lapse, and due-date math.
- Preserve both legacy FSRS stores and card identities; hydrate IndexedDB before card creation.
- Resurface missed concepts, failed lab SLOs, and breached security layers.
- Keep existing read-topic eligibility and answer shuffling.
- Add deterministic scheduling, migration, due-queue, and linkage tests.

## B — BYOK Socratic Reviewer

**Own:** `SocraticReviewer.tsx` *(new)*, `aiClient.ts`, `CleanWorkspaceShell.tsx`, `PrivacyPageContent.tsx`, privacy route, AI key storage/validation helpers.

- Disabled by default; explicit provider/key setup and explicit invocation.
- API key stays in localStorage and is sent only to the configured provider endpoint from the browser.
- Serialize live canvas JSON and ask 2–3 topology-specific Staff-level trade-off questions.
- No request on mount, key entry, route change, or background timer.
- Bounded config validation, HTTPS endpoints, timeout/abort, graceful provider errors, clear-key action.
- Exclude all credentials from backups; disclose optional provider, speech recognition, and WebLLM network behavior accurately.
- Add mocked-fetch privacy tests proving zero transmission before invocation.

## Gate

Review 4 → QA 4, including network-call assertions and storage migration edge cases.
