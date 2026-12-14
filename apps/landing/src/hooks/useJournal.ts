import { useCallback, useEffect, useState } from 'react';
import { defaultMemoryClient, type MemoryClient, type RitualPeriod } from '../lib/memory/client';

export interface JournalCheckIn {
  id: string;
  dateKey: string; // YYYY-MM-DD
  period: RitualPeriod;
  note: string;
  hasPhoto: boolean;
  capturedAt: string;
}

const STORAGE_KEY = 'day31.mirror.journal.v2';
const LEGACY_STORAGE_KEY = 'day31.mirror.journal.v1';
const REVEAL_CADENCE_DAYS = 7;

function todayKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function loadCheckIns(): JournalCheckIn[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => ({
      id: String(item.id ?? `${item.dateKey}-morning`),
      dateKey: String(item.dateKey ?? todayKey()),
      period: item.period === 'evening' ? 'evening' : 'morning',
      note: typeof item.note === 'string' ? item.note : '',
      hasPhoto: typeof item.hasPhoto === 'boolean' ? item.hasPhoto : true,
      capturedAt: String(item.capturedAt ?? new Date().toISOString()),
    }));
  } catch {
    return [];
  }
}

export interface RecordCheckInInput {
  period: RitualPeriod;
  note?: string;
  snapshotDataUrl?: string | null;
  dateKey?: string;
}

export function useJournal(memoryClient: MemoryClient = defaultMemoryClient) {
  const [checkIns, setCheckIns] = useState<JournalCheckIn[]>(loadCheckIns);
  const [justCaptured, setJustCaptured] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(checkIns));
    } catch {
      // Ignore storage errors
    }
  }, [checkIns]);

  useEffect(() => {
    if (!memoryClient.isRemoteConfigured) return;
    let active = true;
    memoryClient.getJournal(14).then((remote) => {
      if (!active || !remote) return;
      setCheckIns(
        remote.entries.map((entry) => ({
          id: entry.id,
          dateKey: entry.date_key,
          period: entry.period,
          note: entry.note,
          hasPhoto: entry.has_photo,
          capturedAt: entry.updated_at || entry.created_at,
        })),
      );
    });
    return () => {
      active = false;
    };
  }, [memoryClient]);

  const recordCheckIn = useCallback(
    ({ period, note, snapshotDataUrl = null, dateKey: inputDateKey }: RecordCheckInInput) => {
      const now = new Date();
      const dateKey = inputDateKey ?? todayKey();
      const existing = checkIns.find((item) => item.dateKey === dateKey && item.period === period);
      const trimmedNote = note !== undefined ? note.trim() : (existing?.note ?? '');
      const hasPhoto = Boolean(snapshotDataUrl) || Boolean(existing?.hasPhoto);
      if (!trimmedNote && !hasPhoto) return false;

      setCheckIns((prev) => {
        const prevExisting = prev.find((item) => item.dateKey === dateKey && item.period === period);
        const nextNote = note !== undefined ? note.trim() : (prevExisting?.note ?? '');
        const nextHasPhoto = Boolean(snapshotDataUrl) || Boolean(prevExisting?.hasPhoto);
        const withoutSameSlot = prev.filter((item) => !(item.dateKey === dateKey && item.period === period));
        return [
          ...withoutSameSlot,
          {
            id: `${dateKey}-${period}-${now.getTime()}`,
            dateKey,
            period,
            note: nextNote,
            hasPhoto: nextHasPhoto,
            capturedAt: now.toISOString(),
          },
        ];
      });

      // Fire-and-forget sync to the unified day31 Worker when signed in
      void memoryClient.saveJournal({
        date_key: dateKey,
        period,
        note: trimmedNote,
        has_photo: hasPhoto,
        photo_data_url: snapshotDataUrl,
      });

      setJustCaptured(true);
      window.setTimeout(() => setJustCaptured(false), 3000);
      return true;
    },
    [checkIns, memoryClient],
  );

  const clearJournal = useCallback(() => {
    setCheckIns([]);
  }, []);

  const today = todayKey();
  const hasCheckedInToday = checkIns.some((c) => c.dateKey === today);
  const getTodayEntry = useCallback(
    (period: RitualPeriod, dateKey?: string) => {
      const targetDateKey = dateKey ?? today;
      return checkIns.find((c) => c.dateKey === targetDateKey && c.period === period) ?? null;
    },
    [checkIns, today],
  );
  const daysLogged = new Set(checkIns.map((c) => c.dateKey)).size;
  const daysUntilReveal = Math.max(
    0,
    REVEAL_CADENCE_DAYS - (daysLogged % REVEAL_CADENCE_DAYS || (daysLogged > 0 ? REVEAL_CADENCE_DAYS : 0)),
  );

  return {
    checkIns,
    daysLogged,
    hasCheckedInToday,
    getTodayEntry,
    daysUntilReveal,
    justCaptured,
    recordCheckIn,
    clearJournal,
  };
}
