# Phase 4 Exhaustive QA — Contracts & Storage/Network Lane

**Agent:** Phase 4 EXHAUSTIVE QA (contracts and storage/network lane)
**Date:** 2026-11-29
**Read first:** `docs/overhaul/phase-4-qa-plan.md`, `docs/overhaul/reviews/phase-4-review.md` (review decision: APPROVE)
**Sole permitted write:** this file. No app source, tests, scripts, config, or other reports were edited.
**Not run by this lane (owned by another agent, per assignment):** `npm run build`, `npx playwright test`, static server, `node scripts/qa-perf-scale.mjs`. No conclusions below depend on those gates.

---

## 0. Commands and exact counts (this lane)

| # | Command | Result |
|---|---|---|
| C1 | `npx vitest run src/engine/__tests__/sm2Scheduler.test.ts src/store/__tests__/learningHydration.test.ts src/engine/__tests__/aiByokPrivacy.test.ts src/components/canvas/__tests__/useCanvasRedTeam.sm2.test.ts src/components/canvas/__tests__/useCanvasRedTeam.sm2Integration.test.ts src/components/settings/__tests__/settingsPanelByok.test.ts src/components/workbench/__tests__/socraticReviewerPrivacy.test.ts --reporter=dot` | **7 files / 65 tests passed**, 8.28s |
| C2 | `npx vitest run src/learning/platform/__tests__/learnerPlatform.test.ts src/data/__tests__/platformCatalog.test.ts src/data/__tests__/contentCounts.test.ts src/components/canvas/__tests__/redTeamIntegration.test.ts --reporter=dot` | **4 files / 89 tests passed**, 4.10s |
| C3 | `npx vitest run --reporter=dot` (full suite, regression cross-check) | **85 files / 895 tests passed**, 25.32s — matches the review's recorded count exactly |
| C4 | PowerShell scan of every `src/components/**/*.tsx` first line | **207 files, 0 missing** `'use client';` / `"use client";` |
| C5 | `rg -n "reactflow" src --glob '!*.test.ts'` | exit 1 → **zero occurrences** (no legacy `reactflow` import/require anywhere in `src`) |
| C6 | `rg -n "TODO\|FIXME\|Add remaining items here\|coming soon\|lorem ipsum" src --glob '*.ts' --glob '*.tsx'` (filtered) | only 2 hits: editorial prose at `src/data/lessonBlogs.ts:2749` ("coming soon" in a network-partition analogy) and the detector definition at `src/content/platform/__tests__/curriculum.test.ts:124`. **No placeholder/TODO/stub code.** |

Per-file counts from C1: `sm2Scheduler` 14, `learningHydration` 12, `aiByokPrivacy` 17, `useCanvasRedTeam.sm2` 4, `useCanvasRedTeam.sm2Integration` 2, `settingsPanelByok` 7, `socraticReviewerPrivacy` 9.
Per-file counts from C2: `learnerPlatform` 56, `platformCatalog` 16, `contentCounts` 8, `redTeamIntegration` 9.

---

## 1. SM-2 retention — PASS

### 1.1 Deterministic ease/repetition/interval/lapse/due-boundary + hostile inputs + no mutation

Source `src/engine/sm2Scheduler.ts`:
- Constants and bounds: `:22-35` (`SM2_DAY_MS`, EF floor 1.3, default 2.5, 1→6 steps, 36 500-day cap, max ease 3.5).
- Pure clamping/normalization: `:67-103` (`finiteOr`, `clampSm2Grade`, `ratingToSm2Grade`, `normalizeEase` to 2 decimals).
- New card due now: `:106-117`; `reviewSm2` returns a **new** object: `:126-164` (`EF' = EF + (0.1-(5-q)(0.08+(5-q)0.02))` at `:129-130`, lapse resets reps/interval to 1 and increments lapses at `:140-144`, EF update clamped by `normalizeEase`).
- Inclusive due boundary + stable ordering: `:166-196` (`isSm2Due` `<=`, `selectDueSm2Cards` sorting by due then `cardId`, limit handling).

