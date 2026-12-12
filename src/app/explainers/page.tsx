import { ExplainersLoader } from "@/components/explainers/ExplainersLoader";

export const metadata = {
  title: "Animated explainers — queueing, caching, consensus",
  description:
    "Looping, scrubbable animations that isolate one distributed-systems mechanism at a time: why p99 explodes, LRU vs LFU under a scan, and why consensus needs a majority.",
  alternates: { canonical: "/explainers" },
};

export default function ExplainersPage() {
  return <ExplainersLoader />;
}
