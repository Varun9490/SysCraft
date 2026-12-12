import {
  classifyPost,
  generateDeepDive,
  generateQuiz,
  synthesizeVisualization,
} from "@/lib/catchup/ai";
import type {
  AiSettings,
  Article,
  ArticleSection,
  ArchitecturePattern,
  RawFeedPost,
} from "@/types/catchup";

const SECTION_META = [
  { id: "mechanics", title: "How It Actually Works" },
  { id: "tradeoffs", title: "Key Trade-offs" },
  { id: "failures", title: "Failure Modes & Bottlenecks" },
  { id: "patterns", title: "Reusable System Design Patterns" },
] as const;

function words(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function firstSentences(text: string, count = 2): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const matches = clean.match(/[^.!?]+[.!?]+/g);
  if (!matches) return clean.slice(0, 260);
  return matches.slice(0, count).join(" ").trim() || clean.slice(0, 260);
}

/**
 * Turn one RSS post into a complete, locally persisted Article using the
 * configured provider, with automatic fallback to the other provider.
 */
export async function buildArticleFromPost(
  settings: AiSettings,
  post: RawFeedPost,
): Promise<Article> {
  const classification = await classifyPost(settings, post);
  const [deepDive, diagram, quizzes] = await Promise.all([
    generateDeepDive(settings, post.title, post.summary),
    synthesizeVisualization(settings, post.title, post.summary),
    generateQuiz(settings, post.title, post.summary, 3, `ai-${post.id}`, classification.domain),
  ]);

  const byIndex = (i: number) =>
    deepDive.sections[i] ??
    deepDive.sections.find((s) => s.id === SECTION_META[i].id) ??
    deepDive.sections[i % Math.max(1, deepDive.sections.length)];

  const sections: ArticleSection[] = SECTION_META.map((meta, index) => {
    const source = byIndex(index);
    return {
      id: meta.id,
      title: meta.title,
      body: source?.body?.length
        ? source.body
        : [
            `The ${meta.title.toLowerCase()} for this architecture were not fully documented in the source post. Use the diagram and the original article to fill in the missing detail.`,
          ],
      bullets: source?.bullets ?? [],
    };
  });

  const patterns: ArchitecturePattern[] = classification.patterns.map((label, index) => ({
    id: `pattern-${index}`,
    label,
    description: `${label} is a recurring structural choice in this architecture.`,
  }));

  const totalWords = sections.reduce(
    (sum, section) => sum + words(section.body.join(" ") + " " + (section.bullets ?? []).join(" ")),
    0,
  );
  const readMinutes = Math.max(6, Math.round(totalWords / 200));

  const hook =
    firstSentences(post.summary) ||
    `This ${classification.domain.toLowerCase()} design from ${post.source} is broken down into its mechanics, trade-offs and failure modes below.`;

  return {
    id: `ai-${post.id}`,
    sourceId: post.source.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    sourceName: post.source,
    title: post.title,
    url: post.link,
    publishedAt: post.publishedAt,
    domain: classification.domain,
    difficulty: classification.difficulty,
    patterns,
    hook,
    primaryPattern: classification.patterns[0] ?? "System design pattern",
    readMinutes,
    scaleContext: {
      summary:
        post.summary ||
        "The source post did not include a machine-readable summary; the breakdown below is derived from the title and the architectural patterns detected by the AI pipeline.",
      metrics: [
        { label: "Detected domain", value: classification.domain },
        { label: "Architecture nodes", value: String(diagram.nodes.length) },
        { label: "Revision questions", value: String(quizzes.length) },
        { label: "Estimated read", value: `${readMinutes} min` },
      ],
      failureContext:
        sections[2]?.body[0] ??
        "Failure-mode detail was not present in the source post; validate these claims against the original article.",
    },
    diagram,
    sections,
    quizzes: quizzes.map((q, index) => ({
      ...q,
      id: `ai-${post.id}-q${index + 1}`,
      articleId: `ai-${post.id}`,
      domain: classification.domain,
    })),
    tags: classification.tags.length
      ? classification.tags
      : [classification.domain, classification.difficulty],
  };
}