Tests (`src/engine/__tests__/sm2Scheduler.test.ts`, 14, fixed clock `NOW` at `:21`):
- `:29` "creates a new card that is due immediately with the canonical defaults" — exact object equality.
- `:44` "walks the 1 → 6 → interval*ease progression on passing grades" — asserts 1, 6, `round(6*2.5)=15` days and exact due timestamps.
- `:62` "applies the standard ease delta for each quality response" — exact EF for q=5..0 (2.6/2.5/2.36/2.18/1.96/1.7).
- `:71` "never lets ease fall below 1.3" — 12 consecutive lapses pinned to the floor.
- `:80` "resets repetitions and interval on a lapse and counts one lapse" — reps 0, interval 1, lapses 1, due = now+1d.
- `:91` "bounds hostile grading inputs" — `-100`, `99`, `NaN`, fractional `2.7→3`, string `"4"→0`; `reviewSm2` with `NaN` grade and `NaN` clock yields finite ease/due and bounded reps/interval.
- `:105` "maps FSRS ratings onto SM-2 quality responses"; `:110` "treats the due boundary as inclusive and never mutates the input" — `JSON.stringify` snapshot before/after; boundary at `dueAt-1` false, `dueAt` and `dueAt+1` true.
- `:121` "returns only due cards, ordered by due time then stable card id"; `:138` "selects a card exactly at the due boundary".

Reversion sensitivity: changing 1→6→EF, the EF floor, lapse reset, clamp, or inclusive boundary breaks fixed-value assertions. **PASS.**

### 1.2 Both legacy FSRS stores migrate without identity loss

- IndexedDB rows: `src/store/useLearningStore.ts:186-215` copies only legacy FSRS fields (identity `cardId` preserved verbatim at `:201-213`); `moduleId` stored at `:214`.
- localStorage learner snapshot: `src/learning/platform/storage.ts:171-194` sanitizer preserves legacy mastery/FSRS fields; additive `sm2` is validated by `src/learning/platform/types.ts:140-152,259-285` (invalid `sm2` dropped without invalidating FSRS).
- Tests (`learningHydration.test.ts`, 12): `:140` "hydrates IndexedDB FSRS rows without changing card identity or memory" asserts exact field-by-field equality of all 10 legacy fields plus `cardModule` and empty `sm2Cards`; `:160` "routes sm2 rows into the SM-2 dictionary without polluting FSRS cards"; `:225` "persists SM-2 cards into the existing fsrsCards table without rewriting legacy rows".
- Tests (`learnerPlatform.test.ts`, 56): `:865` "preserves both legacy FSRS surfaces across an export/import round trip" (full `reloaded === correct`, FSRS and SM-2 fields); `:881` "drops a malformed additive sm2 field but keeps the FSRS record intact". **PASS.**

### 1.3 Hydration before card creation; newest-row protection; deletion tombstones

- `src/store/useLearningStore.ts:178-253` `hydrateFromDb` is idempotent (`hydrated` guard `:179`), newest-wins for lab rows (`:226-232`) and SM-2 rows (`:190-195` and `:233-240`), `finally` sets hydrated (`:250-252`); browser-only bootstrap guard at `:326-330`; `useHydratedLearning` at `:332-338`; `labProgressForVisit` hides progress until hydrated at `:340-346`.
- Consumers gate creation/render: `src/components/practice/PracticeRunner.tsx:106-131` (`if (!hydrated) return;` before `ensureCard`), `src/components/wiki/ConceptReader.tsx:467-475` (same guard with explanatory comment), `src/components/platform/player/QuizDeck.tsx:181-232` (deck renders only when `hydrated`, `:226-231`).
- Tests (`learningHydration.test.ts`): `:81` "keeps progress invisible until hydration resolves"; `:90` "is idempotent across index and brief visits" (`loadLabProgress` called once); `:100` "never overwrites newer in-session progress with an older persisted row"; `:118` "preserves the FSRS card surface while hydrating labs"; `:193` "never lets an older persisted SM-2 row overwrite newer in-session progress".
- Deletion tombstones (Phase 2 storage invariant, still intact): `src/store/backup/registry.ts:74-118,147,220,536,649-669`; behavioral tests `src/store/backup/tombstones.test.ts` (5 tests, C3): `:99` merges records/rejects malformed, `:117` db.ts rebrand migration cannot recreate a deleted key, `:128` learner-platform rebrand migration cannot recreate a deleted key, `:140` tombstoned Dexie rows excluded, `:146` row/key tombstones recorded on wipe and replace. **PASS.**

### 1.4 Missed concepts, failed lab SLOs, breached layers resurface

