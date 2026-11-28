# Phase 2 FinOps & Exchange Builder Brief

Launch after the Simulation Core builder exposes final telemetry fields and cost inputs.

**Model:** `opencode-go/hy4-flash-free`

**Own:**

- `src/engine/costModel.ts` *(new)*
- `src/components/telemetry/FinOpsHud.tsx` *(new)*
- `src/components/canvas/CostAnalysisPanel.tsx`
- `src/store/canvasPersistence.ts`
- `src/components/share/ShareViewer.tsx`
- `src/components/canvas/FloatingToolbar.tsx`
- `src/engine/iacCompiler.ts`
- `src/engine/designDoc.ts` *(new)*
- `src/components/studio/IaCExportModal.tsx`
- `src/components/platform/settings/LearnerDataPanel.tsx`
- pure cost/share/design-doc tests

**Required:**

- One canonical hourly/monthly/per-million/egress/token cost model.
- TTFT, TPOT, token throughput/cost, KV pressure, and Latency/Resilience/Cost gauge.
- Bounded share codec reused by preview/import; practical URL budget and custom-resource policy.
- Deterministic escaped Mermaid + Markdown design doc with SLO/security checklist.
- Individual canvas JSON export/import round trip including scene name.
- No source overlap with the DVR builder; consume its final telemetry contract read-only.

Run TypeScript, lint, and targeted tests. Do not edit docs or commit.
