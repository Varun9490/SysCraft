import type { Metadata } from "next";
import { SiteChrome } from "@/components/nav/SiteChrome";
import { SecurityHubContent } from "@/components/security/SecurityHubContent";

export const metadata: Metadata = {
  title: "Security architecture, breach paths & CVE threat intelligence",
  description:
    "Audit your SysCraft canvas against zero-trust architecture checks, replay seven deterministic attack profiles across seven animated defense layers, and map live infrastructure CVEs onto the primitives that carry them.",
};

export default function SecurityPage() {
  return (
    <SiteChrome>
      <SecurityHubContent />
    </SiteChrome>
  );
}
