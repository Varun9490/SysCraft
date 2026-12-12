# Phase 4 Exhaustive QA — Runtime & Browser Lane (SysCraft)

**Lane verdict: PASS — Phase 4 is certified by this lane.** Every automated gate passed on the first run with zero retries, and every NEW Phase 4 UI surface operated correctly at Desktop 1440×900, Laptop 1280×800 and Mobile 390×844, including reduced-motion variants. The lane found **no Phase 4 functional regression, no flake, no console/page error, and no horizontal overflow**. One consistent observation (`/practice` shows `0 due now` on a brand-new profile) was traced to **pre-existing HEAD code untouched by Phase 4** and is recorded as a non-blocking, out-of-scope item in §6.

- **Approved baseline:** `docs/overhaul/reviews/phase-4-review.md` (APPROVE, 2026-11-29; 85 files / 895 Vitest tests; Build, Playwright, perf and browser assertions explicitly deferred to QA 4).
- **QA plan / pattern:** `docs/overhaul/phase-4-qa-plan.md`; established pattern `docs/overhaul/qa/phase-3-qa-runtime.md`.
- **Execution date:** 2026-11-29 (host Node v24.22.0, npm 12.2.0, Next 16.4.6).
- **Retry policy:** no functional failure was retried. All eleven gates in §1 were run exactly once. The throwaway browser harness was run twice only because the **first run contained three harness defects** (a string-evaluate that was never invoked, an all-fetch count mislabelled as provider-fetches, and a missing re-enable after a component remount); these are disclosed in §5. The one remaining harness failure class is characterised in §6 and was **not** retried away.

No app source, test, script, config or other report was edited by this lane. The only authored repo file is this report; generated QA artifacts are listed in §7. Throwaway harnesses/probes live only in `C:\Users\varun\AppData\Local\Temp\opencode\`.

---

## 1. Exact commands, exit codes and counts

All commands ran sequentially from `C:\Users\varun\Desktop\sysDesign` under PowerShell. The `VAR=x cmd` POSIX prefix form is expressed as `$env:VAR='x'; cmd`.

| # | Exact command (logical / PowerShell literal) | Exit | Result |
|---:|---|---:|---|
| 1 | `npx tsc --noEmit` | **0** | **PASS** — zero TypeScript diagnostics (only `npm notice` output) |
| 2 | `npm run lint` (`eslint .`) | **0** | **PASS** — 0 errors, **1 warning** at `cloudflare-worker/catchup-ai-proxy.js:27` (`import/no-anonymous-default-export`), concurrent/out-of-scope, unchanged from the review baseline |
| 3 | `npx vitest run --reporter=dot` | **0** | **PASS** — **85 files / 895 tests passed**, 0 failed, 13.18 s. Non-fatal Vite CJS deprecation notice unchanged. Matches the approved review baseline exactly |
| 4 | `npm run build` (`next build && node scripts/fix-segment-paths.js`) | **0** | **PASS** — compiled in 9.4 s, TypeScript 13.8 s, **516 static pages** generated with 15 workers in 6.1 s, **424 segment directories flattened**. No build errors/warnings. Phase 4 routes `/settings`, `/privacy`, `/practice`, `/quiz`, `/canvas`, `/workspace` are all emitted as static pages |
| 5 | `npx playwright test` (three projects) | **0** | **PASS** — **117 scheduled, 112 passed, 0 failed, 5 viewport skips** (45.5 s, 4 workers, `retries: 0`). Matches the Phase 3 certified baseline; the two Phase 3 regressions (REG-01 war-room name, REG-02 reduced-motion `/security` #418) are gone |
| 6 | `node scripts/qa-perf-scale.mjs` | **0** | **PASS** — **5/5 checks**, **2 consecutive green certifications**, `PORT_4173_FREE=yes` |
| 7a | `$env:PORT='4173'; $env:HOST='127.0.0.1'; node scripts/serve-static.mjs` (PID **39896**) | — | Server up, `HTTP_STATUS=200` on `/`. Stopped at end; port verified free |
| 7b | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-phase1.mjs` | **0** | **PASS** — `total=18 passed=18 failed=0`; `RUNTIME_TELEMETRY events=0 sameOriginFailures=0`; zero overflow at all three viewports |
| 7c | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-production.mjs` | **0** | **PASS** — 36/36 checks; `Score: 100 / 100`; landing frame timing avg 19.91 ms / p95 33.40 ms |
| 7d | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-canvas.mjs http://127.0.0.1:4173` | **0** | **PASS** — `Results: 15/15 checks passed` |
| 7e | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-master.mjs` | **0** | **PASS** — `AUDIT_COMPLETE … P0=0 P1=0 P2=0 NOT_VERIFIED=0` (29 P1 + 10 P2 checks, all passed) |
| 7f | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-ui.mjs` | **0** | **PASS** — all 9 browser checks, "no console errors"; frame smoke avg 18.52 ms / p95 33.40 ms |

