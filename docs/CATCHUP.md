# Catch Up — System Design Revision (Web + Android)

A mobile-first, animation-driven learning app that turns engineering-blog deep dives into a
Slack-style "Catch Up" card feed. Every card opens a full architectural breakdown with an
interactive diagram, a step-by-step request walkthrough, scenario quizzes and spaced repetition.

The app lives at **`/catchup`** on the existing static-export website. The same `out/` build is
wrapped by Capacitor into an installable Android app.

---

## 1. Run it

```bash
npm install
npm run dev
# open http://localhost:3000/catchup
```

Because the workspace is a Next.js static export, the production build is a plain folder of
HTML/CSS/JS — no server required:

```bash
npm run build      # -> out/
```

Deploy `out/` to any static host (already configured for the existing site). `/catchup` ships as
`out/catchup/index.html`.

---

## 2. Android build

```bash
npm install               # installs Capacitor 8 plugins
npm run build             # refresh out/
npm run cap:sync          # copy web assets + sync native plugins
npm run cap:open          # open android/ in Android Studio
```

In Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
The debug APK lands in `android/app/build/outputs/apk/debug/app-debug.apk`.

For a release AAB, use **Build → Generate Signed Bundle / APK** with your own keystore.

CLI-only debug build:

```bash
npm run cap:build:apk
```

The APK opens directly into the Catch Up deck: `NativeEntry` detects a Capacitor runtime and
redirects `/` to `/catchup`.

### Native capabilities wired up

| Capability | Plugin | Where |
| --- | --- | --- |
| Daily study reminder + SRS nudges | `@capacitor/local-notifications` | `src/lib/catchup/native.ts` |
| Swipe / node tap / quiz haptics | `@capacitor/haptics` | catchup stores and UI |
| Edge-to-edge dark status bar | `@capacitor/status-bar` | `CatchUpApp.tsx` |
| Dark splash | `@capacitor/splash-screen` | `capacitor.config.ts` + `drawable/splash.xml` |
| Secure local credentials | `@capacitor/preferences` | `native.ts` with localStorage fallback |
| Notch / gesture-bar padding | CSS `env(safe-area-inset-*)` | `src/app/catchup.css` |

**Adaptive icon:** `android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml` +
`drawable/ic_launcher_foreground.xml` + `values/ic_launcher_background.xml`.
Notification icon: `drawable/ic_stat_icon.xml`. Splash: `drawable/splash.xml`.

### Gesture tuning

Cards use `dragDirectionLock` and only commit a swipe past **110 px** or **620 px/s** velocity.
Drags that begin within 26 px of either screen edge are ignored so Android's edge-back gesture
is never hijacked. Diagrams have `nodesDraggable={false}` and pan-on-drag with pinch zoom; the
full-screen canvas closes with Android back / Escape.

---

## 3. AI engine (dual provider)

Settings → **AI engine** toggles between:

1. **Google Gemini (BYOK)** — enter a Google API key; default model `gemini-2.0-flash`.
2. **Cloudflare Workers AI (Neurons)** — account ID, API token and model
   (`@cf/meta/llama-3.3-70b-instruct-fp8-fast` by default).

Both adapters live in `src/lib/catchup/ai/` behind one `AiProvider` interface. Each structured
call is validated with Zod, and `withFallback` automatically retries the other provider when the
selected one fails. The **Check connection** button runs a tiny health probe and reports latency.

The pipeline supports classification, deep-dive summarization, visualization synthesis and quiz
generation. Credentials are stored locally only (Capacitor Preferences / localStorage).

---

## 4. Data & offline

- `src/data/catchup/seedArticlesA.ts` + `seedArticlesB.ts` — **12 complete** articles with scale
  metrics, 4 breakdown sections, a diagram (nodes/edges/steps) and 3 scenario questions each.
- `src/data/catchup/feeds.ts` — 11 built-in engineering feeds; toggle them or add your own in
  Settings. RSS parsing is best-effort from the browser (many blogs block CORS); seeded content
  is always available offline.
- `src/lib/catchup/db.ts` — Dexie/IndexedDB with localStorage fallback for cards, notes, quiz
  attempts, SRS state, settings and feed posts.
- `src/lib/catchup/srs.ts` — SM-2-inspired scheduler with 1 / 3 / 7 / 14-day intervals.

---

## 5. Project map

```
src/app/catchup/                  route + client-only dynamic loader
src/components/catchup/           feed, deep dive, canvas, quiz, library, settings
src/store/catchup/                Zustand state + selectors
src/lib/catchup/                  persistence, RSS, SRS, native bridge
src/lib/catchup/ai/               provider interface, Gemini, Cloudflare, pipeline
src/data/catchup/                 seed content + feeds
src/types/catchup/                shared type contract
android/                          Capacitor native project
capacitor.config.ts               native config
```

All components start with `'use client';`; browser globals are only touched inside effects or
guarded functions, so the Next.js static export prerenders safely.

---

## 6. Where the data comes from — the full flow

