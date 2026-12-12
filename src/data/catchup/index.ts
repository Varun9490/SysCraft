import { defaultFeedSources } from "@/data/catchup/feeds";
import { DEFAULT_CLOUDFLARE_MODEL } from "@/data/catchup/models";
import { seedArticlesA } from "@/data/catchup/seedArticlesA";
import { seedArticlesB } from "@/data/catchup/seedArticlesB";
import type { AppSettings, Article } from "@/types/catchup";

export const SEED_ARTICLES: Article[] = [...seedArticlesA, ...seedArticlesB];

export function findArticle(id: string): Article | undefined {
  return SEED_ARTICLES.find((a) => a.id === id);
}

export function defaultSettings(): AppSettings {
  return {
    theme: "dark",
    ai: {
      provider: "gemini",
      geminiApiKey: "",
      geminiModel: "gemini-2.0-flash",
      cloudflareAccountId: "",
      cloudflareApiToken: "",
      cloudflareModel: DEFAULT_CLOUDFLARE_MODEL,
      cloudflareProxyUrl: "",
      cloudflareProxySecret: "",
    },
    reminders: {
      dailyEnabled: false,
      dailyTime: "08:30",
      srsNudgesEnabled: true,
    },
    feeds: defaultFeedSources(),
    streak: { count: 0, lastStudyDay: null },
  };
}
