# Catch Up — portable learning-feed feature

This folder packages the Catch Up system-design learning experience as a **reusable feature** you
can drop into another Next.js app. It includes the complete working source, a copy script, an
installation guide and the architecture rationale.

```
integration/
├── README.md          ← this file: what the feature is, high-level idea
├── FEATURE_SPEC.md    ← screens, interactions, data model, extension points
├── INSTALL.md         ← exact steps to add it to another app
├── manifest.json      ← every source file that belongs to the feature (45 files)
├── snippets/          ← config fragments the host app must merge
│   ├── next.config.ts             ← static-export / unoptimized images
│   ├── layout-changes.txt         ← CSS imports + NativeEntry + SiteShellGate
│   ├── capacitor.config.ts        ← Android splash / status bar / notifications
│   └── package-dependencies.json   ← exact dependency list (npm install)
└── (run scripts/export-catchup-kit.mjs to copy the source)
```

The manifest is the single source of truth: it currently lists all 45 feature source files on
disk and nothing else. `scripts/export-catchup-kit.mjs` copies exactly those files, preserving
their paths, and reports `Copied 45/45 ...` when complete.

## One-paragraph description

Catch Up turns engineering-blog articles into a Slack-style swipeable card feed for learning
system design. Each card opens a deep-dive view with scale context, an interactive architecture
diagram (React Flow), a step-by-step request walkthrough, and a written breakdown of mechanics,
trade-offs, failure modes and reusable patterns. Marking a card learned adds its scenario
questions to a spaced-repetition quiz engine (1/3/7/14 days). Everything is local-first
(IndexedDB + Capacitor Preferences), works offline from seeded content, and can optionally use a
swappable AI pipeline (Gemini BYOK or Cloudflare Workers AI) to generate new cards from RSS posts.
Capacitor turns the same static export into an Android app with haptics, notifications, status
bar and safe areas.

## High-level implementation idea

```
┌──────────────────────── host app ────────────────────────┐
│  layout.tsx  → import catchup.css + @xyflow styles       │
│              → mount <NativeEntry/> (native deep link)   │
│              → gate host shell with <SiteShellGate/>     │
│  /catchup    → client-only dynamic import (ssr:false)    │
└───────────────────────────┬──────────────────────────────┘
                            ▼
                src/components/catchup/  (UI)
   feed · deep dive · diagram · quiz · library · settings
                            ▼
                src/store/catchup/  (Zustand store)
        deck state · cards · quiz queue · SRS · settings
                            ▼
   ┌──────────────┬───────────────┬─────────────────────┐
   │ seed content │ RSS ingestion │ AI pipeline         │
   │ 12 articles  │ 11+ feeds     │ Gemini / Cloudflare │
   └──────────────┴───────────────┴─────────────────────┘
                            ▼
        Dexie/IndexedDB + localStorage + Capacitor bridge
```

Five decisions make it portable and fast:

1. **One route, four tabs.** No nested router complexity — `CatchUpApp` owns tab state and renders
   the deep dive as an overlay. Mount it at any path by copying `src/app/catchup/**`.
2. **Client-only entry.** `page.tsx` uses `next/dynamic` with `ssr:false`, so React Flow, Dexie,
   Framer Motion and Capacitor never run during prerendering — required for static export.
3. **Separate structural and generated state.** The Zustand store owns topology/cards/settings;
   Dexie owns persistence; the AI pipeline only produces validated `Article` objects. You can
   replace any one layer without touching the others.
4. **Local-first by default.** Seed articles are plain TypeScript, so the feature is useful with
   zero network and zero credentials. RSS and AI are opt-in enhancers.
5. **Native is a thin adapter.** `src/lib/catchup/native.ts` dynamically imports Capacitor plugins
   and degrades to no-ops on web. Removing Capacitor from the host does not break the web build.

## What is deliberately NOT in the kit (generated artifacts)

The exporter copies only hand-written source from `manifest.json`. Generated and machine-local
output is **excluded** — regenerate it in the target app instead of copying it:

- `out/` and `.next/` — Next.js static-export / build output (host app runs `npm run build`).
- `node_modules/` — installed from `package.json` / the dependency list in `INSTALL.md`.
- `android/` — the Capacitor native project and its `app/build/`, `.gradle/` and generated
  `capacitor-cordova-android-plugins/` output. Create it in the target with `npx cap add android`
  and `npx cap sync android`; only `snippets/capacitor.config.ts` is copied.
- `integration/catchup-source/` — the exporter's own default output directory, never a source.
- Cloudflare `.wrangler/` state and local secrets — deploy the Worker from the copied
  `cloudflare-worker/` files instead.
- `docs/CATCHUP.md`, QA scripts and test screenshots are source-repository documentation/tooling,
  not part of the portable feature (the four Catch Up unit-test files *are* in the manifest).

## What to read next

- `FEATURE_SPEC.md` — detailed behaviour, data shapes, and extension points.
- `INSTALL.md` — copy the source, merge config, deploy the AI proxy, verify.
- `scripts/export-catchup-kit.mjs` — automated copy into a target repository.
