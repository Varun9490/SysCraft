import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Catch Up — System Design Revision",
  description:
    "A Slack-style catch-up feed for deep system design learning: interactive architecture diagrams, scenario quizzes, and spaced repetition.",
  robots: { index: false, follow: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#0a0b0e",
};

export default function CatchUpLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
