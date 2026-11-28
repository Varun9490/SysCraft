import { CONCEPT_DEFINITION_MAP } from "@/data/conceptSources";
import { CONCEPT_FLOW_MAP } from "@/data/conceptFlows";
import type { EncyclopediaModule, QuizQuestion as EncyclopediaQuiz } from "@/types/encyclopedia";
import type { ResourceDefinition, TradeOffRow } from "@/types/resource";
import type { Lesson, QuizQuestion, SecurityPractice } from "@/learning/platform/types";
import type { MasteryDepth } from "@/learning/platform/types";

/**
 * Optional depth adapters.
 *
 * Every tier is assembled from material that already exists in the platform:
 * lesson Story/Engineer/Security/quiz fields, encyclopedia prose, flows,
 * definitions and anchors, and primitive articles, trade-offs and simulation
 * defaults. Nothing here invents a generic "explain simpler" paragraph; when a
 * source is absent the section is omitted rather than padded.
 */

export interface MasterySection {
  id: string;
  title: string;
  body: string;
  /** Human-readable provenance so a reader can see where the depth came from. */
  source: string;
}

export interface MasteryContent {
  depth: MasteryDepth;
  title: string;
  lede: string;
  sections: MasterySection[];
}

interface MarkdownSection {
  title: string;
  body: string;
}

function section(
  id: string,
  title: string,
  body: string | undefined,
  source: string,
): MasterySection | null {
  const text = (body ?? "").trim();
  return text.length > 0 ? { id, title, body: text, source } : null;
}

function collect(...items: Array<MasterySection | null>): MasterySection[] {
  return items.filter((item): item is MasterySection => item !== null);
}

function content(
  depth: MasteryDepth,
  title: string,
  lede: string,
  sections: MasterySection[],
): MasteryContent {
  return { depth, title, lede: lede.trim().length > 0 ? lede.trim() : title, sections };
}

