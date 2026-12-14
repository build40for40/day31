import { describe, expect, it } from "vitest";
import { withSql } from "./testing";
import { readFile, restoreVersion, revertActor, versionsOf } from "./vault";
import { commit, INDEX_MD, LOG_MD, MAX_PAGE_CHARS, SCHEMA_MD, Wiki } from "./wiki";

describe("LLM wiki guard rails and versioned commits", () => {
  it("confines writes to valid wiki/ paths and protects pinned pages", async () => {
    await withSql((sql) => {
      const wiki = new Wiki(sql);
      expect(() => wiki.write("../escape.md", "nope")).toThrow();
      expect(() => wiki.write("raw/transcript.md", "nope")).toThrow();
      expect(() => wiki.write(LOG_MD, "overwrite log")).toThrow();
      expect(() => wiki.remove(SCHEMA_MD)).toThrow();
      expect(() => wiki.move(INDEX_MD, "wiki/other.md")).toThrow();
      expect(() => wiki.write("wiki/profile.md", "x".repeat(MAX_PAGE_CHARS + 1))).toThrow();
    });
  });

  it("refuses contact details (email and phone numbers) at write time", async () => {
    await withSql((sql) => {
      const wiki = new Wiki(sql);
      const fakePhone = ["07700", "900", "123"].join(" ");
      expect(() => wiki.write("wiki/profile.md", "Reach me at fake.person@example.com")).toThrow(/email/i);
      expect(() => wiki.write("wiki/profile.md", `Phone: ${fakePhone}`)).toThrow(/phone/i);
      // ISO dates must not trigger the phone check
      expect(() => wiki.write("wiki/profile.md", "Noted on 2026-12-14: prefers fragrance-free moisturiser.")).not.toThrow();
    });
  });

  it("collects writes in memory, commits atomically, updates log & FTS5 recall, and supports move + revert", async () => {
    await withSql(async (sql) => {
      const wiki = new Wiki(sql);
      wiki.write("wiki/profile.md", "# Profile\n\nCombination skin, sensitive to fragrance. See [[wiki/topics/winter-care]].\n");
      wiki.write("wiki/topics/winter-care.md", "# Winter care\n\nUses a richer ceramide barrier cream in December.\n");
      wiki.edit(INDEX_MD, "- [[wiki/SCHEMA]]: how Still's memory wiki is laid out", "- [[wiki/SCHEMA]]: how Still's memory wiki is laid out\n- [[wiki/profile]]: skin type and sensitivities\n- [[wiki/topics/winter-care]]: colder weather adjustments");

      // Nothing persisted until commit()
      expect(readFile(sql, "wiki/profile.md")).toBeNull();

      const changed = commit(sql, wiki, {
        op: "ingest",
        actor: "ingest:sess-1",
        summary: "Added skin profile and winter care page",
        now: "2026-12-14T09:00:00.000Z",
      });
      expect(changed).toEqual(["wiki/profile.md", "wiki/topics/winter-care.md", INDEX_MD]);
      expect(readFile(sql, LOG_MD)).toContain("ingest | Added skin profile and winter care page");

      // FTS5 recall finds the newly committed page
      const hits = await new Wiki(sql).search("ceramide barrier");
      expect(hits).toContain("wiki/topics/winter-care.md");

      // Move rewrites wikilinks across other pages
      const pass2 = new Wiki(sql);
      pass2.move("wiki/topics/winter-care.md", "wiki/topics/cold-weather.md");
      commit(sql, pass2, {
        op: "lint",
        actor: "lint:2026-12-14T10:00:00.000Z",
        summary: "Renamed winter-care to cold-weather",
        now: "2026-12-14T10:00:00.000Z",
      });
      expect(readFile(sql, "wiki/profile.md")).toContain("[[wiki/topics/cold-weather]]");
      expect(readFile(sql, "wiki/topics/winter-care.md")).toBeNull();

      // Revert the whole lint pass atomically
      const reverted = revertActor(sql, "lint:2026-12-14T10:00:00.000Z", "2026-12-14T10:05:00.000Z", [LOG_MD]);
      expect(reverted).toContain("wiki/profile.md");
      expect(readFile(sql, "wiki/profile.md")).toContain("[[wiki/topics/winter-care]]");
      expect(readFile(sql, "wiki/topics/winter-care.md")).toContain("ceramide");

      // Restore a specific version of a page
      const versions = versionsOf(sql, "wiki/profile.md");
      expect(versions.length).toBeGreaterThanOrEqual(2);
      const restored = restoreVersion(sql, versions.at(-1)!.id, "2026-12-14T10:10:00.000Z");
      expect(restored).toBe("wiki/profile.md");
    });
  });
});
