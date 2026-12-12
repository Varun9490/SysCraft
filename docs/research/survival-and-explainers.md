# Research notes — playable learning, explainers, and Server Survival

Date: 2026-12-06
Inputs: Gemini (Neon mode, thinking level **High**) research brief; the
`pshenok/server-survival` README and design; the existing SysCraft simulation
and canvas contracts.

## 1. Breaking complex topics into small, readable things

The useful pattern is **progressive disclosure tied to the live artifact**,
not a wall of prose:

1. **Break it, then fix it.** Start from the simplest viable graph and nudge
   one parameter until it visibly fails. Introduce the primitive that solves
   that exact failure. This is the same loop the canvas simulation already
   teaches (traffic → queue → saturation).
2. **Three layers, earned in order.** Topology (what talks to what) → controls
   (the knobs) → trade-offs (p95/p99 curves, cost, failure physics). Working
   memory holds roughly 5–7 chunks, so hide the later layers behind zoom or
   the inspector.
3. **Anchor copy to the artifact.** One- or two-sentence callouts on the
   offending node beat a detached sidebar; this is the split-attention effect.
4. **Worked example → repair challenge → sandbox.** Each topic gets a short
   guided demo, a broken pre-built graph to repair, then free play.
5. **Pre-train primitives.** Before consensus or multi-region failover, run a
   30-second micro-demo of each prerequisite so it compresses into one schema.
6. **Strip decorative motion.** Motion must encode state change (latency,
   queue growth, committed vs uncommitted); anything else competes with the
   lesson.

## 2. Server Survival teardown

`pshenok/server-survival` (MIT, ~6.5k stars) is a 3D tower-defense game where
you play a cloud architect. What makes it work:

- **Three coupled failure metrics** — budget, reputation/SLO and service
  health. You can never win by simply spending more; upkeep scales and health
  decays under load.
- **Typed traffic with distinct paths** — static, read, write, search, upload,
  malicious, inference. Each one forces a different service, so the board is
  a routing puzzle, not a single DPS race.
- **Cold starts and warmups** make reactive autoscaling visibly insufficient;
  queue buffering becomes the lesson.
- **Diegetic failure badges** on the node that dropped a request ("queue full",
  "no route", "read-only replica"). The badge is the lesson.
- **A post-mortem debrief** instead of a bare "Game Over": trigger → saturated
  bottleneck → the real-world pattern that prevents it.
- **Escalating acts** (scaling basics → volatility → chaos + observability),
  with campaign levels, endless survival, and sandbox modes.

Our in-app version (`/survival`, `src/engine/survivalCore.ts`) keeps the
essence in 2D: 4×3 lanes, typed requests, cooldown-based service capacity,
placement + upkeep costs, reputation/breach penalties, escalating waves,
upgradeable tiles, and a post-mortem summary. It is deterministic and fully
unit-tested in Node.

## 3. Explainer design

Two rendering tiers, on purpose:

| Tier | Tech | Where | Why |
| --- | --- | --- | --- |
| In-browser, scrubbable | Remotion + `@remotion/player` | `/explainers` | Loopable 14s compositions, no video assets, interactive controls, tiny bundle |
| Offline, long-form | Manim Community | `manim/scenes/*.py` | Lecture-quality video export when a Python toolchain is present |

Each composition isolates exactly **one** mechanism and one "aha":

- Queueing: λ approaching μ → queue length is `ρ²/(1−ρ)` → p99 moves before
  the median.
- Caching: the same stream through LRU and LFU; a scan burst wipes LRU while
  LFU keeps the hot set.
- Consensus: heartbeat → leader dies → election → partition; the minority
  leader accepts writes it can never commit, and they roll back on heal.

## 4. What landed in this repo

- `src/engine/survivalCore.ts` + `src/engine/__tests__/survivalCore.test.ts`
- `src/components/game/SurvivalGame.tsx` + `src/app/survival/page.tsx`
- `src/components/explainers/remotion/*` (scenes + shared stage)
- `src/components/explainers/ExplainersPageContent.tsx` + `src/app/explainers/page.tsx`
- `manim/scenes/*.py`, `manim/requirements.txt`, `manim/README.md`
- Canvas clarity pass: simplified command dock, one simulation-controls
  popover, health dot + utilization meter per node.

## 5. Sources

- https://github.com/pshenok/server-survival (README, game mechanics)
- Gemini research brief, Neon · High, 2026-12-06 (progressive disclosure,
  coupled metrics, diegetic badges, explainer encodings)
- Existing SysCraft contracts: `docs/redesign-blueprint.md`,
  `docs/overhaul/qa/*`
