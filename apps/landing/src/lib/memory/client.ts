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
  /** Base URL for the memory worker, e.g. `/day31/memory`. Leave empty to run purely local-first. */
  baseUrl?: string;
  /** Verified user id (or local guest id when connected to dev memory worker). */
  userId?: string | null;
  /** Optional bearer token from auth session. */
  accessToken?: string | null;
}

const LOCAL_WIKI_STORAGE_KEY = 'day31.mirror.memory.pages.v1';

const DEFAULT_LOCAL_PAGES: MemoryPage[] = [
  {
    path: 'wiki/profile.md',
    body: `# Profile

Still remembers what you choose to share here — skin type, sensitivities, favourite textures, and the tone that feels most grounding.

Sign in to sync your memory across devices, or jot notes directly here on this device.`,
  },
  {
    path: 'wiki/reframes.md',
    body: `# Reframes

- Care is an act of comfort, never a race against time.
- Capture daily, reflect weekly — so progress stays calm and grounded.`,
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
 * Client for `workers/memory/` with automatic local-first fallback when
 * offline, unauthenticated, or when the memory worker isn't reachable.
 */
export class MemoryClient {
  private readonly baseUrl: string;
  private readonly userId: string | null;
  private readonly accessToken: string | null;

  constructor(config: MemoryClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? import.meta.env.VITE_MEMORY_API_URL ?? '').replace(/\/+$/, '');
    this.userId = config.userId ?? null;
    this.accessToken = config.accessToken ?? null;
  }

  get isRemoteConfigured(): boolean {
    return Boolean(this.baseUrl && this.userId);
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.userId) headers['X-User-Id'] = this.userId;
    if (this.accessToken) headers.Authorization = `Bearer ${this.accessToken}`;
    return headers;
  }

  async saveJournal(payload: SaveJournalRequest): Promise<JournalEntry | null> {
    if (!this.isRemoteConfigured) return null;
    try {
      const response = await fetch(`${this.baseUrl}/journal`, {
        method: 'POST',
        headers: this.headers(),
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
    if (!this.isRemoteConfigured) return null;
    try {
      const response = await fetch(`${this.baseUrl}/journal?limit=${limit}`, {
        headers: this.headers(),
      });
      if (!response.ok) return null;
      return (await response.json()) as JournalSummary;
    } catch {
      return null;
    }
  }

  async getMemory(): Promise<MemoryOverview> {
    if (this.isRemoteConfigured) {
      try {
        const response = await fetch(`${this.baseUrl}/memory`, { headers: this.headers() });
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
    if (this.isRemoteConfigured) {
      try {
        const response = await fetch(`${this.baseUrl}/memory/pages`, {
          method: 'PUT',
          headers: this.headers(),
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
    if (this.isRemoteConfigured) {
      try {
        await fetch(`${this.baseUrl}/memory`, {
          method: 'DELETE',
          headers: this.headers(),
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
    } catch {
      // Ignore storage errors
    }
    return true;
  }
}

export const defaultMemoryClient = new MemoryClient();
