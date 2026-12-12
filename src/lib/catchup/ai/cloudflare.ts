import { z } from "zod";
import type { AiSettings, HealthResult } from "@/types/catchup";
import type { AiProvider } from "./types";

type SchemaDef = {
  typeName?: string;
  values?: readonly string[];
  shape?: () => Record<string, z.ZodTypeAny>;
  type?: z.ZodTypeAny;
  valueType?: z.ZodTypeAny;
  innerType?: z.ZodTypeAny;
  value?: unknown;
  options?: z.ZodTypeAny[];
  checks?: Array<{ kind?: string; value?: unknown }>;
};

/**
 * Minimal Zod -> JSON Schema converter. Workers AI only enforces json_schema on
 * some models, so the same shape is also described in words in every system
 * prompt and validated again locally with `schema.safeParse`.
 */
function toJsonSchema(schema: z.ZodTypeAny, depth = 0): Record<string, unknown> {
  if (depth > 16) return {};
  const def = (schema as z.ZodTypeAny)._def as unknown as SchemaDef;

  switch (def.typeName) {
    case "ZodObject": {
      const shape = typeof def.shape === "function" ? def.shape() : {};
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const key of Object.keys(shape)) {
        const field = shape[key];
        properties[key] = toJsonSchema(field, depth + 1);
        if (!field.isOptional()) required.push(key);
      }
      return { type: "object", properties, required, additionalProperties: false };
    }
    case "ZodArray":
      return { type: "array", items: toJsonSchema(def.type as z.ZodTypeAny, depth + 1) };
    case "ZodEnum":
      return { type: "string", enum: def.values ?? [] };
    case "ZodString":
      return { type: "string" };
    case "ZodNumber": {
      const result: Record<string, unknown> = { type: "number" };
      for (const check of def.checks ?? []) {
        if (check.kind === "min" && typeof check.value === "number") result.minimum = check.value;
        if (check.kind === "max" && typeof check.value === "number") result.maximum = check.value;
      }
      return result;
    }
    case "ZodBoolean":
      return { type: "boolean" };
    case "ZodRecord":
      return {
        type: "object",
        additionalProperties: toJsonSchema(def.valueType as z.ZodTypeAny, depth + 1),
      };
    case "ZodLiteral":
      return { type: typeof def.value, enum: [def.value] };
    case "ZodOptional":
    case "ZodNullable":
    case "ZodDefault":
    case "ZodEffects":
      return def.innerType ? toJsonSchema(def.innerType, depth + 1) : {};
    case "ZodUnion":
      return { anyOf: (def.options ?? []).map((option) => toJsonSchema(option, depth + 1)) };
    default:
      return {};
  }
}

