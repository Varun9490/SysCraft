import { z } from "zod";
import type { AiSettings, HealthResult } from "@/types/catchup";
import type { AiProvider } from "./types";

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
}

function truncate(text: string, limit = 500): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit)}…(truncated)` : clean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Strip markdown fences and tolerate prose around the JSON payload. */
function parseModelJson(raw: string): unknown {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall through to the boundary-based recovery below.
  }

  const starts = [cleaned.indexOf("{"), cleaned.indexOf("[")].filter((i) => i >= 0);
  const ends = [cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]")].filter((i) => i >= 0);
  if (starts.length === 0 || ends.length === 0) {
    throw new Error(`no JSON object or array found in: ${truncate(cleaned, 200)}`);
  }
  const start = Math.min(...starts);
  const end = Math.max(...ends);
  if (end <= start) {
    throw new Error(`malformed JSON boundaries in: ${truncate(cleaned, 200)}`);
  }
  return JSON.parse(cleaned.slice(start, end + 1));
}

export const geminiProvider: AiProvider = {
  id: "gemini",
  name: "Google Gemini (BYOK)",

  async generateJson<T>(
    system: string,
    user: string,
    schema: z.ZodType<T>,
    settings: AiSettings
  ): Promise<T> {
    const model = settings.geminiModel || "gemini-2.0-flash";
    // The API key travels in a header, never in the URL: URLs are routinely
    // logged, cached and leaked via referrers. Gemini's REST API accepts
    // `x-goog-api-key` for exactly this reason.
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/` +
      `${encodeURIComponent(model)}:generateContent`;

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": settings.geminiApiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.4 },
        }),
      });
    } catch (error) {
      throw new Error(`Gemini request failed: ${errorMessage(error)}`);
    }

    const raw = await response.text();
    if (!response.ok) {
      throw new Error(
        `Gemini API error (HTTP ${response.status}): ${truncate(raw) || "empty response body"}`
      );
    }

    let modelText: string;
    try {
      const payload = JSON.parse(raw) as GeminiResponse;
      const parts = payload?.candidates?.[0]?.content?.parts ?? [];
      modelText = parts.map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
      if (!modelText.trim()) {
        throw new Error("response contained no text part");
      }
    } catch (error) {
      throw new Error(`Gemini returned an unreadable payload: ${errorMessage(error)} — ${truncate(raw)}`);
    }

    let data: unknown;
    try {
      data = parseModelJson(modelText);
    } catch (error) {
      throw new Error(`Gemini returned invalid JSON: ${errorMessage(error)} — ${truncate(modelText)}`);
    }

    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
        .join("; ");
      throw new Error(
        `Gemini response failed schema validation: ${truncate(issues, 600)} — ${truncate(modelText)}`
      );
    }
    return parsed.data;
  },

  async healthCheck(settings: AiSettings): Promise<HealthResult> {
    if (!settings.geminiApiKey) {
      return { ok: false, message: "Add your Google API key first." };
    }

    const start = Date.now();
    const latencyMs = () => Date.now() - start;
    try {
      const result = await this.generateJson(
        "Reply with exactly this JSON object and nothing else: {\"ok\": true}",
        "Reply with {\"ok\":true}",
        z.object({ ok: z.boolean() }),
        settings
      );
      return result.ok
        ? { ok: true, message: "Gemini connection healthy.", latencyMs: latencyMs() }
        : {
            ok: false,
            message: "Gemini replied with an unexpected health payload.",
            latencyMs: latencyMs(),
          };
    } catch (error) {
      return {
        ok: false,
        message: `Gemini health check failed: ${truncate(errorMessage(error), 300)}`,
        latencyMs: latencyMs(),
      };
    }
  },
};
