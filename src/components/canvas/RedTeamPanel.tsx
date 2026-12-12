'use client';

/**
 * Canvas Red Team panel.
 *
 * Runs the shared deterministic attack profiles against the *current custom
 * canvas* only when the learner asks for it. It never subscribes to sim
 * telemetry and never mutates topology except through the explicit
 * "Apply defenses" action. A plain-language disclaimer keeps the demo model
 * honest: these are architectural traversals, not a penetration test.
 */

import { useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  Play,
  RotateCcw,
  Shield,
  ShieldCheck,
  Swords,
  X,
  XCircle,
  Zap,
} from '@/components/ui/icons';
import { SECURITY_LAYERS } from '@/data/securityLayers';
import {
  ATTACK_PROFILES,
  isAttackBlockedAfterMitigation,
  type AttackProfileId,
} from '@/engine/securitySimulation';
import { useCanvasStore } from '@/store/useCanvasStore';
import {
  findUnprotectedEdges,
  shieldReadiness,
  toAttackTopology,
} from './redTeamIntegration';
import { useCanvasRedTeam } from './useCanvasRedTeam';

const STATUS_TONE: Record<string, string> = {
  blocked: 'border-success/40 bg-success/10 text-success',
  compromised: 'border-danger/40 bg-danger/10 text-danger',
  'not-traversed': 'border-line bg-ink/30 text-content-tertiary',
};

const RISK_TONE: Record<string, string> = {
  none: 'text-success',
  low: 'text-brass',
  medium: 'text-warning',
  high: 'text-danger',
};

const READINESS_TONE: Record<string, string> = {
  'on-path': 'border-success/40 bg-success/10 text-success',
  virtual: 'border-brass/40 bg-brass/10 text-brass',
  'off-path': 'border-warning/40 bg-warning/10 text-warning',
  missing: 'border-line bg-ink/30 text-content-tertiary',
};

