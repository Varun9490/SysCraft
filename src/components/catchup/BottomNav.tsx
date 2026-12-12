"use client";

import { motion } from "framer-motion";
import { BookOpen, Layers3, Settings2, Sparkles } from "lucide-react";
import { cn } from "@/components/catchup/ui/primitives";
import { type CatchUpTab } from "@/store/catchup/useCatchUpStore";

const TABS: Array<{
  id: CatchUpTab;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}> = [
  { id: "catchup", label: "Catch Up", icon: Layers3 },
  { id: "library", label: "Library", icon: BookOpen },
  { id: "quiz", label: "Quiz", icon: Sparkles },
  { id: "settings", label: "Settings", icon: Settings2 },
];

export function BottomNav({
  active,
  onChange,
  dueCount,
}: {
  active: CatchUpTab;
  onChange: (tab: CatchUpTab) => void;
  dueCount: number;
}) {
  return (
    <nav
      aria-label="Primary"
      className="cu-safe-bottom sticky bottom-0 z-30 shrink-0 border-t border-[rgb(var(--cu-line)/0.08)] bg-[rgb(var(--cu-bg)/0.92)] backdrop-blur-xl"
    >
      <div className="mx-auto grid max-w-[560px] grid-cols-4 px-2 pb-1 pt-1.5 sm:max-w-[720px]">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex h-[58px] flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium tracking-wide transition-colors",
                isActive
                  ? "text-[rgb(var(--cu-accent))]"
                  : "text-[rgb(var(--cu-text-2))] hover:text-[rgb(var(--cu-accent))]",
              )}
            >
              {isActive && (
                <motion.span
                  layoutId="cu-tab-pill"
                  className="absolute inset-x-3 inset-y-1 rounded-xl bg-[rgb(var(--cu-accent)/0.10)]"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative flex items-center">
                <Icon size={21} strokeWidth={isActive ? 2.2 : 1.7} />
                {tab.id === "quiz" && dueCount > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[rgb(var(--cu-accent))] px-1 text-[9px] font-bold text-[rgb(var(--cu-bg))]">
                    {dueCount > 9 ? "9+" : dueCount}
                  </span>
                )}
              </span>
              <span className="relative">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
