# Catch Up — integration-kit audit record

Concise record of the portable Catch Up learning layer and the verification performed on its
integration kit. No application source behavior was changed by this audit; only documentation and
the exporter's failure handling were adjusted.

## What the feature is

Catch Up converts engineering-blog articles into a mobile-first, animation-driven, Slack-style
swipeable card feed for system design. Each card opens a deep dive with real scale context, an
interactive architecture canvas (pinch-zoom, pan, tap-to-inspect nodes, step-by-step request
walkthrough), a written breakdown of mechanics / trade-offs / failure modes / reusable patterns,
and scenario-based revision questions.

- **Four internal tabs** in one route: Feed · Library · Quiz · Settings (`CatchUpApp.tsx` owns tab
  state; the deep dive is an overlay).
- **12 complete offline articles** — `seedArticlesA.ts` + `seedArticlesB.ts`, each with four
  canonical sections, three quiz questions and a full node/edge/step diagram.
- **Spaced repetition** on a fixed `1 → 3 → 7 → 14` day ladder (`SRS_INTERVAL_DAYS`), with
  `shaky → good` / `solid → easy` confidence grading and an SM-2-style ease tail after day 14.
- **Optional AI pipeline** behind one `AiProvider` interface: Gemini BYOK or Cloudflare Workers AI,
  Zod-validated responses, and `withFallback` retrying the other provider on any failure.
  Cloudflare browser/WebView calls route through the copied `cloudflare-worker/` proxy.
- **Android wrapper**: haptics, on-device daily + SRS notifications, edge-to-edge status bar,
  splash hide, safe-area padding. All Capacitor plugins are dynamically imported and fail soft.

### Local-first / no-account goals

- Seed content is plain TypeScript, so the deck is fully usable with **zero network and zero
  credentials** — RSS ingestion and the AI pipeline are opt-in enhancers only.
- `src/lib/catchup/db.ts` is Dexie/IndexedDB-first with a `localStorage` mirror fallback for
  restricted WebViews/private mode; no server and no account are required to persist progress.
- `src/lib/catchup/native.ts` reads/writes Capacitor Preferences on device and falls back to
  `localStorage` on the web. API keys stay in Settings on the user's own device.
- `/catchup` is loaded with `next/dynamic({ ssr: false })`, so React Flow, Dexie, Framer Motion and
  Capacitor never run at build/prerender time; the static export works offline in the WebView.

## Integration artifacts

| Artifact | Role |
|---|---|
| `integration/README.md` | Feature overview, architecture sketch, five portability decisions, generated-artifact exclusions |
| `integration/FEATURE_SPEC.md` | Screens, data model, persistence, AI pipeline, native adapter, extension points, non-negotiables |
| `integration/INSTALL.md` | Exact `npm install`, exporter command, three config-fragment merges, AI/Android setup, verification checklist |
| `integration/manifest.json` | 45 hand-written source files (single source of truth) |
| `integration/snippets/next.config.ts` | `output: "export"` + `images: { unoptimized: true }` |
| `integration/snippets/layout-changes.txt` | CSS import order, `NativeEntry`, `SiteShellGate` |
| `integration/snippets/capacitor.config.ts` | Splash, status bar, notification icon config |
| `integration/snippets/package-dependencies.json` | Exact dependency list (plus optional Capacitor set) |
| `scripts/export-catchup-kit.mjs` | Copies every manifest file, preserving paths; exits non-zero on a partial copy |

Manifest contents: `src/app/catchup.css`, `src/app/catchup/{layout,page}.tsx`, 17
`src/components/catchup/**` files (UI plus the privacy-disclosure test), 6 `src/data/catchup/**`
files (incl. both seed files and the integrity test), 15 `src/lib/catchup/**` files (db, native,
rss, srs, AI providers + tests, incl. the Gemini transport test), the Zustand store, shared types,
and 3 `cloudflare-worker/**` files. Generated artifacts (`out/`,
`.next/`, `node_modules/`, `android/` incl. `app/build/` / `.gradle/`, `integration/catchup-source/`,
Cloudflare `.wrangler/` state) are deliberately excluded — regenerate them in the target app.

Install: `node scripts/export-catchup-kit.mjs ../my-other-app`, install the listed dependencies,
merge the three config fragments, then `npm run dev` / `npx tsc --noEmit` / `npm run build`.

## Verification performed (exact commands and counts)

Run from `C:\Users\varun\Desktop\sysDesign`:

1. **Exporter into an out-of-repo temp target**
   `node scripts/export-catchup-kit.mjs %LOCALAPPDATA%\Temp\opencode\catchup-kit-audit3`
   → `Copied 45/45 Catch Up files ...`, exit code `0`, and a SHA-256 comparison of every
   source/copy pair reported **45/45 byte-identical**. A set comparison of all on-disk Catch Up
   source files against the manifest reported **0 unlisted, 0 stale** files.
2. **Targeted Vitest files**
   `npx vitest run src/lib/catchup/__tests__/srs.test.ts src/data/catchup/__tests__/seedIntegrity.test.ts src/lib/catchup/ai/__tests__/aiContracts.test.ts src/lib/catchup/ai/__tests__/cloudflareRequest.test.ts src/components/catchup/__tests__/settingsDisclosure.test.ts src/lib/catchup/ai/__tests__/geminiTransport.test.ts`
   → **6 test files passed / 49 tests passed**: srs 17, seedIntegrity 12, aiContracts 10,
   cloudflareRequest 3, settingsDisclosure 5, geminiTransport 2. Confirms the 12-article /
   4-section / 3-quiz integrity rules, the `1/3/7/14` ladder, both provider contracts, the
   P5-01 disclosure copy, and that the Gemini key is absent from the request URL.
