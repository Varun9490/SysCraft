"use client";

import { create } from "zustand";
import { defaultSettings, SEED_ARTICLES } from "@/data/catchup";
import {
  loadAll,
  removeCard,
  saveAttempt,
  saveCard,
  saveArticles,
  saveFeedPosts,
  saveSettings,
  saveSrs,
} from "@/lib/catchup/db";
import { haptic, scheduleDailyReminder } from "@/lib/catchup/native";
import { fetchAllFeeds } from "@/lib/catchup/rss";
import {
  createSrsRecord,
  isDue,
  masteryPercent,
  scheduleReview,
  type SrsGrade,
} from "@/lib/catchup/srs";
import {
  DIFFICULTIES,
  SYSTEM_DOMAINS,
  type AppSettings,
  type Article,
  type CardRecord,
  type FeedSource,
  type MasteryDomainStat,
  type QuizAttempt,
  type QuizQuestion,
  type RawFeedPost,
  type SrsRecord,
  type SystemDomain,
} from "@/types/catchup";

export type CatchUpTab = "catchup" | "library" | "quiz" | "settings";

export interface LastAction {
  type: "learned" | "saved" | "undo";
  articleId: string;
}

export interface CatchUpState {
  articles: Article[];
  cards: Record<string, CardRecord>;
  attempts: QuizAttempt[];
  srs: Record<string, SrsRecord>;
  settings: AppSettings;
  feedPosts: RawFeedPost[];
  hydrated: boolean;
  activeTab: CatchUpTab;
  filterDomain: SystemDomain | "All";
  quizQueue: QuizQuestion[];
  quizIndex: number;
  lastAction: LastAction | null;

