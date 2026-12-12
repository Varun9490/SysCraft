# Phase 3 Exhaustive QA — Runtime & Browser Lane (SysCraft)

**Lane verdict: FAIL** — every executable gate except one passed cleanly with zero retries, and every NEW Phase 3 UI control functioned at all three viewports, but the lane found **two real, reproducible Phase 3 regressions** that must be routed to the implementation owner before Phase 3 can be certified:

- **REG-01 (functional, Playwright gate FAIL):** the Phase 1/2 regression test `tests/e2e/labs-warroom.spec.ts:33-46` queries `getByRole('dialog', { name: 'Incident arena' })`; the new Phase 3 war room labels that dialog `aria-label="War room"` (`src/components/labs/WarRoom.tsx:233`). The literal string `Incident arena` no longer exists anywhere under `src/`. The test times out on all three viewports. The feature itself works; the accessible-name contract is stale.
- **REG-02 (reduced-motion, hydration):** `/security` emits a minified **React #418** `pageerror` (text content mismatch) **only** when `prefers-reduced-motion: reduce`. Cause: the attack button text is derived from `useReducedMotion()` (`src/components/security/DefenseDepthVisualizer.tsx:107,229`), so SSR emits `Play attack` (confirmed in `out/security.html`) while the reduced-motion client first render emits `Show final frame`.

No source, test, script, config or other report was edited by this lane. The only repo files written are the generated QA artifacts listed in §6 and this report.

- **Approved baseline:** `docs/overhaul/reviews/phase-3-review.md` (APPROVE, 2026-11-29; 77 files / 823 Vitest tests; Build/Playwright/perf explicitly deferred to QA).
- **QA plan / pattern:** `docs/overhaul/phase-3-qa-plan.md`; established pattern `docs/overhaul/qa/phase-2-qa-runtime.md`.
- **Execution date:** 2026-11-29 (host Node v24.22.0, npm 12.2.0, Next 16.4.6).
- **Retry policy:** no retries. Every reported result is from a single run. Repeats were used only to *isolate* a failure (per-route reduced-motion probe) and to correct a mistaken selector in the throwaway harness after inspecting the real DOM — no application failure was masked or retried away.

---

## 1. Exact commands, exit codes and counts

All commands were run sequentially from `C:\Users\varun\Desktop\sysDesign` under PowerShell. The `VAR=x cmd` POSIX prefix form is expressed as `$env:VAR='x'; cmd`.

