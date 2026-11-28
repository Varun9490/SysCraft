# SysCraft Overhaul — Phase 0 Audit Synthesis

**Status:** Complete  
**Baseline commit:** `d9811899ed2147c2b353403a49c8ed1cc997229c`

## 1. SaaS shell, landing, motion, and performance

### Preserve

- Next.js static export configuration and React Flow CSS import.
- All 174 Client Component directives.
- Existing client-only canvas/lab loaders.
- Server Component landing shell.
- Existing deterministic hero SVG model and four-tab lesson anatomy as extension points.
- Global command palette and learner-state migration APIs.

### Phase 1 gaps

1. Primary navigation has six links plus Library; requested IA is Paths, Labs, Canvas, Security, Explore.
2. Explore/archive hierarchy is not implemented; mobile navigation still exposes legacy Encyclopedia/Learn/Wiki links.
3. `/canvas` opens both the global and local Cmd/Ctrl+K palettes.
4. Light-mode canvas accent overrides deepen brass tokens and reduce primary CTA contrast to 2.00:1.
5. Tertiary text is below WCAG AA in both themes.
6. Skip link targets a non-focusable `<div>` and the landing page has no main landmark.
7. Legacy Framer Motion wrappers can remain invisible under reduced motion/no JS.
8. The hero lacks explicit Inspect → Apply Fix → Stabilize → Reset states, live metric announcements, and offscreen pause.
9. The four lesson-anatomy tabs are descriptive rather than a synchronized live concept preview.
10. Skill triage is absent; resume fallback query IDs are not resolved by `PathsIndex`.
11. The full curriculum registry is pulled into the global client graph through learner storage; the homepage references roughly 1.57 MB of uncompressed JS.
12. Footer/dock copy claims an export action that does not exist in the dock.

### Phase 1 response

- Add semantic tokens and contrast-safe light/dark themes.
- Add one route-aware command-palette ownership model.
- Keep `/` static and introduce a client-only hero loader.
- Add a real four-register Cache Stampede preview and persistent skill triage.
- Split lightweight search/learner summaries from the full curriculum registry.
- Repair skip-link focus, reduced-motion behavior, resume fallback, and shell copy.

## 2. Curriculum and mastery

### Verified inventory

- 7 tracks, 53 active lessons, 8 blogs, 16 labs, and 48 primitives.
- Active curriculum contains 224 lesson steps, 159 security practices, and 212 quiz questions.
- All active lessons already have strong Story, Engineer, Visual, and Security source material.
- The separate 234-lesson legacy archive remains intact and must not be conflated with the 53 active lessons.

### Gaps and correctness issues

1. No persistent Noob → Builder → Senior → Pro schema, preference, or renderer exists.
2. Fanout support is a shallow one-slider legacy sandbox; no push/pull/hybrid model exists.
3. No 100 → 100M DAU ScaleScrubber exists.
4. SM-2 does not exist; active recall and encyclopedia recall use separate FSRS stores.
5. Labs display `targetRps` but neither apply nor grade it, so low-traffic runs can false-pass.
6. Lab chaos prose requests 50×/3-minute behavior while the engine only supports a fixed 2.5× surge.
7. Several written lab stages self-pass because empty grading arrays make `every()` true.
8. No executable curveballs, reference topology, or architecture diff exists.
9. `ConceptReader` can create cards before IndexedDB hydration and later overwrite persisted IDs.
10. Primitive consistency labels and filtered selection have smaller correctness gaps.

### Overhaul response

- Add optional depth adapters rather than replacing existing lesson prose.
- Extend topic simulation with deterministic fanout and scale models.
- Enforce target load, evidence, trajectory, and configurable chaos in labs.
- Add reference topologies and curveballs without removing existing grading rules.
- Preserve both FSRS stores and hydrate before card creation when introducing SM-2.

## 3. Canvas and simulation

### Preserve

- Pure deterministic engine, worker wrapper, main-thread fallback, and WASM kernel.
- Structural topology / live telemetry separation.
- Module-scope React Flow node types and selective node subscriptions.
- Rough.js memoization independent of telemetry.
- Existing bounded scene sanitizer, hash sharing, backup validation, and rollback tests.