function parseMarkdown(source: string): { intro: string; sections: MarkdownSection[] } {
  const introLines: string[] = [];
  const parsed: MarkdownSection[] = [];
  let current: { title: string; lines: string[] } | null = null;

  const flush = (): void => {
    if (!current) return;
    const body = current.lines.join("\n").trim();
    if (body.length > 0) parsed.push({ title: current.title, body });
    current = null;
  };

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const heading = /^\s*#{1,6}\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      // The document title is the page heading, not a body section.
      if (/^\s*#\s/.test(line)) continue;
      current = { title: heading[1], lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
    else introLines.push(line);
  }
  flush();
  return { intro: introLines.join("\n").trim(), sections: parsed };
}

function firstParagraph(text: string): string {
  return (
    text
      .split(/\n\s*\n/)
      .map((part) => part.trim())
      .find((part) => part.length > 0 && !part.startsWith("#")) ?? ""
  );
}

function asBullets(values: readonly string[]): string {
  return values
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .map((value) => `• ${value}`)
    .join("\n");
}

function formatTradeOffs(rows: readonly TradeOffRow[]): string {
  return asBullets(
    rows
      .filter((row) => row.dimension.trim().length > 0)
      .map((row) => `${row.dimension}: ${row.optionA} vs ${row.optionB}. Pick: ${row.recommendation}`),
  );
}

function formatQuiz(questions: readonly QuizQuestion[]): string {
  return questions
    .map((question) => {
      const answer = question.choices[question.answerIndex] ?? "(missing answer)";
      return `Q: ${question.prompt}\nAnswer: ${answer}\nWhy: ${question.explanation}`;
    })
    .join("\n\n");
}

function formatEncyclopediaQuiz(questions: readonly EncyclopediaQuiz[]): string {
  return questions
    .map((question) => {
      const answer = question.options.find((option) => option.correct)?.text ?? "(missing answer)";
      return `Q: ${question.prompt}\nAnswer: ${answer}\nWhy: ${question.explanation}`;
    })
    .join("\n\n");
}

function formatKeyNumbers(numbers: readonly { value: string; label: string; note: string }[]): string {
  return asBullets(
    numbers.map((number) =>
      [number.value, number.label, number.note].filter((part) => part.trim().length > 0).join(" — "),
    ),
  );
}

const QUANTITATIVE =
  /(?:\b\d[\d,.]*\s?(?:%|x\b|ms\b|s\b|RPS\b|rps\b|GiB\b|GB\b|KB\b|MB\b|Gbps\b|tokens?\b|nines\b|nodes?\b|replicas?\b|RTTs?\b|requests?\b|seconds?\b|minutes?\b|hours?\b))|(?:\b(?:p95|p99|Little'?s Law|quorum|amplification|TTL|WAL|LSM|B[- ]?tree|KV[- ]?cache|nines)\b)/i;

/** Pulls authored sentences that already carry a law, limit, or number. */
function quantitativeLines(text: string, limit: number): string {
  const candidates = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .flatMap((line) => {
      if (line.length <= 220) return QUANTITATIVE.test(line) ? [line] : [];
      return line
        .split(/(?:\.|!|\?)\s+/)
        .map((sentence) => sentence.trim())
        .filter((sentence) => sentence.length > 0 && QUANTITATIVE.test(sentence));
    });
  return asBullets(candidates.slice(0, limit));
}

function formatSecurity(practices: readonly SecurityPractice[], field: "threat" | "control" | "verify"): string {
  return asBullets(practices.map((practice) => practice[field]));
}

/* ------------------------------------------------------------------ */
/* Lessons                                                             */
/* ------------------------------------------------------------------ */

export function getLessonMasteryContent(
  lesson: Lesson,
  depth: MasteryDepth,
  stepIndex = 0,
): MasteryContent {
  const index = Math.max(0, Math.min(stepIndex, lesson.steps.length - 1));
  const step = lesson.steps[index] ?? lesson.steps[0];
  const tradeoffQuiz = lesson.quiz.filter((question) => question.kind === "tradeoff");
  const reviewQuiz = lesson.quiz.filter((question) => question.kind !== "tradeoff");
  const failureAnchors = quantitativeLines(
    [
      step.engineer,
      ...lesson.security.map((practice) => practice.verify),
      ...lesson.quiz.map((question) => question.explanation),
    ].join("\n"),
    8,
  );

  if (depth === "noob") {
    return content(
      depth,
      lesson.title,
      lesson.storyHook || lesson.summary,
      collect(
        section(`story-${index}`, "The story", step.story, "Lesson story register"),
        section(`visual-${index}`, "What the picture shows", step.visualCaption, "Lesson visual caption"),
      ),
    );
  }

  if (depth === "builder") {
    return content(
      depth,
      lesson.title,
      lesson.summary,
      collect(
        section(`engineering-${index}`, "Engineering mechanics", step.engineer, "Lesson engineer register"),
      ),
    );
  }

  if (depth === "senior") {
    return content(
      depth,
      lesson.title,
      lesson.summary,
      collect(
        section("threat-surface", "Threat surface", formatSecurity(lesson.security, "threat"), "Lesson security practice"),
        section("controls", "Controls that hold", formatSecurity(lesson.security, "control"), "Lesson security practice"),
        section("tradeoff", "The trade-off call", formatQuiz(tradeoffQuiz), "Lesson trade-off quiz"),
      ),
    );
  }

  return content(
    depth,
    lesson.title,
    lesson.summary,
    collect(
      section(
        "failure-physics",
        "Failure physics & verification",
        formatSecurity(lesson.security, "verify"),
        "Lesson security verification",
      ),
      section("decision-review", "Decision review", formatQuiz([...reviewQuiz, ...tradeoffQuiz]), "Lesson quiz explanations"),
      section("quantitative-anchors", "Limits, laws, and numbers", failureAnchors, "Authored lesson constraints"),
    ),
  );
}

/* ------------------------------------------------------------------ */
/* Encyclopedia concepts                                               */
/* ------------------------------------------------------------------ */

export function getConceptMasteryContent(
  module: EncyclopediaModule,
  depth: MasteryDepth,
): MasteryContent {
  const parsed = parseMarkdown(module.bodyMarkdown);
  const flow = CONCEPT_FLOW_MAP[module.id];
  const definition = CONCEPT_DEFINITION_MAP[module.id];
  const anchors = quantitativeLines(module.bodyMarkdown, 8);
  const breakSections = parsed.sections
    .filter((item) => /break|fail|pitfall|trap|problem|mistake|limit|why/i.test(item.title))
    .map((item) => item.body)
    .join("\n");
  const derivedFailures = quantitativeLines(breakSections, 6);

  if (depth === "noob") {
    return content(
      depth,
      module.title,
      flow?.plainWords ?? definition?.definition ?? module.summary,
      collect(
        section("the-idea", "The idea", module.summary, "Concept summary"),
        section("plain-words", "In plain words", flow?.plainWords ?? firstParagraph(parsed.intro), "Curated plain-language flow"),
        section("definition", "One-line definition", definition?.definition, "Concept definition card"),
      ),
    );
  }

  if (depth === "builder") {
    return content(
      depth,
      module.title,
      module.summary,
      collect(
        section(
          "how-it-works",
          "How it works",
          [parsed.intro, ...parsed.sections.slice(0, 2).map((item) => `${item.title}\n${item.body}`)]
            .filter((part) => part.trim().length > 0)
            .join("\n\n"),
          "Encyclopedia body",
        ),
        section("use-when", "Use it when", asBullets(module.whenToUse ?? []), "Concept guidance"),
      ),
    );
  }

  if (depth === "senior") {
    return content(
      depth,
      module.title,
      module.summary,
      collect(
        section("trade-offs", "Trade-offs", formatTradeOffs(module.tradeOffs), "Concept trade-off matrix"),
        section(
          "where-it-breaks",
          "Where it breaks",
          asBullets(flow?.breakPoints ?? [...(module.whenNotToUse ?? []), ...derivedFailures.split("\n").filter(Boolean)]),
          flow ? "Curated failure anatomy" : "Concept failure guidance",
        ),
        section("numbers", "Numbers to remember", formatKeyNumbers(module.keyNumbers), "Concept key numbers"),
        section("scaling", "Scaling notes", module.scalingNotes, "Concept scaling guidance"),
      ),
    );
  }

  const mechanism = parsed.sections
    .map((item) => `### ${item.title}\n${item.body}`)
    .join("\n\n");
  return content(
    depth,
    module.title,
    module.summary,
    collect(
      section("internals", "Internals: the whole mechanism", mechanism || parsed.intro, "Encyclopedia body"),
      section(
        "failure-physics",
        "Failure physics",
        [asBullets(flow?.breakPoints ?? []), asBullets(module.whenNotToUse ?? []), derivedFailures]
          .filter((part) => part.trim().length > 0)
          .join("\n\n"),
        "Curated failure anatomy and guidance",
      ),
      section(
        "decision-math",
        "Decision math & anchors",
        [anchors, formatKeyNumbers(module.keyNumbers)]
          .filter((part) => part.trim().length > 0)
          .join("\n\n"),
        "Authored key numbers and quantitative prose",
      ),
      section("review-prompts", "Review prompts", formatEncyclopediaQuiz(module.quiz), "Concept quiz explanations"),
      section(
        "sources",
        "Sources & provenance",
        asBullets(definition?.sources.map((source) => `${source.label} — ${source.note}`) ?? []),
        "Concept definition card",
      ),
    ),
  );
}

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

function displayNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: Math.abs(value) < 1 ? 4 : 2,
  }).format(value);
}

