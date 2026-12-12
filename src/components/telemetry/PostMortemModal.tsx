'use client';

import { useMemo, useState } from "react";
import { ClipboardCopy, Download, FileText, X } from "@/components/ui/icons";
import { buildPostMortemReport } from "@/engine/postmortem";
import { useCanvasStore } from "@/store/useCanvasStore";
import { useSimStore } from "@/store/useSimStore";

/** Auto-generated synthetic blameless report from the typed DVR ring. */
interface PostMortemModalProps {
  open: boolean;
  onClose: () => void;
}

function PostMortemBody({ onClose }: { onClose: () => void }) {
  const frames = useSimStore((s) => s.frames);
  const nodes = useCanvasStore((s) => s.nodes);
  const [copied, setCopied] = useState(false);

  const report = useMemo(() => {
    const labels = new Map(nodes.map((node) => [node.id, String(node.data.label ?? node.id)]));
    return buildPostMortemReport(frames, labels);
  }, [frames, nodes]);

  const download = () => {
    if (!report) return;
    try {
      const blob = new Blob([report.markdown], { type: "text/markdown" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `synthetic-postmortem-t${report.peakTick}.md`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      /* download unavailable */
    }
  };

  const copy = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div
      className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-950 p-4 shadow-2xl"
      onClick={(event) => event.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-label="Synthetic post-mortem report"
    >
      <div className="mb-3 flex items-center gap-2">
        <FileText size={16} className="text-zinc-300" />
        <h3 className="text-base font-bold text-zinc-50">Synthetic blameless post-mortem</h3>
        <button onClick={copy} className="ml-auto flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800">
          <ClipboardCopy size={13} /> {copied ? "Copied" : "Copy MD"}
        </button>
        <button onClick={download} className="flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800">
          <Download size={13} /> .md
        </button>
        <button onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 hover:bg-zinc-800" aria-label="Close post-mortem">
          <X size={16} />
        </button>
      </div>
      <p className="mb-3 rounded border border-amber-500/20 bg-amber-500/5 px-2 py-1.5 text-[11px] text-amber-200/80">
        Demo model, not a benchmark. This is a synthetic report generated from simulated traces, packets, and telemetry.
      </p>
      {!report ? (
        <p className="rounded-md border border-zinc-800 bg-zinc-900/60 p-4 text-xs text-zinc-400">
          No DVR frames yet. Run the simulation (optionally with chaos injected) to generate a synthetic report.
        </p>
      ) : (
        <pre className="whitespace-pre-wrap rounded-md border border-zinc-800 bg-zinc-900/60 p-3 font-mono text-[11px] leading-relaxed text-zinc-200">
          {report.markdown}
        </pre>
      )}
    </div>
  );
}

export function PostMortemModal({ open, onClose }: PostMortemModalProps) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/75 p-3" onClick={onClose}>
      <PostMortemBody onClose={onClose} />
    </div>
  );
}
