# Code-level QA findings

- **Date:** 2026-12-06
- **Scope:** full unit suite, TypeScript, ESLint on the workstream files, AGENTS.md invariant audit, determinism, Manim scene syntax.
- **Mode:** code-level only (no browser, no `next build`).

## Gate results

| Gate | Command | Result |
| --- | --- | --- |
| Unit suite | `npx vitest run --reporter=dot` | **92 files / 946 tests passed**, 0 failed, 0 skipped (26.47s) |
| Typecheck | `npx tsc --noEmit` | **Clean** — zero diagnostics |
| Lint | `npx eslint src/components/game src/components/explainers src/components/canvas/FloatingToolbar.tsx src/components/canvas/ResourceNode.tsx src/components/workspace/CleanWorkspaceShell.tsx src/engine/survivalCore.ts src/engine/iacCompiler.ts src/engine/iacLint.ts src/engine/dslParser.ts src/components/studio/IaCExportModal.tsx` | **0 errors, 2 warnings** (both in `IaCExportModal.tsx`) |
| Determinism | `npx vitest run src/engine/__tests__/survivalCore.test.ts src/engine/__tests__/iacCompiler.test.ts` × 2 | Run 1: **2 files / 29 tests passed**; Run 2: **2 files / 29 tests passed** — identical |
| Manim syntax | `python.exe -m py_compile manim\scenes\queueing.py manim\scenes\consensus.py` (manim-venv) | **exit 0**, no output |

## Findings

### 1. MINOR · Lint · `react-hooks/set-state-in-effect` in IaCExportModal
- **Steps:** run the ESLint command above on `src/components/studio/IaCExportModal.tsx`.
- **Expected:** no cascading synchronous `setState` inside an effect body.
- **Actual:** warning at `50:7` — `useEffect` calls `setDslDraft(null)`, `setDslErrors([])` and `setCopied(false)` synchronously when `open` is false.
- **Console errors:** none (lint warning only; tests and typecheck pass).
- **Evidence:** `src/components/studio/IaCExportModal.tsx:48-53`, ESLint output `2 problems (0 errors, 2 warnings)`.

### 2. MINOR · Lint · `react-hooks/exhaustive-deps` in IaCExportModal
- **Steps:** same ESLint run.
- **Expected:** `useMemo` dependency list matches what the factory actually reads.
- **Actual:** warning at `59:6` — `useMemo` lists `canvasEdges` and `canvasNodes` as unnecessary dependencies.
- **Console errors:** none.
- **Evidence:** `src/components/studio/IaCExportModal.tsx:59`, ESLint output.

### 3. MINOR · Docs drift · AGENTS.md invariant names `src/app/page.tsx` for the dynamic workspace
- **Steps:** read `src/app/page.tsx`, `src/app/canvas/page.tsx`, `src/components/workspace/CleanWorkspaceLoader.tsx`.
- **Expected (literal invariant):** `src/app/page.tsx` loads the main workspace via `next/dynamic` with `{ ssr: false }`.
- **Actual:** `src/app/page.tsx` is now the landing page; the canvas moved to `/canvas`, and `CleanWorkspaceLoader.tsx` (client component) loads `CleanWorkspaceShell` via `next/dynamic` with `{ ssr: false }`. The SSR-safety intent is satisfied, but the literal file named in AGENTS.md no longer hosts the workspace.
- **Console errors:** none.
- **Evidence:** `src/app/canvas/page.tsx:32`, `src/components/workspace/CleanWorkspaceLoader.tsx:6-9`.

No blockers and no major findings.

## AGENTS.md invariant audit

| Invariant | Result | Evidence |
| --- | --- | --- |
| Every `src/components/**` file starts with `'use client'` on line 1 | **PASS** (spot-checked files all compliant; repo-wide scan found only `.ts` helpers and test files without the directive, no `.tsx` components) | `SurvivalGame.tsx`, `Explainers*.tsx`, all `remotion/*.tsx`, `FloatingToolbar.tsx`, `ResourceNode.tsx`, `CleanWorkspaceShell.tsx`, `IaCExportModal.tsx` all line 1 `'use client';` |
| No `window`/`document`/`localStorage`/`navigator`/`AudioContext` at module top level | **PASS** | All hits are inside effects, handlers or functions: `SurvivalGame.tsx:184-185,563` (effect + `drawRequests`), `CleanWorkspaceShell.tsx` (effects/handlers, guarded), `FloatingToolbar.tsx` (handlers/effects), `IaCExportModal.tsx:99,112,115` (handlers). Explainers: no hits. |
| `nodeTypes` at module scope in `SysCraftCanvas.tsx` | **PASS** | `SysCraftCanvas.tsx:35` `const nodeTypes = { resource: ResourceNode, region: RegionGroupNode };` outside the component (used at line 229) |
| Rough.js memo deps only geometry/stroke/fill, never telemetry | **PASS** | `ResourceNode.tsx:335-351` deps `[width, height, accent, fillStyle, sketchy]`; telemetry is read separately at line 315 |
| React Flow `nodes` array never updated at simulation tick rate | **PASS** | `useSimStore.ts` never touches the nodes array; only `setNodes` in `src/` is `InternalSimModal.tsx:208,275` (local Raft visualisation state, 400 ms interval, not React Flow). `TrafficParticleLayer.tsx:19-26` reads `simSnapshotRef` inside `requestAnimationFrame`, and `ResourceNode` subscribes per-node at 10 Hz. |
| No TODO/FIXME/placeholder stubs in `survivalCore.ts`, `components/game/**`, `components/explainers/**`, `iacCompiler.ts` | **PASS** | Case-insensitive grep for `TODO|FIXME|HACK|XXX|placeholder|coming soon|not implemented|unimplemented|stub|TBD` returned no matches |

## Additional SSR-safety checks

- `next.config.ts` has `output: "export"` and `images: { unoptimized: true }` (lines 4-7).
- `@xyflow/react/dist/style.css` is imported in `src/app/layout.tsx:3`.
- The canvas workspace is dynamically imported with `ssr: false` in `CleanWorkspaceLoader.tsx`.

## Positives

- Full unit suite is green (946 tests) with no skips.
- Typecheck is completely clean.
- The determinism re-runs are bit-identical in pass counts (29/29 both times).
- Both Manim scenes compile.
- `ResourceNode.tsx` follows the perf contract: selective per-node telemetry subscription, display-precision selector bailout, and Rough.js geometry memoised away from telemetry.
- Simulation telemetry is fully decoupled from React Flow topology (`simSnapshotRef` + rAF particle layer).

VERDICT: PASS (0 blockers)