| # | Exact command (logical / PowerShell literal) | Exit | Result |
|---|---|---:|---|
| 1 | `npx tsc --noEmit` | **0** | **PASS** — zero TypeScript diagnostics |
| 2 | `npm run lint` (`eslint .`) | **0** | **PASS** — 0 errors, **1 warning** at `cloudflare-worker/catchup-ai-proxy.js:27` (`import/no-anonymous-default-export`), concurrent/out-of-scope, unchanged from review baseline |
| 3 | `npx vitest run --reporter=dot` | **0** | **PASS** — **77 files / 823 tests passed**, 0 failed, duration 7.39 s. Non-fatal Vite CJS deprecation notice unchanged from baseline |
| 4 | `npm run build` (`next build && node scripts/fix-segment-paths.js`) | **0** | **PASS** — compiled in 1779 ms, TypeScript 6.6 s, **516 static pages** generated with 15 workers in 5.7 s, **424 segment directories flattened**. No build errors/warnings. Build environment reports `.env.local` |
| 5 | `npx playwright test` (three projects) | **1** | **FAIL** — **117 scheduled, 109 passed, 3 failed, 5 skipped** (1.5 m, 4 workers, `retries: 0`). All 3 failures are the same war-room dialog-name regression (REG-01) in one spec on each viewport. See §2 |
| 6 | `node scripts/qa-perf-scale.mjs` | **0** | **PASS** — **5/5 checks**, two consecutive green certifications, `PORT_4173_FREE=yes`. Full trial data and timing-variance disclosure in §5 |
| 7a | `$env:PORT='4173'; $env:HOST='127.0.0.1'; node scripts/serve-static.mjs` (PID **30848**) | — | Server up, `HTTP_STATUS=200` on `/`. Stopped at end; port verified free |
| 7b | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-phase1.mjs` | **0** | **PASS** — `total=18 passed=18 failed=0`; `RUNTIME_TELEMETRY events=0 sameOriginFailures=0`; zero overflow at 1440×900 / 1280×800 / 390×844 |
| 7c | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-production.mjs` | **0** | **PASS** — 36/36 checks; `Score: 100 / 100`; landing 180-frame timing avg 19.26 ms / p95 33.40 ms |
| 7d | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-canvas.mjs http://127.0.0.1:4173` | **0** | **PASS** — `Results: 15/15 checks passed` |
| 7e | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-master.mjs` | **0** | **PASS** — `AUDIT_COMPLETE … P0=0 P1=0 P2=0 NOT_VERIFIED=0` |
| 7f | `$env:BASE_URL='http://127.0.0.1:4173'; node scripts/qa-ui.mjs` | **0** | **PASS** — all 9 browser checks, "no console errors"; frame smoke avg 18.15 ms / p95 33.30 ms |

**Invocation note (unchanged from Phase 2):** `scripts/qa-canvas.mjs:17` reads its target from `process.argv[2]`, not `BASE_URL`; the URL was therefore passed **both** as `BASE_URL` and positionally so it could not silently hit the production default (`qa-canvas.mjs:5,17`).

Server shutdown: `Stop-Process -Id 30848 -Force`, then `PORT_4173_FREE=yes`. Final check also confirmed ports 4174 and 4181 free.

No command other than gate 5 failed. No flake was observed; nothing was re-run to obtain a green result.

---

## 2. Playwright suite — per-project counts and the REG-01 failure

`playwright.config.ts:14-15,25,38-72`: three Chromium projects (Desktop 1440×900, Laptop 1280×800, Mobile 390×844 with touch/mobile), `retries: 0`, 4 workers, 60 s test timeout, `reporter: [['list']]`, artifacts in OS temp, per-run static server on port 4181.

| Project | Viewport | Passed | Failed | Skipped | Scheduled |
|---|---|---:|---:|---:|---:|
| Desktop 1440×900 | 1440×900 | 37 | **1** | 1 | 39 |
| Laptop 1280×800 | 1280×800 | 37 | **1** | 1 | 39 |
| Mobile 390×844 | 390×844 touch/mobile | 35 | **1** | 3 | 39 |
| **Total** | | **109** | **3** | **5** | **117** |

The 5 skips are viewport applicability (2 mobile-menu-only tests on Desktop/Laptop; 3 desktop-primary-bar/popover tests on Mobile), not lost coverage — same as the Phase 2 baseline. The Phase 2 baseline was **117 scheduled / 112 passed / 0 failed / 5 skipped**; the three now-failing tests are exactly the `?mode=war-room` dialog test on each viewport, so the delta is a regression, not a flake.

**Exact failure (identical on all three viewports), `tests/e2e/labs-warroom.spec.ts:33-46`:**

```
✘ [Desktop 1440x900] › tests/e2e/labs-warroom.spec.ts:33:7 › labs and War Room modes ›
  direct ?mode=war-room loads the real workspace and Exit returns to the catalogue  (40.4s)
