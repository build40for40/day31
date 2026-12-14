import type { MemoryClient } from './client';

/** Every key the app keeps in the browser starts with this. Sign in (WorkOS) uses its own keys, so it survives. */
const APP_PREFIX = 'day31';

function clearAppKeys(storage: Storage) {
  const doomed: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key?.startsWith(APP_PREFIX)) doomed.push(key);
  }
  for (const key of doomed) storage.removeItem(key);
}

/**
 * "Wipe everything", for testing the whole journey again from a first visit.
 * Signed in: deletes this person's server memory too (journal, routines,
 * plans, saved photos). Then clears every day31 key in this browser. Keeps
 * you signed in. The caller reloads the page afterwards.
 */
export async function wipeEverything(client: MemoryClient): Promise<void> {
  await client.wipeAll();
  try {
    clearAppKeys(localStorage);
    clearAppKeys(sessionStorage);
  } catch {
    // Storage blocked (private mode): nothing stored to clear
  }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}