```
 12 seed articles  (src/data/catchup/seedArticlesA.ts + B.ts, local TypeScript)
        │  always available offline, no network, no AI
        │
 RSS posts  (src/data/catchup/rss.ts → src/data/catchup/feeds.ts)
        │  best-effort client fetch, cached in feedPosts
        │
        ├──► [you tap "AI" on a post in Library]
        │         │
        │         ▼  src/lib/catchup/ai/ingest.ts
        │   1. classifyPost      → domain, difficulty, patterns, tags
        │   2. generateDeepDive  → mechanics / trade-offs / failures / patterns
        │   3. synthesizeVisualization → diagram nodes, edges, walkthrough steps
        │   4. generateQuiz      → 3 scenario questions
        │         │
        │   Zod validates every response; if the selected provider fails,
        │   withFallback() retries the other one automatically.
        │         │
        │         ▼  store.ingestArticle() → Dexie/IndexedDB
        │
        └──────────────► Zustand store (src/store/catchup/)
                              │
                              ├─► Catch Up feed (swipe → learned/saved)
                              ├─► Deep dive (diagram + notes)
                              ├─► Quiz pool ← learned cards
                              └─► SRS scheduler (1 / 3 / 7 / 14 days)
```

**Nothing is generated automatically.** Seed articles are declarative local content; RSS sync
only fetches headlines and summaries. AI runs only when you press **AI** next to a cached feed
post, so you control neuron spend precisely. Generation requires credentials entered in Settings.

`src/lib/catchup/ai/cloudflare.ts` uses `response_format: {type:"json_object"}` with the JSON
schema described in the system prompt and a local Zod check. It explicitly sets
`max_tokens: 4096` — several Workers AI models otherwise default to 256 tokens and silently
truncate deep dives.

---

## 7. Cloudflare Workers AI models for 10,000 neurons/day

Free allowance: **10,000 neurons/day**, reset at 00:00 UTC. Rates below are neurons per 1M
tokens (input / output). "Per article" is an estimate for all four pipeline calls on one post —
roughly 4k input and 4.2k output tokens total. Pick a model in Settings → AI engine → Cloudflare;
the dropdown shows the per-article estimate and a custom model ID is also supported.

| Model | In / Out neurons per 1M | ≈ neurons / full article | ≈ articles / day | Use |
| --- | --- | --- | --- | --- |
| `@cf/ibm-granite/granite-4.0-h-micro` | 1,542 / 10,158 | **~42** | ~230 | Cheapest; classification + quizzes, high volume |
| `@cf/meta/llama-3.2-3b-instruct` | 4,625 / 30,475 | ~125 | ~80 | Ultra budget, short outputs |
| `@cf/google/gemma-4-26b-a4b-it` | 9,091 / 27,273 | ~133 | ~75 | Good structured JSON, low input cost |
| `@cf/zai-org/glm-4.7-flash` | 5,500 / 36,400 | ~150 | ~65 | Cheap reasoning, long breakdowns |
| `@cf/openai/gpt-oss-20b` | 18,182 / 27,273 | ~168 | ~60 | **Recommended default** — best quality/cost balance |
| `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | 26,668 / 204,805 | ~824 | ~12 | Premium; on the official JSON-mode list |

Notes:
- Avoid `@cf/qwen/qwen3-30b-a3b-fp8` — it was deprecated on 2026-11-20.
- Some frontier models (Kimi K2.6/2.7, GLM 5.x, DeepSeek V4, Inkling) require a paid plan or
  AI Gateway credits, so they are intentionally not offered.
- If you want both quality and volume, keep **gpt-oss-20b** as the Cloudflare default and use
  **Granite Micro** when you bulk-process many feeds; switch the model in Settings at any time.

---

## 8. Getting a Cloudflare token and testing Gemma 4 26B

1. Log in at <https://dash.cloudflare.com>.
2. **Account ID** — open **Workers & Pages**; the ID is in the URL
   (`dash.cloudflare.com/<account-id>/...`) and in the right sidebar. Copy it.
3. **API token** — **My Profile → API Tokens → Create Token**. Use the *Workers AI* template, or
   create a custom token with **Account → Workers AI → Edit** scoped to that one account. Set an
   expiry you are comfortable with, create it, and copy the token (shown once).
4. **Proxy** — `api.cloudflare.com` returns no `Access-Control-Allow-Origin` header, so browser
   and Capacitor WebView calls are blocked by CORS. Deploy the included Worker:
   ```bash
   npm install -g wrangler
   wrangler login
   cd cloudflare-worker
   wrangler deploy catchup-ai-proxy.js
   ```
   Optionally run `wrangler secret put CATCHUP_PROXY_SECRET` and enter a long random string.
5. In the app open **http://localhost:3000/catchup → Settings → AI engine → Cloudflare** and fill:
   - Account ID
   - API token
   - **Workers AI proxy URL** — the `https://catchup-ai-proxy.<subdomain>.workers.dev` URL
   - Proxy secret — only if you set one in step 4
   - Model dropdown → **Gemma 4 26B A4B** (`@cf/google/gemma-4-26b-a4b-it`)
6. Press **Check connection**. A healthy result shows latency. If it says a proxy URL is needed,
   you missed step 4/5.
7. **Test it** in the same Settings screen, panel **Test the pipeline** — it is pre-filled with a
   realistic Discord read-state title and summary. Press **Generate with selected provider**.
   That runs classification + deep dive + diagram + quiz (~130–170 neurons with Gemma), then
   shows **Open generated deep dive** and adds the card to your deck and Library.
8. Alternative entry point: **Library → Sync feeds → AI** next to any cached RSS post. This can
   be empty when a blog blocks cross-origin requests; the manual panel always works.

Check neuron spend any time at **Cloudflare dashboard → Workers AI → Usage**. The free allowance
is 10,000 neurons/day, so roughly 75 full Gemma-generated articles per day.
