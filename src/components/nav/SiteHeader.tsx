'use client';

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronRight, Menu, X } from "@/components/ui/icons";
import { SharedLayoutIndicator } from "@/components/ui/motion/primitives";
import { ExplorePopover, isExploreRoute } from "./ExplorePopover";
import { LabsAnchor } from "./LabsAnchor";

const MOBILE_TRIGGER =
  "relative flex w-full items-center justify-between border-b border-line/50 px-1 py-2.5 text-[13px] transition-colors hover:border-line-strong";

const MOBILE_CARD =
  "relative flex items-center border-b border-line/50 px-1 py-2.5 text-[13px] transition-colors hover:border-line-strong hover:text-content";

const MOBILE_LIBRARY = [
  { href: "/encyclopedia", label: "Encyclopedia" },
  { href: "/wiki/primitives", label: "Primitive library" },
  { href: "/reference/numbers", label: "Numbers & claims" },
  { href: "/wiki", label: "Wiki" },
] as const;

const MOBILE_ARCHIVE = [
  { href: "/learn", label: "Lesson archive" },
  { href: "/topics", label: "Topics" },
  { href: "/roadmap", label: "Roadmap" },
  { href: "/case-studies", label: "Case studies" },
  { href: "/practice", label: "Practice" },
  { href: "/progress", label: "Your progress" },
] as const;

const MOBILE_MORE = [
  { href: "/settings", label: "Settings" },
  { href: "/pricing", label: "Free & pricing" },
] as const;

type MobileNavLink = { href: string; label: string };

function MobileLink({
  link,
  pathname,
  onNavigate,
}: {
  link: MobileNavLink;
  pathname: string;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={link.href}
      onClick={onNavigate}
      className={`${MOBILE_CARD} ${
        isActive(pathname, link.href) ? "border-brass/40 text-content" : "text-content-secondary"
      }`}
    >
      <span className="relative z-10">{link.label}</span>
    </Link>
  );
}

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="24" height="24" rx="7" stroke="url(#sc-logo-a)" strokeWidth="1.5" />
      <circle cx="8" cy="8.5" r="2" fill="#E6CC9F" />
      <circle cx="18" cy="8.5" r="2" fill="#9A7642" />
      <circle cx="13" cy="18" r="2" fill="#CDA86A" />
      <path d="M9.6 9.7 12 15.9M16.4 9.7 14 15.9M10 8.5h6" stroke="rgba(168,162,150,0.55)" strokeWidth="1.2" strokeLinecap="round" />
      <defs>
        <linearGradient id="sc-logo-a" x1="0" y1="0" x2="26" y2="26">
          <stop stopColor="#E6CC9F" />
          <stop offset="1" stopColor="#9A7642" />
        </linearGradient>
      </defs>
    </svg>
  );
}

