import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { BLOGS, TRACKS } from "@/content/platform/registry";
import { CANVAS_ACTIONS } from "@/components/platform/shell/canvasActions";
import {
  BLOG_ROUTES,
  TRACK_ROUTES,
  hrefFromSlug,
} from "@/components/platform/shell/platformRoutes";
import { SEARCH_GROUPS } from "@/components/platform/shell/searchCatalog";
import { SECURITY_PRACTICES } from "@/data/securityPractices";
import { GUIDED_LABS } from "@/data/guidedLabs";
import {
  BLOG_SUMMARIES,
  CATALOG_COUNTS,
  LAB_SUMMARIES,
  LESSON_SUMMARIES,
  PRIMITIVE_SUMMARIES,
  SECURITY_SUMMARIES,
  TOOL_SUMMARIES,
  TRACK_SUMMARIES,
  findBlogSummaryById,
  findLessonSummaryById,
  parseResumeLessonId,
  resolveResumeHref,
} from "@/data/platformCatalog";
import { SEED_RESOURCES } from "@/data/seedResources";

/**
 * The lightweight projection is a hand-maintained mirror by design: keeping it
 * dependency-free is what removes the full curriculum from the shared client
 * graph. These pure tests are the guard rail — any id, count, or href that
 * drifts from the authoritative registries fails here.
 */

const FULL_LESSONS = TRACKS.flatMap((track) =>
  track.lessons.map((lesson) => ({
    id: lesson.id,
    slug: lesson.slug,
    trackId: lesson.trackId,
    trackSlug: track.slug,
    title: lesson.title,
    minutes: lesson.minutes,
  })),
);

function searchEntries(type: string) {
  const groups = SEARCH_GROUPS.filter((entry) => entry.type === type);
  expect(groups.length, `missing ${type} search group`).toBeGreaterThan(0);
  return groups.flatMap((group) => [...group.entries]);
}

