/**
 * Static options for the 30-second skill triage nudge. All destinations are
 * existing routes — no content is gated and no new page is introduced.
 */

export type SkillTriageChoiceId = "beginner" | "interview" | "ai-llm" | "security";

export type SkillTriageOption = {
  id: SkillTriageChoiceId;
  label: string;
  blurb: string;
  trackTitle: string;
  href: string;
  cta: string;
  secondary?: { label: string; href: string };
};

export const SKILL_TRIAGE_OPTIONS: readonly SkillTriageOption[] = [
  {
    id: "beginner",
    label: "Complete Beginner",
    blurb: "Start with one server and grow it into a distributed system.",
    trackTitle: "System Design Foundations",
    href: "/paths/foundations",
    cta: "Start foundations",
    secondary: { label: "Guided start", href: "/start" },
  },
  {
    id: "interview",
    label: "Interview Prep",
    blurb: "Rebuild familiar products from constraints, then drill them aloud.",
    trackTitle: "Real-World HLD & LLD Case Studies",
    href: "/paths/case-studies",
    cta: "Open case studies",
    secondary: { label: "Interview mode", href: "/interview" },
  },
  {
    id: "ai-llm",
    label: "AI / LLM Infra",
    blurb: "Tokens, KV cache, batching, cost budgets, and agent boundaries.",
    trackTitle: "LLM Inference Engineering",
    href: "/paths/llm-inference",
    cta: "Open LLM inference",
    secondary: { label: "AI engineering", href: "/paths/ai-engineering" },
  },
  {
    id: "security",
    label: "Security & Resilience",
    blurb: "Zero trust, blast radius, chaos drills, and edge-first patching.",
    trackTitle: "Backend & Cloud / Security Practices",
    href: "/paths/backend-cloud",
    cta: "Open the security path",
    secondary: { label: "Security playbook", href: "/security" },
  },
];

export function findSkillTriageOption(id: SkillTriageChoiceId): SkillTriageOption {
  return SKILL_TRIAGE_OPTIONS.find((option) => option.id === id) ?? SKILL_TRIAGE_OPTIONS[0];
}
