"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Flame, Layers3 } from "lucide-react";
import { useEffect, useState } from "react";
import { BottomNav } from "@/components/catchup/BottomNav";
import { CatchUpFeed } from "@/components/catchup/cards/CatchUpFeed";
import { DeepDiveView } from "@/components/catchup/deepdive/DeepDiveView";
import { LibraryView } from "@/components/catchup/library/LibraryView";
import { QuizView } from "@/components/catchup/quiz/QuizView";
import { SettingsView } from "@/components/catchup/settings/SettingsView";
import {
  configureStatusBar,
  hideSplash,
  scheduleDailyReminder,
  scheduleSrsNudge,
} from "@/lib/catchup/native";
import {
  dueCount,
  useCatchUpStore,
  type CatchUpTab,
} from "@/store/catchup/useCatchUpStore";

export function CatchUpApp() {
  const hydrated = useCatchUpStore((s) => s.hydrated);
  const hydrate = useCatchUpStore((s) => s.hydrate);
  const activeTab = useCatchUpStore((s) => s.activeTab);
  const setActiveTab = useCatchUpStore((s) => s.setActiveTab);
  const theme = useCatchUpStore((s) => s.settings.theme);
  const reminders = useCatchUpStore((s) => s.settings.reminders);
  const streak = useCatchUpStore((s) => s.settings.streak);
  const due = useCatchUpStore(dueCount);

  const [selectedArticle, setSelectedArticle] = useState<string | null>(null);
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    void hydrate();
    void hideSplash();
  }, [hydrate]);

  useEffect(() => {
    function resolve() {
      if (theme === "system" && typeof window !== "undefined") {
        setResolvedTheme(
          window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark",
        );
      } else {
        setResolvedTheme(theme === "light" ? "light" : "dark");
      }
    }
    resolve();
    if (theme === "system" && typeof window !== "undefined") {
      const mq = window.matchMedia("(prefers-color-scheme: light)");
      mq.addEventListener("change", resolve);
      return () => mq.removeEventListener("change", resolve);
    }
  }, [theme]);

  useEffect(() => {
    void configureStatusBar(resolvedTheme === "dark");
  }, [resolvedTheme]);

  useEffect(() => {
    if (!hydrated) return;
    void scheduleDailyReminder(reminders.dailyTime, reminders.dailyEnabled);
    if (reminders.srsNudgesEnabled && due > 0) void scheduleSrsNudge(due);
  }, [hydrated, reminders.dailyTime, reminders.dailyEnabled, reminders.srsNudgesEnabled, due]);

  const screens: Record<CatchUpTab, React.ReactNode> = {
    catchup: <CatchUpFeed onOpen={setSelectedArticle} />,
    library: <LibraryView onOpen={setSelectedArticle} />,
    quiz: <QuizView />,
    settings: <SettingsView onOpen={setSelectedArticle} />,
  };

  return (
    <div
      data-theme={resolvedTheme}
      className="catchup-root relative mx-auto flex h-[100dvh] w-full max-w-[560px] flex-col overflow-hidden border-x border-[rgb(var(--cu-line)/0.06)] bg-[rgb(var(--cu-bg))] sm:max-w-[720px]"
    >
      <header className="cu-safe-top shrink-0 px-4 pb-1 pt-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[rgb(var(--cu-accent)/0.12)] text-[rgb(var(--cu-accent))]">
            <Layers3 size={17} strokeWidth={2} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold leading-tight tracking-[-0.01em]">Catch Up</p>
            <p className="text-[9px] leading-tight text-[rgb(var(--cu-text-3))]">
              system design, retained
            </p>
          </div>
          {streak.count > 0 && (
            <span className="flex items-center gap-1 rounded-full bg-[rgb(var(--cu-amber)/0.1)] px-2.5 py-1 text-[10px] font-semibold text-[rgb(var(--cu-amber))]">
              <Flame size={12} /> {streak.count}
            </span>
          )}
        </div>
      </header>

      <main className="relative min-h-0 flex-1">
        {!hydrated ? (
          <div className="flex h-full items-center justify-center">
            <motion.div
              animate={{ opacity: [0.35, 1, 0.35] }}
              transition={{ duration: 1.4, repeat: Infinity }}
              className="cu-mono text-[11px] uppercase tracking-[0.2em] text-[rgb(var(--cu-accent))]"
            >
              loading your deck
            </motion.div>
          </div>
        ) : (
          // Keyed remount with a fade-in only. AnimatePresence mode="wait"
          // deadlocks after rapid quiz→library→settings switches, leaving an
          // invisible exiting node and a blank screen.
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="h-full"
          >
            {screens[activeTab]}
          </motion.div>
        )}

        <AnimatePresence>
          {selectedArticle && (
            <DeepDiveView
              key={selectedArticle}
              articleId={selectedArticle}
              onClose={() => setSelectedArticle(null)}
            />
          )}
        </AnimatePresence>
      </main>

      <BottomNav active={activeTab} onChange={setActiveTab} dueCount={due} />
    </div>
  );
}
