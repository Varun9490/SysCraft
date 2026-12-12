/**
 * Curated Cloudflare Workers AI models for the Catch Up pipeline.
 *
 * Neuron rates are from the Cloudflare Workers AI pricing table (per 1M
 * tokens) and are used only for UI estimates — the API is the source of truth.
 * Free allocation: 10,000 neurons/day, reset at 00:00 UTC.
 */
export interface CloudflareModelOption {
  id: string;
  label: string;
  tagline: string;
  neuronsIn: number;
  neuronsOut: number;
  /** Rough neurons for one full article: classify + deep dive + diagram + quiz. */
  estNeuronsPerArticle: number;
  context: string;
  note: string;
}

export const CLOUDFLARE_MODELS: CloudflareModelOption[] = [
  {
    id: "@cf/ibm-granite/granite-4.0-h-micro",
    label: "Granite 4.0 Micro",
    tagline: "Cheapest · classification & quizzes",
    neuronsIn: 1542,
    neuronsOut: 10158,
    estNeuronsPerArticle: 42,
    context: "131k",
    note: "Function calling, 131k context. Best value if you process many feeds; long deep dives can be thinner than a 20B model.",
  },
  {
    id: "@cf/openai/gpt-oss-20b",
    label: "gpt-oss-20b",
    tagline: "Balanced default · deep dives + diagrams",
    neuronsIn: 18182,
    neuronsOut: 27273,
    estNeuronsPerArticle: 168,
    context: "128k",
    note: "Strong reasoning and instruction following at a sane neuron cost. The recommended default for this app.",
  },
  {
    id: "@cf/google/gemma-4-26b-a4b-it",
    label: "Gemma 4 26B A4B",
    tagline: "Good instruction following · structured JSON",
    neuronsIn: 9091,
    neuronsOut: 27273,
    estNeuronsPerArticle: 133,
    context: "128k",
    note: "MoE model with crisp JSON output and lower input cost than gpt-oss-20b.",
  },
  {
    id: "@cf/zai-org/glm-4.7-flash",
    label: "GLM 4.7 Flash",
    tagline: "Cheap reasoning · long breakdowns",
    neuronsIn: 5500,
    neuronsOut: 36400,
    estNeuronsPerArticle: 150,
    context: "128k",
    note: "Fast and inexpensive; good for the long-form engineering explanations.",
  },
  {
    id: "@cf/meta/llama-3.2-3b-instruct",
    label: "Llama 3.2 3B",
    tagline: "Ultra budget · classification only",
    neuronsIn: 4625,
    neuronsOut: 30475,
    estNeuronsPerArticle: 125,
    context: "128k",
    note: "Very cheap. Fine for tagging and short quizzes; use a larger model for textbook-depth breakdowns.",
  },
  {
    id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    label: "Llama 3.3 70B Fast",
    tagline: "Premium · officially listed JSON-mode model",
    neuronsIn: 26668,
    neuronsOut: 204805,
    estNeuronsPerArticle: 824,
    context: "128k",
    note: "Highest quality and on Cloudflare's official JSON-mode list, but output neurons are ~7.5x gpt-oss-20b — only ~12 full articles/day on the free allowance.",
  },
];

export const DEFAULT_CLOUDFLARE_MODEL = "@cf/openai/gpt-oss-20b";

export function findModel(id: string): CloudflareModelOption | undefined {
  return CLOUDFLARE_MODELS.find((m) => m.id === id);
}
