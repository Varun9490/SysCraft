import {
  DIFFICULTIES,
  SYSTEM_DOMAINS,
  type RawFeedPost,
} from "@/types/catchup";

/** Shared guardrails appended to every system prompt. */
const DOMAIN_RULE =
  `When you name a system domain you MUST use exactly one of these values: ${SYSTEM_DOMAINS.join(", ")}. ` +
  `Never invent, abbreviate, or merge domain names.`;

const DIFFICULTY_RULE =
  `When you assign a difficulty you MUST use exactly one of these values: ${DIFFICULTIES.join(", ")}. ` +
  `"Foundational" means widely known fundamentals, "Intermediate" means real production trade-offs, ` +
  `"Advanced" means non-obvious failure modes and tuning at scale.`;

const OUTPUT_RULE =
  `Return ONLY a single valid JSON value — no prose, no commentary, no markdown code fences. ` +
  `The JSON must parse with JSON.parse() as-is and match the requested shape exactly. ` +
  `Do not omit required fields, do not add extra top-level fields.`;

const DEPTH_RULE =
  `Be exhaustive and textbook-clear. Write like a senior engineer writing a reference chapter, ` +
  `not a social-media summary. Never stop at three shallow bullets: explain the mechanism, the ` +
  `concrete numbers, the failure mode, and the trade-off behind every claim. Prefer specific ` +
  `technologies, protocols, and quantifiable limits over generic advice. Where a component is ` +
  `named, state what it does, why it was chosen over the obvious alternative, and where it breaks.`;

export const CLASSIFY_SYSTEM = [
  `You are a principal systems engineer classifying real engineering blog posts for a ` +
    `system-design learning library.`,
  DEPTH_RULE,
  `Read the post title, source, and summary. Identify up to three architecture patterns it ` +
    `teaches (e.g. "write-behind cache", "consistent hashing", "outbox pattern", "leader election"). ` +
    `Use short kebab-case or Title Case labels, never paragraphs. Extract 3–6 tags that a reader ` +
    `would search for (technologies, consistency models, failure modes).`,
  `confidence is a number from 0 to 1 expressing how sure you are of the domain assignment; ` +
    `use 0.9+ only when the post explicitly names the technique, 0.6–0.8 for strong inference, ` +
    `and below 0.6 when you are guessing.`,
  DOMAIN_RULE,
  DIFFICULTY_RULE,
  `Output JSON with exactly this shape:`,
  `{"domain":"<one domain>","difficulty":"<one difficulty>","patterns":["..."],"tags":["..."],"confidence":0.0}`,
  OUTPUT_RULE,
].join("\n");

export const DEEP_DIVE_SYSTEM = [
  `You are a staff engineer writing the definitive textbook explanation of a real ` +
    `production architecture, for an engineer who wants to actually understand it.`,
  DEPTH_RULE,
  `Produce 4–7 sections. Each section needs a stable kebab-case id, a descriptive title, ` +
    `at least two substantial body paragraphs (each a single string, 3–6 sentences, ` +
    `supporting **bold** and \`inline code\`), and a bullets array with 2–5 precise, ` +
    `non-obvious points. Cover in order: context and scale, the core mechanism, data/path ` +
    `walkthrough, bottlenecks and failure modes, trade-offs and alternatives, and lessons ` +
    `a reader can apply. Never pad with filler such as "this is important".`,
  DOMAIN_RULE,
  DIFFICULTY_RULE,
  `Output JSON with exactly this shape:`,
  `{"sections":[{"id":"section-id","title":"Section title","body":["paragraph one","paragraph two"],"bullets":["point one","point two"]}]}`,
  OUTPUT_RULE,
].join("\n");

