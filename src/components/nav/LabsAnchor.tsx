'use client';

import { Layers, Swords } from "@/components/ui/icons";
import { NavPopover, type NavPopoverItem } from "./ExplorePopover";

/**
 * "Labs" is one of the five primary anchors. It opens two real destinations:
 * the guided-lab catalogue and the war-room mode, which mounts the live
 * workspace with the existing IncidentArena (see LabsPageContent).
 */
const LAB_ITEMS: readonly NavPopoverItem[] = [
  {
    href: "/labs",
    label: "Guided Labs",
    hint: "16 graded designs, from starter to staff+",
    icon: Layers,
  },
  {
    href: "/labs?mode=war-room",
    label: "War Room",
    hint: "Outage drills on your live canvas",
    icon: Swords,
  },
] as const;

export function LabsAnchor({
  inline = false,
  active = false,
  indicatorLayoutId,
  triggerClassName,
  onNavigate,
}: {
  inline?: boolean;
  active?: boolean;
  indicatorLayoutId?: string;
  triggerClassName?: string;
  onNavigate?: () => void;
}) {
  return (
    <NavPopover
      label="Labs"
      items={LAB_ITEMS}
      active={active}
      indicatorLayoutId={indicatorLayoutId}
      align="left"
      inline={inline}
      triggerClassName={triggerClassName}
      onNavigate={onNavigate}
    />
  );
}
