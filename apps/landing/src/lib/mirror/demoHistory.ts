import type { JournalCheckIn } from '../../hooks/useJournal';
import type { RitualPeriod } from '../../hooks/useRoutine';

export interface DayRoutineSummary {
  period: RitualPeriod;
  completed: string[];
  total: number;
}

export interface DayRecord {
  dateKey: string; // YYYY-MM-DD
  photoUrl: string | null;
  voiceNote: string | null;
  routines: DayRoutineSummary[];
  hasEntry: boolean;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDays(dateKey: string, delta: number): string {
  const d = parseDateKey(dateKey);
  d.setDate(d.getDate() + delta);
  return toDateKey(d);
}

/** e.g. "Mon 14 Dec" */
export function formatShortDialDate(dateKey: string): string {
  const d = parseDateKey(dateKey);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

/** e.g. "Monday, 14 December" */
export function formatLongDate(dateKey: string): string {
  const d = parseDateKey(dateKey);
  const fullDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return `${fullDays[d.getDay()]}, ${d.getDate()} ${MONTHS_LONG[d.getMonth()]}`;
}

/** e.g. "DEC" when day === 1 */
export function getMonthMarker(dateKey: string): string | null {
  const d = parseDateKey(dateKey);
  if (d.getDate() !== 1) return null;
  return MONTHS_SHORT[d.getMonth()].toUpperCase();
}

const SAMPLE_NOTES = [
  'Skin felt calmer after switching to lukewarm water this morning. Slept a full eight hours.',
  'Bit of dryness around the cheekbones from the cold wind on the walk home. Added an extra layer of night cream.',
  'Woke up feeling rested. Noticeably less redness around the nose today.',
  'Long day at the desk — kept the evening ritual slow and skipped actives tonight.',
  'Really liked how light the serum felt under SPF. Good lighting by the window today.',
  'Feeling grateful for a quiet Sunday morning. Skin barrier feels steady.',
  'Slight tightness after the gym, double-moisturised before bed.',
  'First week of keeping the routine simple — much easier to stick to.',
];

const MORNING_STEPS = ['Gentle cleanse', 'Hydrating serum', 'Moisturiser', 'Broad-spectrum SPF'];
const EVENING_STEPS = ['Dissolve SPF & makeup', 'Calm second cleanse', 'Barrier or treatment step', 'Night cream'];

/** Deterministic hash from YYYY-MM-DD so demo history stays stable as you scrub. */
function hashDateKey(dateKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Generates a realistic past-day record for demo/iteration, merged with any
 * real journal check-ins logged during the session.
 */
export function getDayRecord(
  dateKey: string,
  todayDateKey: string,
  realCheckIns: JournalCheckIn[],
  baseUrl: string,
  includeDemoHistory = false,
): DayRecord {
  const realForDay = realCheckIns.filter((c) => c.dateKey === dateKey);

  if (dateKey === todayDateKey) {
    const latestNote = realForDay.map((c) => c.note).filter(Boolean).pop() ?? null;
    const hasPhoto = realForDay.some((c) => c.hasPhoto);
    return {
      dateKey,
      photoUrl: hasPhoto ? `${baseUrl}mirror-placeholder.jpg` : null,
      voiceNote: latestNote,
      routines: [],
      hasEntry: realForDay.length > 0,
    };
  }

  if (!includeDemoHistory) {
    if (realForDay.length === 0) {
      return {
        dateKey,
        photoUrl: null,
        voiceNote: null,
        routines: [],
        hasEntry: false,
      };
    }

    const latestNote = realForDay.map((c) => c.note).filter(Boolean).pop() ?? null;
    return {
      dateKey,
      photoUrl: null,
      voiceNote: latestNote,
      routines: [],
      hasEntry: true,
    };
  }

  // Deterministic seeded history for past days so scrolling the altimeter feels rich
  const h = hashDateKey(dateKey);
  const hasSeededEntry = h % 5 !== 0; // ~80% of past days have an entry

  if (!hasSeededEntry && realForDay.length === 0) {
    return {
      dateKey,
      photoUrl: null,
      voiceNote: null,
      routines: [],
      hasEntry: false,
    };
  }

  const realNote = realForDay.map((c) => c.note).filter(Boolean).pop();
  const note = realNote ?? (h % 3 !== 0 ? SAMPLE_NOTES[h % SAMPLE_NOTES.length] : null);

  const guideIdx = (h % 6) + 1;
  const photoUrl = h % 4 !== 0 ? `${baseUrl}guides/tone-${guideIdx}-straight.jpg` : `${baseUrl}mirror-placeholder.jpg`;

  const amCount = h % 7 === 0 ? 3 : 4;
  const pmCount = h % 4 === 0 ? 0 : h % 3 === 0 ? 3 : 4;
  const routines: DayRoutineSummary[] = [
    {
      period: 'morning',
      completed: MORNING_STEPS.slice(0, amCount),
      total: MORNING_STEPS.length,
    },
  ];
  if (pmCount > 0) {
    routines.push({
      period: 'evening',
      completed: EVENING_STEPS.slice(0, pmCount),
      total: EVENING_STEPS.length,
    });
  }

  return {
    dateKey,
    photoUrl,
    voiceNote: note,
    routines,
    hasEntry: true,
  };
}
