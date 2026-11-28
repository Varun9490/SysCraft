import { create } from "zustand";
import { SKILL_TRIAGE_OPTIONS, type SkillTriageChoiceId } from "@/data/skillTriage";

/**
 * One-time skill triage preference.
 *
 * SSR-safe: nothing touches localStorage at module scope; `hydrate()` is an
 * explicit client call. The key is versioned and defensively validated, and it
 * lives under `syscraft.*` so the existing backup/export and reset flows already
 * include it (see store/backup/schema.ts).
 */

export const SKILL_TRIAGE_STORAGE_KEY = "syscraft.skillTriage.v1";
const SKILL_TRIAGE_VERSION = 1;

const CHOICE_IDS = new Set<string>(SKILL_TRIAGE_OPTIONS.map((option) => option.id));

type PersistedTriage = {
  version: number;
  dismissed: boolean;
  selection: SkillTriageChoiceId | null;
};

function readPersisted(): PersistedTriage {
  const empty: PersistedTriage = { version: SKILL_TRIAGE_VERSION, dismissed: false, selection: null };
  if (typeof window === "undefined") return empty;
  try {
    const raw = window.localStorage.getItem(SKILL_TRIAGE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
    const candidate = parsed as Record<string, unknown>;
    if (candidate.version !== SKILL_TRIAGE_VERSION) return empty;
    const selection =
      typeof candidate.selection === "string" && CHOICE_IDS.has(candidate.selection)
        ? (candidate.selection as SkillTriageChoiceId)
        : null;
    return {
      version: SKILL_TRIAGE_VERSION,
      dismissed: candidate.dismissed === true,
      selection,
    };
  } catch {
    return empty;
  }
}

function persist(state: PersistedTriage): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SKILL_TRIAGE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* private mode — the nudge simply will not survive a reload */
  }
}

interface SkillTriageState {
  hydrated: boolean;
  dismissed: boolean;
  selection: SkillTriageChoiceId | null;
  hydrate: () => void;
  /** Re-read after another tab changes the stored preference. */
  sync: () => void;
  choose: (id: SkillTriageChoiceId) => void;
  dismiss: () => void;
  reset: () => void;
}

export const useSkillTriageStore = create<SkillTriageState>()((set, get) => ({
  hydrated: false,
  dismissed: false,
  selection: null,

  hydrate: () => {
    if (get().hydrated) return;
    const stored = readPersisted();
    // A stored value that fails validation is replaced on the next mutation;
    // reading never throws and never writes during render.
    set({ hydrated: true, dismissed: stored.dismissed, selection: stored.selection });
  },

  sync: () => {
    // Never throws: a second tab can clear or corrupt the key at any moment.
    const stored = readPersisted();
    set({ hydrated: true, dismissed: stored.dismissed, selection: stored.selection });
  },

  choose: (id) => {
    if (!CHOICE_IDS.has(id)) return;
    set({ hydrated: true, selection: id });
    const { dismissed } = get();
    persist({ version: SKILL_TRIAGE_VERSION, dismissed, selection: id });
  },

  dismiss: () => {
    const { selection } = get();
    set({ hydrated: true, dismissed: true });
    persist({ version: SKILL_TRIAGE_VERSION, dismissed: true, selection });
  },

  reset: () => {
    set({ hydrated: true, dismissed: false, selection: null });
    persist({ version: SKILL_TRIAGE_VERSION, dismissed: false, selection: null });
  },
}));
