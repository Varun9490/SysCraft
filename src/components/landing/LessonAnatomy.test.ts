import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CONCEPT_REGISTERS } from "./ConceptRegistersContent";
import { LessonAnatomy } from "./LessonAnatomy";

describe("LessonAnatomy SSR motion safety", () => {
  it("prerenders the same static reduced-motion caption used during hydration", () => {
    const visual = CONCEPT_REGISTERS.find((register) => register.id === "visual");
    if (!visual || visual.id !== "visual") throw new Error("Visual register is missing");

    const html = renderToStaticMarkup(createElement(LessonAnatomy));

    expect(html).toContain(`Static sequence — ${visual.caption}`);
    expect(html).not.toContain("Warm cache —");
    expect(html).toContain('data-register="visual"');
  });
});
