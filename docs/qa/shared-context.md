# Shared QA context — 2026-12-06

This file is the team's shared memory for the QA subagents. Read it before testing;
append your findings to your own report file (never edit this file or `src/`).

## Environment

- Repo: `C:\Users\varun\Desktop\sysDesign` (Next.js 16.4.6, React 19, TypeScript, static export)
- OS: Windows 11, Node 24, npm 12
- **Production build under test: http://127.0.0.1:3210** (served from `out/` by `scripts/serve-out.mjs`)
- Dev server is NOT running. Do not start one, do not run `next build` (it rewrites `out/`).
- Browser: the real browser is connected through the `browse` MCP server.

## How to drive the browser (Code Mode)

Tools are only callable inside `execute`:

```js
const nav = await tools.browse.navigate({ url: 'http://127.0.0.1:3210/canvas', waitUntil: 'load' });
const tab = nav.tab; // number
const snap = await tools.browse.snapshot({ tab, maxItems: 120 });
const val = await tools.browse.eval({ tab, expression: 'document.title' });
await tools.browse.console({ tab, action: 'start' });   // then navigate/interact
const logs = await tools.browse.console({ tab, action: 'read' }); // { entries, lastSeq }
await tools.browse.console({ tab, action: 'stop' });
await tools.browse.tabs({ action: 'close', tab });      // close YOUR tabs when done
```

Also available: `click`, `fill`, `press`, `hover`, `select`, `scroll`, `wait_for`, `screenshot`,
`status`. Act on snapshot refs (`e12`), or pass a CSS selector when no ref exists.
`eval` returns `{ value }`. There is no `setTimeout` in `execute`; use separate calls instead.

Rules: only use tabs you opened, close them at the end, never touch other agents' tabs.

## What changed in this workstream (test around it)

- Canvas workspace declutter: `src/components/workspace/CleanWorkspaceShell.tsx` header now has a
  compact metrics row and a **Simulation controls** popover (`aria-label="Simulation controls"`)
  holding DVR step, speed, load, reset, X-Ray and sound. `src/components/canvas/FloatingToolbar.tsx`
  dock is trimmed (FinOps, starter template, clear canvas, sketchy now live in the Tools flyout).
  `src/components/canvas/ResourceNode.tsx` cards show a health dot + CPU utilization meter.
- IaC export: `Export` button → modal with 8 formats (Terraform, Docker Compose, Kubernetes,
  Mermaid, Excalidraw, RFC Markdown, Design doc, Text DSL). The export preview now reacts to canvas
  changes; Kubernetes names/ports were fixed.
- New: `/survival` lane-defense game (`src/engine/survivalCore.ts`, `src/components/game/SurvivalGame.tsx`).
- New: `/explainers` Remotion gallery (`src/components/explainers/**`) + two Manim MP4s.

## Relevant skills to load with the `skill` tool

- Browser QA: `playwright-best-practices`
- Next.js / React code review: `nextjs-code-review`, `react-code-review`
- Bug diagnosis: `diagnosing-bugs`

## Reporting contract

Write your report to the file assigned in your task. For every finding:
`SEVERITY (blocker/major/minor) · AREA · exact steps · expected vs actual · console errors · screenshot/DOM evidence`.
End with `VERDICT: PASS` or `VERDICT: FAIL (<n> blockers)`.
Do not edit application source. QA only.
