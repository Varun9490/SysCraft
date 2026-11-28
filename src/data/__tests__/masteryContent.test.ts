import { describe, expect, it } from "vitest";
import { TRACKS } from "@/content/platform/registry";
import { ENCYCLOPEDIA_MODULES } from "@/data/encyclopediaData";
import { SEED_RESOURCES } from "@/data/seedResources";
import { MASTERY_DEPTHS, type MasteryDepth } from "@/learning/platform/types";
import {
  getConceptMasteryContent,
  getLessonMasteryContent,
  getPrimitiveMasteryContent,
  type MasteryContent,
} from "@/learning/mastery/masteryContent";

const lessons = TRACKS.flatMap((track) => track.lessons);

function expectFourTiers(label: string, resolve: (depth: MasteryDepth) => MasteryContent): void {
  const snapshots: string[] = [];
  for (const depth of MASTERY_DEPTHS) {
    const content = resolve(depth);
    expect(content.depth, `${label}/${depth}`).toBe(depth);
    expect(content.title.trim().length, `${label}/${depth} title`).toBeGreaterThan(0);
    expect(content.lede.trim().length, `${label}/${depth} lede`).toBeGreaterThan(0);
    expect(content.sections.length, `${label}/${depth} sections`).toBeGreaterThan(0);
    for (const item of content.sections) {
      expect(item.id.trim().length, `${label}/${depth} section id`).toBeGreaterThan(0);
      expect(item.title.trim().length, `${label}/${depth} section title`).toBeGreaterThan(0);
      expect(item.body.trim().length, `${label}/${depth} section ${item.id}`).toBeGreaterThan(0);
      expect(item.source.trim().length, `${label}/${depth} section source`).toBeGreaterThan(0);
      expect(item.body, `${label}/${depth} placeholder`).not.toMatch(/TODO|FIXME|placeholder|Lorem ipsum/i);
    }
    snapshots.push(JSON.stringify(content));
  }
  expect(new Set(snapshots).size, `${label} tiers are distinct`).toBe(4);
}

describe("lesson mastery depth coverage", () => {
  it("resolves four nonempty, distinct tiers for every active lesson and every step", () => {
    expect(lessons).toHaveLength(53);
    for (const lesson of lessons) {
      for (let stepIndex = 0; stepIndex < lesson.steps.length; stepIndex += 1) {
        expectFourTiers(`${lesson.id}#${stepIndex}`, (depth) =>
          getLessonMasteryContent(lesson, depth, stepIndex),
        );
      }
    }
  });

  it("keeps Pro substantive with verification, decision review, and authored limits", () => {
    for (const lesson of lessons) {
      const pro = getLessonMasteryContent(lesson, "pro");
      const ids = pro.sections.map((item) => item.id);
      expect(ids, `${lesson.id} pro sections`).toContain("failure-physics");
      expect(ids, `${lesson.id} pro review`).toContain("decision-review");
      expect(pro.sections.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("derives each lesson tier from a different authored register", () => {
    const lesson = lessons[0];
    const step = lesson.steps[0];
    const noob = getLessonMasteryContent(lesson, "noob", 0);
    const builder = getLessonMasteryContent(lesson, "builder", 0);
    const senior = getLessonMasteryContent(lesson, "senior", 0);
    const pro = getLessonMasteryContent(lesson, "pro", 0);

    expect(noob.sections.some((item) => item.body.includes(step.story))).toBe(true);
    expect(builder.sections.some((item) => item.body.includes(step.engineer))).toBe(true);
    expect(senior.sections.some((item) => item.body.includes(lesson.security[0].control))).toBe(true);
    expect(pro.sections.some((item) => item.body.includes(lesson.security[0].verify))).toBe(true);
  });
});

describe("concept mastery depth coverage", () => {
  it("resolves four nonempty, distinct tiers for every encyclopedia concept", () => {
    expect(ENCYCLOPEDIA_MODULES.length).toBeGreaterThan(0);
    for (const module of ENCYCLOPEDIA_MODULES) {
      expectFourTiers(module.id, (depth) => getConceptMasteryContent(module, depth));
    }
  });

  it("keeps Pro substantive with internals and authored quantitative anchors", () => {
    for (const module of ENCYCLOPEDIA_MODULES) {
      const pro = getConceptMasteryContent(module, "pro");
      const ids = pro.sections.map((item) => item.id);
      expect(ids, `${module.id} pro internals`).toContain("internals");
      expect(
        ids.includes("decision-math") || ids.includes("failure-physics"),
        `${module.id} pro failure/math`,
      ).toBe(true);
    }
  });

  it("draws Builder and Pro prose from the encyclopedia body rather than generic copy", () => {
    for (const module of ENCYCLOPEDIA_MODULES) {
      const builder = getConceptMasteryContent(module, "builder");
      const pro = getConceptMasteryContent(module, "pro");
      const bodyLines = module.bodyMarkdown
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"));
      expect(
        builder.sections.some((item) => bodyLines.some((line) => item.body.includes(line))),
        `${module.id} builder uses authored prose`,
      ).toBe(true);
      expect(
        pro.sections.some((item) => bodyLines.some((line) => item.body.includes(line))),
        `${module.id} pro uses authored prose`,
      ).toBe(true);
    }
  });
});

describe("primitive mastery depth coverage", () => {
  it("resolves four nonempty, distinct tiers for every canvas primitive", () => {
    expect(SEED_RESOURCES).toHaveLength(48);
    for (const primitive of SEED_RESOURCES) {
      expectFourTiers(primitive.id, (depth) => getPrimitiveMasteryContent(primitive, depth));
    }
  });

  it("keeps Pro substantive with internals, derived math, and failure physics", () => {
    for (const primitive of SEED_RESOURCES) {
      const pro = getPrimitiveMasteryContent(primitive, "pro");
      const ids = pro.sections.map((item) => item.id);
      expect(ids, `${primitive.id} pro internals`).toContain("internals");
      expect(ids, `${primitive.id} pro math`).toContain("capacity-math");
      expect(ids, `${primitive.id} pro physics`).toContain("failure-physics");

      const math = pro.sections.find((item) => item.id === "capacity-math");
      const expectedFleetRps =
        primitive.defaults.baseThroughputRps * primitive.defaults.replicationFactor;
      expect(
        math?.body.includes("Little's Law") &&
          math.body.includes(
            new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(expectedFleetRps),
          ),
        `${primitive.id} math uses canonical defaults`,
      ).toBe(true);
    }
  });

  it("derives Builder and Senior tiers from the article and trade-off matrix", () => {
    for (const primitive of SEED_RESOURCES) {
      const builder = getPrimitiveMasteryContent(primitive, "builder");
      const senior = getPrimitiveMasteryContent(primitive, "senior");
      const articleLines = primitive.encyclopediaMarkdown
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith("#"));
      expect(
        builder.sections.some((item) => articleLines.some((line) => item.body.includes(line))),
        `${primitive.id} builder uses the article`,
      ).toBe(true);
      expect(
        senior.sections.some((item) =>
          primitive.tradeOffs.some((row) => item.body.includes(row.dimension)),
        ),
        `${primitive.id} senior uses authored trade-offs`,
      ).toBe(true);
    }
  });
});
