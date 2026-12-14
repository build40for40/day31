export type RitualPeriod = 'morning' | 'evening';

export interface MemoryPage {
  path: string;
  body: string;
}

export interface MemoryVersion {
  id: number;
  path: string;
  operation: 'created' | 'modified' | 'deleted';
  actor: string;
  at: string;
}

export interface MemoryOverview {
  pages: MemoryPage[];
  versions: MemoryVersion[];
  source: 'remote' | 'local';
}

export interface RemoteRoutineStep {
  id: string;
  period: RitualPeriod;
  position: number;
  label: string;
  notes: string;
  done: boolean;
}

export interface RemoteRoutineDay {
  date_key: string;
  morning: RemoteRoutineStep[];
  evening: RemoteRoutineStep[];
}

export interface AcceptPlanResponse {
  accepted_at: string;
  routines: RemoteRoutineDay;
}

export interface JournalEntry {
  id: string;
  date_key: string;
  period: RitualPeriod;
  note: string;
  mood: string | null;
  has_photo: boolean;
  photo_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface JournalSummary {
  entries: JournalEntry[];
  days_logged: number;
  days_until_reveal: number;
  weekly_reveal_ready: boolean;
}

export interface SaveJournalRequest {
  date_key: string;
  period: RitualPeriod;
  note: string;
  mood?: string | null;
  has_photo?: boolean;
  photo_data_url?: string | null;
}

export interface MemoryClientConfig {
  /** Base URL for the unified day31 API. Defaults to `/day31/api` on the same origin. */
  baseUrl?: string;
  /** Whether the user is currently signed in with WorkOS AuthKit. */
  isAuthenticated?: boolean;
  /** Returns a fresh WorkOS AuthKit access token for `Authorization: Bearer <token>`. */
  getAccessToken?: () => Promise<string | null>;
}

const DEFAULT_API_BASE = '/day31/api';
const LOCAL_WIKI_STORAGE_KEY = 'day31.mirror.memory.pages.v1';

const DEFAULT_LOCAL_PAGES: MemoryPage[] = [
  {
    path: 'wiki/profile.md',
    body: `# Profile

Still remembers what you choose to share here: skin type, sensitivities, favourite textures, and the tone that feels most grounding.

Sign in to sync your memory across devices, or jot notes directly here on this device.`,
  },
  {
    path: 'wiki/reframes.md',
    body: `# Reframes

- Care is an act of comfort, never a race against time.
- Capture daily, reflect weekly, so progress stays calm and grounded.`,
  },
];

function loadLocalPages(): MemoryPage[] {
  try {
    const raw = localStorage.getItem(LOCAL_WIKI_STORAGE_KEY);
    if (!raw) return DEFAULT_LOCAL_PAGES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MemoryPage[]) : DEFAULT_LOCAL_PAGES;
  } catch {
    return DEFAULT_LOCAL_PAGES;
  }
}