- Helpers: `sm2Scheduler.ts:202-289` (`sm2CardId` namespacing, dedup/sort, `missedConceptTriggers` `:223-236`, `failedLabSloTriggers` `:239-252`, `breachedSecurityLayerTriggers` `:255-272`, `collectSm2Triggers` `:275-289`).
- Store wiring: `useLearningStore.ts:304-318` (`recordLabFailures`, `recordSecurityBreaches`, `dueSm2Cards`), `:132-159` (`setLabProgress` / `completeLabStage` auto-resurface below `LAB_SLO_PASSING_SCORE` = 70 at `:40`), `:287-302` (`resurfaceTriggers` leaves already-due cards untouched).
- localStorage missed-concept path: `src/learning/platform/quizSelect.ts:241-295` writes the additive SM-2 lapse card on wrong answer; surfaced at `:210-215`; rendered in `QuizDeck.tsx:188-194,219-224`.
- Tests: `sm2Scheduler.test.ts:145,160,170,188` (dedup, threshold 70, only `compromised` layers, three sources without identity loss); `learningHydration.test.ts:256,268,275,294` (failed lab → immediately due card, passing lab → no card, compromised layer → due card, low grade → graduates on review); `learnerPlatform.test.ts:850` "adds a lapse card for a missed concept without changing the legacy FSRS card", `:912` "selects due missed concepts from the learner snapshot and ranks them first"; `useCanvasRedTeam.sm2Integration.test.ts:66,79` (real engine results → SM-2 cards). **PASS.**

### 1.5 Security trigger call site is explicit-action-only

- `src/components/canvas/useCanvasRedTeam.ts:13` imports only `useCallback, useMemo, useState` — **no `useEffect`, no `setInterval`**; file-level note at `:3-11`.
- `recordSecurityBreaches` call sites: `:80` inside `runAllWith` (funnels `runAll` `:102-110`, `toggleVirtualShield` `:112-131`, `applyDefenses` `:138-187`) and `:96` inside `selectProfile` (explicit selection after results exist). No mount/effect/tick path.
- Behavioral test `useCanvasRedTeam.sm2.test.ts:107` "never reports on mount or from an effect" (two re-renders stay silent; source has no `useEffect`/`setInterval`, exactly two call lines both indented inside callbacks); `:128` "reports exactly once, with the computed results, after an explicit run"; `:146` "reports on an explicit profile change only after results were computed"; `:160` "reports once on a mitigation re-run using the recomputed live results". **PASS.**

### 1.6 Read-topic eligibility and answer shuffling unchanged

- `learnerPlatform.test.ts:504,516,525` (shared quiz bank eligibility: empty without lesson/blog/meaningful visit, independent acceptance, dedup); `:541,546` (no questions when ineligible; "never returns questions from an unread topic"); `:558,660,673` (determinism, session-seed-only shuffle, history/FSRS preserved with missed question due); `:733` "is deterministic per question/session and never mutates authored content"; `:749` "guards every registry question against predictable answer positions and broken remapping" (all questions × 24 seeds, `<35%` position bias, no broken remapping). **PASS.**

---

## 2. BYOK Socratic reviewer — PASS

### 2.1 Zero transmission before explicit invocation; exactly one on invocation

All assertions use `vi.fn()` `fetch` stubs in `src/engine/__tests__/aiByokPrivacy.test.ts` (17 tests):
- `:104` "does no I/O while reading/writing config, validating, prompting, or generating offline questions" — `getByokConfig`, `saveByokConfig`, `validateByokConfig`, `buildStaffQuestionsPrompt`, `serializeTopologyForPrompt`, `generateStaffQuestionsOffline`, `clearByokConfig` ⇒ `fetchMock` **not called**.
- `:121` "stays offline when asked without a saved key" — `source === "offline_heuristic"`, warning `"no network request was made"`, `fetchMock` not called.
- `:300` "clear-key removes the credential and prevents future provider calls" — key removed, subsequent keyless request offline, `fetchMock` not called.
- `:133` "sends the key only in a provider header, never in the URL or a backup, on explicit invocation" — **exactly one** fetch; HTTPS `generativelanguage.googleapis.com` URL; key absent from URL and `"key="` absent; `x-goog-api-key` header equals key; request body contains `payments_redis_cache`, `eu-west-1`, `"edgeCount":7` (live topology in body).
- `:157` "honors a validated custom HTTPS endpoint and keeps the key out of its URL" — custom endpoint used verbatim, key only in `Authorization: Bearer …`.
- `:316` real `exportBackup()` — key absent from `backup.localStorage`, normal `syscraft.railWidth` survives.

