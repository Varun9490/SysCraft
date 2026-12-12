# SysCraft design language

The interface is a **field notebook for systems**: warm paper, precise rules,
editorial type, and diagrams that look printed rather than generated. This
document is the vocabulary; prefer it over ad-hoc classes.

## Type

Three families, three jobs, no overlap:

| Role | Family | Where |
| --- | --- | --- |
| Display | **Fraunces** (`font-display`) | `h1`–`h3`, hero claims, section titles, big numerals |
| Interface | **Outfit** (`font-sans`) | Body copy, buttons, labels, navigation |
| Data | **IBM Plex Mono** (`font-mono`) | Index numerals, telemetry, metadata, code, uppercase kickers |

Rules:

- Headings are set once in `globals.css`; do not re-declare a family unless a
  heading intentionally leaves the display voice (e.g. a mono label).
- Display type is **medium (500)**, never bold. Tighten tracking as size grows
  (`-0.02em` at hero sizes), and keep leading near `1.0–1.1` for large claims.
- Numerals in tables, counters, and indices are tabular.
- Uppercase is reserved for short mono labels and kickers. Sentences use
  sentence case.

## Color and surface

- Warm charcoal canvas, ivory text, one brass accent. Never introduce a second
  accent for decoration; semantic states (healthy / warning / failure / shield)
  are the only other colors and never borrow brass.
- Surfaces are **hairlines on warm ink**, not floating white cards. Prefer a
  1px rule, a background shift of 2–4%, or spacing to separate things.
- Elevation is reserved for real overlays (popovers, dialogs, command palette).
- Grain: a fixed, pointer-transparent noise layer at ~3.5% sits above the app.

## Components

- **Kicker** (`.kicker`) replaces pill eyebrows: a short rule + mono uppercase
  label in brass.
- **Plate** (`.plate`): the printed-surface primitive. Square corners, hairline
  border, registration marks at opposite corners. Use for figures, diagrams,
  and interactive instruments.
- **Ledger rows** replace card grids on index pages: a numbered row, a display
  title, a short note, and a hairline baseline. The row itself is the link.
- **Buttons** are rectangular. Primary = brass fill, ink text, mono uppercase.
  Secondary = a bottom rule that darkens on hover. No pill buttons.
- **Badges** are square, mono, uppercase, with a left rule carrying the state
  color.
- **Index numerals** (`01`, `02`, …) anchor sections and lists. They are
  decorative and always paired with a text label.

## Layout

- Editorial asymmetry: 7/5 or 5/7 splits beat 6/6, and a wide left column with
  a narrow marginal column is the default for heroes and closing spreads.
- Rules do the work of boxes: full-width hairlines between sections, column
  rules inside a grid.
- Whitespace is generous: `py-20`–`py-24` for landing sections, `py-6`–`py-7`
  for ledger rows.
- Max measure for prose is ~72ch.

## Motion

- Motion explains state change; it never decorates idle content.
- Reveals are short (0.4–0.6s) with `cubic-bezier(0.22, 1, 0.36, 1)`.
- Every animation is disabled or shortened under `prefers-reduced-motion`.
- No infinite spinning borders, no tilt-on-hover, no pulsing gradients.

## Voice

Specific, plain, and confident. Name the constraint, the failure, and the fix.
No exclamation marks, no "elevate/seamless/unleash", no exclamation-style
success copy. Errors say what failed and what to do next.
