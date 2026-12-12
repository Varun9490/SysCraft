'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Shield,
  ShieldCheck,
  XCircle,
  Zap,
} from '@/components/ui/icons';
import { SECURITY_LAYERS } from '@/data/securityLayers';
import {
  ATTACK_PROFILES,
  ATTACK_PROFILE_IDS,
  SHIELDS_BY_PROFILE,
  SHIELD_OPTIONS,
  isAttackBlockedAfterMitigation,
  runAttackProfile,
  type AttackProfileId,
} from '@/engine/securitySimulation';

export interface SecurityTopologyInput {
  nodes: Array<{ id: string; resourceId: string }>;
  edges: Array<{ id: string; source: string; target: string }>;
}

const EMPTY_TOPOLOGY: SecurityTopologyInput = { nodes: [], edges: [] };
const STEP_MS = 900;
const NOOP_SUBSCRIBE = () => () => undefined;

/**
 * Hydration-safe reduced-motion snapshot. `useReducedMotion()` may differ
 * between the server render and the first client render, so the server and
 * hydration snapshot is deliberately the static (no-reduction) value. React
 * switches to the live preference only after mount — exactly like the shared
 * `useMotionPreferences` hook, without a setState-in-effect cascade.
 */
function useHydratedReducedMotion(): boolean {
  const preference = useReducedMotion() === true;
  return useSyncExternalStore(
    NOOP_SUBSCRIBE,
    () => preference,
    () => false,
  );
}

const STATUS_CLASS: Record<string, string> = {
  blocked: 'border-success/50 bg-success/[0.08] text-success',
  compromised: 'border-danger/50 bg-danger/[0.08] text-danger',
  'not-traversed': 'border-line bg-ink/30 text-content-tertiary',
};

const RISK_CLASS: Record<string, string> = {
  none: 'text-success',
  low: 'text-brass',
  medium: 'text-warning',
  high: 'text-danger',
};

function shieldLabel(id: string): string {
  return SHIELD_OPTIONS.find((option) => option.id === id)?.label ?? id;
}