Component/hook boundary (no direct component mount in this Node lane): `SocraticReviewer.tsx:65-77` (`enabled=false`, `status="idle"`), `:79-87` (mount effect reads localStorage only), `:89-118` (save/clear are localStorage only), `:120-138` (sole `requestStaffQuestions` call inside explicit `askReviewer`), `:140` (`if (!open) return null`), `:268-276` (Ask button); `CleanWorkspaceShell.tsx:1233` mounts panel only on `panel === "critic"`. Engine no-config path `aiClient.ts:1322` returns offline with no fetch. Source contract `socraticReviewerPrivacy.test.ts:36` asserts no `fetch(` in the component and exactly one `requestStaffQuestions(` inside `askReviewer`, none in effects. **PASS at engine + hook/source boundary; see GAP-1 for the DOM-level caveat.**

### 2.2 Invalid/short keys, http/credentialed endpoints, oversized fields, abort/timeout, bounded response

- Validation: `aiClient.ts:436-511` (`BYOK_LIMITS` min 8/max 256 key, 64 model, 512 endpoint, 1 024 stored config; provider allowlist `:444`; key/model regex `:445-446`; HTTPS-only + no embedded credentials at `:486-499`).
- Tests `aiByokPrivacy.test.ts:175` "rejects malformed providers, keys, models, and non-HTTPS or credentialed endpoints" (14 hostile configs including `http://`, `javascript:`, `https://user:pass@…`, oversized fields); `:198` "accepts bounded configs with optional model and HTTPS endpoint"; `:210` "never persists an invalid config and ignores corrupt stored entries"; `:222` "rejects an invalid endpoint before any fetch occurs" (`AiConfigError`, `fetchMock` not called).
- Bounds/transport: `aiClient.ts:954-957` (12 s timeout, 24 k prompt, 64 k response, 600-char question), `:959-994` (bounded serialization: 200 nodes, 16 regions, numeric clamps), `:1103-1135` (parse 1–3 questions), `:1138-1159` (`AbortController` + external signal + 60 s hard ceiling), `:1162-1206` (`readBoundedText` cancels overflowing stream), `:1328-1359` (all provider failures degrade offline with warning).
- Tests: `:234` "aborts a hanging request with an AbortController and degrades gracefully" (offline fallback, `signal instanceof AbortSignal`); `:248` "stops reading an oversized response and falls back with an honest warning"; `:259` "falls back on provider HTTP errors without throwing" (HTTP 401, warning contains `HTTP 401`); `:270` "clamps parsed strings and question counts" (600-char clamp, 8→3, malformed JSON, oversized blob). **PASS.**

### 2.3 Clear-key, real backup exclusion, accessible settings feedback, privacy copy, 2–3 questions

- Clear-key: `aiClient.ts:526-549` (`saveByokConfig(null)` removes key, `clearByokConfig`), tested at `:300` (above) and `settingsPanelByok.test.ts:82`.
- Backup exclusion: `src/store/backup/schema.ts:68,77-94` (`BYOK_STORAGE_KEY` in `SECRET_STORAGE_KEYS`), `registry.ts:249,554,570,638,734-735`, `validation.ts:217-219`. **Behavioral proof** `aiByokPrivacy.test.ts:316` calls real `exportBackup()`; `isSecretStorageKey`/`isBackupableStorageKey` asserted at `:321-322`.
- SettingsPanel: `src/components/settings/SettingsPanel.tsx:93-151` (`applyByokSave`: `saved` true only when `persist()` returns true; validation failure message; rejected key retained), `:214-228` wiring, `:457-480` (`aria-invalid`, `aria-describedby`, `role="alert"`, conditional Saved label). Tests `settingsPanelByok.test.ts:31` (short key → no Saved, `/8–256 characters/`, key retained), `:45` (bad chars → `/letters, digits/`), `:57` (valid save), `:69` "shows Saved only when the storage helper reports success, even for a valid config" (injected `false` ⇒ `saved:false`), `:112` source contract ("no unconditional success", `role="alert"`, conditional Saved label). **PASS.**
- Privacy copy matches actual behavior: `src/components/privacy/PrivacyPageContent.tsx:36` (`syscraft.byok` local + excluded from backups), `:44-47` (disabled panel, explicit Ask, live snapshot at click), `:50-56` (provider hosts, HTTPS-only custom endpoint, header key, real opt-in round-trip, honest fallback, no background retry), `:58-68` (WebLLM HuggingFace CDN download only on click; Web Speech Recognition may hand audio to browser/OS service; SpeechSynthesis local), `src/app/privacy/page.tsx:5-15` metadata mentions speech recognition. Source contract `socraticReviewerPrivacy.test.ts:88,103`. **PASS.**
- 2–3 topology-specific questions: prompt `aiClient.ts:996-1007` ("exactly 2–3", name a concrete component/tier/region), deterministic offline generator `:1014-1099` (grounded in real nodes; 2–3 enforced at `:1086-1099`), provider padding `:1338-1344`. Tests `aiByokPrivacy.test.ts:333` (asserts `payments_redis_cache`, `orders_postgres_primary`, `events_kafka_stream`, both regions, `"edgeCount":7`, unique focus areas), `:357` (empty-canvas bounds), `:284` (single provider question padded to 2–3), `:270` (8 → 3). **PASS.**