function saveLocalPages(pages: MemoryPage[]): void {
  try {
    localStorage.setItem(LOCAL_WIKI_STORAGE_KEY, JSON.stringify(pages));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Client for the unified `day31` Worker (`/day31/api/*`) authenticated via
 * WorkOS AuthKit Bearer tokens, with automatic local-first fallback when
 * signed out or offline.
 */
export class MemoryClient {
  private readonly baseUrl: string;
  private readonly isAuthenticated: boolean;
  private readonly getAccessTokenFn?: () => Promise<string | null>;

  constructor(config: MemoryClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? DEFAULT_API_BASE).replace(/\/+$/, '');
    this.isAuthenticated = Boolean(config.isAuthenticated && config.getAccessToken);
    this.getAccessTokenFn = config.getAccessToken;
  }

  get isRemoteConfigured(): boolean {
    return Boolean(this.baseUrl && this.isAuthenticated);
  }

  private async authHeaders(): Promise<Record<string, string> | null> {
    if (!this.isRemoteConfigured || !this.getAccessTokenFn) return null;
    const token = await this.getAccessTokenFn();
    if (!token) return null;
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  }

  async getRoutines(dateKey?: string): Promise<RemoteRoutineDay | null> {
    const headers = await this.authHeaders();
    if (!headers) return null;
    try {
      const qs = dateKey ? `?date=${encodeURIComponent(dateKey)}` : '';
      const response = await fetch(`${this.baseUrl}/routines${qs}`, { headers });
      if (!response.ok) return null;
      return (await response.json()) as RemoteRoutineDay;
    } catch {
      return null;
    }
  }

  async toggleRoutineCompletion(
    dateKey: string,
    period: RitualPeriod,
    stepId: string,
    completed: boolean,
  ): Promise<boolean> {
    const headers = await this.authHeaders();
    if (!headers) return false;
    try {
      const response = await fetch(`${this.baseUrl}/routines/${period}/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ date_key: dateKey, step_id: stepId, completed }),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  /**
   * Hands the plan to the server, which stores it and rewrites the morning and evening routines
   * from its steps (ticks for steps that stay are kept). Null when signed out or on any failure.
   */
  async acceptPlan(plan: unknown, dateKey?: string): Promise<AcceptPlanResponse | null> {
    const headers = await this.authHeaders();
    if (!headers) return null;
    try {
      const qs = dateKey ? `?date=${encodeURIComponent(dateKey)}` : '';
      const response = await fetch(`${this.baseUrl}/plan/accept${qs}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(plan),
      });
      if (!response.ok) return null;
      return (await response.json()) as AcceptPlanResponse;
    } catch {
      return null;
    }
  }

  async saveJournal(payload: SaveJournalRequest): Promise<JournalEntry | null> {
    const headers = await this.authHeaders();
    if (!headers) return null;
    try {
      const response = await fetch(`${this.baseUrl}/journal`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (!response.ok) return null;
      const data = (await response.json()) as { entry?: JournalEntry };
      return data.entry ?? null;
    } catch {
      return null;
    }
  }

  async getJournal(limit = 14): Promise<JournalSummary | null> {
    const headers = await this.authHeaders();
    if (!headers) return null;
    try {
      const response = await fetch(`${this.baseUrl}/journal?limit=${limit}`, { headers });
      if (!response.ok) return null;
      return (await response.json()) as JournalSummary;
    } catch {
      return null;
    }
  }

  async getMemory(): Promise<MemoryOverview> {
    const headers = await this.authHeaders();
    if (headers) {
      try {
        const response = await fetch(`${this.baseUrl}/memory`, { headers });
        if (response.ok) {
          const data = (await response.json()) as { pages: MemoryPage[]; versions: MemoryVersion[] };
          return { ...data, source: 'remote' };
        }
      } catch {
        // Fall back to local memory notes
      }
    }
    return { pages: loadLocalPages(), versions: [], source: 'local' };
  }

  async editPage(path: string, body: string): Promise<boolean> {
    const headers = await this.authHeaders();
    if (headers) {
      try {
        const response = await fetch(`${this.baseUrl}/memory/pages`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ path, body }),
        });
        if (response.ok) return true;
      } catch {
        // Fall through to local update
      }
    }
    const pages = loadLocalPages();
    const exists = pages.some((p) => p.path === path);
    const updated = exists ? pages.map((p) => (p.path === path ? { ...p, body } : p)) : [...pages, { path, body }];
    saveLocalPages(updated);
    return true;
  }

  async wipeAll(): Promise<boolean> {
    const headers = await this.authHeaders();
    if (headers) {
      try {
        await fetch(`${this.baseUrl}/memory`, {
          method: 'DELETE',
          headers,
        });
      } catch {
        // Still clear local state below
      }
    }
    try {
      localStorage.removeItem(LOCAL_WIKI_STORAGE_KEY);
      localStorage.removeItem('day31.mirror.journal.v1');
      localStorage.removeItem('day31.mirror.journal.v2');
      localStorage.removeItem('day31.mirror.routine.v1');
      localStorage.removeItem('day31.mirror.routine.v2');
    } catch {
      // Ignore storage errors
    }
    return true;
  }
}

export const defaultMemoryClient = new MemoryClient();
