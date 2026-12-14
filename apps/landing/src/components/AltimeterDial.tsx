import { useCallback, useMemo, useRef, type PointerEvent, type WheelEvent } from 'react';
import { addDays, formatShortDialDate, getMonthMarker } from '../lib/mirror/demoHistory';

interface AltimeterDialProps {
  /** The anchor "today" date (YYYY-MM-DD). */
  todayKey: string;
  /** Currently focused date (YYYY-MM-DD). */
  selectedDateKey: string;
  /** Dates that have a logged check-in / note. */
  loggedDates: Set<string>;
  /** Called when the user scrubs or taps to another date. */
  onSelectDate: (dateKey: string) => void;
  /** How many past days to expose on the dial. */
  historyDays?: number;
}

const TICK_SPACING_PX = 16;

/**
 * Right-edge altimeter-style date dial.
 * Short white bars for days, longer luminous bars for the 1st of each month.
 * Scroll (wheel), drag vertically, or click any tick to travel through previous days.
 */
export function AltimeterDial({
  todayKey,
  selectedDateKey,
  loggedDates,
  onSelectDate,
  historyDays = 60,
}: AltimeterDialProps) {
  const dates = useMemo(() => {
    const list: string[] = [];
    // Index 0 is today (top-most recent), increasing index goes further back in time
    for (let i = 0; i <= historyDays; i++) {
      list.push(addDays(todayKey, -i));
    }
    return list;
  }, [todayKey, historyDays]);

  const activeIndex = useMemo(() => {
    const idx = dates.indexOf(selectedDateKey);
    return idx === -1 ? 0 : idx;
  }, [dates, selectedDateKey]);

  const wheelAccumRef = useRef(0);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartIndexRef = useRef(0);
  const pointerIdRef = useRef<number | null>(null);
  const didDragRef = useRef(false);

  const stepBy = useCallback(
    (delta: number) => {
      const next = Math.max(0, Math.min(dates.length - 1, activeIndex + delta));
      if (next !== activeIndex) {
        onSelectDate(dates[next]);
      }
    },
    [activeIndex, dates, onSelectDate],
  );

  const handleWheel = useCallback(
    (e: WheelEvent<HTMLElement>) => {
      e.preventDefault();
      wheelAccumRef.current += e.deltaY;
      const threshold = 24;
      if (Math.abs(wheelAccumRef.current) >= threshold) {
        const steps = Math.trunc(wheelAccumRef.current / threshold);
        wheelAccumRef.current -= steps * threshold;
        // Top-down chronological order: previous days are above, today is below.
        // Scrolling up (negative deltaY) moves to older days; scrolling down returns toward today.
        stepBy(-steps);
      }
    },
    [stepBy],
  );

  const handlePointerDown = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      dragStartYRef.current = e.clientY;
      dragStartIndexRef.current = activeIndex;
      pointerIdRef.current = e.pointerId;
      didDragRef.current = false;
    },
    [activeIndex],
  );

  const handlePointerMove = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (dragStartYRef.current === null || pointerIdRef.current !== e.pointerId) return;
      // Pulling down brings older days (above) into the center needle
      const dy = e.clientY - dragStartYRef.current;
      if (!didDragRef.current) {
        if (Math.abs(dy) < 4) return;
        didDragRef.current = true;
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }
      const deltaSteps = Math.round(dy / TICK_SPACING_PX);
      const next = Math.max(0, Math.min(dates.length - 1, dragStartIndexRef.current + deltaSteps));
      if (dates[next] !== selectedDateKey) {
        onSelectDate(dates[next]);
      }
    },
    [dates, onSelectDate, selectedDateKey],
  );

  const handlePointerUp = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== null && pointerIdRef.current !== e.pointerId) return;
    dragStartYRef.current = null;
    pointerIdRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);

  const isToday = activeIndex === 0;
  // Render a window of ticks around activeIndex for silky smoothness
  const visibleRadius = 15;

  return (
    <aside
      className={`altimeter ${!isToday ? 'is-history' : ''}`}
      aria-label="Date timeline"
      onWheel={handleWheel}
    >
      {/* Active focal readout beside the center needle */}
      <div className="altimeter__readout">
        {!isToday && (
          <button
            type="button"
            className="altimeter__today-pill"
            onClick={() => onSelectDate(todayKey)}
            aria-label="Return to today"
          >
            Today
          </button>
        )}
        <div className="altimeter__date-label" aria-live="polite">
          {formatShortDialDate(selectedDateKey)}
        </div>
        <span className="altimeter__needle" aria-hidden="true" />
      </div>

      {/* Scrollable / draggable tick scale */}
      <div
        className="altimeter__track"
        role="slider"
        tabIndex={0}
        aria-label="Scroll to visit previous days"
        aria-valuemin={0}
        aria-valuemax={historyDays}
        aria-valuenow={activeIndex}
        aria-valuetext={formatShortDialDate(selectedDateKey)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
            e.preventDefault();
            stepBy(1);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
            e.preventDefault();
            stepBy(-1);
          } else if (e.key === 'End' || e.key === 'Home') {
            e.preventDefault();
            onSelectDate(todayKey);
          }
        }}
      >
        {dates.map((dateKey, idx) => {
          // Previous days (higher idx) sit above (negative offset); today sits at the bottom
          const offset = activeIndex - idx;
          if (Math.abs(offset) > visibleRadius) return null;

          const monthMarker = getMonthMarker(dateKey);
          const isMonthStart = monthMarker !== null;
          const isSelected = idx === activeIndex;
          const hasLog = loggedDates.has(dateKey);
          const distanceRatio = Math.min(1, Math.abs(offset) / visibleRadius);
          const opacity = Math.max(0.08, 1 - distanceRatio * 0.92);

          return (
            <button
              key={dateKey}
              type="button"
              tabIndex={-1}
              className={`altimeter__tick ${isMonthStart ? 'is-month' : ''} ${isSelected ? 'is-selected' : ''}`}
              style={{
                transform: `translateY(${offset * TICK_SPACING_PX}px)`,
                opacity,
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (didDragRef.current) {
                  didDragRef.current = false;
                  return;
                }
                onSelectDate(dateKey);
              }}
              aria-label={formatShortDialDate(dateKey)}
            >
              {isMonthStart && <span className="altimeter__month-tag">{monthMarker}</span>}
              {hasLog && !isSelected && <span className="altimeter__dot" aria-hidden="true" />}
              <span className="altimeter__bar" aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </aside>
  );
}