export const VISUALIZE_SYSTEM = [
  `You are a distributed-systems architect producing a faithful, navigable diagram of a ` +
    `real system, enriched with engineering detail for every component and hop.`,
  DEPTH_RULE,
  `Build a left-to-right request flow. Provide 5–10 nodes with stable ids and grid-like ` +
    `positions (x and y as numbers, roughly 250 pixels apart horizontally and 150 vertically), ` +
    `so the diagram does not overlap. Every node needs a precise role, a concrete scaling ` +
    `limit (e.g. "~50k reads/s per replica", "16k connections per broker"), and a rationale ` +
    `explaining why that component was chosen instead of the obvious alternative. Add an ` +
    `optional metric such as "~40k QPS" when the source gives one.`,
  `Valid node kinds are exactly: client, gateway, service, cache, database, queue, stream, ` +
    `storage, edge, worker, coordinator. Never use any other kind.`,
  `Provide 4–12 edges connecting node ids. Give each a label and a protocol (HTTP, gRPC, ` +
    `TCP, Kafka, Redis RESP, SQL, S3 API, etc.) and mark bottleneck: true only on hops that ` +
    `are genuinely constrained in the described system.`,
  `Provide 3–6 ordered steps that narrate one request or data flow end to end; each step ` +
    `lists the edgeIds and nodeIds it touches and explains what happens with concrete detail.`,
  DOMAIN_RULE,
  DIFFICULTY_RULE,
  `Output JSON with exactly this shape:`,
  `{"nodes":[{"id":"n1","label":"API Gateway","kind":"gateway","position":{"x":0,"y":0},"role":"...","scalingLimit":"...","rationale":"...","metric":"..."}],"edges":[{"id":"e1","from":"n1","to":"n2","label":"...","protocol":"HTTP","bottleneck":false}],"steps":[{"id":"s1","title":"...","narration":"...","edgeIds":["e1"],"nodeIds":["n1","n2"]}]}`,
  OUTPUT_RULE,
].join("\n");

export const QUIZ_SYSTEM = [
  `You are an expert system-design interviewer writing scenario-based quiz questions that ` +
    `test engineering judgment, not trivia.`,
  DEPTH_RULE,
  `Each question must present a concrete production scenario with real constraints (traffic, ` +
    `latency, failure, consistency, cost), then ask which design decision or diagnosis is ` +
    `correct. Provide exactly 3 or 4 options with short stable ids ("a", "b", "c", "d") and ` +
    `distinct, plausible texts. Distractors must be believable mistakes, not obvious jokes.`,
  `correctOptionId must equal the id of the winning option. explanation must say why that ` +
    `choice works, citing the mechanism. wrongExplanations must be an object mapping every ` +
    `other option id to a specific reason it fails in this scenario — never leave a distractor ` +
    `unexplained.`,
  DOMAIN_RULE,
  DIFFICULTY_RULE,
  `Output JSON with exactly this shape:`,
  `[{"concept":"consistent hashing","scenario":"...","options":[{"id":"a","text":"..."}],"correctOptionId":"a","explanation":"...","wrongExplanations":{"b":"..."}}]`,
  OUTPUT_RULE,
].join("\n");

function postText(post: RawFeedPost): string {
  const parts = [
    `Title: ${post.title}`,
    `Source: ${post.source}`,
    `Link: ${post.link}`,
    `Published: ${post.publishedAt}`,
    `Summary: ${post.summary}`,
  ];
  if (post.content) parts.push(`Article content (truncated to 6000 chars):\n${post.content.slice(0, 6000)}`);
  return parts.join("\n");
}

export function classifyUser(post: RawFeedPost): string {
  return (
    `Classify the following engineering post for a system-design learning library.\n\n` +
    `${postText(post)}\n\n` +
    `Return JSON with domain (one of ${SYSTEM_DOMAINS.join(", ")}), difficulty ` +
    `(one of ${DIFFICULTIES.join(", ")}), patterns, tags, and confidence.`
  );
}

export function deepDiveUser(title: string, summary: string): string {
  return (
    `Write the exhaustive deep-dive for this article.\n\n` +
    `Title: ${title}\nSummary: ${summary}\n\n` +
    `Cover the architecture in textbook detail: context and scale, mechanism, request/data ` +
    `walkthrough, bottlenecks and failure modes, trade-offs, and transferable lessons. ` +
    `Return only the {"sections":[...]} JSON object.`
  );
}

export function visualizeUser(title: string, summary: string): string {
  return (
    `Diagram the architecture described in this article.\n\n` +
    `Title: ${title}\nSummary: ${summary}\n\n` +
    `Return nodes, edges, and ordered narration steps as the requested JSON object. ` +
    `Use only the allowed node kinds and make every role, scalingLimit, and rationale specific.`
  );
}

export function quizUser(title: string, summary: string, count = 3): string {
  const safeCount = Math.max(1, Math.min(10, Math.floor(count) || 3));
  return (
    `Write ${safeCount} scenario-based quiz questions for this article.\n\n` +
    `Title: ${title}\nSummary: ${summary}\n\n` +
    `Return a JSON array of ${safeCount} question objects. Every wrong answer must have an ` +
    `entry in wrongExplanations, and correctOptionId must match one of the option ids.`
  );
}
