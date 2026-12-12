import { describe, expect, it } from "vitest";
import {
  AI_PROVIDERS,
  checkAiHealth,
  classificationSchema,
  getProvider,
  quizSchema,
  visualizationSchema,
} from "@/lib/catchup/ai";
import type { AiProviderId, AiSettings } from "@/types/catchup";

function settings(overrides: Partial<AiSettings> = {}): AiSettings {
  return {
    provider: "gemini",
    geminiApiKey: "",
    geminiModel: "gemini-2.0-flash",
    cloudflareAccountId: "",
    cloudflareApiToken: "",
    cloudflareModel: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    ...overrides,
  };
}

describe("AI provider registry", () => {
  it("registers both providers with their correct ids and names", () => {
    expect(Object.keys(AI_PROVIDERS).sort()).toEqual(["cloudflare", "gemini"]);
    expect(AI_PROVIDERS.gemini.id).toBe("gemini");
    expect(AI_PROVIDERS.gemini.name).toBe("Google Gemini (BYOK)");
    expect(AI_PROVIDERS.cloudflare.id).toBe("cloudflare");
    expect(AI_PROVIDERS.cloudflare.name).toBe("Cloudflare Workers AI (Neurons)");
  });

  it("falls back to Gemini for an unknown persisted provider id", () => {
    const invalid = settings({ provider: "not-a-provider" as AiProviderId });
    expect(getProvider(invalid)).toBe(AI_PROVIDERS.gemini);
    expect(getProvider(settings({ provider: "cloudflare" }))).toBe(AI_PROVIDERS.cloudflare);
    expect(getProvider(settings())).toBe(AI_PROVIDERS.gemini);
  });
});

describe("checkAiHealth", () => {
  it("returns ok:false without throwing when credentials are missing", async () => {
    const geminiResult = await checkAiHealth(settings());
    expect(geminiResult.ok).toBe(false);
    expect(typeof geminiResult.message).toBe("string");

    const cloudflareResult = await checkAiHealth(settings({ provider: "cloudflare" }));
    expect(cloudflareResult.ok).toBe(false);
    expect(typeof cloudflareResult.message).toBe("string");

    const invalidProviderResult = await checkAiHealth(
      settings({ provider: "not-a-provider" as AiProviderId }),
    );
    expect(invalidProviderResult.ok).toBe(false);
  });

  it("short-circuits on a missing Cloudflare token even with an account id", async () => {
    const result = await checkAiHealth(
      settings({ provider: "cloudflare", cloudflareAccountId: "account-123" }),
    );
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/token/i);
  });
});

describe("classificationSchema", () => {
  const valid = {
    domain: "Microservices",
    difficulty: "Foundational",
    patterns: ["cache-aside"],
    tags: ["latency"],
    confidence: 0.5,
  };

  it("accepts a minimal valid classification", () => {
    expect(classificationSchema.safeParse(valid).success).toBe(true);
    expect(
      classificationSchema.safeParse({ ...valid, patterns: [], tags: [], confidence: 0 }).success,
    ).toBe(true);
  });

  it("rejects invalid domains, difficulties, confidence values and missing fields", () => {
    expect(classificationSchema.safeParse({ ...valid, domain: "Made Up Domain" }).success).toBe(
      false,
    );
    expect(classificationSchema.safeParse({ ...valid, difficulty: "Expert" }).success).toBe(false);
    expect(classificationSchema.safeParse({ ...valid, confidence: 1.5 }).success).toBe(false);
    expect(classificationSchema.safeParse({ ...valid, confidence: -0.1 }).success).toBe(false);
    expect(classificationSchema.safeParse({ ...valid, patterns: "not-an-array" }).success).toBe(
      false,
    );

    const { patterns, ...withoutPatterns } = valid;
    expect(patterns).toBeDefined();
    expect(classificationSchema.safeParse(withoutPatterns).success).toBe(false);
  });
});

describe("quizSchema", () => {
  const validQuiz = {
    concept: "Cache stampede",
    scenario: "A cold key is requested by every edge PoP at once.",
    options: [
      { id: "a", text: "Scale origin" },
      { id: "b", text: "Coalesce misses" },
      { id: "c", text: "Lower TTL" },
      { id: "d", text: "Add PoPs" },
    ],
    correctOptionId: "b",
    explanation: "Coalescing collapses duplicate work.",
    wrongExplanations: {
      a: "Treats the symptom.",
      c: "Increases misses.",
      d: "Increases miss sources.",
    },
  };

  it("accepts a minimal valid quiz array", () => {
    expect(quizSchema.safeParse([validQuiz]).success).toBe(true);
  });

  it("rejects malformed quiz payloads", () => {
    expect(quizSchema.safeParse(validQuiz).success).toBe(false);

    const { explanation, ...withoutExplanation } = validQuiz;
    expect(explanation).toBeDefined();
    expect(quizSchema.safeParse([withoutExplanation]).success).toBe(false);

    expect(
      quizSchema.safeParse([{ ...validQuiz, wrongExplanations: { a: 42 } }]).success,
    ).toBe(false);
    expect(quizSchema.safeParse([{ ...validQuiz, options: "a,b,c,d" }]).success).toBe(false);
    expect(quizSchema.safeParse([]).success).toBe(true);
  });
});

describe("visualizationSchema", () => {
  const valid = {
    nodes: [
      {
        id: "edge",
        label: "Edge Cache",
        kind: "cache",
        position: { x: 0, y: 0 },
        role: "Serves hot reads.",
        scalingLimit: "~3 TB of DRAM",
        rationale: "Avoids a network hop.",
      },
    ],
    edges: [{ id: "e1", from: "edge", to: "edge", label: "miss", bottleneck: true }],
    steps: [
      {
        id: "s1",
        title: "Read path",
        narration: "A request arrives at the edge.",
        edgeIds: ["e1"],
        nodeIds: ["edge"],
      },
    ],
  };

  it("accepts a minimal valid visualization", () => {
    expect(visualizationSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects unknown node kinds and missing required fields", () => {
    expect(
      visualizationSchema.safeParse({
        ...valid,
        nodes: [{ ...valid.nodes[0], kind: "quantum-cache" }],
      }).success,
    ).toBe(false);

    const { position, ...withoutPosition } = valid.nodes[0];
    expect(position).toBeDefined();
    expect(visualizationSchema.safeParse({ ...valid, nodes: [withoutPosition] }).success).toBe(
      false,
    );

    expect(visualizationSchema.safeParse({ ...valid, edges: undefined }).success).toBe(false);
    expect(visualizationSchema.safeParse({ ...valid, steps: "not-an-array" }).success).toBe(false);
    expect(visualizationSchema.safeParse({ nodes: [], edges: [] }).success).toBe(false);
  });
});
