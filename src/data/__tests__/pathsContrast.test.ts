import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * PS-01 regression guard. Track slugs are normal-size text on `bg-app-raised`,
 * so they must use a theme-aware semantic token rather than a category colour.
 * The category colours are permitted only on decorative marks.
 */

const ROOT = process.cwd();
const pathsSource = readFileSync(
  resolve(ROOT, "src/components/platform/player/PathsIndex.tsx"),
  "utf8",
);
const cssSource = readFileSync(resolve(ROOT, "src/app/globals.css"), "utf8");

function tokenRgb(block: string, token: string): readonly [number, number, number] {
  const start = cssSource.indexOf(block);
  if (start < 0) throw new Error(`missing CSS block: ${block}`);
  const match = cssSource
    .slice(start, start + 2_000)
    .match(new RegExp(`--${token}:\\s*(\\d{1,3})\\s+(\\d{1,3})\\s+(\\d{1,3})\\s*;`));
  if (!match) throw new Error(`missing CSS token: ${token} in ${block}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function relativeLuminance([red, green, blue]: readonly [number, number, number]): number {
  const channel = (value: number): number => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

function contrastRatio(
  foreground: readonly [number, number, number],
  background: readonly [number, number, number],
): number {
  const first = relativeLuminance(foreground);
  const second = relativeLuminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe("PathsIndex track slug contrast (PS-01)", () => {
  it("uses a theme-aware semantic text class, never a category text colour", () => {
    expect(pathsSource).toContain('className="text-content-secondary"');
    // Track slugs plus the resume banner label both sit on `bg-app-raised`.
    expect(pathsSource.match(/text-content-secondary/g)?.length).toBeGreaterThanOrEqual(2);
    expect(pathsSource).not.toMatch(/text-(emerald|amber|rose|indigo|cyan)-\d{3}/);
    // Decorative category dots are allowed to keep their palette colours.
    expect(pathsSource).toContain('dot: "bg-emerald-400"');
  });

  it("clears WCAG AA on the raised card surface in both themes", () => {
    const darkRatio = contrastRatio(
      tokenRgb(":root {", "content-secondary"),
      tokenRgb(":root {", "surface-raised"),
    );
    const lightRatio = contrastRatio(
      tokenRgb("html.theme-light {", "content-secondary"),
      tokenRgb("html.theme-light {", "surface-raised"),
    );

    expect(darkRatio, `dark contrast ${darkRatio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    expect(lightRatio, `light contrast ${lightRatio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    expect(darkRatio).toBeCloseTo(6.56, 1);
    expect(lightRatio).toBeCloseTo(6.64, 1);
  });
});
