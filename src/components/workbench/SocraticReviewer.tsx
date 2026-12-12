'use client';

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Brain, KeyRound, Send, ShieldCheck, Sparkles, X } from "@/components/ui/icons";
import { SEED_RESOURCES } from "@/data/seedResources";
import {
  AiConfigError,
  clearByokConfig,
  getByokConfig,
  requestStaffQuestions,
  saveByokConfig,
  validateByokConfig,
  type ByokConfig,
  type StaffReviewResult,
  type TopologyBrief,
} from "@/engine/aiClient";
import { useCanvasStore } from "@/store/useCanvasStore";
import type { InterviewLevel } from "@/types/workbench";

/**
 * Optional BYOK staff critic. Disabled until the learner enables it, configured
 * with a key, and explicitly clicks "Ask reviewer". Mounting the panel, typing
 * a key, changing routes, and background timers never create a network request.
 * The key lives only in localStorage and is sent only to the chosen provider
 * from inside `requestStaffQuestions` during that one click.
 */

const REVIEW_LEVEL: InterviewLevel = "L6";
const seedById = new Map(SEED_RESOURCES.map((resource) => [resource.id, resource]));

/** Serialize the LIVE structural canvas at invocation time — never tick telemetry. */
function buildLiveBrief(): TopologyBrief {
  const { nodes, edges } = useCanvasStore.getState();
  const regions = new Set<string>();
  return {
    nodes: nodes.map((node) => {
      const seed = seedById.get(String(node.data.resourceId));
      const overrides = node.data.overrides ?? {};
      const region = overrides.region ?? seed?.defaults.region ?? "us-east-1";
      regions.add(region);
      return {
        id: node.id,
        resourceId: String(node.data.resourceId ?? "unknown"),
        category: seed?.category ?? "compute",
        replicationFactor: overrides.replicationFactor ?? seed?.defaults.replicationFactor ?? 1,
        region,
        multiAz: overrides.multiAz ?? seed?.defaults.multiAz ?? false,
        cacheHitRate: overrides.cacheHitRate ?? seed?.defaults.cacheHitRate ?? 0,
        rateLimitRps: overrides.rateLimitRps ?? seed?.defaults.rateLimitRps ?? 10000,
        clientRps: overrides.clientRps ?? 0,
        writeRatio: overrides.writeRatio ?? seed?.defaults.writeRatio ?? 0.2,
      };
    }),
    edgeCount: edges.length,
    regions: Array.from(regions),
  };
}

export interface SocraticReviewerProps {
  open: boolean;
  onClose: () => void;
}