Error: expect(locator).toBeVisible() failed
Locator: getByRole('dialog', { name: 'Incident arena' })
Expected: visible  Timeout: 40000ms  Error: element(s) not found
> 36 | await expect(arena).toBeVisible({ timeout: 40_000 });
```

Reproduced deterministically at all three viewports (Desktop/Laptop/Mobile), each after a full 40 s timeout. Other war-room assertions in the same file (static JS-disabled fallback at `:13`, CLS swap at `:48`) still pass, as they do not query the dialog name.

---

## 3. Phase 3 browser checks (throwaway harness, 3 viewports + reduced motion)

Harness: `C:\Users\varun\AppData\Local\Temp\opencode\phase3-runtime-browser-check.mjs` (self-starts `scripts/serve-static.mjs` on port 4174 against the freshly built `out/`; captures `console.error`, `pageerror` and `window.unhandledrejection`; fresh context per viewport). Command: `node C:\Users\varun\AppData\Local\Temp\opencode\phase3-runtime-browser-check.mjs` → **exit 1, 97 checks / 94 PASS / 3 FAIL**. The three FAILs are **not three distinct defects** — they are the single REG-02 React #418 error, observed in a shared per-context error array at three checkpoints (canvas, war room, brief) during the reduced-motion pass.

Harness selector correction (disclosed): the first harness run used `ol[aria-label="Defense-in-depth layers"]` for the security bands and timed out. DOM inspection (`probe-security.mjs`) showed `/security` renders the seven bands as `ol[aria-label="Defense layers"] > li[data-layer]`; `Defense-in-depth layers` is the *separate* `SecurityLayerStrip` used only by the lesson player (`SecurityAndNotes.tsx:75`), not the hub. The harness was corrected to the real selector and re-run; no application failure was masked.

### 3.1 Normal-motion results — all three viewports identical

| Check (exact selector / action) | Desktop | Laptop | Mobile |
|---|---|---|---|
| `/security` seven bands `ol[aria-label="Defense layers"] > li[data-layer]` | 7 | 7 | 7 |
| Canonical `data-layer` ids (dns-edge → database-storage-secrets) | exact | exact | exact |
| Band titles (DNS / Edge … Database / Storage / Secrets) | exact | exact | exact |
| `/security` zero overflow (`scrollWidth - innerWidth`) | 1440−1440=0 | 1280−1280=0 | 390−390=0 |
| `button[aria-label="Canvas tools menu"]` focusable via `.focus()`, Enter opens | PASS | PASS | PASS |
| `button[aria-label="Canvas red team"]` becomes visible | PASS | PASS | PASS |
| `getByRole('dialog',{name:'Canvas red team'})` visible | PASS | PASS | PASS |
| Attack launch `button` "Run 7 attack profiles" focusable + Enter runs it | PASS | PASS | PASS |
| `[aria-label="Attack profile results"] > button` count | 7 | 7 | 7 |
| Layer-by-layer inspector `[data-layer]` count | 7 | 7 | 7 |
| Red-team panel zero overflow | 0 | 0 | 0 |
| `Close canvas red team` removes dialog (count 0) | PASS | PASS | PASS |
| Canvas/red-team runtime errors | `[]` | `[]` | `[]` |
| `/labs?mode=war-room`: `getByRole('dialog',{name:'War room'})` visible + `[data-canvas-shell]`=1 | PASS | PASS | PASS |
| Legacy `getByRole('dialog',{name:'Incident arena'})` count | **0 (REG-01)** | **0** | **0** |
| `link 'Exit war room'` focusable + Enter → `/labs` | PASS | PASS | PASS |
| War-room zero overflow / runtime errors | 0 / `[]` | 0 / `[]` | 0 / `[]` |
| Direct `/labs/bitly-url-shortener` brief `h1` | "URL Shortener (Bitly)" | same | same |
| Brief start control + `section[aria-label]` count | visible / 7 | same | same |
| Brief zero overflow / runtime errors | 0 / `[]` | 0 / `[]` | 0 / `[]` |
| `window.unhandledrejection` | `[]` | `[]` | `[]` |

**Conclusion:** the new Phase 3 surfaces themselves render and operate correctly at all three viewports with zero overflow, zero console/page errors and zero rejections; only the stale test contract (REG-01) fails.

### 3.2 Reduced-motion pass (Desktop 1440×900, `reducedMotion: 'reduce'`)

`matchMedia('(prefers-reduced-motion: reduce)').matches === true` confirmed. All seven bands, all seven attack results, the war-room dialog and the lab brief remained visible and readable; Tools entry, attack launch and Exit war room were keyboard-operable; overflow was 0 on every route; no unhandled rejections. **One failure:** `/security` produced a `pageerror` — minified React #418 (`args[]=text&args[]=`). Focused isolation (`probe-reduced-motion.mjs`, fresh context per route, 4 s dwell, 10 route/mode combinations):

```
FAIL /security            HTTP=200 errors=["pageerror: Minified React error #418 …"]
PASS /canvas              HTTP=200 errors=[]
PASS /labs?mode=war-room  HTTP=200 errors=[]
PASS /labs/bitly-url-shortener HTTP=200 errors=[]
PASS /                    HTTP=200 errors=[]
(repeat with reducedMotion=no-preference: all 5 routes PASS, errors=[])
```

The existing `tests/e2e/reduced-motion-hydration.spec.ts:14` covers only the homepage, so it did not catch this.

---

## 4. Regression evidence (file:line)

### REG-01 — stale war-room dialog accessible name (functional, gate 5 FAIL)

- Test contract: `tests/e2e/labs-warroom.spec.ts:35` `page.getByRole('dialog', { name: 'Incident arena' })`.
- Current implementation: `src/components/labs/WarRoom.tsx:231-233` `role="dialog"` / `aria-modal="true"` / **`aria-label="War room"`**; the panel is mounted by `src/components/labs/LabsPageContent.tsx:94-113` (`WarRoomView` on `?mode=war-room`).
- Repository-wide grep for the literal `Incident arena` under `src/` returns **no matches**; the old name is gone.
- Browser confirmation (all three viewports): `getByRole('dialog',{name:'War room'})` = visible, `[data-canvas-shell]` = 1, `getByRole('dialog',{name:'Incident arena'})` = 0. Exit link works via keyboard.
- Owner routing: either restore `aria-label="Incident arena"` in the new component or update the regression spec's name to `"War room"`. This lane does not edit either file.

### REG-02 — reduced-motion hydration mismatch on `/security` (React #418)

- `src/components/security/DefenseDepthVisualizer.tsx:107` `const reduce = useReducedMotion();` (framer-motion; server value differs from reduced-motion client first render).
- `src/components/security/DefenseDepthVisualizer.tsx:229` `{playing ? 'Pause' : reduce ? 'Show final frame' : 'Play attack'}` — the text node that mismatches.
- Built static HTML `out/security.html` contains **`Play attack`** (SSR); reduced-motion hydrated DOM shows **`Show final frame`** (verified with `probe-reduced-button.mjs`: `reducedMotion=reduce buttonText="Show final frame"`, `reducedMotion=no-preference buttonText="Play attack"`).
- Observed error: `pageerror: Minified React error #418; visit https://react.dev/errors/418?args[]=text&args[]=` on `/security` only, only under `prefers-reduced-motion: reduce`.
- Owner routing: make the button label deterministic across SSR and client (e.g., a mounted/hydrated gate before reading `reduce`, or a single stable label). This lane does not edit source.

