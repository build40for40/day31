import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MemoryClient } from './client';
import { wipeEverything } from './wipe';

function fakeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

describe('wipeEverything', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeStorage());
    vi.stubGlobal('sessionStorage', fakeStorage());
    vi.stubGlobal('window', {});
  });

  it('wipes the server memory and every day31 key, but keeps sign in', async () => {
    localStorage.setItem('day31.voice', 'off');
    localStorage.setItem('day31.mirror.journal.v2', '[]');
    localStorage.setItem('day31.anything.new', 'x');
    localStorage.setItem('workos:refresh-token', 'keep');
    sessionStorage.setItem('day31.session', 'x');
    const wipeAll = vi.fn().mockResolvedValue(true);

    await wipeEverything({ wipeAll } as unknown as MemoryClient);

    expect(wipeAll).toHaveBeenCalledOnce();
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem('workos:refresh-token')).toBe('keep');
    expect(sessionStorage.length).toBe(0);
  });
});