### Gaps and correctness issues

1. UI “Pause” calls destructive stop/reset, losing queues, cache, circuits, and tick state.
2. The existing 600-sample scrubber is read-only; it does not drive replay, particles, traces, or node telemetry.
3. Packet X-Ray is absent.
4. Custom-resource metadata is not sent to the worker, so custom nodes simulate with fallback physics.
5. “Global p99” is worst-node p99 and “global error” is an aggregate node ratio, not an end-to-end request metric.
6. Closed telemetry/post-mortem/cost panels still perform expensive work every update.
7. Trace IDs use `Math.random()`, so traces are not deterministic.
8. Share preview decompression is under-bounded and custom definitions do not travel with links.
9. FinOps lacks one canonical monthly/per-million/egress/token cost model.
10. Mermaid output lacks escaping, collision handling, deterministic ordering, and validity tests.
11. JSON backup import is merge semantics, not exact restore; UI and tests must state this explicitly.
12. Maximum-topology particle and simulation performance is not certified.

### Overhaul response

- Split pause/resume from destructive stop and introduce typed 300-tick history frames.
- Send versioned resource metadata to the worker and cache topology compilation by revision.
- Add packet events, deterministic traces, X-Ray, and synchronized replay surfaces.
- Create one pure cost model and bounded sharing/design-doc codecs.
- Mount expensive panels only while open and add 200-node/400-edge QA.

## 4. Security, incidents, privacy, and persistence

### Preserve

- Defensive security practices in every active lesson/blog.
- Existing STRIDE, CVE, threat-model, incident, and post-mortem surfaces as extension points.
- Bounded scene import, lazy Dexie boundary, worker lifecycle guards, and backup rollback tests.
- Direct browser BYOK calls and secret exclusion for `syscraft.byok`.
- Authenticated local bridge and Gemini header-based key handling.

### Gaps and correctness issues

1. STRIDE expects obsolete primitive IDs and edge security fields the canvas does not collect, so real canvases can falsely appear clean.
2. Zero-trust/CVE scoring is presence-based; disconnected controls can produce false-green results.
3. Custom CVE feeds lack HTTPS/private-network/response-size/record bounds.
4. Incident Arena keeps running after close and can award a perfect score before meaningful degradation.
5. “Delete all local data” omits legacy namespaces and WebLLM caches, can recreate migrated progress, and ignores wipe failure.
6. The service worker deletes WebLLM’s model cache.
7. Backup import is merge semantics and most non-learner keys lack semantic validation.
8. Legacy Dexie migration can overwrite newer rows; cross-tab commits are retry-based rather than atomic.
9. BYOK config validation and privacy copy are incomplete; speech recognition and all WebLLM hosts are not disclosed.
10. The optional bridge token is not excluded from backups and production HTTPS → loopback PNA behavior is unresolved.
11. Browser QA is ad hoc; there is no maintained Playwright project or CI matrix.
12. The old 72/10 blueprint conflicts with the current authoritative brief; this overhaul preserves 53 active lessons and 8 blogs.

### Overhaul response

- Use canonical primitive IDs, typed edge security metadata, directed-path evaluation, and post-mitigation verification.
- Add bounded security-feed ingestion and deterministic incident state machines.
- Create an explicit owned-data/deletion registry, per-key backup validators, truthful merge/replace behavior, and migration conflict rules.
- Preserve WebLLM caches unless explicitly deleting them; disclose optional network hosts and speech processing.
- Exclude all credentials from backups and keep the new Socratic reviewer direct-browser-only.
- Establish Playwright/CI-quality evidence from Phase 1 onward.

## 5. Phase 0 decision

Proceed with an incremental overhaul. The existing engine, content, and persistence foundations are strong enough to preserve. No rewrite is authorized.

A concurrent process began implementing part of Phase 1 during the audit. Those changes are treated as existing work: the shell/navigation, command actions, skill triage, motion primitives, and War Room entry point must be inspected and completed rather than overwritten. Any additional implementation or fixes will be performed by `opencode-go/hy4-flash-free` builders, followed by an independent perfection review and exhaustive QA gate.
