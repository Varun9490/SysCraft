# Phase 5 FINAL EXHAUSTIVE QA CERTIFICATION — SysCraft

**Decision: PASS (FINAL).** Remaining blocker IDs: **none**.
**Signed:** Phase 5 FINAL EXHAUSTIVE QA subagent (read-only on app source/tests/scripts/config; sole authored repo file is this report).

- **Plan:** `docs/overhaul/phase-5-plan.md`
- **Approved review baseline:** `docs/overhaul/reviews/phase-5-review.md` — re-review decision **APPROVE**, superseding the earlier REJECT (P5-01, P5-02); "Remaining blocker IDs: none".
- **Prior lane reports read first:** all ten files under `docs/overhaul/qa/` (Phase 1; Phase 2 main/contracts/runtime; Phase 3 main/contracts/runtime; Phase 4 main/contracts/runtime) plus the Phase 5 REJECT/APPROVE review.
- **Execution:** 2026-11-29. **Critical scope note:** an earlier provisional matrix was run before the P5-01/P5-02 fixes. Because source changed in Catch Up privacy/AI and the host privacy page, the **entire matrix below was re-run on the current, post-fix tree and against a freshly rebuilt `out/` export**. No stale build is certified.
- **Retry policy:** no functional failure was fixed or retried away. Two timing-sensitive assertions failed once and were repeated only to characterise timing variance after removing the QA harness's own contention source; both are disclosed in §7 with exact errors and deterministic follow-up proof.

---

## 1. Commit / working-tree scope

- Repository: `C:\Users\varun\Desktop\sysDesign`; HEAD `534ff764d15c8dc202a162059a442e25bdcf6a1e` (unchanged throughout certification).
- `git status --short` at certification close: **163 entries** — **79 tracked modifications**, **84 untracked paths**. Scope includes the full Phase 2–5 implementation (canvas/simulation/FinOps/security/labs/SM-2/BYOK/privacy/Catch Up sources, tests, QA scripts, config), concurrent untracked trees (`android/`, `capacitor.config.ts`, `cloudflare-worker/`, `integration/`, `src/app/catchup/**`, `src/components/catchup/**`, `src/lib/catchup/**`, `src/store/catchup/**`, `src/data/catchup/**`, `src/types/catchup/**`), and generated QA docs.
- The only file authored by this QA agent in the repository is this report. Generated artifacts (`docs/qa-scorecard.md`, `docs/canvas-qa.md`, `docs/runtime-audit.md`, `docs/canvas-scale-qa.md`) were refreshed by their owning scripts; their timestamp/sample/frame changes are not application regressions.
- Throwaway harnesses, probes, server logs and PID files live only in `C:\Users\varun\AppData\Local\Temp\opencode\` (`final-qa-browser.mjs`, `final-qa-engines.mts`, `final-qa-lesson-hydration.mjs`, `final-qa-shield-probe*.mts`, `final-qa-probe.mjs`, `final-qa-ui-shield-probe.mjs`, `final-qa-sm2-browser.mjs`, static-server logs). No `test-results/`, `playwright-report/`, `.env` or source file was written by this agent.

---

## 2. Environment and exact commands

All commands were run sequentially from the workspace root under PowerShell; the POSIX `VAR=x cmd` form was expressed as `$env:VAR='x'; cmd`.

Environment: Windows / PowerShell; Node **v24.22.0**; npm **12.2.0**; Next **16.4.6** (Turbopack); React 19; `@xyflow/react` 12.4.4; TypeScript 5.7.x; Vitest **2.1.9**; Playwright **1.64.1**, headless Chromium **156.0.8078.4**, `retries: 0`, 4 workers. `next.config.ts` uses `output: 'export'` and `images.unoptimized: true`; Playwright webServer serves `out/` on port 4181.

| # | Exact command | Exit | Result |
|---:|---|---:|---|
| 1 | `npx tsc --noEmit` | **0** | PASS — zero TypeScript diagnostics |
| 2 | `npm run lint` (`eslint .`) | **0** | PASS — **0 errors**, 1 out-of-scope warning at `cloudflare-worker/catchup-ai-proxy.js:27` (`import/no-anonymous-default-export`) |
| 3 | `npx vitest run --reporter=dot` | **0** | PASS — **88 files / 912 tests** (28.22 s), 0 failed. Non-fatal Vite CJS API notice unchanged. Matches the post-fix review baseline and the user-supplied count (17 new tests over the prior 85/895) |
| 4 | `npm run build` (`next build && node scripts/fix-segment-paths.js`) | **0** | PASS — compiled in 8.4 s, TypeScript 16.8 s, **516 static pages** generated with 15 workers in 19.5 s, **424 segment directories flattened**; no build errors/warnings; `.env.local` detected. New Phase 5 privacy/Catch Up surfaces emitted as static pages |
| 5 | `npx playwright test` (all three projects) | **1 then 0** | See §3 — first run 111 passed / 1 failed / 5 skipped; timing-characterisation run **112 passed / 0 failed / 5 skipped** (49.7 s, exit 0) |
| 6 | `node scripts/qa-perf-scale.mjs` | **0** | PASS — **5/5 checks**, two consecutive green certification rounds, `PORT_4173_FREE=yes` |
| 7a | `$env:PORT='4173'; $env:HOST='127.0.0.1'; node scripts/serve-static.mjs` (PID **9364**) | — | Server up; `HTTP_STATUS=200` on `/`. Stopped at end; `PORT_4173_FREE=yes` |
| 7b | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-phase1.mjs` | **0** | PASS — `total=18 passed=18 failed=0`; `RUNTIME_TELEMETRY events=0 sameOriginFailures=0`; zero overflow at all three viewports |
| 7c | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-production.mjs` | **0** | PASS — 36/36 checks; **Score: 100 / 100**, all seven categories full |
| 7d | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-canvas.mjs http://127.0.0.1:4173` | **0** | PASS — **15/15 checks** |
| 7e | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-master.mjs` | **0** | PASS — `AUDIT_COMPLETE … P0=0 P1=0 P2=0 NOT_VERIFIED=0` (29 P1 + 10 P2 checks) |
| 7f | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-ui.mjs` | **1 then 0** | See §7 — first run failed on a pre-hydration click; characterisation run: all 9 checks PASS, "no console errors" |
| 8 | `node …\final-qa-browser.mjs` (throwaway, self-started server on 4175) | **0** | PASS — **23/23 edge-case checks** |
| 9 | `npx vite-node --config vitest.config.ts …\final-qa-engines.mts` | **0** | PASS — 4/4 engine checks (lab grade + SM-2) |
| 10 | `node …\final-qa-lesson-hydration.mjs` | **0** | PASS — deterministic hydration-gated lesson step proof |

