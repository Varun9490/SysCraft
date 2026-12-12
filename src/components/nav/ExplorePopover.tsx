'use client';

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { AnimatePresence } from "framer-motion";
import {
  BookOpen,
  Boxes,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  Map,
  Table,
  Wrench,
  type LucideIcon,
} from "@/components/ui/icons";
import { SharedLayoutIndicator, SurfacePopover } from "@/components/ui/motion/primitives";

export interface NavPopoverItem {
  href: string;
  label: string;
  hint?: string;
  icon?: LucideIcon;
}

interface NavPopoverProps {
  label: string;
  items: readonly NavPopoverItem[];
  active?: boolean;
  indicatorLayoutId?: string;
  align?: "left" | "right";
  inline?: boolean;
  triggerClassName?: string;
  panelClassName?: string;
  onNavigate?: () => void;
  /** Optional second-level content (e.g. Library → Archive and More links). */
  footer?: ReactNode;
}

const DEFAULT_TRIGGER =
  "relative inline-flex items-center rounded-none px-2.5 py-2 font-mono text-[10px] font-medium uppercase tracking-[0.18em] transition-colors";

/**
 * One accessible dropdown implementation shared by the Labs and Explore
 * anchors. Pointer and keyboard behave the same: click/tap/Enter/Space/Arrow
 * open it, Escape closes and returns focus to the trigger, outside pointerdown
 * closes it, and Arrow/Home/End/Tab move through the links. No hover-only state.
 */