describe("lightweight catalog matches the full registries", () => {
  it("mirrors every track id, slug, title, accent, summary, lesson list, and duration", () => {
    expect(TRACK_SUMMARIES.map((track) => track.id)).toEqual(TRACKS.map((track) => track.id));
    expect(TRACK_SUMMARIES.map((track) => track.slug)).toEqual(TRACKS.map((track) => track.slug));
    expect(TRACK_SUMMARIES.map((track) => track.title)).toEqual(TRACKS.map((track) => track.title));
    expect(TRACK_SUMMARIES.map((track) => track.shortTitle.length > 0)).toEqual(
      TRACKS.map(() => true),
    );
    expect(TRACK_SUMMARIES.map((track) => track.summary)).toEqual(TRACKS.map((track) => track.summary));
    expect(TRACK_SUMMARIES.map((track) => track.accent)).toEqual(TRACKS.map((track) => track.accent));
    expect(TRACK_SUMMARIES.map((track) => track.href)).toEqual(
      TRACKS.map((track) => `/paths/${track.slug}`),
    );
    expect(TRACK_SUMMARIES.map((track) => track.lessonIds)).toEqual(
      TRACKS.map((track) => track.lessons.map((lesson) => lesson.id)),
    );
    expect(TRACK_SUMMARIES.map((track) => track.minutes)).toEqual(
      TRACKS.map((track) => track.lessons.reduce((total, lesson) => total + lesson.minutes, 0)),
    );
  });

  it("mirrors all 53 active lessons, including canonical hrefs", () => {
    expect(LESSON_SUMMARIES).toHaveLength(53);
    expect(LESSON_SUMMARIES.map((lesson) => lesson.id)).toEqual(FULL_LESSONS.map((lesson) => lesson.id));
    expect(LESSON_SUMMARIES.map((lesson) => lesson.slug)).toEqual(FULL_LESSONS.map((lesson) => lesson.slug));
    expect(LESSON_SUMMARIES.map((lesson) => lesson.trackId)).toEqual(
      FULL_LESSONS.map((lesson) => lesson.trackId),
    );
    expect(LESSON_SUMMARIES.map((lesson) => lesson.title)).toEqual(
      FULL_LESSONS.map((lesson) => lesson.title),
    );
    expect(LESSON_SUMMARIES.map((lesson) => lesson.minutes)).toEqual(
      FULL_LESSONS.map((lesson) => lesson.minutes),
    );
    expect(LESSON_SUMMARIES.map((lesson) => lesson.href)).toEqual(
      FULL_LESSONS.map((lesson) => `/paths/${lesson.trackSlug}/${lesson.slug}`),
    );
  });

  it("resolves every saved lesson id to a canonical path", () => {
    for (const lesson of FULL_LESSONS) {
      expect(findLessonSummaryById(lesson.id)?.href).toBe(
        `/paths/${lesson.trackSlug}/${lesson.slug}`,
      );
    }
    expect(findLessonSummaryById("not-a-lesson")).toBeUndefined();
  });

  it("mirrors all 8 blogs and their hrefs", () => {
    expect(BLOG_SUMMARIES.map((blog) => blog.id)).toEqual(BLOGS.map((blog) => blog.id));
    expect(BLOG_SUMMARIES.map((blog) => blog.slug)).toEqual(BLOGS.map((blog) => blog.slug));
    expect(BLOG_SUMMARIES.map((blog) => blog.title)).toEqual(BLOGS.map((blog) => blog.title));
    expect(BLOG_SUMMARIES.map((blog) => blog.href)).toEqual(
      BLOGS.map((blog) => `/blogs/${blog.slug}`),
    );
    for (const blog of BLOGS) {
      expect(findBlogSummaryById(blog.id)?.href).toBe(`/blogs/${blog.slug}`);
    }
  });

  it("mirrors all 16 guided labs and their hrefs", () => {
    expect(LAB_SUMMARIES.map((lab) => lab.id)).toEqual(GUIDED_LABS.map((lab) => lab.id));
    expect(LAB_SUMMARIES.map((lab) => lab.title)).toEqual(GUIDED_LABS.map((lab) => lab.title));
    expect(LAB_SUMMARIES.map((lab) => lab.href)).toEqual(
      GUIDED_LABS.map((lab) => `/labs/${lab.id}`),
    );
  });

  it("mirrors all 48 canvas primitives and their add-to-canvas hrefs", () => {
    expect(SEED_RESOURCES).toHaveLength(48);
    expect(PRIMITIVE_SUMMARIES.map((primitive) => primitive.id)).toEqual(
      SEED_RESOURCES.map((resource) => resource.id),
    );
    expect(PRIMITIVE_SUMMARIES.map((primitive) => primitive.name)).toEqual(
      SEED_RESOURCES.map((resource) => resource.name),
    );
    expect(PRIMITIVE_SUMMARIES.map((primitive) => primitive.category)).toEqual(
      SEED_RESOURCES.map((resource) => resource.category),
    );
    expect(PRIMITIVE_SUMMARIES.map((primitive) => primitive.href)).toEqual(
      SEED_RESOURCES.map((resource) => `/canvas?add=${encodeURIComponent(resource.id)}`),
    );
  });

  it("mirrors the security practice ids and numbers", () => {
    expect(SECURITY_SUMMARIES.map((practice) => practice.id)).toEqual(
      SECURITY_PRACTICES.map((practice) => practice.id),
    );
    expect(SECURITY_SUMMARIES.map((practice) => practice.number)).toEqual(
      SECURITY_PRACTICES.map((practice) => practice.number),
    );
    expect(SECURITY_SUMMARIES.every((practice) => practice.href === "/security")).toBe(true);
  });

  it("keeps tool hrefs aligned with the palette tool group", () => {
    const tools = searchEntries("tool");
    expect(tools.map((entry) => entry.id)).toEqual(TOOL_SUMMARIES.map((tool) => `tool:${tool.id}`));
    expect(tools.map((entry) => entry.label)).toEqual(TOOL_SUMMARIES.map((tool) => tool.title));
    expect(tools.map((entry) => entry.href)).toEqual(TOOL_SUMMARIES.map((tool) => tool.href));
    for (const tool of TOOL_SUMMARIES) {
      expect(tool.href.startsWith("/tools#")).toBe(true);
    }
  });

  it("derives every advertised count from the same summaries", () => {
    expect(CATALOG_COUNTS).toEqual({
      tracks: TRACKS.length,
      lessons: TRACKS.reduce((total, track) => total + track.lessons.length, 0),
      blogs: BLOGS.length,
      labs: GUIDED_LABS.length,
      tools: TOOL_SUMMARIES.length,
      primitives: SEED_RESOURCES.length,
      securityPractices: SECURITY_PRACTICES.length,
    });
    expect(CATALOG_COUNTS).toEqual({
      tracks: 7,
      lessons: 53,
      blogs: 8,
      labs: 16,
      tools: 5,
      primitives: 48,
      securityPractices: 10,
    });
  });
});

