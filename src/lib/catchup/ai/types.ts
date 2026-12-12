import { z } from "zod";
import type { AiProviderId, AiSettings, HealthResult } from "@/types/catchup";

/**
 * Common contract implemented by every AI backend. Both adapters are plain
 * `fetch`-based and safe to call from a server action, a browser component, or
 * a Node-based unit test — no browser globals are touched at module scope.
 */
export interface AiProvider {
  id: AiProviderId;
  name: string;
  generateJson<T>(
    system: string,
    user: string,
    schema: z.ZodType<T>,
    settings: AiSettings
  ): Promise<T>;
  healthCheck(settings: AiSettings): Promise<HealthResult>;
}