`scripts/qa-canvas.mjs:17` reads its target from `process.argv[2]`, not `BASE_URL`; the URL was passed **both** as `BASE_URL` and positionally so it could not silently hit the production default (`qa-canvas.mjs:5,17`). All servers were stopped; ports 4173, 4175 and 4178 verified free at close.

---

## 3. Playwright viewport matrix and counts

`playwright.config.ts`: Chromium projects **Desktop 1440x900**, **Laptop 1280x800**, **Mobile 390x844** (touch/mobile); `retries: 0`, 4 workers, 60 s timeout, `reporter: [['list']]`, artifacts in OS temp.

**Certification run (Run B, exit 0):** **117 scheduled, 112 passed, 0 failed, 5 skipped** in 49.7 s.

| Project | Viewport | Scheduled | Passed | Failed | Skipped |
|---|---|---:|---:|---:|---:|
| Desktop 1440x900 | 1440×900 | 39 | 38 | 0 | 1 |
| Laptop 1280x800 | 1280×800 | 39 | 38 | 0 | 1 |
| Mobile 390x844 | 390×844 touch/mobile | 39 | 36 | 0 | 3 |
| **Total** | | **117** | **112** | **0** | **5** |

The five skips are viewport applicability, not lost coverage: 2 mobile-menu-only tests skipped on Desktop/Laptop and 3 desktop-primary-bar/popover tests skipped on Mobile; the equivalent mobile-menu test passes on Mobile and keyboard-only popover/palette navigation runs on all three viewports.

Run A (before contention was removed) was **117 scheduled / 111 passed / 1 failed / 5 skipped**: `tests/e2e/registers.spec.ts:60` "all registers share one phase clock, including after tab switches" expected `"Warm cache"` at `:82` but the shared wall-clock phase had advanced to `"TTL expiry"` between the two reads. This is a timing-sensitive assertion, not a product regression; see §7.

Runtime cleanliness across all passing tests and all five standalone scripts: zero console errors, hydration warnings, React #418/#423/#425, page errors, unhandled rejections and same-origin HTTP ≥400.

---

## 4. Performance measurements

### 200-node / 400-edge scale certification (`scripts/qa-perf-scale.mjs`, exit 0)