describe("command palette coverage stays complete and light", () => {
  it("indexes every track, lesson, blog, and lab exactly once", () => {
    expect(searchEntries("track").map((entry) => entry.id)).toEqual(
      TRACK_SUMMARIES.map((track) => `track:${track.slug}`),
    );
    expect(searchEntries("lesson").map((entry) => entry.id)).toEqual(
      LESSON_SUMMARIES.map((lesson) => `lesson:${lesson.trackId}:${lesson.slug}`),
    );
    expect(searchEntries("blog").map((entry) => entry.id)).toEqual(
      BLOG_SUMMARIES.map((blog) => `blog:${blog.slug}`),
    );
    expect(searchEntries("lab").map((entry) => entry.id)).toEqual(
      LAB_SUMMARIES.map((lab) => `lab:${lab.id}`),
    );
  });

  it("uses catalog hrefs for indexed content destinations", () => {
    expect(searchEntries("track").map((entry) => entry.href)).toEqual(
      TRACK_SUMMARIES.map((track) => track.href),
    );
    expect(searchEntries("lesson").map((entry) => entry.href)).toEqual(
      LESSON_SUMMARIES.map((lesson) => lesson.href),
    );
    expect(searchEntries("blog").map((entry) => entry.href)).toEqual(
      BLOG_SUMMARIES.map((blog) => blog.href),
    );
    expect(searchEntries("lab").map((entry) => entry.href)).toEqual(
      LAB_SUMMARIES.map((lab) => lab.href),
    );
  });

  it("includes the searchIndex resources, security practices, and canvas actions", () => {
    expect(searchEntries("resource").map((entry) => entry.id)).toEqual(
      PRIMITIVE_SUMMARIES.map((primitive) => `resource:${primitive.id}`),
    );
    expect(searchEntries("resource").map((entry) => entry.href)).toEqual(
      PRIMITIVE_SUMMARIES.map((primitive) => primitive.href),
    );
    expect(searchEntries("security").map((entry) => entry.id)).toEqual(
      SECURITY_SUMMARIES.map((practice) => `security:${practice.id}`),
    );
    expect(searchEntries("action").map((entry) => entry.id)).toEqual(
      CANVAS_ACTIONS.map((action) => `action:${action.id}`),
    );
    expect(searchEntries("action").map((entry) => entry.href)).toEqual(
      CANVAS_ACTIONS.map((action) => `/canvas?action=${encodeURIComponent(action.id)}`),
    );
  });

  it("resolves shared route helpers from the same ids", () => {
    expect(TRACK_ROUTES.map((route) => route.href)).toEqual(
      TRACK_SUMMARIES.map((track) => track.href),
    );
    expect(BLOG_ROUTES.map((route) => route.href)).toEqual(
      BLOG_SUMMARIES.map((blog) => blog.href),
    );
    for (const lesson of LESSON_SUMMARIES) {
      expect(hrefFromSlug(lesson.slug)).toBe(lesson.href);
    }
    for (const lab of LAB_SUMMARIES) {
      expect(hrefFromSlug(lab.id)).toBe(lab.href);
    }
  });
});

describe("resume query resolution is local and deterministic", () => {
  it("parses only well-formed resume parameters", () => {
    expect(parseResumeLessonId("?resume=single-server")).toBe("single-server");
    expect(parseResumeLessonId("resume=single-server")).toBe("single-server");
    expect(parseResumeLessonId("?foo=bar&resume=ai-security")).toBe("ai-security");
    expect(parseResumeLessonId("?foo=bar")).toBeNull();
    expect(parseResumeLessonId("")).toBeNull();
  });

  it("resolves every catalog lesson id and ignores unknown ids", () => {
    for (const lesson of LESSON_SUMMARIES) {
      expect(resolveResumeHref(`?resume=${encodeURIComponent(lesson.id)}`)).toBe(lesson.href);
    }
    expect(resolveResumeHref("?resume=not-a-lesson")).toBeNull();
  });
});

describe("learner storage stays decoupled from the full curriculum", () => {
  it("imports the lightweight catalog instead of the narrative registry", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/learning/platform/storage.ts"),
      "utf8",
    );
    expect(source).toContain('from "@/data/platformCatalog"');
    expect(source).not.toContain('from "@/content/platform/registry"');
  });
});
