import { z } from "zod";
import {
  DIFFICULTIES,
  SYSTEM_DOMAINS,
  type AiProviderId,
  type AiSettings,
  type ArchitectureDiagram,
  type ClassificationResult,
  type DiagramNodeKind,
  type HealthResult,
  type QuizQuestion,
  type RawFeedPost,
  type SystemDomain,
} from "@/types/catchup";
import { cloudflareProvider } from "./cloudflare";
import { geminiProvider } from "./gemini";
import {
  CLASSIFY_SYSTEM,
  DEEP_DIVE_SYSTEM,
  QUIZ_SYSTEM,
  VISUALIZE_SYSTEM,
  classifyUser,
  deepDiveUser,
  quizUser,
  visualizeUser,
} from "./prompts";
import type { AiProvider } from "./types";

export const AI_PROVIDERS: Record<AiProviderId, AiProvider> = {
  gemini: geminiProvider,
  cloudflare: cloudflareProvider,
};

/** Unknown/corrupt persisted provider ids degrade to Gemini, never crash. */
export function getProvider(settings: AiSettings): AiProvider {
  return AI_PROVIDERS[settings.provider] ?? AI_PROVIDERS.gemini;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Keep API keys out of any message that might reach the UI or a log. */
function redact(message: string, settings: AiSettings): string {
  let safe = String(message ?? "").slice(0, 800);
  for (const secret of [settings.geminiApiKey, settings.cloudflareApiToken]) {
    if (secret) safe = safe.split(secret).join("[redacted]");
  }
  return safe;
}

export async function checkAiHealth(settings: AiSettings): Promise<HealthResult> {
  try {
    const result = await getProvider(settings).healthCheck(settings);
    return { ...result, message: redact(result.message, settings) };
  } catch (error) {
    return {
      ok: false,
      message: `Health check failed: ${redact(errorMessage(error), settings)}`,
    };
  }
}

export const classificationSchema = z.object({
  domain: z.enum(SYSTEM_DOMAINS),
  difficulty: z.enum(DIFFICULTIES),
  patterns: z.array(z.string()),
  tags: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});

const deepDiveSchema = z.object({
  sections: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      body: z.array(z.string()),
      bullets: z.array(z.string()).optional(),
    })
  ),
});

export const quizSchema = z.array(
  z
    .object({
      concept: z.string(),
      scenario: z.string(),
      options: z.array(z.object({ id: z.string(), text: z.string() })),
      correctOptionId: z.string(),
      explanation: z.string(),
      wrongExplanations: z.record(z.string()),
    })
    .refine((q) => q.options.length >= 2 && q.options.length <= 6, {
      message: "A question needs between 2 and 6 answer options.",
    })
    .refine((q) => q.options.some((option) => option.id === q.correctOptionId), {
      message: "correctOptionId must match one of the options.",
    })
    .refine((q) => q.explanation.trim().length > 0, {
      message: "Every question needs a non-empty explanation.",
    })
);

const DIAGRAM_NODE_KINDS = [
  "client",
  "gateway",
  "service",
  "cache",
  "database",
  "queue",
  "stream",
  "storage",
  "edge",
  "worker",
  "coordinator",
] as const satisfies readonly DiagramNodeKind[];

export const visualizationSchema = z.object({
  nodes: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      kind: z.enum(DIAGRAM_NODE_KINDS),
      position: z.object({ x: z.number(), y: z.number() }),
      role: z.string(),
      scalingLimit: z.string(),
      rationale: z.string(),
      metric: z.string().optional(),
    })
  ),
  edges: z.array(
    z.object({
      id: z.string(),
      from: z.string(),
      to: z.string(),
      label: z.string().optional(),
      protocol: z.string().optional(),
      bottleneck: z.boolean().optional(),
    })
  ),
  steps: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      narration: z.string(),
      edgeIds: z.array(z.string()),
      nodeIds: z.array(z.string()),
    })
  ),
});

/**
 * Run against the selected provider; if it fails for any reason (missing key,
 * network, rate limit, malformed JSON, schema mismatch), retry with the other
 * provider. Only when both fail do we surface a combined error.
 */