---

## 3. Integration fixes — reversion-sensitive tests present — PASS

- **BYOK save feedback:** behavioral reversion guard `settingsPanelByok.test.ts:69` ("shows Saved only when the storage helper reports success, even for a valid config") injects `persist = () => false` and asserts `saved:false` + error; reverting to unconditional success fails. Wiring/source reversion guard `:112-122` asserts `const next = applyByokSave(`, `setByokSaved(next.saved)`, `setByokError(next.error)`, **no** `setByokSaved(true)`, `role="alert"`, conditional Saved label.
- **Security-trigger wiring:** `useCanvasRedTeam.sm2.test.ts:107` asserts no reports on mount/re-render, no `useEffect`/`setInterval`, exactly two `recordSecurityBreaches(` call lines both inside callbacks (`runAllWith`, `selectProfile`); `:128/:146/:160` count reports per explicit action. Reverting the call site into a mount effect or removing it fails these. Workspace wiring guard `socraticReviewerPrivacy.test.ts:63-85` asserts `panel === "critic" && <SocraticReviewer … />`, no `case " "`, pause/resume kept separate from `stopSimulation()`, bounded share codec and `panel === "redteam"` entry intact.
- **Real backup export proof** for credential exclusion is itself a reversion-sensitive integration test (`aiByokPrivacy.test.ts:316`), covered in §2.3.

---

## 4. Regression / Phase 2–3 invariants — PASS

- Content counts 7/53/16/48/8: `src/data/__tests__/platformCatalog.test.ts:159-177` asserts derived counts `{tracks:7, lessons:53, blogs:8, labs:16, tools:5, primitives:48, securityPractices:10}`; `contentCounts.test.ts` (8 tests) and mirrored `src/data/contentSummary.ts:46-53`. Both C2 and C3 green.
- `'use client'` on all components: C4 → 207/207.
- No module-scope browser APIs in Phase 4 modules: `sm2Scheduler.ts` only mentions `localStorage` in a doc comment (`:17`); `useLearningStore.ts:326-330` guards bootstrap with `typeof window/document`; `aiClient.ts` guards storage reads/writes inside calls (`:514-549`) and browser APIs inside functions; `SocraticReviewer.tsx:79-87` effect-local read; `SettingsPanel.tsx` guarded. Full suite (C3) imports every module in Node without a browser global and passes — 895/895.
- No stubs/placeholders: C6 (only UI input `placeholder` attributes and one editorial "coming soon" analogy). No legacy `reactflow`: C5.
- Static export / React Flow invariants: `next.config.ts:3-7` (`output: "export"`, `images.unoptimized: true`); `src/app/layout.tsx:3` (`@xyflow/react/dist/style.css`); module-scope `nodeTypes` at `SysCraftCanvas.tsx:30-35`, typed `NodeProps` and geometry-only Rough memo as recorded in the review (P4R-14) — no Phase 4 edits to these files beyond the review's verified state. C3 full suite green including canvas tests.
- Deletion tombstones and newest-row protection: §1.3 and `tombstones.test.ts` (5 tests), `wipeAccounting.test.ts` (4), `migrationRetry.test.ts` (4), `validationStrict.test.ts` (5) all green in C3.

