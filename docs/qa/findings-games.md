# QA findings — /survival and /explainers

- **Date:** 2026-12-06
- **Target:** production static build at `http://127.0.0.1:3210` (`out/` served by `scripts/serve-out.mjs`)
- **Browser:** Brave via the `browse` MCP (real browser, own tabs only, all closed at the end)
- **Viewport:** 1536×735 (plus 800×600 for overflow checks)

## Environment note (not a product defect)

`requestAnimationFrame` in this QA browser runs at ~2–6 fps (measured: 2 frames/s and 6 frames/2 s). The
survival game caps `dt` at 0.1 s per frame, so the game clock advances in slow motion here (roughly
0.3 s of game time per real second at 1×, ~0.9 s at 3×). All game timings below were observed over long
real-time windows; this is an environment limitation, not a game bug.

## Checklist evidence

### A. /survival

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | Board / HUD / palette / controls | PASS | 12 board tiles (4 cols × 3 lanes), HUD shows reputation 100, `$320`, score 0, `wave 1`, `3 rps`; palette has all 8 primitives (WAF, CDN, GW, CPU, CACHE, DB, GPU, OBS); Pause/Resume, 1×/2×/3×, Restart present |
| 2 | Place primitives, money, tile render | PASS | Placed WAF, CDN, DB on three tiles: money `$320 → $280 → $220 → $100` (exactly $40 / $60 / $120). Tile title `WAF / Firewall · level 1 · 0 served`, label `WAF LVL 1 · 0` |
| 3 | Upgrade / Sell | PASS | Selected WAF: Upgrade $24 → money `$100 → $76`, level L1→L2, next Upgrade $38. Sell → money `$76 → $108` (50% refund of $64), tile reverted to empty and selection cleared |
| 4 | Pause / Resume / speed | PASS | Paused: board canvas `toDataURL` hash stable for 1.5 s (4 samples, all `950403598|34654`), HUD rps/money frozen. Resume (Space): canvas changes, money drains. 2× and 3× set `aria-pressed="true"` with active styling (only one active at a time) |
| 5 | Served / score / wave / failure badges | PASS | At run end: served 16, score 112, `wave 2` (post-mortem: "survived 21s to wave 2"). Failure badges verified by sampling the exit region of the packet canvas: red `#f87171` badge pixels appear near the exit from ~6.3 s onward (58 sampled frames hit; malicious request dots `#ef4444` are excluded by colour range). Run stats showed expired 35 / breaches 13 in a later run |
| 6 | Keyboard | PASS | Space toggles Pause↔Resume; `1`→WAF active, `5`→CACHE active, `8`→OBS active (palette highlight moved); Esc clears the selected-service panel |
| 7 | How to play + overflow | PASS | Dialog `aria-label="How to play Server Survival"` with 4 rules + shortcuts; closes via X. No horizontal overflow: `scrollWidth 1536 = innerWidth 1536`, and at 800×600 `scrollWidth 800 = innerWidth 800` |
| 8 | Console errors | PASS | 0 console entries on the tab for the whole session |
| 9 | Game over / post-mortem | PASS | Run ended (BANKRUPT at 21 s, wave 2). Modal shows SCORE 112, SERVED 16, BLOCKED 0, EXPIRED 23, BREACHES 13, PEAK RPS 4, bottleneck hint, link to `/explainers` (href verified) and "Play again". Play again reset the run: reputation 100, `$320`, score 0, wave 1, no tiles |

### B. /explainers

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | Remotion player renders / autoplay / loop / controls | PASS | `.__remotion-player` mounted with the Queueing composition; time display advanced `0:02 → 0:13` over 12 s and scene values animated (λ 5.0→4.0, util 63%→50%). Loop verified by sampling: `13 → 13 → 0` at total `0:14`. Controls present: "Pause video", "Mute sound", "Enter Fullscreen" |
| 2 | All 3 tabs | PASS | Queueing (`aria-pressed` `[true,false,false]`), Caching (`[false,true,false]`, scene text "CACHING · LRU VS LFU", timer reset to 0:01), Consensus (`[false,false,true]`, "CONSENSUS · RAFT"); each renders different content, no errors |
| 3 | Manim videos load and play | PASS (see minor finding) | Both elements: `readyState 4`, `error null`, 1280×720, durations 13.7 s / 16.4 s; `play()` advances `currentTime` (1.5 s+) with `paused=false` and no error on repeated attempts |
| 4 | Console errors / overflow | PASS | 0 console entries; no horizontal overflow (1536: `scrollWidth 1526`; 800: `790`) |

## Findings

### 1. MINOR · /explainers · Manim videos failed to play once, then would not reproduce

- **Steps:** Load `/explainers`, call `play()` on both Manim `<video>` elements, wait 1.2 s.
- **Expected:** `currentTime` advances.
- **Actual (observed once):** both videos stayed at `t=0`, `paused` went back to true, and the elements
  reported `MEDIA_ERR_NETWORK (code 2)` — `PipelineStatus::PIPELINE_ERROR_READ: FFmpegDemuxer: data source error`.
  The error was sticky on the elements (`readyState` stayed 4).
- **Retries:** 6+ further attempts all succeeded (fresh elements with `preload=metadata`/`auto`, both files,
  the existing elements, after 30 s idle, and immediately after a fresh page load) with `currentTime`
  advancing to 1.5–9 s and no error. Playback of the same bytes from a `blob:` URL also worked (t=1.52 s),
  so the MP4 files are valid. Likely a transient network/keep-alive read error against the static server.
- **Console errors:** none (media element error only, not a console entry).
- **Severity rationale:** flaky, self-recovering; not release-blocking, but worth a retry/backoff in the media path.

### 2. MINOR (cosmetic) · /survival · Pause control still reads "Resume" after the run ends

- **Steps:** Play until the "Run complete" modal appears; look at the HUD control behind the overlay
  (or press Space).
- **Expected:** the control is disabled, hidden, or labelled for a finished run.
- **Actual:** it reads "Resume"; `togglePause` only toggles `running`/`paused`, so it is a no-op when
  `status === "over"`. Fully covered by the modal, so impact is cosmetic only.
- **Console errors:** none.

## Notes (not defects)

- **Remotion renders DOM, not canvas.** `@remotion/player` outputs a DOM composition
  (`div.__remotion-player` > React scene). The only `<canvas>` on `/explainers` is the full-viewport
  ambient background. The task wording ("Remotion player renders (canvas)") does not match how
  `@remotion/player` works; the player itself renders, autoplays and loops correctly.
- **Video file serving:** `curl -I` on `/explainers/queueing.mp4` returns `200` with no `Content-Length`
  and no `Accept-Ranges`; a `Range: bytes=0-99` request also returns `200` (full body). Playback still
  works in the retries above, but a range-capable server would be more robust for media seeking.
- The HUD `rps` value is rounded (`toFixed(0)`), so it reads `3` for the whole first wave even as the
  underlying rate changes; this matched the displayed `wave` progression.

VERDICT: PASS