function PrimaryLink({
  href,
  label,
  pathname,
  layoutId,
  mobile = false,
  onNavigate,
}: {
  href: string;
  label: string;
  pathname: string;
  layoutId: string;
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const active = isActive(pathname, href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={
        mobile
          ? `${MOBILE_CARD} ${active ? "border-brass/40 text-content" : "text-content-secondary"}`
          : `relative rounded-none px-2.5 py-2 font-mono text-[10px] font-medium uppercase tracking-[0.18em] transition-colors ${
              active ? "text-content" : "text-content-tertiary hover:text-content"
            }`
      }
    >
      {active && (
        <SharedLayoutIndicator
          layoutId={layoutId}
          className="!rounded-none !bg-transparent !ring-0 border-b border-brass/70"
        />
      )}
      <span className="relative z-10">{label}</span>
    </Link>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  // Keyed by pathname: navigating away closes the panel on the next render
  // without needing a synchronous state reset in an effect.
  const [menuState, setMenuState] = useState<{ pathname: string; open: boolean } | null>(null);
  const menuOpen = menuState !== null && menuState.pathname === pathname && menuState.open;
  const headerRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const closeMenu = useCallback((restoreFocus: boolean) => {
    setMenuState(null);
    if (restoreFocus) menuButtonRef.current?.focus();
  }, []);
  const closeMenuOnNavigate = useCallback(() => setMenuState(null), []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // A Labs/Explore popover owns Escape while it is open: let it close and
      // return focus to its own trigger instead of collapsing the whole menu.
      if (typeof document !== "undefined" && document.querySelector('[data-nav-popover-open="true"]')) return;
      event.preventDefault();
      closeMenu(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (headerRef.current?.contains(event.target as Node)) return;
      closeMenu(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [menuOpen, closeMenu]);

  const labsActive = pathname === "/labs" || pathname.startsWith("/labs/");

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-40 w-full border-b border-line/70 bg-ink/90 backdrop-blur-xl"
    >
      <div className="section-container flex h-16 items-center gap-4">
        <Link
          href="/"
          onClick={closeMenuOnNavigate}
          className="group flex shrink-0 items-center gap-3"
          aria-label="SysCraft home"
        >
          <LogoMark size={24} />
          <span className="flex flex-col leading-none">
            <span className="font-display text-[19px] font-medium tracking-tight text-content">
              SysCraft<span className="text-brass">.</span>
            </span>
            <span className="mt-1 hidden font-mono text-[8px] uppercase tracking-[0.24em] text-content-tertiary sm:block">
              A field guide to systems
            </span>
          </span>
        </Link>

        <nav className="mx-auto hidden items-center gap-0.5 lg:flex" aria-label="Primary">
          <PrimaryLink href="/paths" label="Paths" pathname={pathname} layoutId="site-nav-active-desktop" />
          <LabsAnchor active={labsActive} indicatorLayoutId="site-nav-active-desktop" />
          <PrimaryLink href="/canvas" label="Canvas" pathname={pathname} layoutId="site-nav-active-desktop" />
          <PrimaryLink href="/security" label="Security" pathname={pathname} layoutId="site-nav-active-desktop" />
          <ExplorePopover
            active={isExploreRoute(pathname)}
            indicatorLayoutId="site-nav-active-desktop"
            align="right"
          />
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          <Link
            href="/paths/foundations/single-server"
            onClick={closeMenuOnNavigate}
            className="group hidden items-center gap-2 bg-brass px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-ink transition-colors hover:bg-brass-bright lg:inline-flex"
          >
            Start
            <ArrowRight size={12} className="transition-transform duration-300 group-hover:translate-x-0.5" />
          </Link>

          <button
            type="button"
            ref={menuButtonRef}
            onClick={() => setMenuState({ pathname, open: !menuOpen })}
            className="flex h-9 w-9 shrink-0 items-center justify-center border border-line/70 text-content-secondary transition-colors hover:border-brass/50 hover:text-content lg:hidden"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="site-menu-panel"
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          id="site-menu-panel"
          aria-label="Site menu"
          className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-t border-line/70 bg-ink/95 px-6 pb-7 pt-5 backdrop-blur-xl lg:hidden"
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-content-tertiary">Navigate</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <PrimaryLink
              href="/paths"
              label="Paths"
              pathname={pathname}
              layoutId="site-nav-active-mobile"
              mobile
              onNavigate={closeMenuOnNavigate}
            />
            <LabsAnchor
              inline
              active={labsActive}
              indicatorLayoutId="site-nav-active-mobile"
              triggerClassName={MOBILE_TRIGGER}
              onNavigate={closeMenuOnNavigate}
            />
            <PrimaryLink
              href="/canvas"
              label="Canvas"
              pathname={pathname}
              layoutId="site-nav-active-mobile"
              mobile
              onNavigate={closeMenuOnNavigate}
            />
            <PrimaryLink
              href="/security"
              label="Security"
              pathname={pathname}
              layoutId="site-nav-active-mobile"
              mobile
              onNavigate={closeMenuOnNavigate}
            />
            <div className="col-span-2">
              <ExplorePopover
                inline
                active={isExploreRoute(pathname)}
                indicatorLayoutId="site-nav-active-mobile"
                triggerClassName={MOBILE_TRIGGER}
                onNavigate={closeMenuOnNavigate}
              />
            </div>
          </div>

          <p className="mt-7 font-mono text-[10px] uppercase tracking-[0.2em] text-content-tertiary">Library</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {MOBILE_LIBRARY.map((link) => (
              <MobileLink key={link.href} link={link} pathname={pathname} onNavigate={closeMenuOnNavigate} />
            ))}
          </div>
          <details className="group mt-2 rounded-lg border border-line/60">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2.5 text-[13px] text-content-secondary transition-colors hover:text-content [&::-webkit-details-marker]:hidden">
              <ChevronRight
                size={14}
                aria-hidden="true"
                className="shrink-0 text-brass transition-transform group-open:rotate-90"
              />
              Archive
            </summary>
            <div className="grid grid-cols-2 gap-2 border-t border-line/60 px-3 py-2.5">
              {MOBILE_ARCHIVE.map((link) => (
                <MobileLink key={link.href} link={link} pathname={pathname} onNavigate={closeMenuOnNavigate} />
              ))}
            </div>
          </details>

          <p className="mt-7 font-mono text-[10px] uppercase tracking-[0.2em] text-content-tertiary">More</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {MOBILE_MORE.map((link) => (
              <MobileLink key={link.href} link={link} pathname={pathname} onNavigate={closeMenuOnNavigate} />
            ))}
          </div>

          <Link
            href="/canvas"
            onClick={closeMenuOnNavigate}
            className="mt-5 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-brass"
          >
            Open the canvas
            <ArrowRight size={14} />
          </Link>
        </nav>
      )}
    </header>
  );
}