`scripts/qa-canvas.mjs:17` reads its target from `process.argv[2]`, not `BASE_URL`; the URL was therefore passed **both** as `BASE_URL` and positionally so it could not silently hit the production default. Server shutdown: `Stop-Process -Id 39896 -Force`, then `PORT_4173_FREE=yes`. The perf harness also left 4173 free; the browser harness used 4174 (`PORT_4174_FREE=yes`) and probes used 4175–4178 (all freed).

**No command failed. No flake was observed. Nothing was re-run to obtain a green result.**

---

## 2. Playwright suite — per-project counts

`playwright.config.ts`: three Chromium projects (Desktop 1440×900, Laptop 1280×800, Mobile 390×844 with touch/mobile), `retries: 0`, 4 workers, `reporter: [['list']]`, per-run static server on port 4181.

| Project | Viewport | Passed | Failed | Skipped | Scheduled |
|---|---|---:|---:|---:|---:|
| Desktop 1440x900 | 1440×900 | 38 | 0 | 1 | 39 |
| Laptop 1280x800 | 1280×800 | 38 | 0 | 1 | 39 |
| Mobile 390x844 | 390×844 touch/mobile | 36 | 0 | 3 | 39 |
| **Total** | | **112** | **0** | **5** | **117** |

The 5 skips are viewport applicability (mobile-menu-only on Desktop/Laptop; desktop-primary-bar/popover tests on Mobile), not lost coverage — identical to the Phase 2/3 baselines.

---

## 3. Phase 4 browser harness (throwaway, 3 viewports × normal + reduced motion)

Harness: `C:\Users\varun\AppData\Local\Temp\opencode\phase4-runtime-browser-check.mjs`. It self-starts `scripts/serve-static.mjs` on port 4174 against the freshly built `out/`, uses a fresh browser context per pass, attaches `console.error`, `pageerror`, `page.on('request')` and `window.unhandledrejection` collectors, and installs an in-page `window.fetch` spy that records every call (URL, method, header names) and returns a **mocked** provider response.

Final run: `node …phase4-runtime-browser-check.mjs` → **exit 1, 285 checks / 279 PASS / 6 FAIL**. All six failures are the single pre-existing, out-of-scope `/practice` due-queue behaviour of §6 (one per pass). Each normal pass ran 47 checks; each reduced-motion pass ran 48 (one extra `prefers-reduced-motion` assertion).

### 3.1 /settings — BYOK validation, Saved, clear-key (all 6 passes identical)

| Exact action / selector | Result |
|---|---|
| `section[aria-labelledby="ai-heading"] input[type="password"]` focusable via `.focus()` | PASS |
| Save button (`/Save key|Saved/`) focusable | PASS |
| Fill `abc` (3 chars) → click Save | accessible `p#byok-error[role="alert"]` visible: *"Key not saved — API key must be 8–256 characters. Nothing was stored; correct the key and …"*; `aria-invalid="true"`; button stays `Save key` (**no "Saved"**); `localStorage['syscraft.byok']` still unset — all PASS |
| Fill `abcdefgh1234` → click Save | button text becomes **"Saved"**; `syscraft.byok` contains the key — PASS |
| Click **Clear key** | credential removed from localStorage, key input emptied — PASS |
| Keyboard-only: focus key field, type valid key, focus Save, `Enter` → "Saved"; focus Clear, `Enter` → key removed | PASS |
| `scrollWidth - innerWidth` = **0** | PASS |

### 3.2 /privacy — disclosures and readability (all 6 passes identical)

Both `section[aria-label="Stays local"]` and `section[aria-label="Optional network calls"]` render. All 11 required disclosure phrases were found in rendered body text: `generativelanguage.googleapis.com`, `api.openai.com`, `api.anthropic.com`, `HuggingFace CDN`, `Load WebGPU model`, `Llama-3.2-1B-Instruct-q4f16_1-MLC`, `Web Speech Recognition`, `remote Google speech service`, `SpeechSynthesis`, `does not retry in the background`, `syscraft.byok`. After scrolling into view, the first disclosure paragraph had computed `opacity ≥ 0.9`, non-zero box and `visibility !== hidden` — PASS in normal **and** reduced motion. The "Open settings" link is focusable; overflow = 0.

### 3.3 /practice and /quiz — hydration gates and resurfaced banners (all 6 passes identical)

