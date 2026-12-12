# QA findings — /canvas

Date: 2026-12-06 · Target: production static build at http://127.0.0.1:3210 · Browser: real Brave/Chrome via browse MCP · Viewport: 1536 × 679

## Findings

### 1. BLOCKER · Simulation controls popover is unclickable (renders underneath the React Flow canvas pane)

**Steps**
1. Open `http://127.0.0.1:3210/canvas`.
2. Click **Simulation controls** in the header (the button itself is reachable and opens the popover).
3. Try to click **−1**, **+1**, **0.25×**, **1×**, **2×**, the **Global load factor** slider, **X-Ray**, **Sound** or **Reset**.

**Expected:** each control receives the pointer click and changes simulation state.

**Actual:** every control in the popover is painted under the canvas. `document.elementFromPoint()` at each control's centre returns `DIV.react-flow__pane selection` (for the DVR/speed buttons) or the load-slider track span (for the speed row), never the button. A real click therefore goes to the canvas, and the popover is dismissed. The browse click tool refuses with:

> Can't reach button "−1": `<div class="react-flow__pane selection">…` from `<div class="relative flex min-h-0 flex-1">…` subtree is on top of it at (1375, 97). Close or dismiss what covers it …

`document.elementsFromPoint()` stack at the −1 button centre, top to bottom:
```
DIV.react-flow__pane (z-index 1)
DIV.react-flow__renderer (z-index 4)
DIV.react-flow dark (z-index 0)
…
BUTTON "−1"
DIV.absolute … z-50   ← popover panel
MAIN
```
So the `z-50` popover is trapped below the canvas stacking context. The same happens for every control, including X-Ray/Sound/Reset.

Extra impact: while the popover is open, an invisible `button[aria-label="Close simulation controls"]` backdrop (fixed inset-0, z-40) covers the header, so the header button cannot be clicked again, and **Escape does not close the popover** (only clicking the backdrop, which sits under the canvas, does). A pointer user can get stuck with the popover open and unusable.

**Mitigating evidence:** the handlers themselves work. Triggered programmatically (`button.click()` in the page): `2×` → `aria-pressed="true"`, load slider set to 3 → header showed `Load 3.0×` and req/s rose from 1.0k to 3.0k, `X-Ray` → `aria-pressed="true"` (Packet X-Ray dialog opens), DVR `−1` → frame 540→539 with "Back to live", `+1` → 540, `Reset` → load 1×, speed 1×, simulation stopped. This is a pure hit-testing/stacking bug, not a logic bug.

**Console errors:** none (only the AudioContext autoplay warnings listed under INFO).

**Evidence:** DOM hit-test probe above; screenshot with popover open captured during the session.

---

### 2. MINOR · Design doc download never finalizes (only a .tmp file appears)

**Steps**
1. Open **Export** → **Design doc** (preview is non-empty, 2138 chars).
2. Click **File**.

**Expected:** `syscraft.md` (or equivalent) appears in the downloads folder.

**Actual:** Chrome writes the correct content to `Downloads\<guid>.tmp` (2140 bytes, starts "# Design document: High-level design"), but the file is never renamed to its final name. Retrying creates additional `.tmp` files. The Kubernetes format downloaded correctly as `syscraft.yaml` (4002 bytes), so the export/download mechanism works for at least one format; this looks like a browser-level finalisation issue for the .md download (or an unrevoked blob URL).

**Console errors:** none.

**Evidence:** filesystem listing of `%USERPROFILE%\Downloads`; tmp file content inspected.

---

### 3. MINOR · Escape does not close the Simulation controls popover

**Steps:** open **Simulation controls**, press Escape.

**Expected:** popover closes (same for the Tools/Chaos flyouts, which do close on Escape).

**Actual:** popover stays open. Only clicking the invisible backdrop (or toggling the header button, which the backdrop blocks) closes it. Folded into finding 1's impact; listed separately because it is a distinct behaviour.

**Console errors:** none.

## INFO · Console / page errors

Captured with browse console start/read/stop for the whole session. Only 3 entries, no JS exceptions:
- `warning` ×2: "The AudioContext was not allowed to start. It must be resumed (or created) after a user gesture on the page." (from `_next/static/chunks/32m8_26c1w1sh.js`) — expected autoplay policy warning.
- `error`: favicon 404 (`http://127.0.0.1:3210/favicon.ico`) — ignored per instructions.

## Verified working (no findings)

- **Workspace shell / starter topology:** `/canvas` loads; "Load the starter architecture" produces 4 nodes + 3 edges ("Checkout starter"); header metrics (req/s, p99, err, cost) render; **Run** → "Live" with metrics updating (req/s 1.0k, p99 111 ms, cost $3.65/h), **Pause** → "Paused"/"Resume"; **Export** opens the export modal.
- **Simulation controls (content/state only):** −1/+1, 0.25×/1×/2×, load slider (0.1–5), X-Ray, Sound, Reset are all present; speed/load/X-Ray/DVR/Reset change state when triggered programmatically (see finding 1).
- **Dock:** Resource palette select (48 options) + Add creates a new node (4→5); Auto-layout changes node positions (dagre); Undo restores pre-layout positions, Redo re-applies; semantic zoom 1/2/3 changes node detail (1 = name+category only, 2 = rps/cpu/p99, 3 adds err/queue/out rps).
- **Tools flyout:** Canvas preferences panel opens (traffic particles, density, minimap, grid style, snap, edge routing, animations, sketchy blocks, accent theme, presets, reset defaults); Starter template reloads the checkout architecture; Clear canvas is a real two-step ("Click again to clear · This removes every block and edge") → clears to 0 nodes/0 edges → Undo restores 4 nodes/3 edges; FinOps HUD opens (PER HOUR $4.61, PER MONTH $3365); Outline mode opens the full-screen `region[aria-label="Canvas outline mode"]` editor; Design Doctor opens its report (98/100, Postgres-disconnected finding + plugin findings).
- **Chaos flyout:** "Fail a node" injects `dependency down` on Edge gateway, starts the simulation, and shows the banner "Injected dependency down on 'Edge gateway'" + "INCIDENT LIVE"; **Clear chaos** removes the banner and ends the incident.
- **Node cards (DOM inspection, zoom 3, live telemetry):** health dot `span.h-1.5.w-1.5.rounded-full.bg-emerald-400/80[title="Healthy"]`; CPU meter fill `span.block.h-full.transition-[width]…` with `style="width: 2.08333%"` matching the "2% cpu" label.
- **Export modal:** all 8 formats produce non-empty, mutually distinct previews (Terraform 1257, Docker Compose 1152, Kubernetes 4000, Mermaid 498, Excalidraw 5608, RFC Markdown 1409, Design doc 2138, Text DSL 599 chars). Kubernetes: every `metadata.name` matches `^[a-z0-9]([a-z0-9-]*[a-z0-9])?$` (e.g. `api-gateway-n-mxbu27xt-edda440b`) and port names are `http` (4 chars ≤ 15). Editing the Text DSL label and clicking **Apply DSL to canvas** updates the canvas node title. Design doc preview renders; File download works (Kubernetes → `syscraft.yaml`).
- **Horizontal overflow:** none at the default viewport — `documentElement.scrollWidth === clientWidth === 1536` with and without the Export modal open.

VERDICT: FAIL (1 blocker)
