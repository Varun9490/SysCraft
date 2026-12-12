import { describe, expect, it } from "vitest";
import { SEED_ARTICLES } from "@/data/catchup";
import { DIFFICULTIES, SYSTEM_DOMAINS } from "@/types/catchup";

function expectNonEmpty(value: unknown, label: string): void {
  expect(typeof value, label).toBe("string");
  expect((value as string).trim().length, label).toBeGreaterThan(0);
}

describe("SEED_ARTICLES collection", () => {
  it("contains exactly 12 articles with unique ids", () => {
    expect(SEED_ARTICLES).toHaveLength(12);

    const ids = SEED_ARTICLES.map((article) => article.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("uses only declared system domains and difficulties", () => {
    for (const article of SEED_ARTICLES) {
      expect(SYSTEM_DOMAINS, `${article.id} domain`).toContain(article.domain);
      expect(DIFFICULTIES, `${article.id} difficulty`).toContain(article.difficulty);
    }
  });
});

describe("article content", () => {
  it("has a non-empty hook and URL and a parseable publishedAt", () => {
    for (const article of SEED_ARTICLES) {
      expectNonEmpty(article.hook, `${article.id} hook`);
      expectNonEmpty(article.url, `${article.id} url`);
      expectNonEmpty(article.publishedAt, `${article.id} publishedAt`);
      expect(
        Number.isNaN(new Date(article.publishedAt).getTime()),
        `${article.id} publishedAt should be parseable`,
      ).toBe(false);
    }
  });

  it("has at least two architecture patterns", () => {
    for (const article of SEED_ARTICLES) {
      expect(article.patterns.length, `${article.id} patterns`).toBeGreaterThanOrEqual(2);
    }
  });

  it("has exactly the four canonical sections", () => {
    for (const article of SEED_ARTICLES) {
      expect(article.sections, `${article.id} sections`).toHaveLength(4);
      expect(article.sections.map((section) => section.id).sort(), `${article.id} section ids`).toEqual(
        ["failures", "mechanics", "patterns", "tradeoffs"],
      );
    }
  });

  it("has exactly three quizzes per article", () => {
    for (const article of SEED_ARTICLES) {
      expect(article.quizzes, `${article.id} quizzes`).toHaveLength(3);
    }
  });
});

describe("quiz integrity", () => {
  it("has four options with ids a/b/c/d and a valid correctOptionId", () => {
    for (const article of SEED_ARTICLES) {
      for (const quiz of article.quizzes) {
        const label = `${article.id}/${quiz.id}`;
        expect(quiz.options, `${label} options`).toHaveLength(4);
        expect(quiz.options.map((option) => option.id).sort(), `${label} option ids`).toEqual([
          "a",
          "b",
          "c",
          "d",
        ]);
        expect(
          quiz.options.some((option) => option.id === quiz.correctOptionId),
          `${label} correctOptionId must reference an option`,
        ).toBe(true);
      }
    }
  });

  it("has a non-empty explanation and wrongExplanations for every wrong option", () => {
    for (const article of SEED_ARTICLES) {
      for (const quiz of article.quizzes) {
        const label = `${article.id}/${quiz.id}`;
        expectNonEmpty(quiz.explanation, `${label} explanation`);

        for (const option of quiz.options) {
          if (option.id === quiz.correctOptionId) continue;
          expectNonEmpty(
            quiz.wrongExplanations[option.id],
            `${label} wrongExplanation for ${option.id}`,
          );
        }
      }
    }
  });
});

describe("diagram integrity", () => {
  it("uses unique node ids", () => {
    for (const article of SEED_ARTICLES) {
      const nodeIds = article.diagram.nodes.map((node) => node.id);
      expect(new Set(nodeIds).size, `${article.id} unique node ids`).toBe(nodeIds.length);
    }
  });

  it("gives every node a non-empty role, scalingLimit and rationale", () => {
    for (const article of SEED_ARTICLES) {
      for (const node of article.diagram.nodes) {
        const label = `${article.id}/${node.id}`;
        expectNonEmpty(node.data.role, `${label} role`);
        expectNonEmpty(node.data.scalingLimit, `${label} scalingLimit`);
        expectNonEmpty(node.data.rationale, `${label} rationale`);
      }
    }
  });

  it("makes every edge reference existing node ids", () => {
    for (const article of SEED_ARTICLES) {
      const nodeIds = new Set(article.diagram.nodes.map((node) => node.id));
      for (const edge of article.diagram.edges) {
        expect(nodeIds.has(edge.from), `${article.id}/${edge.id} from ${edge.from}`).toBe(true);
        expect(nodeIds.has(edge.to), `${article.id}/${edge.id} to ${edge.to}`).toBe(true);
      }
    }
  });

  it("makes every step reference existing edge and node ids", () => {
    for (const article of SEED_ARTICLES) {
      const nodeIds = new Set(article.diagram.nodes.map((node) => node.id));
      const edgeIds = new Set(article.diagram.edges.map((edge) => edge.id));
      for (const step of article.diagram.steps) {
        for (const edgeId of step.edgeIds) {
          expect(edgeIds.has(edgeId), `${article.id}/${step.id} edge ${edgeId}`).toBe(true);
        }
        for (const nodeId of step.nodeIds) {
          expect(nodeIds.has(nodeId), `${article.id}/${step.id} node ${nodeId}`).toBe(true);
        }
      }
    }
  });
});