/** Compact seven-layer strip reused by lesson/blog security panels. */
export function SecurityLayerStrip({
  shieldOn,
  activeIndex = -1,
}: {
  shieldOn: boolean;
  activeIndex?: number;
}) {
  const reduce = useHydratedReducedMotion();
  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" aria-label="Defense-in-depth layers">
      {SECURITY_LAYERS.map((layer, index) => {
        const active = activeIndex === index;
        const traversed = activeIndex >= 0 && index <= activeIndex;
        return (
          <li
            key={layer.id}
            className={`rounded-xl border px-2.5 py-2 text-[11px] transition-colors ${
              traversed ? 'border-brass/50 bg-brass/[0.08]' : 'border-line bg-app/40'
            } ${reduce ? 'transition-none' : ''}`}
          >
            <div className="flex items-center gap-1">
              {shieldOn && traversed ? (
                <ShieldCheck className="h-3 w-3 shrink-0 text-success" />
              ) : shieldOn ? (
                <Shield className="h-3 w-3 shrink-0 text-brass" />
              ) : (
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${traversed ? 'bg-danger' : 'bg-content-tertiary/50'}`} />
              )}
              <span className="font-medium text-content">{layer.title}</span>
            </div>
            <p className="mt-1 text-[10px] leading-snug text-content-tertiary">{layer.subtitle}</p>
            {active ? <span className="mt-1 block text-[9px] uppercase tracking-widest text-brass">active hop</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Seven animated defense layers with deterministic attack playback. Animation
 * is driven by an integer step index (never by randomness or live telemetry),
 * so the same profile, topology, and shield set always render the same frames.
 */
export function DefenseDepthVisualizer({
  topology = EMPTY_TOPOLOGY,
  onInstallShield,
  className = "",
}: {
  topology?: SecurityTopologyInput;
  onInstallShield?: (shieldId: string) => void;
  className?: string;
}) {
  const reduce = useHydratedReducedMotion();
  const [profileId, setProfileId] = useState<AttackProfileId>(ATTACK_PROFILE_IDS[0]);
  const [enabledShields, setEnabledShields] = useState<readonly string[]>([]);
  const [step, setStep] = useState(SECURITY_LAYERS.length);
  const [playing, setPlaying] = useState(false);
  const [announcement, setAnnouncement] = useState<string | null>(null);

  const profile = ATTACK_PROFILES.find((entry) => entry.id === profileId) ?? ATTACK_PROFILES[0];

  const result = useMemo(
    () => runAttackProfile(profileId, topology, enabledShields),
    [profileId, topology, enabledShields],
  );

  useEffect(() => {
    if (!playing || reduce) return;
    const timer = setInterval(() => {
      setStep((current) => {
        if (current >= SECURITY_LAYERS.length) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [playing, reduce]);

  const handleProfileChange = useCallback((id: AttackProfileId) => {
    setProfileId(id);
    setPlaying(false);
    setStep(SECURITY_LAYERS.length);
    setAnnouncement(null);
  }, []);

  const handlePlay = useCallback(() => {
    if (playing) {
      setPlaying(false);
      return;
    }
    // Reduced motion jumps straight to the final frame instead of animating.
    setStep(reduce ? SECURITY_LAYERS.length : 1);
    setPlaying(!reduce);
  }, [playing, reduce]);

  const handleReset = useCallback(() => {
    setPlaying(false);
    setStep(SECURITY_LAYERS.length);
    setEnabledShields([]);
    setAnnouncement(null);
  }, []);

  const toggleShield = useCallback(
    (shieldId: string) => {
      const active = enabledShields.includes(shieldId);
      if (!active) onInstallShield?.(shieldId);
      setEnabledShields((current) =>
        active ? current.filter((id) => id !== shieldId) : [...current, shieldId],
      );
      setStep(SECURITY_LAYERS.length);
      setPlaying(false);
      setAnnouncement(
        active
          ? `${shieldLabel(shieldId)} removed. Attack re-simulated: ${result.overall}.`
          : `${shieldLabel(shieldId)} installed on the traversal path. Attack re-simulated.`,
      );
    },
    [enabledShields, onInstallShield, result.overall],
  );

  const blocked = isAttackBlockedAfterMitigation(result);
  const blockLayer = result.blockedAt
    ? SECURITY_LAYERS.find((layer) => layer.id === result.blockedAt)
    : undefined;
  const shieldLayers = useMemo(() => {
    const layers = new Set<string>();
    for (const id of enabledShields) {
      const option = SHIELD_OPTIONS.find((entry) => entry.id === id);
      if (option) layers.add(option.layerId);
    }
    return layers;
  }, [enabledShields]);

  return (
    <section className={`overflow-hidden rounded-2xl border border-line bg-app/50 shadow-card ${className}`}>
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass">Defense in depth</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-content">Breach path playback</h2>
          <p className="mt-1 max-w-2xl text-[12.5px] leading-relaxed text-content-secondary">
            Seven layers, one directed path. A shield only counts when it sits on that path before the attacked hop.
          </p>
        </div>
        <div className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11.5px] font-semibold ${blocked ? 'border-success/40 bg-success/10 text-success' : 'border-danger/40 bg-danger/10 text-danger'}`} role="status">
          {blocked ? <ShieldCheck className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
          {blocked ? `Blocked at ${blockLayer?.title ?? result.blockedAt}` : `Compromised: ${profile.title}`}
        </div>
      </div>

      <div className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-[10.5px] uppercase tracking-[0.14em] text-content-tertiary">Attack profile</span>
              <select
                value={profileId}
                onChange={(event) => handleProfileChange(event.target.value as AttackProfileId)}
                className="h-9 w-full rounded-lg border border-line bg-ink/60 px-3 text-[12px] text-content outline-none focus:border-brass/60"
              >
                {ATTACK_PROFILES.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.title}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={handlePlay}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-brass px-3 text-[12px] font-semibold text-ink transition hover:bg-brass-bright"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? 'Pause' : reduce ? 'Show final frame' : 'Play attack'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-app-raised/60 px-3 text-[12px] text-content-secondary transition hover:border-brass/50"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-content-secondary">{profile.summary}</p>

          <ol className="mt-4 space-y-2" aria-label="Defense layers">
            {SECURITY_LAYERS.map((layer, index) => {
              const outcome = result.layers[index];
              const revealed = step >= index + 1;
              const installed = shieldLayers.has(layer.id);
              return (
                <li
                  key={layer.id}
                  data-layer={layer.id}
                  data-status={revealed ? outcome.status : 'pending'}
                  className={`rounded-xl border px-3 py-2.5 transition-colors ${revealed ? STATUS_CLASS[outcome.status] : 'border-line bg-ink/20 text-content-tertiary'} ${reduce ? 'transition-none' : ''}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] text-content-tertiary">{String(index + 1).padStart(2, '0')}</span>
                    <span className="text-[12.5px] font-semibold">{layer.title}</span>
                    {outcome.shield && revealed ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-success/40 px-2 py-0.5 text-[9.5px] uppercase tracking-wider">
                        <ShieldCheck className="h-3 w-3" /> shield active
                      </span>
                    ) : installed ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-brass/40 px-2 py-0.5 text-[9.5px] uppercase tracking-wider text-brass">
                        <Shield className="h-3 w-3" /> shield installed
                      </span>
                    ) : null}
                    {revealed ? (
                      <span className="ml-auto text-[10px] uppercase tracking-wider">
                        {outcome.status === 'blocked' ? 'blocked' : outcome.status === 'compromised' ? 'compromised' : 'not traversed'}
                      </span>
                    ) : null}
                  </div>
                  {revealed ? (
                    <>
                      <p className="mt-1 text-[11.5px] leading-relaxed opacity-90">{outcome.evidence}</p>
                      <p className={`mt-1 text-[10px] uppercase tracking-wider ${RISK_CLASS[outcome.residualRisk]}`}>
                        Residual risk: {outcome.residualRisk}
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-[11px] text-content-tertiary">{layer.subtitle}</p>
                  )}
                </li>
              );
            })}
          </ol>
        </div>

        <div className="min-w-0 space-y-3">
          <div className="rounded-xl border border-line bg-ink/30 p-3">
            <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-brass">
              <Lock className="h-3.5 w-3.5" /> Prevention toggles
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-content-secondary">
              Toggling a control re-runs the same profile against the current topology.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(SHIELDS_BY_PROFILE[profile.id] ?? []).map((shieldId) => {
                const active = enabledShields.includes(shieldId);
                return (
                  <button
                    key={shieldId}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleShield(shieldId)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition ${active ? 'border-success/50 bg-success/10 text-success' : 'border-line bg-app-raised/60 text-content-secondary hover:border-brass/50 hover:text-brass'}`}
                  >
                    {active ? <CheckCircle2 className="h-3 w-3" /> : <Shield className="h-3 w-3" />}
                    {shieldLabel(shieldId)}
                  </button>
                );
              })}
            </div>
            {announcement ? <p className="mt-2 text-[11px] text-content-secondary" role="status">{announcement}</p> : null}
          </div>

          <div className="rounded-xl border border-line bg-ink/30 p-3">
            <p className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-brass">
              <Zap className="h-3.5 w-3.5" /> Payload & code pattern
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-content-tertiary">
              Illustrative demo markers only — deterministic architecture model, not a live exploit.
            </p>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-app px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-content-secondary">{profile.payload}</pre>
            <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-lg border border-line bg-app px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-content-secondary">{profile.codePattern}</pre>
          </div>

          <div className="rounded-xl border border-line bg-ink/30 p-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-brass">Blast radius</p>
            {result.blastRadius.length === 0 ? (
              <p className="mt-2 inline-flex items-center gap-1.5 text-[11.5px] text-success">
                <CheckCircle2 className="h-3.5 w-3.5" /> No hop compromised
              </p>
            ) : (
              <ul className="mt-2 space-y-1">
                {result.blastRadius.map((hop) => (
                  <li key={hop} className="flex items-start gap-1.5 text-[11px] text-content-secondary">
                    <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-danger" /> {hop}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-line bg-ink/30 p-3">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-brass">Deterministic trace</p>
            <ol className="mt-2 space-y-1">
              {result.trace.map((line, index) => (
                <li key={`${index}-${line}`} className="text-[10.5px] leading-relaxed text-content-secondary">
                  {line}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </section>
  );
}