3. **Gates after the P5-01 edits**:
   - `npx vitest run --reporter=dot` → exit `0`, **88 test files / 912 tests passed**.
   - `npx tsc --noEmit` → exit `0`, zero errors.
   - `npm run lint` → exit `0`, 0 errors and 1 pre-existing warning
     (`cloudflare-worker/catchup-ai-proxy.js:27` — `import/no-anonymous-default-export`, in a file
     this audit did not touch).
   No build, Playwright or perf harness was run here; those remain with the final QA owner.

## Changes made (initial kit audit + P5-01 fix)

Initial kit audit:
- `integration/README.md` — enumerated the four snippet files; added an explicit
  "What is deliberately NOT in the kit (generated artifacts)" section; noted the manifest is the
  single source of truth.
- `integration/INSTALL.md` — documented partial-copy failure/exit behavior and the generated
  artifact exclusions; named the three config fragments vs. the dependency list.
- `scripts/export-catchup-kit.mjs` — sets a non-zero exit code when any manifest source file is
  missing, so a partial kit cannot be mistaken for success. Output text is unchanged.
- `docs/overhaul/catchup-integration.md` — created as this record.

P5-01 fix:
- `src/components/catchup/settings/SettingsView.tsx` — replaced the absolute
  "credentials and progress never leave this device" claim with a conditional disclosure at the
  top of Settings, plus opt-in notes beside the AI check/generate actions (key/token destinations,
  fallback) and the RSS Sync action; the Cloudflare note now distinguishes the browser-supplied
  `Authorization: Bearer` / `X-CatchUp-Key` headers from the Worker's server-side
  `CATCHUP_PROXY_SECRET`.
- `src/lib/catchup/ai/gemini.ts` — moved the BYOK key from `?key=` in the URL to the
  `x-goog-api-key` request header (supported by the Gemini REST API; no provider-contract change).
- `src/components/catchup/__tests__/settingsDisclosure.test.ts` (new) — pins the absence of the
  absolute claim and the presence of the conditional opt-in disclosure and accurate credential
  handling.
- `src/lib/catchup/ai/__tests__/geminiTransport.test.ts` (new) — mocked-fetch proof that the key
  is in the header and never in the URL, including a custom model id and an error path.
- `integration/manifest.json` — added both new tests (45 files); this file updated to match.

No privacy-page files, other owners' sources, `docs/overhaul/phase-status.md`, or Phase 3/5
QA/review files were touched.

## Extension points

- **New domain** — add to `SYSTEM_DOMAINS` in `src/types/catchup/index.ts`; domain pills and
  mastery bars derive automatically.
- **New AI provider** — implement `AiProvider` (`src/lib/catchup/ai/types.ts`) and register it in
  `AI_PROVIDERS` (`src/lib/catchup/ai/index.ts`), then add its id to `AiProviderId`.
- **New content** — replace/extend `seedArticlesA.ts` and `seedArticlesB.ts`; the 12-article
  integrity test guards sections, quizzes and diagram references. Adding files requires updating
  `integration/manifest.json`.
- **New feed** — add to `src/data/catchup/feeds.ts` or let users add one in Settings.
- **Different route** — move `src/app/catchup/**` and update `NativeEntry`'s `/catchup.html`
  redirect; update `SiteShellGate`'s path prefix if needed.
- **Different host shell** — adapt `SiteShellGate.tsx` to the host's global dock/overlay names.

## Contradictions and host inventory

Against the portable feature spec: none (12 articles, 1/3/7/14, four tabs, client-only
`ssr:false`, `SiteShellGate`/`NativeEntry`, Gemini BYOK + Cloudflare with Zod validation and
fallback, Dexie/IndexedDB + Capacitor Preferences, Android haptics / notifications / status bar /
splash, and all documented extension points).

At the host-app privacy boundary, Phase 5 review found **P5-01** (the absolute Settings claim vs.
the AI/RSS network paths) — now fixed as recorded above. **P5-02** (`/privacy` exhaustive inventory)
is owned by the Privacy copy owner; the Catch Up half of that inventory, for their use, is:

- **Local stores**: `catchup-db` IndexedDB (Dexie), `catchup:v1:*` localStorage mirror, and
  Capacitor Preferences with a localStorage fallback (`src/lib/catchup/native.ts`).
- **Gemini**: `generativelanguage.googleapis.com` on **Check connection / Generate only**; API key
  in the `x-goog-api-key` **header**, never in the URL (changed by this fix).
- **Cloudflare**: `api.cloudflare.com` when called off-device, or the user-configured Worker proxy
  URL in a browser; API token in `Authorization: Bearer`, optional `X-CatchUp-Key` checked by the
  Worker against its server-side `CATCHUP_PROXY_SECRET`. The Worker forwards the token to
  `api.cloudflare.com`.
- **Fallback**: on any provider failure, `withFallback` retries the other configured provider, so
  both hosts may be contacted during one explicit action.
- **RSS**: 11 built-in feeds plus user-added URLs, fetched only on **Sync now**; one built-in feed
  is plain HTTP (`http://highscalability.com/feed`). No account, no background sync.
- No credentials are sent by hydration, feed toggles, reminders, quiz, or card viewing.
