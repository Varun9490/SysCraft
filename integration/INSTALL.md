# Install Catch Up into another Next.js app

The target app is assumed to be Next.js (App Router), React 19, TypeScript, Tailwind CSS 3,
with the `@/* → ./src/*` path alias. The feature works with static export but does not require it.

## 1. Add dependencies

```bash
npm install framer-motion@^11 @xyflow/react@^12 dexie@^4 zustand@^5 \
  clsx tailwind-merge lucide-react zod@^3 dagre
npm install -D @types/dagre
```

Optional (only if you want the Android build):

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android \
  @capacitor/local-notifications @capacitor/haptics @capacitor/status-bar \
  @capacitor/splash-screen @capacitor/preferences
```

## 2. Copy the complete source

From this repository:

```bash
node scripts/export-catchup-kit.mjs ../my-other-app
```

This copies every file in `integration/manifest.json` into the target app, preserving paths:

```
src/app/catchup/**           route + client-only loader
src/app/catchup.css          scoped design system
src/components/catchup/**    all screens
src/data/catchup/**          seed content, feeds, model catalog
src/lib/catchup/**           db, RSS, SRS, native bridge, AI pipeline
src/store/catchup/**         Zustand store
src/types/catchup/**         shared types
cloudflare-worker/**         Workers AI CORS proxy
```

A complete run prints `Copied 45/45 Catch Up files to <target>`; anything less means a manifest
entry was missing and the script exits non-zero — do not continue with a partial copy.

Generated artifacts are intentionally **not** copied and must be produced in the target app:
`out/`, `.next/`, `node_modules/`, the `android/` native project and its `app/build/` / `.gradle/`
output, `integration/catchup-source/` (the exporter's default output), and Cloudflare `.wrangler/`
state/secrets. Add Android with `npx cap add android` + `npx cap sync android` (step 6) and deploy
the Worker from the copied `cloudflare-worker/` files (step 5).

## 3. Merge host config

Three config fragments live in `integration/snippets/` and must be merged into the host:
`next.config.ts`, the `src/app/layout.tsx` changes, and (for Android) `capacitor.config.ts`.
The fourth snippet, `package-dependencies.json`, is the dependency list used in step 1.

`next.config.ts` (snippet in `snippets/next.config.ts`):

```ts
const nextConfig = {
  output: "export",
  images: { unoptimized: true },
};
```

`src/app/layout.tsx` — add these imports and elements (see `snippets/layout-changes.txt`):

```tsx
import "@xyflow/react/dist/style.css";
import "./catchup.css";
import { NativeEntry } from "@/components/catchup/NativeEntry";
import { SiteShellGate } from "@/components/catchup/SiteShellGate";

// inside <body>
<NativeEntry />
<SiteShellGate>{/* host global dock / launcher / triage overlay */}</SiteShellGate>
```

If the host has no global overlay shell, `SiteShellGate` is harmless — keep the wrapper or drop it.

The route is already copied at `src/app/catchup/page.tsx`; it loads `CatchUpApp` with
`next/dynamic({ ssr: false })`. You can rename the folder to any path you like (also update the
redirect target in `NativeEntry.tsx`).

## 4. Run and verify

```bash
npm run dev
# http://localhost:3000/catchup
npx tsc --noEmit
npm run build
```

## 5. Enable AI (optional)

1. Create a Cloudflare API token with **Workers AI – Read + Edit** and copy the Account ID
   (Cloudflare dashboard → Workers AI → Use REST API).
2. Deploy the proxy: `cd cloudflare-worker && npx wrangler deploy`.
3. Optionally: `wrangler secret put CATCHUP_PROXY_SECRET`.
4. In the app: Settings → AI engine → Cloudflare → account ID, token, proxy URL, secret, model.
5. **Check connection**, then **Test the pipeline** in the same screen.
6. Gemini alternative: paste a Google API key in the Gemini tab — no proxy needed.

See `docs/CATCHUP.md` sections 6–8 in the source repo for the full walkthrough and neuron budgets.

## 6. Android (optional)

Copy `snippets/capacitor.config.ts` to the app root, then:

```bash
npm run build
npx cap add android
npx cap sync android
npx cap open android     # Build → Build APK
```

`NativeEntry` redirects the Capacitor WebView from `/` to `/catchup.html`.

## 7. Tests included

```
src/lib/catchup/__tests__/srs.test.ts
src/data/catchup/__tests__/seedIntegrity.test.ts
src/lib/catchup/ai/__tests__/*.test.ts
src/components/catchup/__tests__/settingsDisclosure.test.ts
```

Run with `npx vitest run src/lib/catchup src/data/catchup src/components/catchup/__tests__`. The
six Catch Up files verify to **6 files / 49 tests passed** (17 SRS, 12 seed integrity, 10 AI
contracts, 3 Cloudflare request, 5 privacy disclosure, 2 Gemini transport).

## Integration checklist

- [ ] Dependencies installed
- [ ] Source copied
- [ ] `@/*` alias present
- [ ] Layout imports and `NativeEntry` mounted
- [ ] `/catchup` route reachable
- [ ] `tsc --noEmit` clean
- [ ] Static build emits `out/catchup.html`
- [ ] AI credentials + proxy (if AI is wanted)
- [ ] Capacitor sync (if Android is wanted)