- `/practice`: **148 items tracked** appeared only after `hydrateFromDb()` + post-hydration `ensureCard()`; zero runtime errors. A due SM-2 row was seeded directly into IndexedDB (`syscraft_db_v1` / `fsrsCards`, `moduleId:"sm2"`, `dueAt` in the past), the page reloaded, and `section[aria-label="Resurfaced reviews"]` rendered with content — **PASS**. The section's "Not yet"/"Recalled" grade buttons and `Start review session` button are focusable. (The separate `0 due now` count is §6.)
- `/quiz`: the `!hydrated ? "Loading your local progress…" : <QuizDeckReady>` gate settles with no error; a seeded `syscraft.learner.v1` mastery record carrying an additive `sm2` field produced the visible *"1 missed idea resurfaced from your local review schedule and placed first in this set"* banner — **PASS**. With seeded `completedLessons:["single-server"]`, `[data-quiz-active="true"] button` count = 4 and the first answer button was focusable and Enter-operable — **PASS**. Overflow = 0.

### 3.4 /canvas — Socratic reviewer, disabled-by-default and zero pre-invocation network (all 6 passes identical)

Flow: `page.goto('/canvas')` → `header button[title*="palette"]` (opened when collapsed on mobile) → **Tools** tab → **BYOK Staff Reviewer** button → `getByRole('dialog',{name:'BYOK staff reviewer'})`.

