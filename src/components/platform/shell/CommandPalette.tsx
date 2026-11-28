'use client';

import { useCallback, useEffect, useRef, useState } from "react";
import { Command } from "cmdk";
import { usePathname, useRouter } from "next/navigation";
import { Search } from "lucide-react";
import {
  CANVAS_PATH,
  dispatchCanvasAction,
  dispatchCanvasAdd,
  isCanvasHref,
  parseCanvasActionFromHref,
  parseCanvasAddFromHref,
} from "./canvasActions";
import { STATIC_ROUTES, type RouteEntry } from "./platformRoutes";
import { scorePaletteMatch, SEARCH_GROUPS } from "./searchCatalog";

type PaletteEntry = RouteEntry & {
  id?: string;
  keywords?: readonly string[];
};

/**
 * Settings and Pricing were exposed by the baseline footer but are not part of
 * the shared platformRoutes catalog (owned by another phase). Keep them here
 * so every shell surface has a discoverable entry point.
 */
const MORE_DESTINATIONS: readonly RouteEntry[] = [
  { label: "Settings", href: "/settings", hint: "Preferences & data" },
  { label: "Free & pricing", href: "/pricing", hint: "What is included" },
];

function RouteItem({ route, onSelect }: { route: PaletteEntry; onSelect: (href: string) => void }) {
  return (
    <Command.Item
      value={route.id ?? route.href}
      keywords={[route.label, route.href, route.hint ?? "", ...(route.keywords ?? [])]}
      onSelect={() => onSelect(route.href)}
      className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-[13px] text-content outline-none transition data-[selected=true]:bg-app-overlay data-[selected=true]:text-brass-bright"
    >
      <span className="flex items-baseline gap-2">
        <span>{route.label}</span>
        {route.hint ? <span className="text-[11px] text-content-tertiary">{route.hint}</span> : null}
      </span>
      <span className="font-mono text-[11px] text-content-tertiary">{route.href}</span>
    </Command.Item>
  );
}

/**
 * The single global Cmd/Ctrl+K palette. Every surface — including the canvas —
 * opens it through the `syscraft:open-search` event; no second dialog or key
 * listener is mounted by the workspace.
 */
export default function CommandPalette() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  // A palette session must exist before any focus restoration runs; otherwise
  // the first render would steal focus on page load.
  const restorePendingRef = useRef(false);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  const openPalette = useCallback(() => {
    // Re-entrant open requests (e.g. a second `syscraft:open-search`) must not
    // overwrite the original trigger with the dialog's own input element.
    if (openRef.current) return;
    if (typeof document !== "undefined") {
      const active = document.activeElement;
      restoreFocusRef.current = active instanceof HTMLElement ? active : null;
    }
    restorePendingRef.current = true;
    openRef.current = true;
    setOpen(true);
  }, []);

  const closePalette = useCallback(() => {
    openRef.current = false;
    setOpen(false);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (openRef.current) closePalette();
        else openPalette();
      } else if (event.key === "Escape") {
        closePalette();
      }
    };
    const onOpenRequest = () => openPalette();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("syscraft:open-search", onOpenRequest);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("syscraft:open-search", onOpenRequest);
    };
  }, [openPalette, closePalette]);

  // Radix restores focus itself in most cases; this covers keyboard opens and
  // handoffs where the captured trigger is gone by the time the dialog closes.
  useEffect(() => {
    if (open || typeof window === "undefined" || typeof document === "undefined") return;
    if (!restorePendingRef.current) return;
    restorePendingRef.current = false;
    const captured = restoreFocusRef.current;
    restoreFocusRef.current = null;

    const isUsable = (element: HTMLElement | null): boolean =>
      Boolean(
        element &&
          element.isConnected &&
          element !== document.body &&
          element !== document.documentElement &&
          typeof element.focus === "function",
      );

    let target: HTMLElement | null = isUsable(captured) ? captured : null;
    if (!target) {
      // The utility dock's Search control unmounts when it hands off to the
      // palette, so `isConnected` is false at close time. Fall back to the
      // always-mounted launcher instead of dropping keyboard focus.
      const launcher = document.querySelector<HTMLElement>("[data-utility-launcher]");
      if (isUsable(launcher)) target = launcher;
    }
    if (!target) return;
    const focusTarget = target;
    const frame = window.requestAnimationFrame(() => focusTarget.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const go = useCallback(
    (href: string) => {
      closePalette();
      const onCanvas = pathname === CANVAS_PATH || pathname.startsWith(`${CANVAS_PATH}/`);
      const canvasMounted =
        typeof document !== "undefined" && Boolean(document.querySelector("[data-canvas-shell]"));

      if (onCanvas && canvasMounted && isCanvasHref(href)) {
        // Same-page query changes are inert once the workspace is mounted, so
        // run the request through the workspace's action/add event instead.
        const action = parseCanvasActionFromHref(href);
        if (action) {
          dispatchCanvasAction(action);
          return;
        }
        const ids = parseCanvasAddFromHref(href);
        if (ids.length > 0) {
          dispatchCanvasAdd(ids);
          return;
        }
        // Plain "Canvas" destination while already on the canvas: nothing to do.
        return;
      }

      router.push(href);
    },
    [closePalette, pathname, router],
  );

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Search SysCraft"
      filter={scorePaletteMatch}
      loop
      overlayClassName="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm"
      contentClassName="fixed left-1/2 top-[12vh] z-[81] w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl border border-line bg-app-raised text-content shadow-lift"
    >
      <div className="flex items-center gap-2 border-b border-line px-4">
        <Search className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden="true" />
        <Command.Input
          autoFocus
          placeholder="Search paths, lessons, labs, primitives, security, actions…"
          aria-label="Search paths, lessons, labs, primitives, security, and actions"
          className="h-12 w-full bg-transparent text-[14px] text-content outline-none placeholder:text-content-tertiary"
        />
      </div>

      <Command.List className="max-h-[min(60vh,28rem)] overflow-y-auto p-2">
        <Command.Empty className="px-3 py-8 text-center text-[13px] text-content-secondary">
          No matches. Try a different phrase.
        </Command.Empty>

        <Command.Group heading="Destinations">
          {STATIC_ROUTES.map((route) => (
            <RouteItem key={route.href} route={route} onSelect={go} />
          ))}
        </Command.Group>

        <Command.Group heading="More">
          {MORE_DESTINATIONS.map((route) => (
            <RouteItem key={route.href} route={route} onSelect={go} />
          ))}
        </Command.Group>

        {SEARCH_GROUPS.map((group) => (
          <Command.Group key={`${group.type}:${group.heading}`} heading={group.heading}>
            {group.entries.map((route) => (
              <RouteItem key={route.id} route={route} onSelect={go} />
            ))}
          </Command.Group>
        ))}
      </Command.List>

      <div className="border-t border-line px-4 py-2 text-[11px] text-content-tertiary">
        Up / Down to navigate · Enter to open or run · Esc to close
      </div>
    </Command.Dialog>
  );
}