export function RedTeamPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const {
    results,
    currentResult,
    selectedProfileId,
    setSelectedProfileId,
    virtualShields,
    status,
    stale,
    structureKey,
    runAll,
    toggleVirtualShield,
    applyDefenses,
  } = useCanvasRedTeam();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Structure-only cache key: positions and 20Hz telemetry do not rebuild this.
  const topology = useMemo(() => {
    const state = useCanvasStore.getState();
    return toAttackTopology(state.nodes, state.edges);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey]);

  const profile = ATTACK_PROFILES.find((entry) => entry.id === selectedProfileId) ?? ATTACK_PROFILES[0];
  const blocked = currentResult ? isAttackBlockedAfterMitigation(currentResult) : false;
  const readiness = useMemo(
    () =>
      currentResult
        ? shieldReadiness(selectedProfileId, topology, currentResult, virtualShields)
        : [],
    [currentResult, selectedProfileId, topology, virtualShields],
  );
  const unprotected = useMemo(
    () => (currentResult ? findUnprotectedEdges(topology, currentResult) : []),
    [currentResult, topology],
  );

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Canvas red team">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        aria-hidden="true"
        className="absolute inset-0 bg-ink/80 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="relative flex max-h-[min(92vh,900px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <header className="shrink-0 border-b border-zinc-800/80 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-500/40 bg-red-500/10 text-red-300">
              <Swords size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-brass">Canvas red team</p>
              <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-zinc-100">Attack the topology you built</h2>
              <p className="mt-1 text-[12px] leading-relaxed text-zinc-400">
                Deterministic demo model, not a real penetration test. No exploit code runs — the engine traces a directed path through the seven security layers and credits a control only when it sits on that path before the attacked hop.
              </p>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              aria-label="Close canvas red team"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={runAll}
              className="inline-flex h-9 items-center gap-2 rounded-lg bg-brass px-3.5 text-[12.5px] font-semibold text-ink transition-colors hover:bg-brass-bright"
            >
              <Play size={14} weight="fill" />
              {results.length === 0 ? 'Run 7 attack profiles' : 'Re-run on current canvas'}
            </button>
            <label className="flex min-w-[180px] flex-1 flex-col gap-1">
              <span className="text-[10px] uppercase tracking-[0.14em] text-zinc-500">Inspect profile</span>
              <select
                value={selectedProfileId}
                onChange={(event) => setSelectedProfileId(event.target.value as AttackProfileId)}
                className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 text-[12px] text-zinc-200 outline-none focus:border-zinc-600"
              >
                {ATTACK_PROFILES.map((entry) => (
                  <option key={entry.id} value={entry.id}>{entry.title}</option>
                ))}
              </select>
            </label>
            <span className="text-[11px] tabular-nums text-zinc-500">
              {topology.nodes.length} nodes · {topology.edges.length} edges
            </span>
          </div>

          {stale && (
            <p className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-200">
              <AlertTriangle size={13} className="shrink-0" />
              Canvas structure changed after the last run. Re-run for a current verdict.
            </p>
          )}
          <p
            role="status"
            className={`mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-[11.5px] ${
              status.verified
                ? 'border-success/40 bg-success/10 text-success'
                : status.kind === 'failed'
                  ? 'border-danger/40 bg-danger/10 text-danger'
                  : 'border-zinc-800 bg-zinc-900/60 text-zinc-400'
            }`}
          >
            {status.verified ? <ShieldCheck size={13} /> : status.kind === 'failed' ? <XCircle size={13} /> : <Shield size={13} />}
            {status.message}
          </p>

          {results.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 px-4 py-10 text-center">
              <Shield size={22} className="mx-auto text-zinc-600" />
              <p className="mt-2 text-[13px] font-medium text-zinc-300">No attacks have been run yet</p>
              <p className="mx-auto mt-1 max-w-md text-[11.5px] leading-relaxed text-zinc-500">
                Run the seven profiles against the current canvas, then inspect the breach path, unprotected hops, and the exact controls that neutralize it.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7" aria-label="Attack profile results">
                {results.map((result) => {
                  const entry = ATTACK_PROFILES.find((item) => item.id === result.profileId);
                  const active = result.profileId === selectedProfileId;
                  const isBlocked = isAttackBlockedAfterMitigation(result);
                  return (
                    <button
                      key={result.profileId}
                      type="button"
                      onClick={() => setSelectedProfileId(result.profileId)}
                      aria-pressed={active}
                      className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        active ? 'border-brass/60 bg-brass/10' : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-700'
                      }`}
                    >
                      <span className="block truncate text-[11.5px] font-medium text-zinc-200">{entry?.title ?? result.profileId}</span>
                      <span className={`mt-1 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider ${isBlocked ? 'text-success' : 'text-danger'}`}>
                        {isBlocked ? <ShieldCheck size={11} /> : <XCircle size={11} />}
                        {isBlocked ? `blocked · ${result.blockedAt}` : 'compromised'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {currentResult && (
                <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]">
                  <div className="min-w-0 space-y-4">
                    <section className="rounded-xl border border-zinc-800 bg-zinc-900/30 px-3.5 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[13px] font-semibold text-zinc-100">{profile.title}</h3>
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider ${blocked ? STATUS_TONE.blocked : STATUS_TONE.compromised}`}>
                          {blocked ? <ShieldCheck size={12} /> : <AlertTriangle size={12} />}
                          {blocked ? `Blocked at ${currentResult.blockedAt}` : 'Compromised — no credited block'}
                        </span>
                      </div>
                      <p className="mt-2 text-[12px] leading-relaxed text-zinc-400">{profile.summary}</p>
                      <p className="mt-2 text-[11px] text-zinc-500">
                        Exact block status: <span className="font-mono text-zinc-300">{currentResult.blockedAt ?? 'null'}</span>
                        {' · '}verdict <span className="font-mono text-zinc-300">{currentResult.overall}</span>
                        {' · '}mitigation verified <span className="font-mono text-zinc-300">{String(blocked)}</span>
                      </p>
                    </section>

                    <section aria-label="Layer outcomes">
                      <h3 className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                        <Zap size={12} /> Layer-by-layer traversal
                      </h3>
                      <ol className="space-y-1.5">
                        {SECURITY_LAYERS.map((layer, index) => {
                          const outcome = currentResult.layers[index];
                          if (!outcome) return null;
                          return (
                            <li
                              key={layer.id}
                              data-layer={layer.id}
                              data-status={outcome.status}
                              className={`rounded-lg border px-3 py-2 ${STATUS_TONE[outcome.status] ?? STATUS_TONE['not-traversed']}`}
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[10px] opacity-70">{String(index + 1).padStart(2, '0')}</span>
                                <span className="text-[12px] font-semibold">{layer.title}</span>
                                <span className="text-[10px] uppercase tracking-wider opacity-80">{outcome.status.replace('-', ' ')}</span>
                                <span className={`ml-auto text-[10.5px] font-medium ${RISK_TONE[outcome.residualRisk] ?? 'text-zinc-500'}`}>
                                  residual {outcome.residualRisk}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] leading-relaxed opacity-85">{outcome.evidence}</p>
                            </li>
                          );
                        })}
                      </ol>
                    </section>

                    <section className="rounded-xl border border-zinc-800 bg-zinc-900/30 px-3.5 py-3">
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Payload &amp; trace inspector</h3>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2">
                        <div>
                          <p className="mb-1 text-[10px] uppercase tracking-wider text-zinc-600">Illustrative payload</p>
                          <pre className="overflow-x-auto rounded-lg border border-zinc-800 bg-ink/60 p-2 font-mono text-[10.5px] leading-relaxed text-amber-200/90">{profile.payload}</pre>
                        </div>
                        <div>
                          <p className="mb-1 text-[10px] uppercase tracking-wider text-zinc-600">Vulnerable shape → fix</p>
                          <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg border border-zinc-800 bg-ink/60 p-2 font-mono text-[10.5px] leading-relaxed text-sky-200/90">{profile.codePattern}</pre>
                        </div>
                      </div>
                      <ol className="mt-3 space-y-1" aria-label="Attack trace">
                        {currentResult.trace.map((line, index) => (
                          <li key={`${index}-${line}`} className="font-mono text-[10.5px] leading-relaxed text-zinc-400">{line}</li>
                        ))}
                      </ol>
                    </section>
                  </div>

                  <div className="min-w-0 space-y-4">
                    <section className="rounded-xl border border-zinc-800 bg-zinc-900/30 px-3.5 py-3">
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Blast radius ({currentResult.blastRadius.length})</h3>
                      {currentResult.blastRadius.length === 0 ? (
                        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-success"><CheckCircle2 size={12} /> No hop was reached.</p>
                      ) : (
                        <ul className="mt-2 space-y-1">
                          {currentResult.blastRadius.map((hop) => (
                            <li key={hop} className="truncate font-mono text-[10.5px] text-zinc-300" title={hop}>{hop}</li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section className="rounded-xl border border-zinc-800 bg-zinc-900/30 px-3.5 py-3">
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Unprotected hops ({unprotected.length})</h3>
                      {unprotected.length === 0 ? (
                        <p className="mt-2 text-[11.5px] text-zinc-500">No directed hop was traversed without a credited control.</p>
                      ) : (
                        <ul className="mt-2 space-y-1.5">
                          {unprotected.map((edge) => (
                            <li key={edge.id} className="rounded-md border border-danger/25 bg-danger/[0.06] px-2 py-1.5">
                              <span className="block truncate font-mono text-[10.5px] text-zinc-300" title={`${edge.fromLabel} → ${edge.toLabel}`}>
                                {edge.fromLabel} <span className="text-danger">→</span> {edge.toLabel}
                              </span>
                              <span className="text-[9.5px] text-zinc-600">edge {edge.id}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>

                    <section className="rounded-xl border border-zinc-800 bg-zinc-900/30 px-3.5 py-3">
                      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Required defenses</h3>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-zinc-600">
                        Toggle models a control that is not on the canvas; install places it on the traversal and re-runs the engine.
                      </p>
                      <ul className="mt-2 space-y-1.5">
                        {readiness.map((item) => (
                          <li key={item.id} className="rounded-lg border border-zinc-800 bg-ink/30 px-2 py-2">
                            <div className="flex items-start gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="text-[11.5px] font-medium text-zinc-200">{item.label}</p>
                                <p className="mt-0.5 text-[10px] leading-relaxed text-zinc-500">{item.description}</p>
                                <span className={`mt-1 inline-flex rounded-full border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${READINESS_TONE[item.status] ?? READINESS_TONE.missing}`}>
                                  {item.status}
                                </span>
                              </div>
                              <button
                                type="button"
                                disabled={item.status === 'on-path'}
                                onClick={() => toggleVirtualShield(item.id)}
                                aria-pressed={item.status === 'virtual'}
                                title={item.status === 'on-path' ? 'Already credited on the traversal' : `Model ${item.id} as a control placed in path order`}
                                className="shrink-0 rounded-md border border-zinc-700 px-2 py-1 text-[10px] font-semibold text-zinc-300 transition-colors hover:border-brass/60 hover:text-brass disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                {item.status === 'virtual' ? 'Remove' : 'Model'}
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        disabled={!currentResult || blocked}
                        onClick={() => void applyDefenses()}
                        className="mt-3 flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-[11.5px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {blocked ? <ShieldCheck size={13} /> : <RotateCcw size={13} />}
                        {blocked ? 'Neutralized — no install needed' : 'Apply verified defenses to canvas'}
                      </button>
                    </section>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <footer className="shrink-0 border-t border-zinc-800/80 bg-zinc-950/90 px-5 py-2.5 text-[10.5px] leading-relaxed text-zinc-500">
          Demo model only: verdicts describe structural control placement on a directed path. They are not exploit verification, a vulnerability scan, or a substitute for an authorized penetration test.
        </footer>
      </motion.div>
    </div>
  );
}
