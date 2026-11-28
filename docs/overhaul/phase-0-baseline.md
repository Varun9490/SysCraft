# SysCraft Overhaul — Phase 0 Baseline

Audit started: 2026-11-28  
Baseline commit: `d9811899ed2147c2b353403a49c8ed1cc997229c`  
Working tree at audit start: clean (`main...origin/main`)

## Verified framework facts

- Next.js `16.4.6`, React `19`, TypeScript `5.7`, Tailwind `3.4`.
- Vitest `2.1`, Playwright `1.64`.
- `next.config.ts` already sets `output: "export"` and `images.unoptimized: true`.
- `src/app/layout.tsx` imports `@xyflow/react/dist/style.css`.
- All 174 current `.tsx` files under `src/components/**` begin with `'use client';` on line 1.
- No legacy `reactflow` imports exist; `nodeTypes` is module-scoped in `SysCraftCanvas.tsx`.
- `ResourceNode.tsx` subscribes selectively to `nodeTelemetry[id]` and memoizes Rough.js geometry independently of telemetry.
- The full canvas and lab routes already use client-only dynamic loaders.
- Next.js 16 local documentation reviewed:
  - `node_modules/next/dist/docs/01-app/02-guides/lazy-loading.md`
  - `node_modules/next/dist/docs/01-app/02-guides/static-exports.md`
- `ssr: false` must be declared inside a Client Component loader; it cannot be used directly in a Server Component.

## Baseline verification

| Gate | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | Pass, zero errors |
| Lint | `npm run lint` | Pass, zero errors/warnings |
| Unit/integration | `npx vitest run --reporter=dot` | Pass: 34 files, 371 tests |
| Production static build | `npm run build` | Pass: 513 static pages; 422 segment directories flattened |
| Production browser QA | `npm run qa:production` | Pass: 100/100; no console, hydration, network, or overflow failures; 180 rAF frames averaged 16.67 ms |
| Canvas/lab browser QA | `node scripts/qa-canvas.mjs` | Pass: 15/15; desktop, tablet, and mobile canvas interactions verified |
| WASM physics kernel | `npm run wasm:test` | Pass: 3/3 hostile-input and formula tests |

## Visual baseline

- Desktop and mobile homepage screenshots were captured from the static build; both rendered without console errors or horizontal overflow.
- The current warm-charcoal/brass direction is cohesive but lacks the requested semantic state palette and streamlined five-anchor navigation.
- The hero already exposes spike, node-failure, and attack controls; the Phase 1 gap is the complete Break → Inspect → Apply Fix → Stabilize loop, live sparklines, and reset semantics.
- The footer still exposes legacy archive/disclaimer clutter that should move under a nested Library → Archive hierarchy.
- `/security` is currently a reference/checklist page, not the requested animated seven-layer breach workbench.
- `/canvas` already has a credible React Flow workspace, semantic zoom, telemetry, chaos, and export surfaces; Phase 2 should deepen these rather than replace them.
- Lesson pages currently expose Story / Engineer / Both but no persistent Noob → Builder → Senior → Pro depth dial.
- Shell audit found duplicate global/canvas command palettes on `/canvas`, a light-mode primary-button contrast regression, a non-focusable skip-link target, and a full curriculum registry pulled into the global client graph.
- Curriculum audit confirmed 7 tracks / 53 active lessons / 16 labs / 48 primitives and found lab target-load false passes plus FSRS hydration/data-loss risk.
- Canvas audit confirmed strong engine/worker/telemetry foundations and found destructive “Pause,” missing deterministic replay/X-Ray, worker custom-resource metadata loss, and unbounded share-preview parsing.
- Security/privacy audit found obsolete STRIDE IDs, presence-based false-green scoring, incident lifecycle/scoring defects, incomplete deletion/backup semantics, WebLLM cache deletion, and optional-network disclosure gaps.
- Concurrent Phase 1 source changes appeared during Phase 0 close: tracked shell/design/canvas/labs edits plus untracked `canvasActions.ts`, `searchIndex.ts`, `skillTriage.ts`, `SkillTriage.tsx`, `useSkillTriageStore.ts`, `ExplorePopover.tsx`, `LabsAnchor.tsx`, and motion primitives. They are preserved as potential user work; no duplicate builder will overwrite them.

## Audit scope

Four read-only specialists completed disjoint audits:

1. SaaS shell, landing, navigation, command palette, motion, responsiveness, accessibility.
2. Canvas, simulation worker/core, telemetry, time travel, X-Ray, FinOps, sharing/export.
3. Curriculum, mastery depth, fanout/scale explorers, labs, recall scheduling.
4. Security visualizer, red-team/war-room, privacy/persistence/BYOK, automated QA coverage.

No application source is changed during Phase 0.