Scene seeded through the supported FloatingToolbar **Import scene JSON file** control; 200 `.react-flow__node` and 400 `.react-flow__edge` asserted mounted; 180 rAF intervals × 5 trials × 2 rounds; instrumented mode; report regenerated at `docs/canvas-scale-qa.md`.

| Metric | Ceiling | Round 1 median | Round 2 median | Result |
|---|---:|---:|---:|---|
| Average frame time | 34 ms | **28.80 ms** | **28.52 ms** | PASS |
| p95 frame time | 50.2 ms (documented vsync tolerance) | **50.00 ms** | **50.00 ms** | PASS |
| Peak particles/frame | 320 | **68** | **68** | PASS |
| DOM reads/frame | 4.67 | **0.06** | **0.06** | PASS |
| Two consecutive green rounds | required | — | — | **2/2** |
| Console / page / same-origin HTTP errors | 0 | — | — | **0 / 0 / 0** |

**Variance disclosure (not retried away):** warm-up 33.79 ms; individual trials spanned 27.04–34.26 ms average and 50.00–50.10 ms p95 (one trial's average 34.26 ms exceeded the 34 ms single-trial figure, but the harness gate is median-based and both round medians passed). `performance.memory.usedJSHeapSize` is quantized; no delta claim is made. The 0.2 ms p95 tolerance is the phase-approved vsysnc-quantization adjustment recorded in `phase-2-qa.md` §4.

### Other frame evidence from the current run

| Surface | Source | Measurement |
|---|---|---|
| Landing page, 180 steady rAF frames | `qa-production.mjs` → `docs/qa-scorecard.md` | average **22.04 ms**, p95 **33.40 ms** ( ceilings 34 / 50) |
| Canvas simulation, 90 rAF frames, starter topology | `qa-canvas.mjs` → `docs/canvas-qa.md` | average **25.18 ms**, p95 **33.40 ms**, max 50.00 ms (report-only ceilings 50 / 80) |
| Landing animation smoke | `qa-ui.mjs` (characterisation run) | average **18.15 ms**, p95 **33.30 ms** |

### Bundle budget (measured, not estimated)

- Homepage initial JS: **17 `<script src>` tags, 1,160,189 uncompressed bytes**, measured by fetching every shipped script from the freshly built export in `final-qa-browser.mjs`.
- This is **+16.1%** versus the Phase 1 documented baseline of 999,415 bytes, but remains **below** the 1,563,225-byte budget asserted by `tests/e2e/persistence.spec.ts` (`homepage initial JS does not carry the full curriculum registry`, green on all three viewports). No budget was relaxed.
- Additional evidence: `out/_next/static/chunks/` contains **262 `.js` files totaling 18,130,808 bytes on disk** (all routes, not initial payload). These are measured values only; no other bundle-size claim is made.

---

## 5. End-to-end edge cases (throwaway harness, 23/23)

`final-qa-browser.mjs` ran against the freshly built export on port 4175 with a fresh browser context per scenario; `console.error`, `pageerror`, `page.on('request')` and `window.unhandledrejection` were captured. All 23 checks passed.

**Storage (actually exercised):** malformed learner-progress import → "That file is not valid SysCraft progress. Nothing was changed." with byte-identical localStorage before/after; malformed full-backup JSON → "Merge failed: Could not parse the backup file — is it valid JSON?"; corrupt IndexedDB row (`fsrsCards: [{}]`) plus an unregistered `syscraft.evil.key` → "Backup table \"fsrsCards\" has invalid values at row index 0." with the unknown key never written; **merge** added backup keys (`syscraft.room.name=backup-room`, `start.steps`) while keeping unrelated current `syscraft.railWidth=260`; **replace** removed the current-only key and recorded it in `syscraft.migration.tombstones.v1` ("Removed … 5 preference keys"); **wipe** removed `syscraft.room.name`/`start.steps` and left the tombstone record (learner-state keys are recreated on the next boot, which is expected). Zero runtime events. Not exercised: a >32 MB quota-exhaustion backup or forced IndexedDB write failure (covered by Vitest `wipeAccounting`/`migrationRetry`, not by this browser harness).

**Share payloads:** 120,000-char `/s#` fragment → bounded-codec alert "This payload is larger than a share link should be. Use a scene JSON file instead."; corrupt fragment → "Could not decompress this link …"; zero crashes/runtime events.

**Security / custom topology:** a 3-node/2-edge custom scene (`ingress_controller → rest_service → postgres_db`) was imported through the UI; all seven profiles ran; SQL injection went from `compromised` to `blocked · api-gateway` after modelling the WAF virtual shield ("web_application_firewall modelled — 7 profiles re-run."), with zero runtime events. Observation: after a modelled control is credited, the Model/Remove button becomes disabled ("Already credited on the traversal"); no UI removal path was found in that state — recorded as a UX limitation, not a functional failure.

**War Room:** `?mode=war-room` → Start incident → one bounded mitigation → Abort/stop. `window.setInterval`/`clearInterval` were wrapped before app boot: **1 interval created** during the incident, **0 still active** 2.2 s after close; zero runtime events. Pointer-click of the start button succeeded in a focused probe; a lower mitigation button required keyboard activation in one harness pass because a canvas-shell element intercepted Playwright's pointer click after scrolling — disclosed as a harness interaction limitation.

**SM-2:** engine harness (`final-qa-engines.mts`) proved a new card is due immediately (`dueAt == now`), a grade-5 review pushes `dueAt` to now+1 day with EF 2.6, and the due-card selector returns it only while due. A browser-seeded due card was **not** re-exercised in this final run: the throwaway browser SM-2 harness hung twice and was stopped; its port was freed. Prior browser proof exists in `phase-4-qa-runtime.md` §3.3 (resurfaced-review banner after seeding a due row into `syscraft_db_v1/fsrsCards`).

**BYOK zero network:** panel mount, Enable, key entry, Save and a 1.3 s dwell produced **0 provider fetches / 0 external requests**; the single explicit Ask produced **exactly 1** `generativelanguage.googleapis.com` call with `x-goog-api-key` in the header, no key in URL, and no real external request (provider response stubbed in-page). This re-confirms the P5-01 header-only contract for the main app; no live third-party credential was used.

**Dead links:** homepage DOM after opening Labs and Explore popovers exposed 64 `a[href]` values (20 in `nav[aria-label="Primary"]`, 24 in `<footer>`); **34 unique internal paths** were fetched — **all HTTP 200, zero ≥400** (list emitted as `LINK_STATUS` by the harness). `/catchup` intentionally has no primary-nav link (P5-04) but is reachable from `/privacy` and by direct URL; it is not a dead link.

---

## 6. Former blockers P5-01 / P5-02 — RESOLVED

- **P5-01 (Catch Up disclosure + Gemini key transport) — RESOLVED.** Direct source verification on the final tree: `src/components/catchup/settings/SettingsView.tsx:199-203` no longer contains the absolute "credentials and progress never leave this device" claim; `:401-402` states "Check connection and Generate are the only things that send data: your Gemini key goes in an `x-goog-api-key` header to Google, or your Cloudflare token in an `Authorization: Bearer` header …"; `:577` discloses on-demand RSS sync. `src/lib/catchup/ai/gemini.ts:63` builds `…:generateContent` with no `?key=`, and `:71` sends `"x-goog-api-key": settings.geminiApiKey`. Reversion guards `src/components/catchup/__tests__/settingsDisclosure.test.ts` and `src/lib/catchup/ai/__tests__/geminiTransport.test.ts` are included in the green 88/912 suite; the re-review records 17 targeted tests passing. I did not exercise a live Catch Up provider round-trip; proof is source + reversion-sensitive tests, as in the approved re-review.
- **P5-02 (`/privacy` exhaustive inventory) — RESOLVED.** `src/components/privacy/PrivacyPageContent.tsx:46` discloses `catchup-db` (Dexie tables) and `catchup:v1:*` localStorage plus native Capacitor Preferences, `:76` enumerates all 11 built-in RSS hosts (including plain HTTP `highscalability.com`) and the explicit "press Sync feeds" trigger, `:82` discloses Gemini `x-goog-api-key`, Cloudflare proxy/`api.cloudflare.com`, `Authorization: Bearer`, `X-CatchUp-Key` and automatic fallback, `:148` states Catch Up data is outside the main backup/wipe, and `:183-185` qualifies the inventory as "every audited path", not an absolute impossibility claim. Guard: `src/components/privacy/__tests__/privacyInventory.test.ts` derives hosts from `BUILTIN_FEEDS`; green in the full suite. Host page also now links to `/catchup`.

---

## 7. Honest failures, timing characterisation and QA caveats

1. **Playwright Run A (exit 1)** — 1 failure at `tests/e2e/registers.spec.ts:82`: `expect(...).toBe("Warm cache")`, received `"TTL expiry"`. The test compares two reads of a wall-clock-driven shared phase clock; host contention allowed the clock to advance between them. After stopping my own stray throwaway static server (port 4178), the full suite was run once more (timing characterisation) and was green (112/0/5). No source or test was changed. This remains a timing-sensitive test design; disclosed, not hidden.
2. **`qa-ui.mjs` Run A (exit 1)** — "lesson step, mode, and notes persistence" failed at `scripts/qa-ui.mjs:114`: `The input did not match /step 2/i. Input: 'Go to step 1: One counter serves the whole shop'`. The script clicks `Next` after waiting only for the SSR `<h1>`, so the click can race React hydration. A deterministic throwaway probe waited for `main[data-learner-hydrated="true"]` and showed `Go to step 1 …` → `Go to step 2: Follow the request, not the machine` (exit 0), proving the product path works. One characterisation re-run of `qa-ui.mjs` was then green (9/9). No script was edited.
3. **Throwaway SM-2 browser harness** hung twice and was stopped; it is an automation defect, not a product failure. Engine-level SM-2 due/review checks and the Phase 4 browser evidence stand.
4. **Harness corrections made only in temp files, disclosed:** invalid shield topology initially auto-credited a CDN shield (cdn_edge is itself a shield option), fixed by importing a non-shield `ingress_controller`; wipe result message was hidden by an automatic reload (`describeWipe` ends with "Reloading…"), so key/tombstone state was asserted instead; War Room abort ends in a finished state ("Run it back"), not back to phase `start`; an initial `createSm2Card` harness call passed the clock in the wrong argument position.
5. **No application functional failure was found.** All repeated commands above were timing characterisations after removing QA-side contention, not retries of a product defect.

---

## 8. Known limitations carried into release

From the approved Phase 5 re-review (P5-03–P5-09), all non-blocking:

- **P5-03** — `/practice` shows `0 due now` on a brand-new profile: `PracticeRunner.tsx:104` freezes `today` before post-hydration `due = new Date()`; a working "Extra practice" fallback exists. Pre-existing, out of Phase 5 scope.
- **P5-04** — `/catchup` absent from primary nav, palette and sitemap; discoverable from `/privacy`, direct URL and the Android `NativeEntry` redirect. Not a dead link.
- **P5-05** — Catch Up data/credentials live outside the main backup/wipe; `clearAll()` has no caller and the visible control only resets the deck. Now explicitly disclosed on `/privacy`; no credential leak through the main backup.
- **P5-06** — Single lint warning at `cloudflare-worker/catchup-ai-proxy.js:27`; 0 errors, out of application source.
- **P5-07** — Content-count regression guard intact (7 tracks / 53 lessons / 8 blogs / 16 labs / 48 primitives, 5 tools, 10 security practices); informational.
- **P5-08** — Carried test-form caveats: source-text-only UI assertions, unused SM-2 trigger helpers, theoretical FSRS hydration newest-wins edge, browser-only DoH preflight untested in Node, no component-mount tests for some Phase 3 surfaces, War Room in-panel trace snippets/pause absent, `LabBrief` hydration flash, chaos-kind prose mismatch, and the documented p95 vsync tolerance.
- **P5-09** — Cosmetic wording scope in Catch Up AI section ("only things that send data" reads as scoped to AI actions; RSS sync is disclosed separately).
- **QA-observed (no blocker ID):** the timing-sensitive registers phase-clock test (§7.1), the pre-hydration click in `qa-ui.mjs` (§7.2), the modelled-shield "Remove" button becoming disabled once credited, and the higher homepage initial-JS figure (1,160,189 bytes) versus Phase 1, still under budget.

---

## 9. Final disposition

Every required gate is green on the current post-fix tree: strict TypeScript, lint (0 errors), **88 files / 912 tests**, static export (**516 pages / 424 directories**), three-viewport Playwright (**117 scheduled / 112 passed / 0 failed / 5 skipped**), 200/400 scale certification (**5/5**, two green rounds), and all five standalone QA scripts (18/18, 36/36 score 100, 15/15, P0/P1/P2=0, 9/9). The 23-check throwaway edge-case harness and the engine checks are green. Both former release blockers are fixed and independently verified; P5-03–P5-09 are accepted non-blocking limitations. All servers were stopped and their ports verified free.

**FINAL DECISION: PASS.** No blocker IDs remain. SysCraft Phase 5 is certified for release.

*Signed: Phase 5 FINAL EXHAUSTIVE QA subagent — 2026-11-29.*