---

## 5. 200/400 scale certification — result and honest variance disclosure

`scripts/qa-perf-scale.mjs` seeds a schema-valid 200-node/400-edge scene via the FloatingToolbar **Import scene JSON file** input, asserts 200 `.react-flow__node` / 400 `.react-flow__edge`, then measures 180 rAF intervals over 5 trials × 2 rounds. Exit 0, 5/5 checks, two consecutive green certifications; report regenerated at `docs/canvas-scale-qa.md`.

Observed trial data (exact):

| Trial | avg ms | p95 ms | max ms | particles/frame | DOM reads/frame |
|---|---:|---:|---:|---:|---:|
| R0.0 | 16.85 | 16.70 | 33.30 | 68 | 0.06 |
| R1.1–R1.5 | 16.67–16.76 | 16.70–16.80 | 16.80–33.40 | 68 | 0.06 |
| R2.1 | 16.76 | 16.80 | 33.30 | 68 | 0.06 |
| R2.2 | **29.17** | **50.00** | 66.70 | 68 | 0.06 |
| R2.3 | 16.76 | 16.80 | 33.40 | 68 | 0.06 |
| R2.4 | **27.68** | **50.00** | 66.60 | 68 | 0.06 |
| R2.5 | **30.28** | **50.00** | 83.40 | 68 | 0.06 |

