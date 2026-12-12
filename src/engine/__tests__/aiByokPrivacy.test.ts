import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AI_MAX_QUESTION_CHARS,
  AI_MAX_RESPONSE_BYTES,
  AiConfigError,
  BYOK_LIMITS,
  buildStaffQuestionsPrompt,
  clearByokConfig,
  generateStaffQuestionsOffline,
  getByokConfig,
  parseStaffQuestions,
  readBoundedText,
  requestStaffQuestions,
  saveByokConfig,
  serializeTopologyForPrompt,
  validateByokConfig,
  type TopologyBrief,
} from "@/engine/aiClient";
import { isBackupableStorageKey } from "@/store/backup/registry";
import { isSecretStorageKey } from "@/store/backup/schema";
import { exportBackup } from "@/store/db";

const BYOK_KEY = "syscraft.byok";
const VALID_KEY = "abcdefgh1234";

const BRIEF: TopologyBrief = {
  nodes: [
    {
      id: "n-payments",
      resourceId: "payments_redis_cache",
      category: "cache",
      replicationFactor: 1,
      region: "eu-west-1",
      multiAz: false,
      cacheHitRate: 0.8,
      rateLimitRps: 30_000,
      clientRps: 1_200,
      writeRatio: 0.1,
    },
    {
      id: "n-orders",
      resourceId: "orders_postgres_primary",
      category: "database",
      replicationFactor: 1,
      region: "eu-west-1",
      multiAz: false,
      cacheHitRate: 0,
      rateLimitRps: 5_000,
      clientRps: 800,
      writeRatio: 0.35,
    },
    {
      id: "n-events",
      resourceId: "events_kafka_stream",
      category: "messaging",
      replicationFactor: 2,
      region: "us-east-1",
      multiAz: true,
      cacheHitRate: 0,
      rateLimitRps: 8_000,
      clientRps: 200,
      writeRatio: 1,
    },
  ],
  edgeCount: 7,
  regions: ["eu-west-1", "us-east-1"],
};

function installLocalStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const storage = {
    get length() { return values.size; },
    key: vi.fn((index: number) => Array.from(values.keys())[index] ?? null),
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  };
  vi.stubGlobal("window", { localStorage: storage });
  return { storage, values };
}

function geminiResponse(questions: Array<{ question: string; focusArea: string }>): Response {
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ questions }) }] } }],
  }), { status: 200 });
}

function openAiResponse(questions: Array<{ question: string; focusArea: string }>): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({ questions }) } }],
  }), { status: 200 });
}

function hugeResponse(): Response {
  return new Response(JSON.stringify({ blob: "a".repeat(AI_MAX_RESPONSE_BYTES + 64) }), { status: 200 });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("P4-B — zero transmission before explicit invocation", () => {
  it("does no I/O while reading/writing config, validating, prompting, or generating offline questions", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    installLocalStorage();

    expect(getByokConfig()).toBeNull();
    expect(saveByokConfig({ provider: "gemini", apiKey: VALID_KEY })).toBe(true);
    expect(getByokConfig()?.apiKey).toBe(VALID_KEY);
    expect(validateByokConfig({ provider: "openai", apiKey: VALID_KEY }).ok).toBe(true);
    expect(buildStaffQuestionsPrompt(BRIEF, "L6").length).toBeGreaterThan(0);
    expect(serializeTopologyForPrompt(BRIEF)).toContain("payments_redis_cache");
    expect(generateStaffQuestionsOffline(BRIEF, "L6").length).toBeGreaterThanOrEqual(2);
    clearByokConfig();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stays offline when asked without a saved key", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    installLocalStorage();

    const result = await requestStaffQuestions(BRIEF, getByokConfig());

    expect(result.source).toBe("offline_heuristic");
    expect(result.warning).toContain("no network request was made");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the key only in a provider header, never in the URL or a backup, on explicit invocation", async () => {
    const fetchMock = vi.fn().mockResolvedValue(geminiResponse([
      { question: "Defend the invalidation path for payments_redis_cache.", focusArea: "Caching" },
      { question: "What is the stale-read window across eu-west-1?", focusArea: "Consistency" },
    ]));
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestStaffQuestions(BRIEF, { provider: "gemini", apiKey: VALID_KEY });

    expect(result.source).toBe("byok_cloud");
    expect(result.questions).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("https://generativelanguage.googleapis.com/");
    expect(url).not.toContain(VALID_KEY);
    expect(url).not.toContain("key=");
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe(VALID_KEY);
    const requestBody = JSON.parse(String(init.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
    const promptText = requestBody.contents[0]!.parts[0]!.text;
    expect(promptText).toContain("payments_redis_cache");
    expect(promptText).toContain("eu-west-1");
    expect(promptText).toContain('"edgeCount":7');
  });

  it("honors a validated custom HTTPS endpoint and keeps the key out of its URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(openAiResponse([
      { question: "What breaks first at 10x?", focusArea: "Capacity" },
      { question: "Where does backpressure live?", focusArea: "Traffic" },
    ]));
    vi.stubGlobal("fetch", fetchMock);
    const endpoint = "https://proxy.example/v1/chat/completions";

    await requestStaffQuestions(BRIEF, { provider: "openai", apiKey: VALID_KEY, endpoint });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(endpoint);
    expect(url).not.toContain(VALID_KEY);
    expect(new Headers(init.headers).get("Authorization")).toBe(`Bearer ${VALID_KEY}`);
  });
});