function truncate(text: string, limit = 500): string {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > limit ? `${clean.slice(0, limit)}…(truncated)` : clean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Strip fences, then recover JSON embedded in prose or wrapped in a string field. */
function parseModelJson(raw: string): unknown {
  const cleaned = String(raw ?? "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Fall through to boundary-based recovery.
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

/** Workers AI returns the payload in several shapes depending on the model. */
function extractResponse(payload: unknown): unknown {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;
  const result = root.result;
  const resultObj =
    result && typeof result === "object" ? (result as Record<string, unknown>) : null;
  const nested =
    resultObj?.result && typeof resultObj.result === "object"
      ? (resultObj.result as Record<string, unknown>)
      : null;

  if (nested && typeof nested.response !== "undefined") return nested.response;
  if (resultObj && typeof resultObj.response !== "undefined") return resultObj.response;
  if (typeof root.response !== "undefined") return root.response;
  if (typeof result !== "undefined") return result;
  return null;
}

function cloudflareErrors(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const errors = (payload as Record<string, unknown>).errors;
  if (!Array.isArray(errors)) return "";
  return errors
    .map((entry) => {
      if (entry && typeof entry === "object") {
        const message = (entry as Record<string, unknown>).message;
        return typeof message === "string" ? message : "";
      }
      return typeof entry === "string" ? entry : "";
    })
    .filter(Boolean)
    .join("; ");
}

export const cloudflareProvider: AiProvider = {
  id: "cloudflare",
  name: "Cloudflare Workers AI (Neurons)",

  async generateJson<T>(
    system: string,
    user: string,
    schema: z.ZodType<T>,
    settings: AiSettings
  ): Promise<T> {
    const model = settings.cloudflareModel || "@cf/openai/gpt-oss-20b";
    // The Cloudflare REST API sends no CORS headers, so browser/WebView calls
    // must go through a small Worker proxy that adds them. Direct mode remains
    // available for non-browser runtimes and tests.
    const proxy = (settings.cloudflareProxyUrl ?? "").trim();
    const url = proxy
      ? `${proxy}${proxy.includes("?") ? "&" : "?"}` +
        `accountId=${encodeURIComponent(settings.cloudflareAccountId)}` +
        `&model=${encodeURIComponent(model)}`
      : `https://api.cloudflare.com/client/v4/accounts/${settings.cloudflareAccountId}` +
        `/ai/run/${encodeURIComponent(model)}`;

    // json_object mode is accepted across the widest model range; describe the
    // exact shape in the system prompt and re-validate locally with Zod.
    // max_tokens MUST be explicit — several Workers AI models default to 256,
    // which silently truncates deep dives and diagrams.
    const effectiveSystem =
      `${system}\n\nReturn a single JSON value matching this schema:\n` +
      JSON.stringify(toJsonSchema(schema));

    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.cloudflareApiToken}`,
          "Content-Type": "application/json",
          ...(proxy && settings.cloudflareProxySecret?.trim()
            ? { "X-CatchUp-Key": settings.cloudflareProxySecret.trim() }
            : {}),
        },
        body: JSON.stringify({
          messages: [
            { role: "system", content: effectiveSystem },
            { role: "user", content: user },
          ],
          temperature: 0.4,
          max_tokens: 4096,
          response_format: { type: "json_object" },
        }),
      });
    } catch (error) {
      throw new Error(`Cloudflare Workers AI request failed: ${errorMessage(error)}`);
    }

    const raw = await response.text();
    let payload: unknown = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      // HTTP error paths below still include the truncated raw body.
    }

    if (!response.ok) {
      const details = truncate(raw);
      const apiErrors = cloudflareErrors(payload);
      throw new Error(
        `Cloudflare Workers AI error (HTTP ${response.status}): ` +
          `${apiErrors ? `${apiErrors} — ` : ""}${details || "empty response body"}`
      );
    }

    const responseValue = extractResponse(payload);
    if (responseValue === null) {
      throw new Error(`Cloudflare returned no model response: ${truncate(raw)}`);
    }

    let data: unknown;
    if (typeof responseValue === "string") {
      try {
        data = parseModelJson(responseValue);
      } catch (error) {
        throw new Error(
          `Cloudflare returned invalid JSON: ${errorMessage(error)} — ${truncate(responseValue)}`
        );
      }
    } else if (typeof responseValue === "object") {
      data = responseValue;
    } else {
      throw new Error(`Cloudflare returned an unexpected response type: ${truncate(raw)}`);
    }

    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "<root>"}: ${issue.message}`)
        .join("; ");
      throw new Error(
        `Cloudflare response failed schema validation: ${truncate(issues, 600)} — ${truncate(raw)}`
      );
    }
    return parsed.data;
  },

  async healthCheck(settings: AiSettings): Promise<HealthResult> {
    if (!settings.cloudflareAccountId) {
      return { ok: false, message: "Add your Cloudflare Account ID first." };
    }
    if (!settings.cloudflareApiToken) {
      return { ok: false, message: "Add your Cloudflare API token first." };
    }
    if (typeof window !== "undefined" && !(settings.cloudflareProxyUrl ?? "").trim()) {
      return {
        ok: false,
        message: "Browser calls need a Workers AI proxy URL — see docs/CATCHUP.md section 8.",
      };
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
        ? { ok: true, message: "Cloudflare Workers AI connection healthy.", latencyMs: latencyMs() }
        : {
            ok: false,
            message: "Cloudflare replied with an unexpected health payload.",
            latencyMs: latencyMs(),
          };
    } catch (error) {
      const message = errorMessage(error);
      const friendly = message.includes("Invalid proxy secret")
        ? "Proxy secret does not match the deployed Worker. Re-paste it into Settings → Proxy secret (no quotes or spaces)."
        : `Cloudflare health check failed: ${truncate(message, 300)}`;
      return {
        ok: false,
        message: friendly,
        latencyMs: latencyMs(),
      };
    }
  },
};