  hydrate: () => Promise<void>;
  setActiveTab: (tab: CatchUpTab) => void;
  setFilterDomain: (domain: SystemDomain | "All") => void;
  swipe: (articleId: string, direction: "right" | "left") => void;
  undoSwipe: () => void;
  markLearned: (articleId: string) => void;
  saveArticle: (articleId: string) => void;
  setNotes: (articleId: string, notes: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  updateAi: (patch: Partial<AppSettings["ai"]>) => void;
  updateReminders: (patch: Partial<AppSettings["reminders"]>) => void;
  toggleFeed: (id: string) => void;
  addFeed: (url: string, name: string) => void;
  removeFeed: (id: string) => void;
  syncFeeds: () => Promise<number>;
  ingestArticle: (article: Article) => void;
  startQuiz: (limit?: number) => void;
  answerQuestion: (
    question: QuizQuestion,
    chosenId: string,
    confidence: "shaky" | "solid",
  ) => { correct: boolean; explanation: string };
  nextQuestion: () => void;
  previousQuestion: () => void;
  resetDeck: () => void;
  recordStudyDay: () => void;
}

function todayKey(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function gradeFor(correct: boolean, confidence: "shaky" | "solid"): SrsGrade {
  if (!correct) return "again";
  return confidence === "solid" ? "easy" : "good";
}

export const useCatchUpStore = create<CatchUpState>()((set, get) => ({
  articles: SEED_ARTICLES,
  cards: {},
  attempts: [],
  srs: {},
  settings: defaultSettings(),
  feedPosts: [],
  hydrated: false,
  activeTab: "catchup",
  filterDomain: "All",
  quizQueue: [],
  quizIndex: 0,
  lastAction: null,

  hydrate: async () => {
    if (get().hydrated) return;
    const snap = await loadAll();
    const storedArticles = snap.articles.filter(
      (a) => !SEED_ARTICLES.some((s) => s.id === a.id),
    );
    const settings: AppSettings = {
      ...defaultSettings(),
      ...(snap.settings ?? {}),
      ai: { ...defaultSettings().ai, ...(snap.settings?.ai ?? {}) },
      reminders: {
        ...defaultSettings().reminders,
        ...(snap.settings?.reminders ?? {}),
      },
      streak: { ...defaultSettings().streak, ...(snap.settings?.streak ?? {}) },
      feeds: snap.settings?.feeds?.length
        ? snap.settings.feeds
        : defaultSettings().feeds,
    };
    set({
      articles: [...SEED_ARTICLES, ...storedArticles],
      cards: Object.fromEntries(snap.cards.map((c) => [c.articleId, c])),
      attempts: snap.attempts,
      srs: Object.fromEntries(snap.srs.map((s) => [s.concept, s])),
      settings,
      feedPosts: snap.feedPosts,
      hydrated: true,
    });
    void saveSettings(settings);
  },

  setActiveTab: (tab) => set({ activeTab: tab }),
  setFilterDomain: (domain) => set({ filterDomain: domain }),

  swipe: (articleId, direction) => {
    const state = get();
    const previous = state.cards[articleId];
    const status = direction === "right" ? "learned" : "saved";
    const card: CardRecord = {
      articleId,
      status,
      updatedAt: Date.now(),
      notes: previous?.notes ?? "",
      reviewCount:
        status === "learned" ? (previous?.reviewCount ?? 0) + 1 : previous?.reviewCount ?? 0,
    };
    set({
      cards: { ...state.cards, [articleId]: card },
      lastAction: { type: status === "learned" ? "learned" : "saved", articleId },
    });
    void saveCard(card);
    void haptic(status === "learned" ? "notificationSuccess" : "selection");

    if (status === "learned") {
      const article = state.articles.find((a) => a.id === articleId);
      if (article) {
        const nextSrs = { ...get().srs };
        article.quizzes.forEach((q) => {
          if (!nextSrs[q.concept]) {
            nextSrs[q.concept] = createSrsRecord(q.concept, q.domain, articleId);
          }
        });
        set({ srs: nextSrs });
        void saveSrs(Object.values(nextSrs));
      }
      get().recordStudyDay();
    }
  },

  undoSwipe: () => {
    const action = get().lastAction;
    if (!action) return;
    const cards = { ...get().cards };
    delete cards[action.articleId];
    const srs = Object.fromEntries(
      Object.entries(get().srs).filter(([, r]) => r.articleId !== action.articleId),
    );
    set({ cards, srs, lastAction: null });
    void removeCard(action.articleId);
    void saveSrs(Object.values(srs));
    void haptic("impactLight");
  },

  markLearned: (articleId) => get().swipe(articleId, "right"),
  saveArticle: (articleId) => get().swipe(articleId, "left"),

  setNotes: (articleId, notes) => {
    const state = get();
    const previous = state.cards[articleId];
    const card: CardRecord = previous ?? {
      articleId,
      status: "saved",
      updatedAt: Date.now(),
      notes: "",
      reviewCount: 0,
    };
    const updated = { ...card, notes, updatedAt: Date.now() };
    set({ cards: { ...state.cards, [articleId]: updated } });
    void saveCard(updated);
  },

  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    void saveSettings(settings);
  },

  updateAi: (patch) => {
    const settings = { ...get().settings, ai: { ...get().settings.ai, ...patch } };
    set({ settings });
    void saveSettings(settings);
  },

  updateReminders: (patch) => {
    const settings = {
      ...get().settings,
      reminders: { ...get().settings.reminders, ...patch },
    };
    set({ settings });
    void saveSettings(settings);
    void scheduleDailyReminder(
      settings.reminders.dailyTime,
      settings.reminders.dailyEnabled,
    );
  },

  toggleFeed: (id) => {
    const feeds = get().settings.feeds.map((f) =>
      f.id === id ? { ...f, enabled: !f.enabled } : f,
    );
    get().updateSettings({ feeds });
  },

  addFeed: (url, name) => {
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean)) return;
    const feed: FeedSource = {
      id: `custom-${Date.now().toString(36)}`,
      name: name.trim() || new URL(clean).hostname,
      url: clean,
      enabled: true,
      builtin: false,
    };
    get().updateSettings({ feeds: [...get().settings.feeds, feed] });
  },

  removeFeed: (id) => {
    get().updateSettings({
      feeds: get().settings.feeds.filter((f) => f.id !== id || f.builtin),
    });
  },

  syncFeeds: async () => {
    const sources = get().settings.feeds.filter((f) => f.enabled);
    const posts = await fetchAllFeeds(sources);
    if (posts.length) {
      set({ feedPosts: posts });
      void saveFeedPosts(posts);
    }
    return posts.length;
  },

  ingestArticle: (article) => {
    const state = get();
    if (state.articles.some((a) => a.id === article.id)) return;
    const articles = [...state.articles, article];
    set({ articles });
    void saveArticles(articles);
  },

  startQuiz: (limit = 8) => {
    const state = get();
    const learnedIds = new Set(
      Object.values(state.cards)
        .filter((c) => c.status === "learned")
        .map((c) => c.articleId),
    );
    const dueConcepts = new Set(
      Object.values(state.srs).filter((s) => isDue(s)).map((s) => s.concept),
    );
    const all = state.articles
      .filter((a) => learnedIds.has(a.id))
      .flatMap((a) => a.quizzes);
    const queue = [
      ...all.filter((q) => dueConcepts.has(q.concept)),
      ...all.filter((q) => !dueConcepts.has(q.concept)),
    ].slice(0, limit);
    set({ quizQueue: queue, quizIndex: 0, activeTab: "quiz" });
  },

  answerQuestion: (question, chosenId, confidence) => {
    const state = get();
    const correct = chosenId === question.correctOptionId;
    const attempt: QuizAttempt = {
      id: `${question.id}-${Date.now()}`,
      questionId: question.id,
      articleId: question.articleId,
      concept: question.concept,
      domain: question.domain,
      chosenOptionId: chosenId,
      correct,
      confidence,
      at: Date.now(),
    };
    const nextAttempts = [attempt, ...state.attempts].slice(0, 400);
    const grade = gradeFor(correct, confidence);
    const previous = state.srs[question.concept] ??
      createSrsRecord(question.concept, question.domain, question.articleId);
    const updated = scheduleReview(previous, grade);
    set({
      attempts: nextAttempts,
      srs: { ...state.srs, [question.concept]: updated },
    });
    void saveAttempt(attempt);
    void saveSrs(updated);
    void haptic(correct ? "notificationSuccess" : "notificationWarning");
    if (correct) get().recordStudyDay();
    return {
      correct,
      explanation: correct
        ? question.explanation
        : question.wrongExplanations[chosenId] ?? question.explanation,
    };
  },

  nextQuestion: () => {
    const { quizIndex, quizQueue } = get();
    if (quizIndex < quizQueue.length - 1) set({ quizIndex: quizIndex + 1 });
  },

  previousQuestion: () => {
    if (get().quizIndex > 0) set({ quizIndex: get().quizIndex - 1 });
  },

  resetDeck: () => set({ cards: {}, lastAction: null }),

  recordStudyDay: () => {
    const streak = get().settings.streak;
    const key = todayKey();
    if (streak.lastStudyDay === key) return;
    const yesterday = new Date(Date.now() - 86400000);
    const yKey = `${yesterday.getFullYear()}-${yesterday.getMonth() + 1}-${yesterday.getDate()}`;
    const count = streak.lastStudyDay === yKey ? streak.count + 1 : 1;
    get().updateSettings({ streak: { count, lastStudyDay: key } });
  },
}));

