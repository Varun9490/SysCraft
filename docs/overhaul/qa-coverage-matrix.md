# SysCraft Overhaul — QA Coverage Matrix

Status values: **planned → implemented → passing**. A phase cannot be marked passing until both its review and QA reports approve it.

| Area | Required automated coverage | Phase |
|---|---|---|
| Build & static safety | TypeScript, ESLint, production static build, hydration/console checks | Every phase |
| Navigation & palette | Every header/Explore/footer link, keyboard-only traversal, Cmd/Ctrl+K fuzzy jumps | 1, 5 |
| Hero loop | Spike, kill node, attack, inspect, apply fix, stabilize, reset, telemetry/sparklines | 1 |
| Four-register preview | Story/Engineer/Visual/Security content and animation state | 1 |
| Skill triage | Four recommendations, highlighted path, dismissal and persistence | 1 |
| Mastery depth | Noob/Builder/Senior/Pro across lessons and primitives; scroll stability | 2 |
| Fanout explorers | Write/read/hybrid math, graph updates, no NaN/overflow | 2 |
| Scale scrubber | 100 → 100M DAU, saturation threshold, architecture evolution | 2 |
| Time travel | 300-tick ring, play/pause, step, speed, backward scrub, fault markers | 2 |
| Packet X-Ray | Packet selection, metadata, hop waterfall, 429/503/timeout reasons | 2 |
| FinOps/token HUD | Monthly cost, per-million requests, egress, TTFT/TPOT/KV pressure | 2 |
| Sharing/export | LZ-string hash round trip, Markdown/Mermaid validity, JSON backup/restore | 2 |
| Security visualizer | All seven layers, every attack, every prevention shield, exact block status | 3 |
| Canvas red team | Custom topology attacks, unprotected edges, defensive primitive fixes | 3 |
| War Room | Four incidents, degradation, bounded fixes, SLO recovery, postmortems | 3 |
| Labs & curveballs | Existing grading, constraint mutation/re-grade, reference diff toggles | 3 |
| Spaced repetition | SM-2 due scheduling, missed/failed/breached concept resurfacing | 4 |
| BYOK privacy | Disabled by default, no request before invocation, direct endpoint, errors, key clearing | 4 |
| Persistence & migration | Legacy keys, IndexedDB/localStorage, malformed input, quota failures, zero data loss | 2, 4, 5 |
| Viewports | 1440×900, 1280×800, 390×844; zero horizontal overflow | Every phase |
| Accessibility | Keyboard flow, visible focus, accessible names, aria-live, reduced motion | Every phase |
| Runtime integrity | Zero console errors, hydration warnings, unhandled rejections, dead links | Every phase |

## Evidence artifacts

- Unit/integration: `src/**/*.test.ts`
- Browser E2E: phase-specific Playwright scripts under `scripts/`
- Review verdict: `docs/overhaul/reviews/phase-N-review.md`
- QA verdict: `docs/overhaul/qa/phase-N-qa.md`
- Final certification: `docs/overhaul/qa/final-certification.md`