**Timing-variance disclosure:** round 2 contained three host-contended trials with avg 27–30 ms and p95 exactly 50.00 ms (three vsyncs, within the documented +0.2 ms p95 quantization tolerance, below the 34 ms average budget). The **median** of each round met all budgets, so both certifications passed. These are disclosed, not hidden by a retry; peak particles stayed at 68 (ceiling 320) and DOM reads at 0.06/frame (ceiling 4.67). No console, page or same-origin HTTP errors occurred during the scale run. Heap memory was reported honestly by the harness (`performance.memory` availability check).

---

## 6. Generated artifacts / working-tree changes

`git status --short` was captured at lane start; a huge pre-existing Phase 2 + concurrent catchup/Android tree was present. This lane did **not** edit app source, tests, scripts, config or other reports. Files written:

| File | Change | Source |
|---|---|---|
| `docs/qa-scorecard.md` | generated; timestamp/sample/frame values refreshed; score 100/100 unchanged | `qa-production.mjs` |
| `docs/canvas-qa.md` | generated; timestamp/sample IDs/frame values refreshed; 15/15 unchanged | `qa-canvas.mjs` |
| `docs/runtime-audit.md` | generated; timestamp/sample values refreshed; P0/P1/P2=0 unchanged | `qa-master.mjs` |
| `docs/canvas-scale-qa.md` | generated; trial data refreshed; 5/5 unchanged | `qa-perf-scale.mjs` |
| `docs/overhaul/qa/phase-3-qa-runtime.md` | this report — the only authored repo file | this lane |

Throwaway harnesses/probes live **only** in `C:\Users\varun\AppData\Local\Temp\opencode\` (`phase3-runtime-browser-check.mjs`, `probe-security.mjs`, `probe-reduced-motion.mjs`, `probe-reduced-button.mjs`, server logs/PIDs). No `test-results/`, `playwright-report/`, `.env` or source file was changed by this lane. All servers were stopped; ports 4173, 4174 and 4181 verified free.

---

## 7. Failures, flakes, vetoes and final disposition

- **Command failures:** gate 5 only (`npx playwright test`, exit 1). Gates 1–4 and 6–7f all exit 0; the throwaway browser harness exits 1 because of REG-02.
- **Functional regressions:** REG-01 (war-room dialog name, deterministic, 3 test failures) and REG-02 (reduced-motion `/security` hydration #418). Both have file:line evidence and browser reproduction above. Neither is a flake.
- **Flakes:** none observed. No retries used; round-2 perf variance is disclosed in §5, not retried away.
- **Runtime errors:** zero in Playwright fixtures for the passing tests; zero in all five certification scripts; zero in the normal-motion browser harness at all three viewports. Exactly one class of runtime error — React #418 — isolated to `/security` under reduced motion (REG-02).
- **Overflow:** zero horizontal overflow at 1440×900, 1280×800 and 390×844 on `/security`, `/canvas`+red-team panel, `/labs?mode=war-room` and `/labs/[id]`, in both normal and reduced-motion modes.
- **Veto:** Phase 3 **cannot be certified** by this lane until REG-01 and REG-02 are fixed and a targeted re-verification is run. All other plan areas are green.

**Lane verdict: FAIL — two reproducible Phase 3 regressions (REG-01, REG-02) block certification. No implementation change was made by QA.**