async function withFallback<T>(
  settings: AiSettings,
  run: (provider: AiProvider) => Promise<T>
): Promise<T> {
  const primary = getProvider(settings);
  const fallback =
    primary.id === "gemini" ? AI_PROVIDERS.cloudflare : AI_PROVIDERS.gemini;

  try {
    return await run(primary);
  } catch (primaryError) {
    try {
      return await run(fallback);
    } catch (fallbackError) {
      throw new Error(
        `Both AI providers failed. ${primary.name}: ${redact(errorMessage(primaryError), settings)} ` +
          `| ${fallback.name}: ${redact(errorMessage(fallbackError), settings)}`
      );
    }
  }
}

export async function classifyPost(
  settings: AiSettings,
  post: RawFeedPost
): Promise<ClassificationResult> {
  const result = await withFallback(settings, (provider) =>
    provider.generateJson(
      CLASSIFY_SYSTEM,
      classifyUser(post),
      classificationSchema,
      settings
    )
  );
  return {
    domain: result.domain,
    difficulty: result.difficulty,
    patterns: result.patterns.map((pattern) => String(pattern)).filter(Boolean),
    tags: result.tags.map((tag) => String(tag)).filter(Boolean),
    confidence: Math.min(1, Math.max(0, result.confidence)),
  };
}

export async function generateDeepDive(
  settings: AiSettings,
  title: string,
  summary: string
): Promise<{
  sections: Array<{ id: string; title: string; body: string[]; bullets: string[] }>;
}> {
  const result = await withFallback(settings, (provider) =>
    provider.generateJson(DEEP_DIVE_SYSTEM, deepDiveUser(title, summary), deepDiveSchema, settings)
  );
  return {
    sections: result.sections.map((section, index) => ({
      id: section.id || `section-${index + 1}`,
      title: section.title,
      body: section.body,
      bullets: section.bullets ?? [],
    })),
  };
}

export async function synthesizeVisualization(
  settings: AiSettings,
  title: string,
  summary: string
): Promise<ArchitectureDiagram> {
  const result = await withFallback(settings, (provider) =>
    provider.generateJson(
      VISUALIZE_SYSTEM,
      visualizeUser(title, summary),
      visualizationSchema,
      settings
    )
  );

  const nodeIds = new Set(result.nodes.map((node) => node.id));
  const edges = result.edges.filter(
    (edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to)
  );
  const edgeIds = new Set(edges.map((edge) => edge.id));

  return {
    nodes: result.nodes.map((node) => ({
      id: node.id,
      position: node.position,
      data: {
        label: node.label,
        kind: node.kind,
        role: node.role,
        scalingLimit: node.scalingLimit,
        rationale: node.rationale,
        ...(node.metric ? { metric: node.metric } : {}),
      },
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      ...(edge.label ? { label: edge.label } : {}),
      ...(edge.protocol ? { protocol: edge.protocol } : {}),
      ...(typeof edge.bottleneck === "boolean" ? { bottleneck: edge.bottleneck } : {}),
    })),
    steps: result.steps.map((step, index) => ({
      id: step.id || `step-${index + 1}`,
      title: step.title,
      narration: step.narration,
      edgeIds: step.edgeIds.filter((edgeId) => edgeIds.has(edgeId)),
      nodeIds: step.nodeIds.filter((nodeId) => nodeIds.has(nodeId)),
    })),
  };
}

export async function generateQuiz(
  settings: AiSettings,
  title: string,
  summary: string,
  count = 3,
  articleId = "",
  domain: SystemDomain = "Microservices"
): Promise<QuizQuestion[]> {
  const result = await withFallback(settings, (provider) =>
    provider.generateJson(
      QUIZ_SYSTEM,
      quizUser(title, summary, count),
      quizSchema,
      settings
    )
  );

  return result.map((question, index) => {
    const options = question.options.map((option, optionIndex) => ({
      id: option.id || String.fromCharCode(97 + optionIndex),
      text: option.text,
    }));
    const correctOptionId = options.some((option) => option.id === question.correctOptionId)
      ? question.correctOptionId
      : options[0]?.id ?? "a";

    const wrongExplanations: Record<string, string> = { ...question.wrongExplanations };
    for (const option of options) {
      if (option.id !== correctOptionId && !wrongExplanations[option.id]) {
        wrongExplanations[option.id] =
          `This option is plausible but misses the constraint that makes "${correctOptionId}" correct in this scenario; it would fail under the stated traffic or failure conditions.`;
      }
    }

    return {
      id: `q-${index + 1}`,
      articleId,
      concept: question.concept,
      domain,
      scenario: question.scenario,
      options,
      correctOptionId,
      explanation: question.explanation,
      wrongExplanations,
    };
  });
}
