'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  ClipboardCopy,
  Download,
  GitBranch,
  Play,
  Share,
} from '@/components/ui/icons';
import { SEED_RESOURCES } from '@/data/seedResources';
import { getCustomResource } from '@/store/customResourceRegistry';
import {
  buildSceneFileJson,
  decodeSceneShare,
  SHARE_PRIVACY_WARNING,
  withSharePrivacyWarning,
} from '@/store/canvasPersistence';
import {
  useCanvasStore,
  type CanvasFlowEdge,
  type CanvasFlowNode,
} from '@/store/useCanvasStore';

/**
 * Share viewer (/s). The whole topology travels inside the URL fragment as an
 * lz-string payload — nothing is uploaded, nothing is stored server-side, and
 * links stay under a hard ~32 KB budget. Preview and import both go through
 * the same bounded codec used by the canvas Share button.
 *
 * Opening a link is always non-destructive to the sender: "Open as copy"
 * replaces the *viewer's* canvas (undo-able) and never writes back anywhere.
 */

const resourceNameById = new Map(SEED_RESOURCES.map((r) => [r.id, r.name]));
const resourceCategoryById = new Map(SEED_RESOURCES.map((r) => [r.id, r.category]));

export function ShareViewer() {
  const router = useRouter();
  const [payload, setPayload] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState(false);

  const readHash = useCallback(() => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash.replace(/^#/, '');
    setPayload(hash);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mount-only read of the initial URL hash; later changes arrive via the listener.
    readHash();
    window.addEventListener('hashchange', readHash);
    return () => window.removeEventListener('hashchange', readHash);
  }, [readHash]);

  const decoded = useMemo(() => decodeSceneShare(payload ?? ''), [payload]);
  const scene = decoded.scene;
  const error = decoded.ok ? null : (decoded.reason ?? null);
  const isOversize = Boolean(error && /larger|too large|JSON file|limit/i.test(error));

  const nodeLabel = useMemo(() => {
    const map = new Map<string, string>();
    for (const node of scene?.nodes ?? []) map.set(node.id, String(node.data.label ?? node.id));
    return map;
  }, [scene]);

  const nodes = useMemo(() => [...(scene?.nodes ?? [])].sort((a, b) => a.id.localeCompare(b.id)), [scene]);
  const edges = useMemo(
    () => [...(scene?.edges ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    [scene],
  );

  const openAsCopy = useCallback(() => {
    if (!decoded.ok || !decoded.scene) return;
    const store = useCanvasStore.getState();
    store.replaceTopology(decoded.scene.nodes as CanvasFlowNode[], decoded.scene.edges as CanvasFlowEdge[]);
    store.setSceneName(decoded.name ?? 'Shared design');
    // Restore the sender's view settings through the store setters; v1 links
    // omit them and fall back to smoothstep / level 2.
    store.setEdgeStyle(decoded.edgeStyle ?? 'smoothstep');
    store.setSemanticZoomLevel(decoded.semanticZoomLevel ?? 2);
    router.push('/canvas');
  }, [decoded, router]);

  const copyLink = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard blocked — the URL bar still works */
    }
  }, []);

  const downloadJson = useCallback(() => {
    if (!scene) return;
    const blob = new Blob([buildSceneFileJson(scene)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${(decoded.name ?? 'shared-design').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.syscraft.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [scene, decoded.name]);

  const downloadPastedJson = useCallback(() => {
    if (!pasted.trim().startsWith('{')) return;
    const blob = new Blob([pasted.trim()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'shared-design.syscraft.json';
    anchor.click();
    URL.revokeObjectURL(url);
  }, [pasted]);

  const applyPasted = useCallback(() => {
    const text = pasted.trim();
    if (text.length === 0) return;
    const idx = text.indexOf('#');
    const fragment = idx >= 0 ? text.slice(idx + 1) : text;
    // Raw JSON and oversized fragments both go through the bounded codec,
    // which surfaces the honest JSON fallback message when needed.
    setPayload(fragment);
    setPasted('');
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${fragment}`);
    }
  }, [pasted]);

  return (
    <div className="mx-auto max-w-4xl">
      <header className="mb-8">
        <p className="text-[11px] font-semibold tracking-[0.2em] text-sky-400/80">SHARED DESIGN</p>
        <h1 className="mt-2 flex items-center gap-3 font-display text-3xl font-semibold text-zinc-100">
          <Share className="h-7 w-7 text-sky-400" aria-hidden />
          A design, carried entirely in the link
        </h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-400">
          SysCraft share links compress the full topology into the URL fragment — no account, no upload, no expiry.
          Large scenes fall back to a .syscraft.json file. Open a copy in your own canvas to simulate it, run the
          Design Doctor on it, or fork it into something new.
        </p>
        <p
          role="note"
          className="mt-3 max-w-2xl rounded-lg border border-amber-500/40 bg-amber-500/[0.06] px-3 py-2 text-[12px] font-medium leading-relaxed text-amber-200"
        >
          {SHARE_PRIVACY_WARNING}
        </p>
        {copied && (
          <p role="status" className="mt-2 text-[11.5px] text-amber-200/90">
            {withSharePrivacyWarning('Share link copied.')}
          </p>
        )}
      </header>

      {payload === null ? (
        <p className="text-sm text-zinc-500">Reading the link…</p>
      ) : error ? (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-500/[0.06] p-5" role="alert">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-amber-300">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            This link didn&apos;t decode
          </h2>
          <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-400">{error}</p>
          {isOversize && (
            <p className="mt-2 text-[12px] leading-relaxed text-zinc-500">
              JSON fallback: paste the full <code className="rounded bg-zinc-900 px-1">.syscraft.json</code> text below
              to save it as a file, then import it from the canvas Tools menu. Custom resources are never embedded —
              author them locally to simulate a shared design.
            </p>
          )}
          <p className="mt-2 text-[12px] text-zinc-500">
            You can paste the raw link or payload below and try again.
          </p>
        </section>
      ) : scene ? (
        <>
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-[12px] text-zinc-400">
                <span className="rounded-full border border-zinc-700 px-3 py-1 font-mono">{nodes.length} nodes</span>
                <span className="rounded-full border border-zinc-700 px-3 py-1 font-mono">{edges.length} edges</span>
                <span className="rounded-full border border-zinc-700 px-3 py-1 font-mono">
                  {((payload?.length ?? 0) / 1024).toFixed(1)} KB link
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openAsCopy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-[13px] font-semibold text-zinc-950 transition hover:bg-sky-400"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden />
                  Open as copy in Canvas
                </button>
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3.5 py-2 text-[13px] text-zinc-200 transition hover:border-zinc-500"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" aria-hidden />
                  {copied ? 'Copied' : 'Copy link'}
                </button>
                <button
                  type="button"
                  onClick={downloadJson}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3.5 py-2 text-[13px] text-zinc-200 transition hover:border-zinc-500"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  .syscraft.json
                </button>
              </div>
            </div>
            <p className="mt-3 text-[11.5px] leading-relaxed text-zinc-500">
              Opening as a copy replaces your current canvas — <kbd className="rounded border border-zinc-700 px-1">Ctrl/⌘ Z</kbd>{' '}
              puts it back, and the original share is never modified.
            </p>

            {decoded.warnings.length > 0 && (
              <div className="mt-3 rounded-lg border border-sky-500/30 bg-sky-500/[0.06] px-3 py-2" role="note">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-sky-300">Custom-resource policy</p>
                {decoded.warnings.map((warning, index) => (
                  <p key={`${index}-${warning}`} className="mt-1 text-[11.5px] leading-relaxed text-zinc-400">{warning}</p>
                ))}
              </div>
            )}

            <div className="mt-5 grid gap-6 lg:grid-cols-2">
              <div>
                <h2 className="text-[11px] font-semibold tracking-[0.18em] text-zinc-500">COMPONENTS</h2>
                <ul className="mt-3 space-y-1.5">
                  {nodes.map((node) => {
                    const resourceId = String(node.data.resourceId ?? '');
                    const customDefinition = getCustomResource(resourceId);
                    return (
                      <li key={node.id} className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800/80 bg-zinc-900/30 px-3 py-2">
                        <span className="min-w-0">
                          <span className="block truncate text-[12.5px] text-zinc-200">{String(node.data.label ?? node.id)}</span>
                          <span className="block text-[10.5px] text-zinc-600">
                            {resourceNameById.get(resourceId) ?? customDefinition?.name ?? resourceId}
                            {(resourceCategoryById.get(resourceId) ?? customDefinition?.category) ? ` · ${resourceCategoryById.get(resourceId) ?? customDefinition?.category}` : ''}
                          </span>
                        </span>
                        <code className="shrink-0 text-[10px] text-zinc-600">{resourceId}</code>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div>
                <h2 className="text-[11px] font-semibold tracking-[0.18em] text-zinc-500">CONNECTIONS</h2>
                {edges.length === 0 ? (
                  <p className="mt-3 text-[12px] text-zinc-500">No edges — every component stands alone.</p>
                ) : (
                  <ol className="mt-3 space-y-1.5">
                    {edges.map((edge) => (
                      <li key={edge.id} className="flex items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/30 px-3 py-2 text-[12px] text-zinc-300">
                        <GitBranch className="h-3.5 w-3.5 shrink-0 text-zinc-600" aria-hidden />
                        <span className="truncate">{nodeLabel.get(edge.source) ?? edge.source}</span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-sky-500" aria-hidden />
                        <span className="truncate">{nodeLabel.get(edge.target) ?? edge.target}</span>
                      </li>
                    ))}
                  </ol>
                )}
                <p className="mt-4 text-[11.5px] leading-relaxed text-zinc-600">
                  Want to rebuild this from scratch instead? The{' '}
                  <Link href="/flowchart" className="text-sky-400 hover:text-sky-300">
                    design flowchart
                  </Link>{' '}
                  walks the same patterns question by question.
                </p>
              </div>
            </div>
          </section>
        </>
      ) : (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
          <h2 className="text-[13px] font-semibold text-zinc-100">No payload in this link</h2>
          <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-500">
            Share links look like <code className="rounded bg-zinc-900 px-1 py-0.5 text-[11px] text-zinc-400">/s#N4Ig…</code>{' '}
            — grab one from the Share button on the canvas or from any flowchart preset.
          </p>
        </section>
      )}

      {payload !== null && (
        <section className="mt-6 rounded-2xl border border-zinc-800/70 bg-zinc-900/20 p-5">
          <label className="block">
            <span className="text-[12px] font-medium text-zinc-300">Open a link or paste a payload</span>
            <span className="mt-0.5 block text-[11.5px] text-zinc-500">
              Paste a full share URL, just the fragment after the #, or raw scene JSON — all work.
            </span>
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={3}
              placeholder="https://…/s#N4Ig… or { &quot;format&quot;: … }"
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-[12px] text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
            />
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={applyPasted}
              disabled={pasted.trim().length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-[13px] font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Share className="h-3.5 w-3.5" aria-hidden />
              Load payload
            </button>
            {pasted.trim().startsWith('{') && (
              <button
                type="button"
                onClick={downloadPastedJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3.5 py-2 text-[13px] text-zinc-200 transition hover:border-zinc-500"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                Save pasted JSON
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