export function getPrimitiveMasteryContent(
  resource: ResourceDefinition,
  depth: MasteryDepth,
): MasteryContent {
  const parsed = parseMarkdown(resource.encyclopediaMarkdown);
  const defaults = resource.defaults;
  const how =
    parsed.sections.find((item) => /how it works|mechanism|architecture|internals/i.test(item.title))?.body ??
    parsed.sections[0]?.body ??
    parsed.intro;
  const capacity =
    parsed.sections.find((item) => /capacity|siz|scal|planning/i.test(item.title))?.body ??
    parsed.sections[parsed.sections.length - 1]?.body ??
    parsed.intro;

  if (depth === "noob") {
    return content(
      depth,
      resource.name,
      resource.description,
      collect(
        section("plain-terms", "In plain terms", firstParagraph(parsed.intro) || parsed.intro, "Primitive article"),
        section("first-use", "When you meet it", asBullets((resource.whenToUse ?? []).slice(0, 2)), "Primitive guidance"),
      ),
    );
  }

  if (depth === "builder") {
    return content(
      depth,
      resource.name,
      resource.description,
      collect(
        section("how-it-works", "How it works", how, "Primitive article"),
        section("use-when", "Use it when", asBullets(resource.whenToUse), "Primitive guidance"),
      ),
    );
  }

  if (depth === "senior") {
    return content(
      depth,
      resource.name,
      resource.description,
      collect(
        section("trade-offs", "Trade-off matrix", formatTradeOffs(resource.tradeOffs), "Primitive trade-off matrix"),
        section("avoid-when", "Avoid when", asBullets(resource.whenNotToUse), "Primitive guidance"),
        section("scaling", "Scaling guidance", resource.scalingNotes, "Primitive scaling note"),
      ),
    );
  }

  const fleetRps = defaults.baseThroughputRps * defaults.replicationFactor;
  const inFlight = defaults.maxConcurrency * defaults.replicationFactor;
  const little = fleetRps * (defaults.baseP50Ms / 1000);
  const costPerMillion = (defaults.costPerHourUsd / (defaults.baseThroughputRps * 3600)) * 1_000_000;
  const downtimeMinutes = (1 - defaults.availability) * 30 * 24 * 60;
  const originRps = fleetRps * (1 - defaults.cacheHitRate);
  const surfaces = (resource.servicePorts ?? []).map(
    (port) =>
      `${port.label}: ${port.protocol} :${port.port} → container :${port.containerPort ?? port.port} (${port.expose})`,
  );

  return content(
    depth,
    resource.name,
    resource.description,
    collect(
      section(
        "internals",
        "Internals & exposed surfaces",
        asBullets([
          `Storage engine: ${defaults.storageEngine}`,
          `Consistency: ${defaults.consistency}`,
          `Replicas: ${defaults.replicationFactor} · max concurrency: ${defaults.maxConcurrency} per replica`,
          `Shape: ${defaults.vcpu} vCPU / ${defaults.memoryGb} GiB per replica`,
          `Write ratio: ${Math.round(defaults.writeRatio * 100)}% · cache hit: ${Math.round(defaults.cacheHitRate * 100)}%`,
          `Deployment: ${defaults.region} · multi-AZ: ${defaults.multiAz ? "yes" : "no"}`,
          `Hardening score: ${defaults.securityScore}/100`,
          surfaces.length > 0 ? `Service surfaces: ${surfaces.join("; ")}` : "",
        ]),
        "Canonical resource defaults and service ports",
      ),
      section(
        "capacity-math",
        "Capacity math from the canonical defaults",
        asBullets([
          `Fleet service capacity μ × c = ${displayNumber(fleetRps)} RPS at ${defaults.replicationFactor} replicas.`,
          `Admission ceiling K = ${displayNumber(inFlight)} in-flight requests across the fleet.`,
          `At baseline p50 ${displayNumber(defaults.baseP50Ms)} ms, Little's Law implies ~${displayNumber(little)} in-flight requests at fleet capacity — ${little > inFlight ? "above" : "within"} K.`,
          `At saturation, $${displayNumber(defaults.costPerHourUsd)}/replica-hour is $${displayNumber(costPerMillion)} per million requests.`,
          `Availability ${(defaults.availability * 100).toFixed(3)}% leaves ~${displayNumber(downtimeMinutes)} minutes of error budget in a 30-day month.`,
          defaults.cacheHitRate > 0
            ? `A ${Math.round(defaults.cacheHitRate * 100)}% hit rate still sends ${displayNumber(originRps)} RPS to the origin.`
            : "",
        ]),
        "Derived from the same defaults the worker simulates",
      ),
      section("failure-physics", "Failure physics", capacity, "Primitive capacity-planning article"),
      section(
        "tradeoffs-with-numbers",
        "Trade-offs with numbers",
        [formatTradeOffs(resource.tradeOffs), `These decisions are bounded by the ${displayNumber(fleetRps)} RPS fleet capacity above.`]
          .filter((part) => part.trim().length > 0)
          .join("\n\n"),
        "Primitive trade-off matrix and computed capacity",
      ),
    ),
  );
}
