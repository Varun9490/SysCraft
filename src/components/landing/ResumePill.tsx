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
      className="group inline-flex max-w-full items-center gap-2 rounded-full border border-line-strong bg-app-raised/50 py-1.5 pl-3 pr-1.5 text-[12px] text-content-secondary transition-colors hover:border-brass/50 hover:text-content"
    >
      <span className="font-medium text-brass">Resume</span>
      <span className="h-3 w-px bg-line-strong" aria-hidden="true" />
      <span>{resume.kind === "blog" ? "Article" : "Lesson"}</span>
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line-strong text-[10px] text-content-tertiary transition-colors group-hover:border-brass/50 group-hover:text-brass" aria-hidden="true">
        →
      </span>
    </Link>
  );
}
