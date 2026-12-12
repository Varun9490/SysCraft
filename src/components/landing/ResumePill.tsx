'use client';

import Link from "next/link";
import { useEffect } from "react";
import { findBlogSummaryById, findLessonSummaryById } from "@/data/platformCatalog";
import { useLearnerPlatformStore } from "@/store/useLearnerPlatformStore";

/**
 * Server HTML never contains this pill: the store starts with `resume: null`
 * and `hydrated: false`. Once hydrated, the saved id resolves synchronously
 * against the lightweight catalog, so the full narrative registry never enters
 * the landing bundle. An unknown lesson id still falls back to the canonical
 * `/paths?resume=<id>` query, which the paths index resolves on the client.
 */
export function ResumePill() {
  const hydrate = useLearnerPlatformStore((state) => state.hydrate);
  const hydrated = useLearnerPlatformStore((state) => state.hydrated);
  const resume = useLearnerPlatformStore((state) => state.resume);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  if (!hydrated || !resume) return null;

  const href = resume.kind === "lesson"
    ? findLessonSummaryById(resume.id)?.href ?? `/paths?resume=${encodeURIComponent(resume.id)}`
    : findBlogSummaryById(resume.id)?.href ?? `/blogs/${resume.id}`;

  return (
    <Link
      href={href}
      className="group inline-flex max-w-full items-center gap-2.5 border-b border-line-strong py-1.5 text-[12px] text-content-secondary transition-colors hover:border-brass/60 hover:text-content"
    >
      <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-brass">Resume</span>
      <span className="h-3 w-px bg-line-strong" aria-hidden="true" />
      <span className="truncate">{resume.kind === "blog" ? "Article" : "Lesson"}</span>
      <span
        className="shrink-0 text-[11px] text-content-tertiary transition-[transform,color] duration-300 group-hover:translate-x-0.5 group-hover:text-brass"
        aria-hidden="true"
      >
        →
      </span>
    </Link>
  );
}