export function SocraticReviewer({ open, onClose }: SocraticReviewerProps) {
  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState<ByokConfig["provider"]>("gemini");
  const [model, setModel] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [hasStoredKey, setHasStoredKey] = useState(false);
  const [configNote, setConfigNote] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [result, setResult] = useState<StaffReviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Local storage read only. No fetch, no timer, no route effect.
  useEffect(() => {
    const saved = getByokConfig();
    if (!saved) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-only hydration of browser-stored config into SSR-safe defaults.
    setProvider(saved.provider);
    setModel(saved.model ?? "");
    setEndpoint(saved.endpoint ?? "");
    setHasStoredKey(true);
  }, []);

  const handleSaveKey = useCallback(() => {
    const candidate: ByokConfig = {
      provider,
      apiKey: apiKey.trim(),
      ...(model.trim() ? { model: model.trim() } : {}),
      ...(endpoint.trim() ? { endpoint: endpoint.trim() } : {}),
    };
    const checked = validateByokConfig(candidate);
    if (!checked.ok) {
      setConfigError(checked.reasons.join(" "));
      return;
    }
    if (!saveByokConfig(checked.config)) {
      setConfigError("This browser blocked local storage, so the key was not saved.");
      return;
    }
    setConfigError(null);
    setHasStoredKey(true);
    setConfigNote("Key saved in this browser only. No provider has been contacted.");
  }, [apiKey, endpoint, model, provider]);

  const handleClearKey = useCallback(() => {
    clearByokConfig();
    setApiKey("");
    setHasStoredKey(false);
    setConfigError(null);
    setConfigNote("Key cleared — no provider call can be made until you save another.");
    setResult(null);
    setStatus("idle");
  }, []);

  const askReviewer = useCallback(async () => {
    const brief = buildLiveBrief();
    const config = getByokConfig();
    setStatus("loading");
    setError(null);
    setResult(null);
    try {
      const next = await requestStaffQuestions(brief, config, { level: REVIEW_LEVEL });
      setResult(next);
      setStatus("done");
    } catch (caught) {
      setError(
        caught instanceof AiConfigError
          ? caught.message
          : "The reviewer could not complete. Your key was not changed.",
      );
      setStatus("error");
    }
  }, []);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="BYOK staff reviewer"
      className="fixed inset-y-0 right-0 z-[65] flex w-[min(440px,94vw)] flex-col border-l border-zinc-800 bg-zinc-950/98 shadow-2xl backdrop-blur"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800/80 px-4 py-3">
        <Brain size={16} className="text-violet-300" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-zinc-100">BYOK staff reviewer</p>
          <p className="text-[10.5px] text-zinc-500">2–3 trade-off questions on your live topology · {REVIEW_LEVEL} bar</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close reviewer"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X size={14} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <p role="note" className="flex gap-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5 text-[11.5px] leading-relaxed text-zinc-400">
          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-400" />
          <span>
            Disabled by default. Opening this panel, typing a key, changing routes, and background timers send nothing.
            Only <strong className="font-semibold text-zinc-300">Ask reviewer</strong> serializes the canvas and, if a
            key is saved, calls your chosen provider directly from this browser. Without a key, it stays fully offline.
          </span>
        </p>

        {!enabled ? (
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
            <p className="text-[13px] font-medium text-zinc-200">Opt in to continue</p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-zinc-500">
              You choose the provider, paste your own key, and decide exactly when to ask. The key is never placed in a
              URL, a backup, or a SysCraft server (none exists).
            </p>
            <button
              type="button"
              onClick={() => setEnabled(true)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brass px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-brass-bright"
            >
              <KeyRound size={13} /> Enable reviewer
            </button>
          </div>
        ) : (
          <>
            <section aria-label="Provider setup" className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3.5">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                <KeyRound size={13} className="text-brass" /> Provider setup
              </p>
              <div className="mt-3 space-y-2.5">
                <label className="block">
                  <span className="text-[11px] text-zinc-500">Provider</span>
                  <select
                    value={provider}
                    onChange={(event) => setProvider(event.target.value as ByokConfig["provider"])}
                    aria-label="Reviewer provider"
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[12px] text-zinc-200"
                  >
                    <option value="gemini">Gemini</option>
                    <option value="openai">OpenAI</option>
                    <option value="anthropic">Anthropic</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11px] text-zinc-500">Model (optional)</span>
                  <input
                    type="text"
                    value={model}
                    onChange={(event) => setModel(event.target.value)}
                    placeholder="Provider default"
                    aria-label="Reviewer model"
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-[11.5px] text-zinc-200 placeholder:text-zinc-600"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-zinc-500">Custom endpoint (optional, HTTPS only)</span>
                  <input
                    type="text"
                    value={endpoint}
                    onChange={(event) => setEndpoint(event.target.value)}
                    placeholder="https://provider.example/v1/…"
                    aria-label="Reviewer custom endpoint"
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-[11.5px] text-zinc-200 placeholder:text-zinc-600"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-zinc-500">API key {hasStoredKey ? "(a key is saved in this browser)" : ""}</span>
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(event) => setApiKey(event.target.value)}
                    placeholder="Paste your own key"
                    autoComplete="off"
                    aria-label="Reviewer API key"
                    className="mt-1 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-[11.5px] text-zinc-200 placeholder:text-zinc-600"
                  />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveKey}
                  className="rounded-lg bg-zinc-800 px-2.5 py-1.5 text-[11.5px] font-semibold text-zinc-100 transition-colors hover:bg-zinc-700"
                >
                  Save key locally
                </button>
                <button
                  type="button"
                  onClick={handleClearKey}
                  className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-[11.5px] text-zinc-400 transition-colors hover:border-red-500/50 hover:text-red-300"
                >
                  Clear key
                </button>
              </div>
              {configError && (
                <p role="alert" className="mt-2 flex gap-1.5 text-[11px] leading-relaxed text-red-300">
                  <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {configError}
                </p>
              )}
              {configNote && <p role="status" className="mt-2 text-[11px] leading-relaxed text-emerald-300/80">{configNote}</p>}
            </section>

            <button
              type="button"
              onClick={() => void askReviewer()}
              disabled={status === "loading"}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-[12.5px] font-semibold text-violet-200 transition-colors hover:bg-violet-500/20 disabled:cursor-wait disabled:opacity-60"
            >
              {status === "loading" ? <Sparkles size={14} className="animate-pulse" /> : <Send size={14} />}
              {status === "loading" ? "Serializing canvas and asking…" : "Ask reviewer"}
            </button>

            <div aria-live="polite" className="min-h-[80px]">
              {status === "error" && error && (
                <p role="alert" className="flex gap-2 rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-[11.5px] leading-relaxed text-red-200">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
                </p>
              )}

              {status === "done" && result && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-[10.5px] uppercase tracking-[0.1em] text-zinc-500">
                    <span className={`rounded-full border px-2 py-0.5 ${
                      result.source === "byok_cloud"
                        ? "border-violet-500/40 bg-violet-500/10 text-violet-200"
                        : "border-zinc-700 bg-zinc-900 text-zinc-400"
                    }`}>
                      {result.source === "byok_cloud" ? "BYOK cloud" : "Offline deterministic"}
                    </span>
                    <span className="normal-case tracking-normal">
                      {result.nodeCount} nodes · {result.edgeCount} edges serialized at request time
                    </span>
                  </div>
                  {result.warning && (
                    <p role="status" className="flex gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-[11px] leading-relaxed text-amber-200">
                      <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {result.warning}
                    </p>
                  )}
                  <ol className="space-y-2">
                    {result.questions.map((question, index) => (
                      <li key={`${question.focusArea}-${index}`} className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-brass">
                          Q{index + 1} · {question.focusArea}
                        </p>
                        <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-100">{question.question}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {status === "idle" && (
                <p className="rounded-lg border border-dashed border-zinc-800 p-3 text-[11.5px] leading-relaxed text-zinc-500">
                  No review has been requested. Questions appear here only after you click Ask reviewer.
                </p>
              )}
            </div>
          </>
        )}
      </div>

      <div className="shrink-0 border-t border-zinc-800/80 px-4 py-2.5 text-[10.5px] leading-relaxed text-zinc-500">
        <LinkToPrivacy />
      </div>
    </div>
  );
}

function LinkToPrivacy() {
  return (
    <Link href="/privacy" className="text-zinc-400 underline decoration-zinc-700 underline-offset-2 hover:text-zinc-200">
      Privacy: what leaves the browser
    </Link>
  );
}
