# Catch Up — feature specification

## 1. User journey

1. Open `/catchup`. A centered card stack shows one engineering-blog deep dive at a time with a
   progress bar ("7 of 12 left") and domain filter pills.
2. **Swipe right** = learned → card leaves with a green accent glow + haptic, its concepts enter
   the quiz pool. **Swipe left** = saved for deep dive. An Undo chip appears for 4 seconds.
3. **Tap the card** → shared-element-style deep dive:
   - problem & scale context with real QPS/latency/data metrics;
   - interactive architecture canvas (pinch zoom, pan, reset, fullscreen, tap-to-inspect nodes);
   - play/step walkthrough that highlights nodes and edges while narrating each hop;
   - collapsible mechanics / trade-offs / failures / patterns sections;
   - personal notes, bookmark, mark-learned, original article link.
4. **Quiz tab** presents scenario-based trade-off questions with immediate explanations of the
   right answer and each distractor. Confidence ("shaky"/"solid") drives the SM-2 schedule:
   1 → 3 → 7 → 14 days.
5. **Library** searches and groups learned/saved cards by domain or source and can sync RSS feeds.
   Each cached post has an **AI** button that generates a full new card.
6. **Settings** controls theme, Gemini BYOK or Cloudflare Workers AI credentials/model, daily
   notification time, SRS nudges, feed toggles, and a "Test the pipeline" panel.
7. On Android the app opens directly into the deck; haptics, on-device notifications, edge-to-edge
   status bar, splash and safe-area padding are active.

## 2. Screens and files

| Screen | Entry component | Notes |
|---|---|---|
| Shell / tabs | `components/catchup/CatchUpApp.tsx`, `BottomNav.tsx` | 4 tabs: Catch Up, Library, Quiz, Settings |
| Feed | `cards/CatchUpFeed.tsx`, `SwipeCard.tsx`, `CompletionState.tsx` | drag-direction lock, 110px / 620px·s⁻¹ threshold, 26px screen-edge exclusion for Android back gesture |
| Deep dive | `deepdive/DeepDiveView.tsx` | sections, notes, footer actions |
| Diagram | `deepdive/ArchitectureCanvas.tsx`, `NodeDetailSheet.tsx`, `FlowStepper.tsx` | React Flow v12, dagre compact layout, custom module-scope `nodeTypes`, active-step highlighting |
| Quiz | `quiz/QuizView.tsx`, `MasteryOverview.tsx` | scenario questions, feedback, confidence, mastery bars |
| Library | `library/LibraryView.tsx` | search, group-by, RSS sync, AI generation entry point |
| Settings | `settings/SettingsView.tsx` | credentials, model picker with neuron estimates, reminders, feeds, pipeline test |

## 3. Data model (`src/types/catchup/index.ts`)

- `Article` — source metadata, domain, difficulty, patterns, hook, scale metrics,
  `ArchitectureDiagram` (nodes/edges/steps), four `ArticleSection`s, three `QuizQuestion`s.
- `CardRecord` — `{articleId, status: unseen|learned|saved, notes, reviewCount}`.
- `QuizAttempt`, `SrsRecord` — answer history and SM-2 state keyed by concept.
- `AiSettings` — provider id, Gemini key/model, Cloudflare account/token/model/proxy URL/secret.
- `AppSettings` — theme, AI, reminders, feeds, streak.
- `RawFeedPost` — normalized RSS/Atom item used as AI input.

## 4. State and persistence

`useCatchUpStore` (Zustand) holds articles, cards, attempts, SRS, settings, feed posts, active tab
and quiz queue. Every mutation writes through `src/lib/catchup/db.ts`:

- Dexie/IndexedDB tables: `articles`, `cards`, `attempts`, `srs`, `kv`, `feedPosts`.
- localStorage mirror is the fallback when IndexedDB is unavailable.
- `src/lib/catchup/native.ts` additionally exposes Capacitor Preferences helpers.

Selectors that allocate arrays (`masteryStats`) must be memoized in the component with `useMemo`
over primitive selectors — passing them straight to Zustand v5 causes an infinite snapshot loop.

## 5. AI pipeline (`src/lib/catchup/ai/`)

Four structured jobs, all behind one `AiProvider` interface:

| Job | Output |
|---|---|
| `classifyPost` | domain, difficulty, patterns, tags, confidence |
| `generateDeepDive` | 4 sections with paragraphs and bullets |
| `synthesizeVisualization` | diagram nodes/edges/steps |
| `generateQuiz` | scenario questions, explanations, distractor rationale |

- Gemini: `generateContent` with `responseMimeType: application/json`.
- Cloudflare Workers AI: REST `/ai/run/{model}` with `response_format: json_object`, explicit
  `max_tokens: 4096`, system-prompt schema description and local Zod validation. Because
  `api.cloudflare.com` sends no CORS headers, browser/WebView calls go through a tiny Worker proxy
  (`cloudflare-worker/`).
- `withFallback` retries the other provider on any failure; `checkAiHealth` probes the selected one.
- `ingest.ts` composes all four calls into a persisted `Article`.

## 6. Native adapter

Dynamic imports only (no top-level Capacitor imports): haptics on swipe/node tap/quiz answer,
scheduled daily + SRS notifications, status bar style, splash hide, Preferences helpers. Every call
swallows errors so the web build works unchanged.

## 7. Extending the feature

- **New domain** — add to `SYSTEM_DOMAINS` in types; UI pills and mastery bars derive automatically.
- **New provider** — implement `AiProvider` in `ai/types.ts` and register it in `ai/index.ts`.
- **New feed** — add to `data/catchup/feeds.ts` or let users add one in Settings.
- **New article set** — replace/extend `seedArticlesA.ts` and `seedArticlesB.ts`; integrity tests
  in `data/catchup/__tests__/seedIntegrity.test.ts` guard references and quiz structure.
- **Host-shell conflicts** — `SiteShellGate.tsx` hides global docks/overlays on `/catchup`; adapt it
  to the host app's shell component names if needed.
- **Different route** — copy `src/app/catchup/**` to any path; update `NativeEntry`'s redirect target.

## 8. Non-negotiable implementation rules

1. `next.config.ts` must use `output: "export"` and `images: { unoptimized: true }`.
2. Every component under `src/components/**` starts with `'use client';`.
3. React Flow `nodeTypes` is defined at module scope, never inside render.
4. No `window`/`document`/`localStorage`/`AudioContext` at module top level — guard inside effects.
5. Seed content must be complete: 12 articles × 4 sections × 3 quizzes × full diagrams.
