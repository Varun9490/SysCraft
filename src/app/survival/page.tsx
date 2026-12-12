import { SurvivalGame } from "@/components/game/SurvivalGame";

export const metadata = {
  title: "Server Survival — keep the site up",
  description:
    "A playable lane-defense game that teaches cloud architecture: place primitives, serve typed traffic, survive DDoS waves, and read the post-mortem when reputation runs out.",
  alternates: { canonical: "/survival" },
};

export default function SurvivalPage() {
  return <SurvivalGame />;
}