---

## 5. Review caveats — honesty assessment

| ID | Review classification | My verification | Verdict |
|---|---|---|---|
| **P4R-05** Unused resurfacing helpers | CAVEAT | `rg -n "missedConceptTriggers\|collectSm2Triggers" src` → only `sm2Scheduler.ts:223,275,285` (definition + internal call) and `sm2Scheduler.test.ts:8,13,146,189`. **No production caller.** The user-visible missed-concept resurfacing is implemented through `quizSelect.ts:241-295` → `learnerPlatform.test.ts:850,912` → `QuizDeck.tsx:188-194,219-224`, all green. | **Harmless dead code, not a behavior GAP.** The literal "resurface through trigger helpers" wording is only partially satisfied; record as informational. Optional cleanup/wiring remains with Owner A. |
| **P4R-06** Source-text-only UI tests | CAVEAT / QA-required | Confirmed: `socraticReviewerPrivacy.test.ts:1-107` is entirely source text; `settingsPanelByok.test.ts:100-122` is source text (its `:30-98` are behavioral); `useCanvasRedTeam.sm2.test.ts:99,117-125` mixes source text with a behavioral hook harness. Behavioral proof exists at engine boundary (`aiByokPrivacy.test.ts:103-171,222-297,316-329`) and hook boundary (`:107-175`), but a **mounted `SocraticReviewer`** was not exercised in my lane. | **GAP-1 (deferred, not a contracts-lane FAIL):** real-browser assertions that mount/key-entry/route-change/timer produce **zero fetch** are not proven by my lane and were explicitly out of scope (Playwright owned by another agent). See honesty section. |
| **P4R-16** FSRS hydration newest-wins edge | CAVEAT | Confirmed source shape: `useLearningStore.ts:198-215` builds a fresh FSRS map unconditionally and `:242` merges `{...get().cards, ...cards}` with no `lastReview` comparison, unlike lab (`:226-232`) and SM-2 (`:233-240`) rows. `learningHydration.test.ts:118-122` asserts only that cards are `{}` after hydrate. Card creation is gated after hydration in all three consumers (§1.3). | **Residual non-blocking edge, not a GAP for this lane.** Theoretical multi-tab/race case; inherited from pre-Phase-4 path. Record for Owner A as optional newest-wins FSRS test. |

---

## 6. Honest FAILs / GAPs

- **FAILs in this lane: none.** Every targeted suite (C1 65/65, C2 89/89), the full suite (C3 895/895), and every static scan (C4–C6) passed.
- **GAP-1 (coverage, deferred to runtime QA agent):** the component-DOM portion of P4R-06 is unverified by this lane. Mocked-fetch assertions prove zero transmission across storage read/write, validation, prompt build, offline generation, clear-key, keyless request, invalid endpoint and exactly one header-only HTTPS call on explicit invocation, but they do not mount `SocraticReviewer` / `SettingsPanel`. The review assigns mount/key-entry/route-change browser assertions to the runtime QA agent; my assignment forbids Playwright. **Not recorded as a product defect** — only as a coverage boundary that the runtime lane must close.
- **GAP-2 (informational, no action in this lane):** two aggregate SM-2 trigger helpers have no production caller (P4R-05); user-visible behavior is intact. FSRS hydration lacks a newest-wins timestamp guard (P4R-16); risk contained by hydration gating. Both are carried forward from the review as non-blocking caveats.

---

## 7. Lane verdict

**CONTRACTS & STORAGE/NETWORK LANE: PASS** (with one deferred coverage GAP routed to the runtime QA agent).

- SM-2 determinism/purity/hostile inputs/dual-store migration/hydration ordering/newest-row/tombstone protection/resurfacing/explicit-only security trigger: **verified, reversion-sensitive tests present**.
- BYOK zero-pre-invocation transmission, header-only key over HTTPS with live topology body, validation bounds, abort/timeout/bounded response, clear-key, real backup exclusion, accessible settings feedback, accurate privacy copy, 2–3 topology-specific questions: **verified**.
- Both integration fixes have reversion-sensitive tests: **verified**.
- Regression (counts 7/53/16/48/8, all `'use client'`, no browser globals at module scope, no stubs, no legacy `reactflow`, Phase 2/3 invariants): **verified**.
- No build/Playwright/perf claims are made in this report; those gates remain with the owning agent.
