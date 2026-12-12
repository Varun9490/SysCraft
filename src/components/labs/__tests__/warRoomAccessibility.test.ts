import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression guard for the Playwright certification contract in
 * `tests/e2e/labs-warroom.spec.ts`:
 *   page.getByRole('dialog', { name: 'Incident arena' })
 * The War Room feature may keep its own visible branding, but the dialog's
 * accessible name must remain exactly "Incident arena". The Vitest environment
 * is Node-only, so this pins the authoritative JSX source that produces it.
 */
describe("War Room accessible-name contract", () => {
  const source = readFileSync(resolve(process.cwd(), "src/components/labs/WarRoom.tsx"), "utf8");

  it("names the incident dialog 'Incident arena'", () => {
    expect(source).toMatch(/role="dialog"[\s\S]{0,200}aria-label="Incident arena"/);
    expect(source).not.toContain('aria-label="War room"');
  });

  it("routes both arena entry points through that dialog", () => {
    const arena = readFileSync(
      resolve(process.cwd(), "src/components/games/IncidentArena.tsx"),
      "utf8",
    );
    expect(arena).toContain("<WarRoom open={open} onClose={onClose} />");
  });
});