/* -- Pure selectors (no hooks) so components can memoize derived values. -- */

export function dueCount(state: CatchUpState): number {
  return Object.values(state.srs).filter((s) => isDue(s)).length;
}

export function masteryStats(
  state: Pick<CatchUpState, "attempts" | "srs">,
): MasteryDomainStat[] {
  return SYSTEM_DOMAINS.map((domain) => {
    const domainAttempts = state.attempts.filter((a) => a.domain === domain);
    const correct = domainAttempts.filter((a) => a.correct).length;
    const records = Object.values(state.srs).filter((s) => s.domain === domain);
    const srsMastery = records.length
      ? records.reduce((sum, r) => sum + masteryPercent(r), 0) / records.length
      : 0;
    const attemptMastery = domainAttempts.length
      ? (correct / domainAttempts.length) * 100
      : 0;
    return {
      domain,
      total: domainAttempts.length,
      correct,
      mastery: Math.round(records.length ? srsMastery : attemptMastery),
      due: records.filter((s) => isDue(s)).length,
    };
  }).filter((d) => d.total > 0 || d.due > 0);
}

export function deck(state: CatchUpState): Article[] {
  return state.articles.filter((a) => !state.cards[a.id]);
}

export function isValidDomain(value: string): value is SystemDomain {
  return (SYSTEM_DOMAINS as readonly string[]).includes(value);
}

export function isValidDifficulty(value: string): boolean {
  return (DIFFICULTIES as readonly string[]).includes(value);
}
