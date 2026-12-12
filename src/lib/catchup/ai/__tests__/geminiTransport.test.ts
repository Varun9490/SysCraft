import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { geminiProvider } from "@/lib/catchup/ai/gemini";
import type { AiSettings } from "@/types/catchup";

const API_KEY = "AIza-test-secret-123";

function settings(overrides: Partial<AiSettings> = {}): AiSettings {
  return {
    provider: "gemini",
    geminiApiKey: API_KEY,
    geminiModel: "gemini-2.0-flash",
    cloudflareAccountId: "",
    cloudflareApiToken: "",
    cloudflareModel: "@cf/openai/gpt-oss-20b",
    ...overrides,
  };
}

function okResponse(modelText = '```json\n{"value":"ok"}\n```') {
  return {
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({ candidates: [{ content: { parts: [{ text: modelText }] } }] }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Gemini BYOK transport (P5-01)", () => {
  it("sends the API key in a header, never in the URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal("fetch", fetchMock);

    const result = await geminiProvider.generateJson(
      "Answer with JSON.",
      "Go",
      z.object({ value: z.string() }),
      settings(),
    );

    expect(result).toEqual({ value: "ok" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];

    expect(url).toContain("https://generativelanguage.googleapis.com/v1beta/models/");
    expect(url).toContain("gemini-2.0-flash:generateContent");
    expect(url).not.toContain("?key=");
    expect(url).not.toContain(API_KEY);

    const headers = init.headers as Record<string, string>;
    expect(headers["x-goog-api-key"]).toBe(API_KEY);
    expect(headers["Content-Type"]).toBe("application/json");

    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(
      (body.generationConfig as Record<string, unknown>).responseMimeType,
    ).toBe("application/json");
    expect(JSON.stringify(body.systemInstruction)).toContain("Answer with JSON.");
  });

  it("still encodes a custom model id in the path and keeps the key out of errors", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("network down"));
    vi.stubGlobal("fetch", fetchMock);

    const failure = await geminiProvider
      .generateJson(
        "system",
        "user",
        z.object({ value: z.string() }),
        settings({ geminiModel: "gemini/2.0 flash" }),
      )
      .then(
        () => null,
        (error: unknown) => error,
      );

    expect(failure).toBeInstanceOf(Error);
    expect(String(failure)).toMatch(/Gemini request failed/);
    expect(String(failure)).not.toContain(API_KEY);

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("gemini%2F2.0%20flash:generateContent");
    expect(url).not.toContain(API_KEY);
  });
});
