import { isValidElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { HeroCanvasSkeleton } from "../HeroCanvasLoader";
import { HERO_CANVAS_LAYOUT as layout } from "../../platform/hero/heroCanvasLayout";

/**
 * React only warns about duplicate keys inside a single sibling list. Walk the
 * skeleton's element tree and check every such list independently, so identical
 * keys in unrelated lists (e.g. "Inspect" in both steps and actions) stay legal.
 */
function siblingLists(node: ReactNode): ReactNode[][] {
  const lists: ReactNode[][] = [];
  const walk = (value: ReactNode): void => {
    if (Array.isArray(value)) {
      lists.push(value);
      for (const child of value) walk(child);
      return;
    }
    if (isValidElement(value)) {
      walk((value.props as { children?: ReactNode }).children);
    }
  };
  walk(node);
  return lists;
}

describe("HeroCanvasSkeleton", () => {
  it("gives every keyed child within each sibling list a unique key", () => {
    const lists = siblingLists(HeroCanvasSkeleton());
    expect(lists.length).toBeGreaterThan(0);

    for (const [listIndex, siblings] of lists.entries()) {
      const keys = siblings
        .filter(isValidElement)
        .map((element) => element.key)
        .filter((key): key is string => key !== null);
      expect(new Set(keys).size, `duplicate key in sibling list ${listIndex}: ${keys.join(", ")}`).toBe(keys.length);
    }
  });

  it("does not use a repeated width string as a defense chip key", () => {
    // HERO_CANVAS_LAYOUT.defenseChipWidths repeats "w-[108px]", so the width
    // string itself can never be a valid React key for that list.
    expect(new Set(layout.defenseChipWidths).size).toBeLessThan(layout.defenseChipWidths.length);

    const keys = siblingLists(HeroCanvasSkeleton())
      .flat()
      .filter(isValidElement)
      .map((element) => element.key);
    expect(keys).not.toContain("w-[108px]");
  });
});
