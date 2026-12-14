import { describe, expect, it } from "vitest";
import {
  journalPhotoKey,
  listRecentJournal,
  parseJournalInput,
  renderJournalSummary,
  upsertJournalEntry,
} from "./journal";
import { getRoutineDay, replaceRoutine, setRoutineCompletion } from "./routines";
import { withSql } from "./testing";
import { ToolError } from "./types";

describe("Typed SQLite tables: morning/evening routines and journal", () => {
  it("seeds default morning and evening routines, updates steps, and tracks daily completions", async () => {
    await withSql((sql) => {
      const initial = getRoutineDay(sql, "2026-12-14");
      expect(initial.morning.length).toBeGreaterThanOrEqual(3);
      expect(initial.evening.length).toBeGreaterThanOrEqual(3);
      expect(initial.morning.every((s) => !s.done)).toBe(true);

      const saved = replaceRoutine(
        sql,
        "morning",
        [
          { label: "Lukewarm water rinse", notes: "Skip cleanser when dry" },
          { label: "Mineral SPF 50", notes: "No white cast" },
        ],
        "2026-12-14T08:00:00.000Z",
      );
      expect(saved).toHaveLength(2);

      const done = setRoutineCompletion(sql, "2026-12-14", "morning", saved[0].id, true, "2026-12-14T08:05:00.000Z");
      expect(done.done).toBe(true);

      const day = getRoutineDay(sql, "2026-12-14");
      expect(day.morning[0].done).toBe(true);
      expect(day.morning[1].done).toBe(false);

      // Separate date has clean completion state
      const nextDay = getRoutineDay(sql, "2026-12-15");
      expect(nextDay.morning[0].done).toBe(false);
    });
  });

  it("logs morning and evening journal entries with and without pictures and tracks 7-day reveal cadence", async () => {
    await withSql((sql) => {
      // Note-only morning entry (no camera needed)
      const am = upsertJournalEntry(
        sql,
        {
          date_key: "2026-12-14",
          period: "morning",
          note: "Skin feels calm after switching to fragrance-free cream.",
          mood: "grounded",
          has_photo: false,
          photo_key: null,
        },
        "2026-12-14T08:15:00.000Z",
      );
      expect(am.has_photo).toBe(false);
      expect(am.photo_key).toBeNull();

      // Evening entry with optional picture reference
      const pm = upsertJournalEntry(
        sql,
        {
          date_key: "2026-12-14",
          period: "evening",
          note: "Long workday, proud of keeping the routine simple.",
          mood: "tired",
          has_photo: true,
          photo_key: "fakehash/2026-12-14/evening-1.jpg",
        },
        "2026-12-14T21:30:00.000Z",
      );
      expect(pm.has_photo).toBe(true);
      expect(pm.photo_key).toBe("fakehash/2026-12-14/evening-1.jpg");

      // Both morning and evening on the same day count as 1 day logged
      const summary = listRecentJournal(sql, 14);
      expect(summary.entries).toHaveLength(2);
      expect(summary.days_logged).toBe(1);
      expect(summary.days_until_reveal).toBe(6);
      expect(summary.weekly_reveal_ready).toBe(false);

      // Log 6 more days -> day 7 triggers weekly_reveal_ready
      for (let d = 15; d <= 20; d++) {
        upsertJournalEntry(
          sql,
          {
            date_key: `2026-12-${d}`,
            period: "morning",
            note: `Day ${d} reflection.`,
            has_photo: false,
          },
          `2026-12-${d}T08:00:00.000Z`,
        );
      }
      const weekSummary = listRecentJournal(sql, 14);
      expect(weekSummary.days_logged).toBe(7);
      expect(weekSummary.days_until_reveal).toBe(0);
      expect(weekSummary.weekly_reveal_ready).toBe(true);
    });
  });

  it("persists makeup_state tags, renders them in summaries, and validates journal inputs strictly", async () => {
    expect(journalPhotoKey("user_abc", "2026-12-14", "morning")).toBe("users/user_abc/photos/14-12-2026-morning.jpg");
    expect(journalPhotoKey("user_abc", "2026-01-05", "evening")).toBe("users/user_abc/photos/05-01-2026-evening.jpg");

    expect(() => parseJournalInput({ period: "morning", note: "Missing date" })).toThrow(ToolError);
    expect(() => parseJournalInput({ date_key: "2026-02-31", period: "morning", note: "Bad calendar date" })).toThrow(ToolError);
    expect(() => parseJournalInput({ date_key: "2026-12-14", period: "afternoon", note: "Bad period" })).toThrow(ToolError);
    expect(() =>
      parseJournalInput({ date_key: "2026-12-14", period: "morning", note: "Bad makeup", makeup_state: "natural" }),
    ).toThrow(ToolError);

    const parsed = parseJournalInput({
      date_key: "2026-12-14",
      period: "morning",
      note: "Fresh morning scan",
      makeup_state: "bare",
      has_photo: true,
      photo_key: "users/user_abc/photos/14-12-2026-morning.jpg",
    });
    expect(parsed.makeup_state).toBe("bare");

    await withSql((sql) => {
      const bare = upsertJournalEntry(sql, parsed, "2026-12-14T08:00:00.000Z");
      expect(bare.makeup_state).toBe("bare");

      const madeUp = upsertJournalEntry(
        sql,
        {
          date_key: "2026-12-14",
          period: "evening",
          note: "Dinner look",
          makeup_state: "made-up",
          has_photo: true,
          photo_key: "users/user_abc/photos/14-12-2026-evening.jpg",
        },
        "2026-12-14T20:00:00.000Z",
      );
      expect(madeUp.makeup_state).toBe("made-up");

      const summary = listRecentJournal(sql, 14);
      expect(summary.entries.find((e) => e.period === "morning")?.makeup_state).toBe("bare");
      expect(summary.entries.find((e) => e.period === "evening")?.makeup_state).toBe("made-up");

      const rendered = renderJournalSummary(summary);
      expect(rendered).toContain("bare");
      expect(rendered).toContain("made-up");
    });
  });
});
