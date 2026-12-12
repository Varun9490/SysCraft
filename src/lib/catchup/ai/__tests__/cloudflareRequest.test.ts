import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { cloudflareProvider } from "@/lib/catchup/ai/cloudflare";
import type { AiSettings } from "@/types/catchup";

const settings: AiSettings = {
  provider: "cloudflare",
  geminiApiKey: "",
  geminiModel: "gemini-2.0-flash",
  cloudflareAccountId: "account-123",
  cloudflareApiToken: "token-456",
  cloudflareModel: "@cf/openai/gpt-oss-20b",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Cloudflare request shape", () => {
  it("sends a generous max_tokens so long deep dives are not truncated", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ result: { response: JSON.stringify({ value: "ok" }) } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await cloudflareProvider.generateJson(
      "Answer with JSON.",
      "Go",
      z.object({ value: z.string() }),
      settings,
    );

    expect(result).toEqual({ value: "ok" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("accounts/account-123/ai/run/");
    expect(url).toContain("gpt-oss-20b");

    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.max_tokens).toBe(4096);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.temperature).toBe(0.4);
    expect(JSON.stringify(body.messages)).toContain("matching this schema");

    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer token-456");
  });

  it("routes through the proxy Worker with the shared secret when configured", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ result: { response: '{"value":"proxied"}' } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await cloudflareProvider.generateJson(
      "system",
      "user",
      z.object({ value: z.string() }),
      {
        ...settings,
        cloudflareProxyUrl: "https://catchup-ai-proxy.example.workers.dev",
        cloudflareProxySecret: "  s3cret\n",
        cloudflareModel: "@cf/google/gemma-4-26b-a4b-it",
      },
    );

    expect(result.value).toBe("proxied");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("https://catchup-ai-proxy.example.workers.dev?");
    expect(url).toContain("accountId=account-123");
    expect(url).toContain("model=%40cf%2Fgoogle%2Fgemma-4-26b-a4b-it");
    const headers = init.headers as Record<string, string>;
    expect(headers["X-CatchUp-Key"]).toBe("s3cret");
  });

  it("parses a JSON reply wrapped in a nested result object", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({ result: { result: { response: '```json\n{"value":"nested"}\n```' } } }),
      }),
    );

    const result = await cloudflareProvider.generateJson(
      "system",
      "user",
      z.object({ value: z.string() }),
      settings,
    );
    expect(result.value).toBe("nested");
  });
});
