import { useCallback, useEffect, useState } from 'react';

export interface JournalCheckIn {
  id: string;
  dateKey: string; // YYYY-MM-DD
  capturedAt: string;
}

const STORAGE_KEY = 'day31.mirror.journal.v1';
const REVEAL_CADENCE_DAYS = 7;

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadCheckIns(): JournalCheckIn[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as JournalCheckIn[]) : [];
  } catch {
    return [];
  }
}

export function useJournal() {
  const [checkIns, setCheckIns] = useState<JournalCheckIn[]>(loadCheckIns);
  const [justCaptured, setJustCaptured] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(checkIns));
    } catch {
      // Ignore storage errors
    }
  }, [checkIns]);

  const recordCheckIn = useCallback((snapshotDataUrl: string | null) => {
    if (!snapshotDataUrl) return false;

    const now = new Date();
    const dateKey = todayKey();

    setCheckIns((prev) => {
      const withoutToday = prev.filter((item) => item.dateKey !== dateKey);
      return [
        ...withoutToday,
        {
          id: `${dateKey}-${now.getTime()}`,
          dateKey,
          capturedAt: now.toISOString(),
        },
      ];
    });

    setJustCaptured(true);
    window.setTimeout(() => setJustCaptured(false), 3000);
    return true;
  }, []);

  const hasCheckedInToday = checkIns.some((c) => c.dateKey === todayKey());
  const daysLogged = checkIns.length;
  const daysUntilReveal = Math.max(
    0,
    REVEAL_CADENCE_DAYS - (daysLogged % REVEAL_CADENCE_DAYS || (daysLogged > 0 ? REVEAL_CADENCE_DAYS : 0)),
  );

  return {
    checkIns,
    daysLogged,
    hasCheckedInToday,
    daysUntilReveal,
    justCaptured,
    recordCheckIn,
  };
}