| Check | Result |
|---|---|
| Panel disabled by default: **Enable reviewer** visible, **Ask reviewer** count = 0 | PASS |
| Zero external `page.on('request')` events on `/canvas` mount and zero provider-host requests | PASS (`external=none`) |
| Zero provider **fetch** calls on panel mount | PASS (`providerFetches=0`) |
| **Enable reviewer** focusable; **Reviewer API key** field focusable; fill valid key; **Save key locally** → status *"Key saved in this browser only. No provider has been contacted."*; 1.2 s dwell to catch timers | zero provider fetches and zero external request events — PASS |
| Route change `/privacy` → `/canvas` → reopen panel | panel is **disabled again on remount** (PASS), re-enabled, 800 ms dwell — zero provider fetches, zero external requests — PASS |
| **Ask reviewer** focusable → `Enter` (the single explicit invocation) | **exactly one** provider fetch: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent`; key absent from URL (`x-goog-api-key` header present, header names `Content-Type,x-goog-api-key`); mocked `BYOK cloud` result surfaced — PASS |
| Zero **real** external network events at any checkpoint | PASS (`external=0`) |
| **Clear key** in the reviewer, 500 ms dwell | no additional provider fetch; `syscraft.byok` removed — PASS |
| Panel zero overflow; zero console/page errors; zero unhandled rejections | PASS |

**Plain statement about transmission:** the browser test did **not** exercise a real provider round-trip. No real credential was used and `window.fetch` was stubbed in-page to return a canned response, so the one observed invocation was intercepted before leaving the browser. The "zero external requests" claim is proven by Playwright request events; the "exactly one invocation, only on Ask" claim is proven by the in-page fetch-call log. A real network transmission to a third-party provider was deliberately not performed.

### 3.5 Keyboard reachability and reduced motion

Keyboard focus + Enter was exercised for: settings key field, Save key, Clear key; privacy "Open settings" link; practice Start review session; quiz answer buttons; reviewer Enable reviewer, key field, Ask reviewer, Clear key, close. All passed at all three viewports. Reduced-motion contexts (`reducedMotion:'reduce'`, `matchMedia(...).matches === true` asserted at each pass) preserved readable disclosure text, all controls, zero overflow and zero runtime errors at all three viewports. `Reveal`/`StaggerGroup` render plain visible markup under reduced motion (`src/components/ui/motion.tsx:34-35,59-60,87-88`), so no Phase 4 content is hidden behind animation.

---

## 4. Scale and performance

`node scripts/qa-perf-scale.mjs` (200 nodes / 400 edges, 5 trials × 2 rounds): exit 0, 5/5 checks, two consecutive green certifications. All ten trials were tight — avg **16.67–16.76 ms**, p95 **16.70–16.80 ms**, max 16.80–33.40 ms, peak particles **68** (ceiling 320), DOM reads **0.06/frame** (ceiling 4.67). No timing-variance excursion occurred in this run (unlike the disclosed round-2 contention in the Phase 3 lane). Zero console, page or same-origin HTTP errors. Report regenerated at `docs/canvas-scale-qa.md`.

---

## 5. Failure and flake disclosure

1. **Harness run 1 (invalidated, disclosed):** 35 checks / 29 PASS / 6 FAIL, ending in a fatal timeout. Three harness defects caused every reported failure: (a) `page.evaluate(SEED_SM2)` was passed a function *source string*, which Playwright evaluates but does not invoke, so the SM-2 row was never seeded; (b) the "no provider fetch" checks counted **all** fetch calls (10 same-origin calls on `/canvas` mount) rather than provider-host calls only; (c) after a route change the reviewer panel correctly remounts disabled, but the harness did not click **Enable reviewer** again before looking for **Ask reviewer**. None of these was an application failure. The harness was corrected in temp only and re-run; no app file was changed.
2. **Harness run 2 (final):** 285 checks / 279 PASS / 6 FAIL. The six failures are the **same single pre-existing behaviour**, one per viewport/motion pass: `/practice` displays `0 due now` on a brand-new profile. See §6.
3. **Flakes:** none. No automated gate and no browser check changed result between equivalent passes; all six viewport/motion passes produced identical outcomes apart from that one pre-existing count.

---

## 6. Non-blocking observation — `/practice` new-profile due count (pre-existing, out of Phase 4 scope)

On a brand-new profile `/practice` reports **0 due now** even though 148 cards were created after hydration. Characterisation:

- `src/components/practice/PracticeRunner.tsx:104` freezes `today = useMemo(() => new Date(), [])` on first render.
- `:125-131` creates cards in a **post-hydration** effect; `createNewCard()` stamps `due = new Date()` at that later moment (`src/engine/fsrsScheduler.ts:56-69`).
- `:135-145` filters `new Date(card.due).getTime() <= today.getTime()`, so cards stamped after the frozen clock are not counted as due in that session. A working "Extra practice (not-yet-due)" fallback (`PracticeRunner.tsx:349-356`) keeps the review flow usable.
- `git show HEAD:src/components/practice/PracticeRunner.tsx` confirms the frozen `today` and the `<= nowMs` due filter are **unchanged from HEAD**; the Phase 4 diff only adds SM-2 imports, resurfacing selection and the resurfaced-review banner. Probes `phase4-probe-practice{,2,3,4}.mjs` reproduced the count and confirmed no runtime error and no console/page event.

This is therefore a pre-existing FSRS queue-timing quirk, not a Phase 4 regression, and does not gate certification. Candidate Phase 5 polish: refresh `today` after card creation, or make `ensureCard` stamp a due time at/before the render clock.

---

## 7. Generated artifacts / working-tree changes

`git status --short` was captured at lane start; a large pre-existing Phase 1–3 + concurrent catchup/Android tree was present. This lane did **not** edit app source, tests, scripts, config or other reports. Files written:

| File | Change | Source |
|---|---|---|
| `docs/qa-scorecard.md` | generated; timestamp/sample/frame values refreshed; score 100/100 unchanged | `qa-production.mjs` |
| `docs/canvas-qa.md` | generated; timestamp/sample IDs/frame values refreshed; 15/15 unchanged | `qa-canvas.mjs` |
| `docs/runtime-audit.md` | generated; timestamp/sample values refreshed; P0/P1/P2=0 unchanged | `qa-master.mjs` |
| `docs/canvas-scale-qa.md` | generated; trial data refreshed; 5/5 unchanged | `qa-perf-scale.mjs` |
| `docs/overhaul/qa/phase-4-qa-runtime.md` | this report — the only authored repo file | this lane |

Throwaway harnesses/probes exist **only** in `C:\Users\varun\AppData\Local\Temp\opencode\` (`phase4-runtime-browser-check.mjs`, `phase4-probe-practice.mjs`, `phase4-probe-practice2.mjs`, `phase4-probe-practice3.mjs`, `phase4-probe-practice4.mjs`). No `test-results/`, `playwright-report/`, `.env` or source file was changed by this lane. All servers were stopped; ports 4173–4178 verified free.

---

## 8. Final disposition

- All eleven automated gates pass (§1), including the two gates deferred from the perfection review and the full three-viewport Playwright suite.
- Every Phase 4 plan area is covered: SM-2/hydration and resurfacing in the browser (§3.3), BYOK validation/Saved/clear (§3.1), zero pre-invocation provider transmission with the sole Ask invocation path (§3.4), privacy disclosure accuracy (§3.2), keyboard and reduced-motion readability (§3.5), and 200/400 scale (§4).
- No functional failure, no flake, no console/page error, no unhandled rejection and no horizontal overflow was found in any Phase 4 surface.
- The only failing browser assertion is a documented pre-existing, out-of-scope FSRS due-count quirk (§6), not a Phase 4 defect.

**PASS — Phase 4 (SM-2 retention and optional BYOK Socratic reviewer) is certified by the runtime/browser lane.**
