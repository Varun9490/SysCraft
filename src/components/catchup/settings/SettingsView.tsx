"use client";

import { motion } from "framer-motion";
import {
  Check,
  Cloud,
  Flame,
  Link2,
  Moon,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
  Trash2,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { CLOUDFLARE_MODELS, findModel } from "@/data/catchup/models";
import { checkAiHealth } from "@/lib/catchup/ai";
import { buildArticleFromPost } from "@/lib/catchup/ai/ingest";
import { haptic, scheduleDailyReminder } from "@/lib/catchup/native";
import { cn, Spinner } from "@/components/catchup/ui/primitives";
import { useCatchUpStore } from "@/store/catchup/useCatchUpStore";
import type { AiProviderId, HealthResult, RawFeedPost } from "@/types/catchup";

function Row({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[rgb(var(--cu-line)/0.06)] py-3.5 last:border-0">
      <div className="min-w-0">
        <p className="text-[12px] font-semibold">{label}</p>
        {description && (
          <p className="mt-1 text-[10px] leading-relaxed text-[rgb(var(--cu-text-3))]">
            {description}
          </p>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => {
        void haptic("selection");
        onChange(!checked);
      }}
      className={cn(
        "relative h-6 w-11 rounded-full transition-colors",
        checked ? "bg-[rgb(var(--cu-accent))]" : "bg-[rgb(var(--cu-line)/0.16)]",
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 520, damping: 34 }}
        className={cn(
          "absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow",
          checked ? "left-[23px]" : "left-[3px]",
        )}
      />
    </button>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  secret,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  secret?: boolean;
}) {
  return (
    <label className="block">
      <span className="cu-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-[rgb(var(--cu-text-3))]">
        {label}
      </span>
      <input
        type={secret ? "password" : "text"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="mt-1.5 w-full rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-line)/0.035)] px-3 py-2.5 text-[11px] outline-none placeholder:text-[rgb(var(--cu-text-3))] focus:border-[rgb(var(--cu-accent)/0.4)]"
      />
    </label>
  );
}

export function SettingsView({ onOpen }: { onOpen?: (id: string) => void }) {
  const settings = useCatchUpStore((s) => s.settings);
  const updateSettings = useCatchUpStore((s) => s.updateSettings);
  const updateAi = useCatchUpStore((s) => s.updateAi);
  const updateReminders = useCatchUpStore((s) => s.updateReminders);
  const toggleFeed = useCatchUpStore((s) => s.toggleFeed);
  const addFeed = useCatchUpStore((s) => s.addFeed);
  const removeFeed = useCatchUpStore((s) => s.removeFeed);
  const syncFeeds = useCatchUpStore((s) => s.syncFeeds);
  const resetDeck = useCatchUpStore((s) => s.resetDeck);
  const ingestArticle = useCatchUpStore((s) => s.ingestArticle);

  const [testTitle, setTestTitle] = useState(
    "How Discord stores trillions of messages with a scatter/gather read-state pipeline",
  );
  const [testSummary, setTestSummary] = useState(
    "Discord needed to deliver unread-message counts across millions of channels without reading every message on every client connect. They moved read state into a dedicated Cassandra cluster keyed by user and channel, used a write-ahead log for durability, and coalesced updates so a burst of messages produced one state write. Reads fan out across partitions and are merged at the edge before reaching the client.",
  );
  const [testBusy, setTestBusy] = useState(false);
  const [testNote, setTestNote] = useState("");
  const [testArticleId, setTestArticleId] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [feedUrl, setFeedUrl] = useState("");
  const [feedName, setFeedName] = useState("");
  const [syncNote, setSyncNote] = useState("");
  const [syncing, setSyncing] = useState(false);

  async function check() {
    setChecking(true);
    setHealth(null);
    const result = await checkAiHealth(settings.ai);
    setHealth(result);
    setChecking(false);
    void haptic(result.ok ? "notificationSuccess" : "notificationWarning");
  }

  async function sync() {
    setSyncing(true);
    setSyncNote("");
    const count = await syncFeeds();
    setSyncNote(count ? `${count} posts fetched` : "No posts fetched (feed may block cross-origin requests)");
    setSyncing(false);
  }

  async function runTest() {
    if (!testTitle.trim() || !testSummary.trim()) {
      setTestNote("Add a title and a short summary first.");
      return;
    }
    setTestBusy(true);
    setTestNote("");
    setTestArticleId(null);
    const post: RawFeedPost = {
      id: `manual-${Date.now().toString(36)}`,
      title: testTitle.trim(),
      link: "https://example.com/manual-test",
      source: "Manual AI test",
      publishedAt: new Date().toISOString(),
      summary: testSummary.trim(),
    };
    try {
      const article = await buildArticleFromPost(settings.ai, post);
      ingestArticle(article);
      setTestArticleId(article.id);
      setTestNote(
        `Generated "${article.title}" · ${article.diagram.nodes.length} nodes · ` +
          `${article.quizzes.length} questions · ${article.sections.length} sections`,
      );
      void haptic("notificationSuccess");
    } catch (error) {
      setTestNote(error instanceof Error ? error.message.slice(0, 400) : "Generation failed.");
      void haptic("notificationWarning");
    } finally {
      setTestBusy(false);
    }
  }

  return (
    <div className="cu-no-scrollbar h-full overflow-y-auto px-4 pb-10 pt-5">
      <h1 className="text-[24px] font-semibold tracking-[-0.025em]">Settings</h1>
      <p className="mt-1 text-[11px] text-[rgb(var(--cu-text-3))]">
        Local-first: cards, notes and progress stay on this device. Credentials stay here too
        unless you use the optional AI actions or RSS sync below — those contact the hosts you
        configure.
      </p>

      {/* Streak */}
      <div className="mt-5 flex items-center gap-3 rounded-2xl border border-[rgb(var(--cu-accent)/0.18)] bg-[rgb(var(--cu-accent)/0.06)] p-4">
        <Flame size={20} className="text-[rgb(var(--cu-amber))]" />
        <div>
          <p className="text-[13px] font-semibold">{settings.streak.count} day streak</p>
          <p className="mt-0.5 text-[10px] text-[rgb(var(--cu-text-3))]">
            Quiet consistency beats cramming. No pressure.
          </p>
        </div>
      </div>

      {/* Appearance */}
      <section className="mt-6">
        <p className="cu-mono mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
          Appearance
        </p>
        <div className="rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] px-4">
          <Row label="Theme">
            <div className="flex gap-1 rounded-lg bg-[rgb(var(--cu-line)/0.06)] p-1">
              {(["dark", "light", "system"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => updateSettings({ theme: t })}
                  aria-label={`${t} theme`}
                  className={cn(
                    "flex h-7 w-8 items-center justify-center rounded-md capitalize",
                    settings.theme === t
                      ? "bg-[rgb(var(--cu-surface-3))] text-[rgb(var(--cu-accent))]"
                      : "text-[rgb(var(--cu-text-3))]",
                  )}
                >
                  {t === "dark" ? <Moon size={13} /> : t === "light" ? <Sun size={13} /> : "A"}
                </button>
              ))}
            </div>
          </Row>
        </div>
      </section>

      {/* AI engine */}
      <section className="mt-6">
        <p className="cu-mono mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
          AI engine
        </p>
        <div className="rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] px-4">
          <div className="grid grid-cols-2 gap-2 py-3.5">
            {(["gemini", "cloudflare"] as AiProviderId[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  void haptic("selection");
                  updateAi({ provider: p });
                }}
                className={cn(
                  "flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left",
                  settings.ai.provider === p
                    ? "border-[rgb(var(--cu-accent)/0.45)] bg-[rgb(var(--cu-accent)/0.09)]"
                    : "border-[rgb(var(--cu-line)/0.09)]",
                )}
              >
                {p === "gemini" ? (
                  <Sparkles size={15} className="text-[rgb(var(--cu-accent))]" />
                ) : (
                  <Cloud size={15} className="text-[rgb(var(--cu-accent))]" />
                )}
                <span className="text-[11px] font-semibold">
                  {p === "gemini" ? "Gemini" : "Cloudflare"}
                </span>
                <span className="text-[9px] leading-tight text-[rgb(var(--cu-text-3))]">
                  {p === "gemini" ? "Your Google API key" : "Workers AI Neurons"}
                </span>
              </button>
            ))}
          </div>

          <div className="space-y-3 border-t border-[rgb(var(--cu-line)/0.06)] py-4">
            {settings.ai.provider === "gemini" ? (
              <>
                <Field
                  label="Google API key"
                  secret
                  value={settings.ai.geminiApiKey}
                  onChange={(v) => updateAi({ geminiApiKey: v })}
                  placeholder="AIza…"
                />
                <Field
                  label="Model"
                  value={settings.ai.geminiModel}
                  onChange={(v) => updateAi({ geminiModel: v })}
                  placeholder="gemini-2.0-flash"
                />
              </>
            ) : (
              <>
                <Field
                  label="Cloudflare account ID"
                  value={settings.ai.cloudflareAccountId}
                  onChange={(v) => updateAi({ cloudflareAccountId: v })}
                  placeholder="xxxxxxxx…"
                />
                <Field
                  label="API token"
                  secret
                  value={settings.ai.cloudflareApiToken}
                  onChange={(v) => updateAi({ cloudflareApiToken: v })}
                  placeholder="Workers AI token"
                />
                <Field
                  label="Workers AI proxy URL (required in browser)"
                  value={settings.ai.cloudflareProxyUrl ?? ""}
                  onChange={(v) => updateAi({ cloudflareProxyUrl: v })}
                  placeholder="https://catchup-ai-proxy.<your-subdomain>.workers.dev"
                />
                <Field
                  label="Proxy secret (optional)"
                  secret
                  value={settings.ai.cloudflareProxySecret ?? ""}
                  onChange={(v) => updateAi({ cloudflareProxySecret: v })}
                  placeholder="Matches CATCHUP_PROXY_SECRET in the Worker"
                />
                <p className="text-[9px] leading-relaxed text-[rgb(var(--cu-text-3))]">
                  Cloudflare&apos;s REST API blocks browser requests (no CORS header). Deploy the
                  tiny Worker in `cloudflare-worker/` and paste its URL above. Your app sends the
                  token in `Authorization: Bearer` and, if set, the proxy secret in `X-CatchUp-Key`;
                  your Worker checks that secret against its server-side `CATCHUP_PROXY_SECRET` and
                  forwards the token to `api.cloudflare.com`. Details in `docs/CATCHUP.md` §8.
                </p>
                <div>
                  <span className="cu-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-[rgb(var(--cu-text-3))]">
                    Model
                  </span>
                  <select
                    value={findModel(settings.ai.cloudflareModel) ? settings.ai.cloudflareModel : "__custom"}
                    onChange={(e) => {
                      const id = e.target.value;
                      if (id !== "__custom") updateAi({ cloudflareModel: id });
                    }}
                    className="mt-1.5 w-full rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-surface-2))] px-3 py-2.5 text-[11px] outline-none focus:border-[rgb(var(--cu-accent)/0.4)]"
                  >
                    {CLOUDFLARE_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} — ~{m.estNeuronsPerArticle} neurons/article
                      </option>
                    ))}
                    <option value="__custom">Custom model ID…</option>
                  </select>
                  {!findModel(settings.ai.cloudflareModel) && (
                    <div className="mt-2">
                      <Field
                        label="Custom model ID"
                        value={settings.ai.cloudflareModel}
                        onChange={(v) => updateAi({ cloudflareModel: v })}
                        placeholder="@cf/provider/model"
                      />
                    </div>
                  )}
                  {findModel(settings.ai.cloudflareModel) && (
                    <p className="mt-2 text-[10px] leading-relaxed text-[rgb(var(--cu-text-3))]">
                      {findModel(settings.ai.cloudflareModel)?.note}
                    </p>
                  )}
                  <p className="mt-2 text-[9px] leading-relaxed text-[rgb(var(--cu-text-3))]">
                    Free allocation: 10,000 neurons/day (resets 00:00 UTC). Granite ≈ 42,
                    gpt-oss-20b ≈ 168, Llama 3.3 70B ≈ 824 neurons per full article.
                  </p>
                </div>
              </>
            )}
            <button
              type="button"
              onClick={() => void check()}
              disabled={checking}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-[rgb(var(--cu-line)/0.1)] py-2.5 text-[11px] font-semibold text-[rgb(var(--cu-text-2))] disabled:opacity-50"
            >
              {checking ? <Spinner /> : <ShieldCheck size={14} />}
              {checking ? "Checking connection" : "Check connection"}
            </button>
            {health && (
              <p
                className={cn(
                  "flex items-start gap-2 rounded-lg p-2.5 text-[10px] leading-relaxed",
                  health.ok
                    ? "bg-[rgb(var(--cu-accent)/0.08)] text-[rgb(var(--cu-accent))]"
                    : "bg-[rgb(var(--cu-danger)/0.07)] text-[rgb(var(--cu-danger))]",
                )}
              >
                {health.ok ? <Check size={13} className="mt-0.5 shrink-0" /> : <Link2 size={13} className="mt-0.5 shrink-0" />}
                <span>
                  {health.message}
                  {health.latencyMs ? ` · ${health.latencyMs} ms` : ""}
                </span>
              </p>
            )}
            <p className="text-[9px] leading-relaxed text-[rgb(var(--cu-text-3))]">
              Check connection and Generate are the only things that send data: your Gemini key
              goes in an `x-goog-api-key` header to Google, or your Cloudflare token in an
              `Authorization: Bearer` header to your proxy (or to Cloudflare directly off-device).
              Nothing is sent until you press one of them.
            </p>
            <p className="text-[9px] leading-relaxed text-[rgb(var(--cu-text-3))]">
              If the selected provider fails, requests automatically retry with the other one —
              configure both for seamless fallback. A fallback also contacts the other host.
            </p>
          </div>
        </div>

        <div className="mt-3 rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] p-4">
          <div className="flex items-center gap-2">
            <Sparkles size={14} className="text-[rgb(var(--cu-accent))]" />
            <p className="text-[12px] font-semibold">Test the pipeline</p>
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-[rgb(var(--cu-text-3))]">
            Paste any article title and a short summary. Runs all four jobs with the selected
            provider and saves the result as a real card — about 130–170 neurons with Gemma 4.
          </p>
          <div className="mt-3 space-y-2">
            <input
              value={testTitle}
              onChange={(e) => setTestTitle(e.target.value)}
              placeholder="Article title"
              className="w-full rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-line)/0.035)] px-3 py-2.5 text-[11px] outline-none placeholder:text-[rgb(var(--cu-text-3))] focus:border-[rgb(var(--cu-accent)/0.4)]"
            />
            <textarea
              value={testSummary}
              onChange={(e) => setTestSummary(e.target.value)}
              rows={4}
              wrap="soft"
              placeholder="2–5 sentence summary of the engineering problem and solution"
              style={{ whiteSpace: "pre-wrap" }}
              className="w-full min-w-0 resize-none rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-line)/0.035)] px-3 py-2.5 text-[11px] leading-relaxed outline-none placeholder:text-[rgb(var(--cu-text-3))] focus:border-[rgb(var(--cu-accent)/0.4)]"
            />
            <button
              type="button"
              onClick={() => void runTest()}
              disabled={testBusy}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[rgb(var(--cu-accent))] py-2.5 text-[11px] font-semibold text-[rgb(var(--cu-bg))] disabled:opacity-40"
            >
              {testBusy ? <Spinner /> : <Sparkles size={13} />}
              {testBusy ? "Generating…" : "Generate with selected provider"}
            </button>
          </div>
          {testNote && (
            <p className="mt-2 text-[10px] leading-relaxed text-[rgb(var(--cu-accent))]">
              {testNote}
            </p>
          )}
          {testArticleId && onOpen && (
            <button
              type="button"
              onClick={() => onOpen(testArticleId)}
              className="mt-2 w-full rounded-lg border border-[rgb(var(--cu-accent)/0.3)] py-2 text-[10px] font-semibold text-[rgb(var(--cu-accent))]"
            >
              Open generated deep dive
            </button>
          )}
        </div>
      </section>

      {/* Reminders */}
      <section className="mt-6">
        <p className="cu-mono mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
          Reminders
        </p>
        <div className="rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] px-4">
          <Row
            label="Daily Catch Up"
            description="A quiet on-device nudge at your chosen time."
          >
            <Toggle
              label="Daily Catch Up reminder"
              checked={settings.reminders.dailyEnabled}
              onChange={(v) => {
                updateReminders({ dailyEnabled: v });
                if (v) void scheduleDailyReminder(settings.reminders.dailyTime, true);
              }}
            />
          </Row>
          <Row label="Reminder time">
            <input
              type="time"
              value={settings.reminders.dailyTime}
              onChange={(e) => {
                const time = e.target.value;
                updateReminders({ dailyTime: time });
                if (settings.reminders.dailyEnabled) void scheduleDailyReminder(time, true);
              }}
              className="cu-mono rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-line)/0.035)] px-2 py-1.5 text-[11px] outline-none"
            />
          </Row>
          <Row
            label="Spaced-repetition nudges"
            description="Alert when revision questions come due."
          >
            <Toggle
              label="Spaced repetition nudges"
              checked={settings.reminders.srsNudgesEnabled}
              onChange={(v) => updateReminders({ srsNudgesEnabled: v })}
            />
          </Row>
        </div>
      </section>

      {/* Feeds */}
      <section className="mt-6">
        <div className="mb-1 flex items-center justify-between">
          <p className="cu-mono text-[9px] font-bold uppercase tracking-[0.18em] text-[rgb(var(--cu-accent))]">
            Engineering feeds
          </p>
          <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing}
            className="flex items-center gap-1.5 text-[10px] font-semibold text-[rgb(var(--cu-accent))] disabled:opacity-50"
          >
            <RefreshCw size={12} className={syncing ? "cu-spin" : ""} />
            Sync now
          </button>
        </div>
        {syncNote && <p className="mb-2 text-[10px] text-[rgb(var(--cu-text-3))]">{syncNote}</p>}
        <div className="rounded-2xl border border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-surface))] px-4">
          {settings.feeds.map((f) => (
            <Row key={f.id} label={f.name} description={new URL(f.url).hostname}>
              <div className="flex items-center gap-2">
                <Toggle
                  label={`Enable ${f.name}`}
                  checked={f.enabled}
                  onChange={() => toggleFeed(f.id)}
                />
                {!f.builtin && (
                  <button
                    type="button"
                    onClick={() => removeFeed(f.id)}
                    aria-label={`Remove ${f.name}`}
                    className="text-[rgb(var(--cu-text-3))] hover:text-[rgb(var(--cu-danger))]"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            </Row>
          ))}
          <div className="grid grid-cols-[1fr_auto] gap-2 py-4">
            <div className="space-y-2">
              <input
                value={feedName}
                onChange={(e) => setFeedName(e.target.value)}
                placeholder="Feed name"
                className="w-full rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-line)/0.035)] px-3 py-2 text-[11px] outline-none placeholder:text-[rgb(var(--cu-text-3))]"
              />
              <input
                value={feedUrl}
                onChange={(e) => setFeedUrl(e.target.value)}
                placeholder="https://blog.example.com/feed.xml"
                className="w-full rounded-lg border border-[rgb(var(--cu-line)/0.1)] bg-[rgb(var(--cu-line)/0.035)] px-3 py-2 text-[11px] outline-none placeholder:text-[rgb(var(--cu-text-3))]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                addFeed(feedUrl, feedName);
                setFeedUrl("");
                setFeedName("");
              }}
              className="flex items-center gap-1 rounded-lg bg-[rgb(var(--cu-accent)/0.12)] px-3 text-[11px] font-semibold text-[rgb(var(--cu-accent))]"
            >
              <Plus size={13} /> Add
            </button>
          </div>
        </div>
        <p className="mt-2 text-[9px] leading-relaxed text-[rgb(var(--cu-text-3))]">
          Sync now fetches the enabled feed URLs on demand — including any you add here, and some
          are plain HTTP. No account and no background sync; seeded deep-dives stay offline.
        </p>
      </section>

      <button
        type="button"
        onClick={() => {
          resetDeck();
          void haptic("impactMedium");
        }}
        className="mt-8 w-full rounded-xl border border-[rgb(var(--cu-danger)/0.2)] py-3 text-[11px] font-semibold text-[rgb(var(--cu-danger))]"
      >
        Reset deck (keep learned history)
      </button>
      <p className="mt-6 text-center text-[9px] text-[rgb(var(--cu-text-3))]">
        Catch Up · local-first system design revision
      </p>
    </div>
  );
}