export function NavPopover({
  label,
  items,
  active = false,
  indicatorLayoutId,
  align = "left",
  inline = false,
  triggerClassName = DEFAULT_TRIGGER,
  panelClassName = "",
  onNavigate,
  footer,
}: NavPopoverProps) {
  const [open, setOpen] = useState(false);
  const uid = useId().replace(/:/g, "");
  const triggerId = `nav-trigger-${uid}`;
  const panelId = `nav-panel-${uid}`;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const focusIndex = useRef(0);

  const close = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) triggerRef.current?.focus();
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && wrapperRef.current?.contains(target)) return;
      close(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        close(true);
      }
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => itemRefs.current[focusIndex.current]?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      focusIndex.current = event.key === "ArrowDown" ? 0 : items.length - 1;
      setOpen(true);
    }
  };

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      // Tab must traverse every focusable item, including nested Library and
      // Archive links, before the panel is dismissed.
      const nodes = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      if (!nodes.length) return;
      const current = nodes.indexOf(document.activeElement as HTMLElement);
      const leaving = event.shiftKey ? current <= 0 : current < 0 || current === nodes.length - 1;
      if (leaving) close(false);
      return;
    }

    const links = itemRefs.current.filter((node): node is HTMLAnchorElement => Boolean(node));
    if (!links.length) return;
    const index = links.indexOf(document.activeElement as HTMLAnchorElement);
    // Nested content keeps its native arrow behaviour (details/summary).
    if (index < 0) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = (index + step + links.length) % links.length;
      links[next]?.focus();
      focusIndex.current = next;
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next = event.key === "Home" ? 0 : links.length - 1;
      links[next]?.focus();
      focusIndex.current = next;
    }
  };

  // Nested links (Library, Archive, More) close the popover and the mobile menu
  // through the same path as top-level items, without passing refs into render.
  const onPanelClick = (event: MouseEvent<HTMLDivElement>) => {
    const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]");
    if (!anchor) return;
    if (itemRefs.current.some((node) => node === anchor)) return;
    onNavigate?.();
    close(false);
  };

  return (
    <div
      ref={wrapperRef}
      data-nav-popover-open={open ? "true" : undefined}
      className={`relative ${inline ? "w-full" : ""}`}
    >
      <button
        type="button"
        id={triggerId}
        ref={triggerRef}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (open) {
            close(false);
            return;
          }
          focusIndex.current = 0;
          setOpen(true);
        }}
        onKeyDown={onTriggerKeyDown}
        className={`${triggerClassName} ${open || active ? "text-content" : "text-content-tertiary hover:text-content"}`}
      >
        <span className="relative z-10 inline-flex items-center gap-1.5">
          {label}
          <ChevronDown size={13} className={`transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
        {active && indicatorLayoutId ? (
          <SharedLayoutIndicator
            layoutId={indicatorLayoutId}
            className="!rounded-none !bg-transparent !ring-0 border-b border-brass/70"
          />
        ) : null}
      </button>

      <AnimatePresence initial={false}>
        <SurfacePopover
          key="nav-panel"
          ref={panelRef}
          open={open}
          id={panelId}
          labelledBy={triggerId}
          align={align}
          inline={inline}
          onKeyDown={onPanelKeyDown}
          onClick={onPanelClick}
          className={panelClassName}
        >
          <p className="px-3 pb-1 pt-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-content-tertiary">
            {label}
          </p>
          <div className="grid gap-0.5">
            {items.map((item, index) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  ref={(node) => {
                    itemRefs.current[index] = node;
                  }}
                  onClick={() => {
                    onNavigate?.();
                    close(false);
                  }}
                  className="group flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-app-raised focus-visible:bg-app-raised"
                >
                  {Icon ? (
                    <span className="mt-0.5 text-brass" aria-hidden="true">
                      <Icon size={15} />
                    </span>
                  ) : null}
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-content">{item.label}</span>
                    {item.hint ? (
                      <span className="mt-0.5 block text-[11.5px] leading-snug text-content-tertiary">{item.hint}</span>
                    ) : null}
                  </span>
                </Link>
              );
            })}
          </div>
          {footer ? <div className="mt-1 border-t border-line/60 pt-1">{footer}</div> : null}
        </SurfacePopover>
      </AnimatePresence>
    </div>
  );
}

export const EXPLORE_ITEMS: readonly NavPopoverItem[] = [
  { href: "/blogs", label: "Blogs", hint: "Engineering write-ups behind the designs", icon: BookOpen },
  { href: "/map", label: "Topic Map", hint: "Browse concepts by relationship", icon: Map },
  { href: "/tools", label: "Tools", hint: "Calculators and working references", icon: Wrench },
  { href: "/quiz", label: "Quiz", hint: "Recall practice from missed concepts", icon: HelpCircle },
  { href: "/wiki/primitives", label: "Primitive Library", hint: "48 building blocks, graded by trade-off", icon: Boxes },
  { href: "/reference/numbers", label: "Numbers & Claims", hint: "Every figure with its source and caveat", icon: Table },
] as const;

const EXPLORE_PREFIXES = EXPLORE_ITEMS.map((item) => item.href);

export function isExploreRoute(pathname: string): boolean {
  return EXPLORE_PREFIXES.some((href) => pathname === href || pathname.startsWith(`${href}/`));
}

const LIBRARY_LINKS: readonly NavPopoverItem[] = [
  { href: "/encyclopedia", label: "Encyclopedia", hint: "Concept reference" },
  { href: "/wiki", label: "Wiki", hint: "Written explanations" },
  { href: "/wiki/graph", label: "Knowledge graph", hint: "How ideas connect" },
] as const;

const ARCHIVE_LINKS: readonly NavPopoverItem[] = [
  { href: "/learn", label: "Lesson archive" },
  { href: "/topics", label: "Topics" },
  { href: "/roadmap", label: "Roadmap" },
  { href: "/case-studies", label: "Case studies" },
  { href: "/practice", label: "Practice" },
  { href: "/progress", label: "Your progress" },
] as const;

const MORE_LINKS: readonly NavPopoverItem[] = [
  { href: "/settings", label: "Settings" },
  { href: "/pricing", label: "Free & pricing" },
] as const;

/**
 * Second-level Explore content. Library is an explicit group and Archive is
 * nested beneath it with a native details/summary disclosure, so the hierarchy
 * is keyboard-accessible without extra JS state.
 */
function ExploreLibrary() {
  const rowClass =
    "block rounded-lg px-3 py-2 text-[12.5px] text-content-secondary transition-colors hover:bg-app-raised hover:text-content focus-visible:bg-app-raised";

  return (
    <div className="px-1 pb-1">
      <p className="px-2 pb-1 pt-2 font-mono text-[10px] uppercase tracking-[0.18em] text-content-tertiary">
        Library
      </p>
      <div className="grid gap-0.5">
        {LIBRARY_LINKS.map((link) => (
          <Link key={link.href} href={link.href} className={rowClass}>
            {link.label}
            {link.hint ? <span className="mt-0.5 block text-[11px] text-content-tertiary">{link.hint}</span> : null}
          </Link>
        ))}
        <details className="group rounded-lg">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] text-content-secondary transition-colors hover:bg-app-raised hover:text-content focus-visible:bg-app-raised [&::-webkit-details-marker]:hidden">
            <ChevronRight
              size={13}
              aria-hidden="true"
              className="shrink-0 text-brass transition-transform group-open:rotate-90"
            />
            Archive
          </summary>
          <div className="ml-3 grid gap-0.5 border-l border-line/60 pl-2">
            {ARCHIVE_LINKS.map((link) => (
              <Link key={link.href} href={link.href} className={`${rowClass} py-1.5 text-[12px]`}>
                {link.label}
              </Link>
            ))}
          </div>
        </details>
      </div>

      <p className="px-2 pb-1 pt-3 font-mono text-[10px] uppercase tracking-[0.18em] text-content-tertiary">
        More
      </p>
      <div className="grid gap-0.5">
        {MORE_LINKS.map((link) => (
          <Link key={link.href} href={link.href} className={rowClass}>
            {link.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

export function ExplorePopover({
  inline = false,
  active = false,
  indicatorLayoutId,
  align = "right",
  triggerClassName,
  onNavigate,
}: {
  inline?: boolean;
  active?: boolean;
  indicatorLayoutId?: string;
  align?: "left" | "right";
  triggerClassName?: string;
  onNavigate?: () => void;
}) {
  return (
    <NavPopover
      label="Explore"
      items={EXPLORE_ITEMS}
      active={active}
      indicatorLayoutId={indicatorLayoutId}
      align={align}
      inline={inline}
      triggerClassName={triggerClassName}
      panelClassName="max-h-[min(70vh,32rem)] overflow-y-auto"
      footer={<ExploreLibrary />}
      onNavigate={onNavigate}
    />
  );
}