describe("P4-B — bounded configuration validation", () => {
  it("rejects malformed providers, keys, models, and non-HTTPS or credentialed endpoints", () => {
    const base = { provider: "gemini", apiKey: VALID_KEY };
    const invalid: unknown[] = [
      null,
      [],
      "not-an-object",
      { ...base, provider: "evil" },
      { ...base, apiKey: "short" },
      { ...base, apiKey: "x".repeat(BYOK_LIMITS.maxKeyChars + 1) },
      { ...base, apiKey: "has space key" },
      { ...base, apiKey: "line\nbreak1234" },
      { ...base, model: "bad model!" },
      { ...base, model: "x".repeat(BYOK_LIMITS.maxModelChars + 1) },
      { ...base, endpoint: "http://evil.example/v1" },
      { ...base, endpoint: "javascript:alert(1)" },
      { ...base, endpoint: "https://user:pass@evil.example/v1" },
      { ...base, endpoint: "https://evil.example/" + "a".repeat(BYOK_LIMITS.maxEndpointChars) },
    ];
    for (const candidate of invalid) {
      expect(validateByokConfig(candidate).ok, JSON.stringify(candidate)).toBe(false);
    }
  });

  it("accepts bounded configs with optional model and HTTPS endpoint", () => {
    expect(validateByokConfig({ provider: "gemini", apiKey: VALID_KEY }).ok).toBe(true);
    const checked = validateByokConfig({
      provider: "anthropic",
      apiKey: VALID_KEY,
      model: "claude-3-5-haiku-latest",
      endpoint: "https://proxy.example/v1/messages",
    });
    expect(checked.ok).toBe(true);
    if (checked.ok) expect(checked.config.endpoint).toBe("https://proxy.example/v1/messages");
  });

  it("never persists an invalid config and ignores corrupt stored entries", () => {
    const { storage, values } = installLocalStorage();

    expect(saveByokConfig({ provider: "gemini", apiKey: "bad" })).toBe(false);
    expect(values.has(BYOK_KEY)).toBe(false);

    storage.setItem(BYOK_KEY, JSON.stringify({ provider: "evil", apiKey: VALID_KEY }));
    expect(getByokConfig()).toBeNull();
    storage.setItem(BYOK_KEY, "x".repeat(BYOK_LIMITS.maxStoredConfigChars + 1));
    expect(getByokConfig()).toBeNull();
  });

  it("rejects an invalid endpoint before any fetch occurs", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      requestStaffQuestions(BRIEF, { provider: "openai", apiKey: VALID_KEY, endpoint: "http://evil.example" }),
    ).rejects.toBeInstanceOf(AiConfigError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("P4-B — timeouts, bounded responses, and graceful provider errors", () => {
  it("aborts a hanging request with an AbortController and degrades gracefully", async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestStaffQuestions(BRIEF, { provider: "openai", apiKey: VALID_KEY }, { timeoutMs: 5 });

    expect(result.source).toBe("offline_heuristic");
    expect(result.warning).toMatch(/timed out|aborted|unavailable/i);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("stops reading an oversized response and falls back with an honest warning", async () => {
    await expect(readBoundedText(hugeResponse(), 1024)).rejects.toThrow(/exceeded the 1024-byte limit/);

    const fetchMock = vi.fn().mockResolvedValue(hugeResponse());
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestStaffQuestions(BRIEF, { provider: "gemini", apiKey: VALID_KEY }, { timeoutMs: 500 });

    expect(result.source).toBe("offline_heuristic");
    expect(result.warning).toContain("exceeded");
  });

  it("falls back on provider HTTP errors without throwing", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("unauthorized", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestStaffQuestions(BRIEF, { provider: "anthropic", apiKey: VALID_KEY });

    expect(result.source).toBe("offline_heuristic");
    expect(result.warning).toContain("HTTP 401");
    expect(result.questions.length).toBeGreaterThanOrEqual(2);
  });

  it("clamps parsed strings and question counts", () => {
    const one = parseStaffQuestions(JSON.stringify({
      questions: [{ question: "x".repeat(AI_MAX_QUESTION_CHARS + 200), focusArea: "a" }],
    }));
    expect(one?.[0].question).toHaveLength(AI_MAX_QUESTION_CHARS);

    const many = parseStaffQuestions(JSON.stringify({
      questions: Array.from({ length: 8 }, (_, i) => ({ question: `Question ${i}`, focusArea: "Area" })),
    }));
    expect(many).toHaveLength(3);
    expect(parseStaffQuestions("not json")).toBeNull();
    expect(parseStaffQuestions(JSON.stringify({ blob: "x".repeat(AI_MAX_RESPONSE_BYTES + 10) }))).toBeNull();
  });

  it("pads a single provider question back to the 2–3 question contract", async () => {
    const fetchMock = vi.fn().mockResolvedValue(geminiResponse([
      { question: "Only one question from the provider.", focusArea: "Caching" },
    ]));
    vi.stubGlobal("fetch", fetchMock);

    const result = await requestStaffQuestions(BRIEF, { provider: "gemini", apiKey: VALID_KEY });

    expect(result.source).toBe("byok_cloud");
    expect(result.questions.length).toBeGreaterThanOrEqual(2);
    expect(result.questions.length).toBeLessThanOrEqual(3);
    expect(result.questions[0].question).toBe("Only one question from the provider.");
  });
});

describe("P4-B — clear key and backup exclusion", () => {
  it("clear-key removes the credential and prevents future provider calls", async () => {
    const { values } = installLocalStorage();
    saveByokConfig({ provider: "openai", apiKey: VALID_KEY });
    expect(values.has(BYOK_KEY)).toBe(true);

    clearByokConfig();

    expect(values.has(BYOK_KEY)).toBe(false);
    expect(getByokConfig()).toBeNull();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await requestStaffQuestions(BRIEF, getByokConfig());
    expect(result.source).toBe("offline_heuristic");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("excludes the BYOK credential from the real backup export", async () => {
    const { values } = installLocalStorage({
      [BYOK_KEY]: JSON.stringify({ provider: "gemini", apiKey: VALID_KEY }),
      "syscraft.railWidth": "300",
    });
    expect(isSecretStorageKey(BYOK_KEY)).toBe(true);
    expect(isBackupableStorageKey(BYOK_KEY)).toBe(false);

    const backup = await exportBackup();

    expect(values.has(BYOK_KEY)).toBe(true);
    expect(Object.keys(backup.localStorage)).not.toContain(BYOK_KEY);
    expect(backup.localStorage["syscraft.railWidth"]).toBe("300");
  });
});

describe("P4-B — topology-specific questions", () => {
  it("names actual components, regions, and edge count in the prompt and offline questions", () => {
    const prompt = buildStaffQuestionsPrompt(BRIEF, "L6");
    for (const token of [
      "L6",
      "2–3",
      "payments_redis_cache",
      "orders_postgres_primary",
      "events_kafka_stream",
      "eu-west-1",
      "us-east-1",
      '"edgeCount":7',
    ]) {
      expect(prompt, `prompt must mention ${token}`).toContain(token);
    }

    const questions = generateStaffQuestionsOffline(BRIEF, "L6");
    expect(questions.length).toBeGreaterThanOrEqual(2);
    expect(questions.length).toBeLessThanOrEqual(3);
    const text = questions.map((q) => q.question).join(" ");
    expect(text).toContain("payments_redis_cache");
    expect(text).toContain("eu-west-1");
    expect(new Set(questions.map((q) => q.focusArea)).size).toBe(questions.length);
  });

  it("still produces bounded questions for an empty canvas", () => {
    const empty: TopologyBrief = { nodes: [], edgeCount: 0, regions: [] };
    const questions = generateStaffQuestionsOffline(empty, "L5");
    expect(questions.length).toBeGreaterThanOrEqual(2);
    expect(questions.length).toBeLessThanOrEqual(3);
    for (const question of questions) expect(question.question.length).toBeLessThanOrEqual(AI_MAX_QUESTION_CHARS);
  });
});
