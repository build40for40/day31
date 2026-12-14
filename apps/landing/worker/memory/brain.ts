import { DurableObject } from "cloudflare:workers";
import type Anthropic from "@anthropic-ai/sdk";
import type { Plan } from "@day31/journey";
import { createClient, liveModel } from "./claude";
import {
  listPhotoKeys,
  listRecentJournal,
  renderJournalSummary,
  upsertJournalEntry,
  type JournalEntryInput,
  type JournalEntryRecord,
  type JournalSummary,
} from "./journal";
import { ingest, isRetryable, lint, LINT_EVERY_INGESTS } from "./memory";
import {
  acceptPlanAndReplaceRoutines,
  parseAcceptedPlan,
  readAcceptedPlan,
  type AcceptedPlanRecord,
  type AcceptPlanResult,
} from "./plan";
import { assembleContext } from "./prompt";
import { setRecallStrategy, syncReferenceIndex } from "./recall";
import { REFERENCE } from "./reference";
import {
  assertDateKey,
  getRoutineDay,
  renderRoutines,
  replaceRoutine,
  seedDefaultRoutines,
  setRoutineCompletion,
  type RoutineDayView,
  type RoutineStepInput,
  type RoutineStepRecord,
} from "./routines";
import { migrate } from "./schema";
import { seedWiki } from "./seed";
import { getSetting, saveSetting } from "./settings";
import { appendUserText, runTurn } from "./turn";
import { ToolError, type RitualPeriod, type Turn } from "./types";
import {
  listFiles,
  londonDate,
  londonDay,
  londonTime,
  nextLondonMidnight,
  readFile,
  recentVersions,
  restoreVersion,
  revertActor,
  versionsOf,
  type Page,
  type PageVersion,
} from "./vault";
import { appendLog, commit, INDEX_MD, lintReport, LOG_MD, SCHEMA_MD, Wiki, WIKI } from "./wiki";

export const IDLE_MINUTES = 30;
export const TURN_CAP = 40;
export const DAILY_TURN_CAP = 200;
export const INGEST_RETRY_MINUTES = [1, 5, 30, 120];
const MEMORY_TIMEOUT_MS = 10 * 60_000;

export type EndReason = "idle" | "turn_cap" | "midnight" | "explicit";
export type IngestStatus = "not_ended" | "pending" | "done" | "failed";

export interface Ingested {
  summary: string;
  pages: string[];
}

interface SessionRow extends Record<string, SqlStorageValue> {
  id: string;
  model: string;
  context: string;
  messages: string;
  turns: string;
  facts: string;
  user_turns: number;
  started_at: string;
  last_message_at: string;
  ended_at: string | null;
  end_reason: string | null;
  ingest_after: string | null;
  ingest_attempts: number;
  ingested_at: string | null;
  ingest: string | null;
  ingest_error: string | null;
}

export interface ChatResult {
  ok: true;
  session_id: string;
  reply: string;
  noted_facts: number;
  routine_updated: boolean;
  journal_logged: boolean;
}

export interface ChatErrorResult {
  ok: false;
  code: "ai_not_configured" | "daily_cap" | "turn_failed" | "bad_request";
  message: string;
}

export interface MemoryOverview {
  pages: Page[];
  versions: PageVersion[];
}

/**
 * Per-person Durable Object holding:
 * - LLM wiki (`files`, `file_versions`, `links`, `recall_index`)
 * - Typed tables (`routines`, `routine_steps`, `routine_completions`, `journal_entries`)
 * - Sessions & background ingest/lint passes on the alarm
 */
export class MirrorMemory extends DurableObject<Env> {
  private ready = false;

  private get sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  private init(): void {
    if (this.ready) return;
    this.ctx.storage.transactionSync(() => {
      const now = new Date().toISOString();
      if (migrate(this.sql, now) === 0) {
        seedWiki(this.sql, now);
        seedDefaultRoutines(this.sql, now);
      }
      syncReferenceIndex(this.sql);
    });
    this.ready = true;
  }

  // Routines (typed tables)

  getRoutines(dateKey?: string): RoutineDayView {
    this.init();
    const target = dateKey ?? londonDate(new Date().toISOString());
    return getRoutineDay(this.sql, target);
  }

  updateRoutine(period: RitualPeriod, steps: RoutineStepInput[]): RoutineStepRecord[] {
    this.init();
    return this.ctx.storage.transactionSync(() => replaceRoutine(this.sql, period, steps, new Date().toISOString()));
  }

  toggleRoutineCompletion(
    dateKey: string,
    period: RitualPeriod,
    stepId: string,
    completed: boolean,
  ): { step_id: string; done: boolean; completed_at: string | null } {
    this.init();
    return this.ctx.storage.transactionSync(() =>
      setRoutineCompletion(this.sql, dateKey, period, stepId, completed, new Date().toISOString()),
    );
  }

  // Accepted plan (typed table + atomic replacement of morning & evening routines)

  getAcceptedPlan(): AcceptedPlanRecord {
    this.init();
    return readAcceptedPlan(this.sql);
  }

  acceptPlan(plan: Plan, dateKey?: string): AcceptPlanResult {
    this.init();
    const validated = parseAcceptedPlan(plan);
    const now = new Date().toISOString();
    const targetDate = dateKey ? assertDateKey(dateKey) : londonDate(now);
    return this.ctx.storage.transactionSync(() =>
      acceptPlanAndReplaceRoutines(this.sql, validated, targetDate, now),
    );
  }

  // Daily journal (typed table, morning & evening, optional picture)

  getJournal(limit = 14): JournalSummary {
    this.init();
    return listRecentJournal(this.sql, limit);
  }

  saveJournalEntry(entry: JournalEntryInput): JournalEntryRecord {
    this.init();
    return this.ctx.storage.transactionSync(() => upsertJournalEntry(this.sql, entry, new Date().toISOString()));
  }

  listJournalPhotoKeys(): string[] {
    this.init();
    return listPhotoKeys(this.sql);
  }

  // Wiki transparency, user editing, undo, and wipe

  pages(): Page[] {
    this.init();
    return listFiles(this.sql, WIKI);
  }

  getMemory(): MemoryOverview {
    this.init();
    return {
      pages: listFiles(this.sql, WIKI),
      versions: recentVersions(this.sql, 30),
    };
  }

  listVersions(path: string): PageVersion[] {
    this.init();
    return versionsOf(this.sql, path);
  }

  /** Lets the person edit or create a wiki page directly through the same guard rails, recorded with actor `person`. */
  editPageByPerson(path: string, body: string, summary?: string): { ok: true; pages: string[] } | { ok: false; error: string } {
    this.init();
    try {
      const wiki = new Wiki(this.sql, REFERENCE, this.env.RECALL_STRATEGY);
      wiki.write(path, body);
      const pages = this.ctx.storage.transactionSync(() =>
        commit(this.sql, wiki, {
          op: "person",
          actor: "person",
          summary: summary?.trim() || `Edited ${path}`,
          now: new Date().toISOString(),
        }),
      );
      return { ok: true, pages };
    } catch (e) {
      if (e instanceof ToolError) return { ok: false, error: e.message };
      throw e;
    }
  }

  restoreVersion(id: number): string | null {
    this.init();
    return this.ctx.storage.transactionSync(() => restoreVersion(this.sql, id, new Date().toISOString()));
  }

  revert(actor: string): string[] {
    this.init();
    return this.ctx.storage.transactionSync(() => {
      const now = new Date().toISOString();
      const paths = revertActor(this.sql, actor, now, [LOG_MD]);
      appendLog(this.sql, `revert | ${actor}`, paths, now, `revert:${actor}`);
      return paths;
    });
  }

  setRecallStrategy(name: string | null): void {
    this.init();
    setRecallStrategy(this.sql, name);
  }

  /** Deletes everything this Durable Object holds (wiki, versions, routines, accepted plan, journal, sessions, and alarm). */
  async wipe(): Promise<string[]> {
    const photoKeys = this.ready ? listPhotoKeys(this.sql) : [];
    if (this.ready) {
      this.sql.exec("DELETE FROM accepted_plans");
    }
    // Compatibility date >= 2026-02-24 guarantees deleteAll() clears any scheduled alarm too.
    await this.ctx.storage.deleteAll();
    this.ready = false;
    return photoKeys;
  }

  // Live assistant turn

  async chat(text: string): Promise<ChatResult | ChatErrorResult> {
    this.init();
    const trimmed = text.trim();
    if (!trimmed) {
      return { ok: false, code: "bad_request", message: "Message cannot be empty." };
    }
    if (!this.env.ANTHROPIC_API_KEY) {
      console.warn(JSON.stringify({ event: "mirror_turn_skipped", reason: "no_api_key" }));
      return {
        ok: false,
        code: "ai_not_configured",
        message: "Assistant replies are temporarily unavailable until the AI key is configured.",
      };
    }

    const now = new Date();
    this.endExpiredSessions(now);
    if (this.turnsSince(new Date(now.getTime() - 24 * 3600 * 1000)) >= DAILY_TURN_CAP) {
      console.warn(JSON.stringify({ event: "mirror_turn_skipped", reason: "daily_cap" }));
      return {
        ok: false,
        code: "daily_cap",
        message: "You've reached today's reflection limit. Let's pick up again tomorrow.",
      };
    }

    const session = this.openSession() ?? this.startSession(now);
    const todayDateKey = londonDate(now.toISOString());

    try {
      const outcome = await runTurn({
        client: createClient(this.env.ANTHROPIC_API_KEY),
        model: session.model,
        context: session.context,
        messages: appendUserText(JSON.parse(session.messages), trimmed),
        sql: this.sql,
        todayDateKey,
        wiki: new Wiki(this.sql, REFERENCE, this.env.RECALL_STRATEGY),
      });

      const at = now.toISOString();
      const userTurns = session.user_turns + 1;

      this.ctx.storage.transactionSync(() => {
        for (const update of outcome.routineUpdates) {
          replaceRoutine(this.sql, update.period, update.steps, at);
        }
        for (const completion of outcome.completions) {
          // Ignore stale step ids silently if the routine was replaced in the same turn
          try {
            setRoutineCompletion(this.sql, completion.date_key, completion.period, completion.step_id, completion.completed, at);
          } catch (err) {
            if (!(err instanceof ToolError)) throw err;
          }
        }
        for (const entry of outcome.journalEntries) {
          upsertJournalEntry(this.sql, entry, at);
        }
        this.sql.exec(
          "UPDATE sessions SET messages = ?, turns = ?, facts = ?, user_turns = ?, last_message_at = ? WHERE id = ?",
          JSON.stringify(outcome.messages),
          JSON.stringify([...JSON.parse(session.turns), { role: "user", at, text: trimmed } satisfies Turn, ...outcome.turns]),
          JSON.stringify([...JSON.parse(session.facts), ...outcome.facts]),
          userTurns,
          at,
          session.id,
        );
      });

      if (userTurns >= TURN_CAP) {
        this.endSession(session.id, "turn_cap", new Date());
      }
      await this.setNextAlarm();

      console.log(
        JSON.stringify({
          event: "mirror_turn",
          session_id: session.id,
          model: session.model,
          user_turns: userTurns,
          noted_facts: outcome.facts.length,
          ...outcome.timings,
          usage: outcome.usage,
        }),
      );

      return {
        ok: true,
        session_id: session.id,
        reply: outcome.text,
        noted_facts: outcome.facts.length,
        routine_updated: outcome.routineUpdates.length > 0 || outcome.completions.length > 0,
        journal_logged: outcome.journalEntries.length > 0,
      };
    } catch (e) {
      console.error(JSON.stringify({ event: "mirror_turn_failed", session_id: session.id, model: session.model, error: String(e) }));
      return {
        ok: false,
        code: "turn_failed",
        message: "I lost the thread for a moment. Could you send that again?",
      };
    }
  }

  /** Ends the current open session so its facts and transcript get ingested into the wiki on the alarm. */
  async endCurrentSession(): Promise<{ ended: boolean; session_id: string | null }> {
    this.init();
    const open = this.openSession();
    if (!open) return { ended: false, session_id: null };
    this.endSession(open.id, "explicit", new Date());
    await this.setNextAlarm();
    return { ended: true, session_id: open.id };
  }

  // Alarm: end idle sessions -> ingest -> lint when due -> schedule next alarm

  async alarm(): Promise<void> {
    this.init();
    const tried = new Set<string>();
    this.endExpiredSessions(new Date());
    await this.ingestEndedSessions(tried);
    await this.lintIfDue();
    await this.setNextAlarm();
  }

  // Sessions helpers

  private startSession(now: Date): SessionRow {
    const at = now.toISOString();
    const row: SessionRow = {
      id: crypto.randomUUID(),
      model: liveModel(this.env),
      context: this.assembleContext(at),
      messages: "[]",
      turns: "[]",
      facts: "[]",
      user_turns: 0,
      started_at: at,
      last_message_at: at,
      ended_at: null,
      end_reason: null,
      ingest_after: null,
      ingest_attempts: 0,
      ingested_at: null,
      ingest: null,
      ingest_error: null,
    };
    this.sql.exec(
      "INSERT INTO sessions (id, model, context, started_at, last_message_at) VALUES (?, ?, ?, ?, ?)",
      row.id,
      row.model,
      row.context,
      at,
      at,
    );
    return row;
  }

  private openSession(): SessionRow | undefined {
    return this.sql.exec<SessionRow>("SELECT * FROM sessions WHERE ended_at IS NULL ORDER BY started_at DESC LIMIT 1").toArray()[0];
  }

  private endExpiredSessions(now: Date): void {
    for (const row of this.sql.exec<SessionRow>("SELECT * FROM sessions WHERE ended_at IS NULL").toArray()) {
      if (londonDate(row.started_at) !== londonDate(now.toISOString())) this.endSession(row.id, "midnight", now);
      else if (now.getTime() - Date.parse(row.last_message_at) >= IDLE_MINUTES * 60_000) this.endSession(row.id, "idle", now);
    }
  }

  private endSession(id: string, reason: EndReason, now: Date): void {
    const at = now.toISOString();
    this.sql.exec("DELETE FROM sessions WHERE id = ? AND user_turns = 0", id);
    this.sql.exec(
      "UPDATE sessions SET ended_at = ?, end_reason = ?, ingest_after = ? WHERE id = ? AND ended_at IS NULL",
      at,
      reason,
      at,
      id,
    );
  }

  private turnsSince(since: Date): number {
    return this.sql
      .exec<{ turns: number }>("SELECT COALESCE(SUM(user_turns), 0) AS turns FROM sessions WHERE last_message_at >= ?", since.toISOString())
      .one().turns;
  }

  private assembleContext(at: string): string {
    const today = londonDate(at);
    return assembleContext({
      schema: readFile(this.sql, SCHEMA_MD) ?? "",
      index: readFile(this.sql, INDEX_MD) ?? "",
      routines: renderRoutines(getRoutineDay(this.sql, today)),
      journal: renderJournalSummary(listRecentJournal(this.sql, 10)),
      reference: REFERENCE.map((note) => note.path),
      time: londonTime(at),
      today: londonDay(at),
    });
  }

  // Ingest & Lint

  private pendingIngests(): SessionRow[] {
    return this.sql
      .exec<SessionRow>("SELECT * FROM sessions WHERE ended_at IS NOT NULL AND ingested_at IS NULL AND ingest_error IS NULL ORDER BY ended_at, rowid")
      .toArray();
  }

  private async ingestEndedSessions(tried: Set<string>): Promise<void> {
    const due = this.pendingIngests().filter((row) => !tried.has(row.id) && Date.parse(row.ingest_after ?? row.ended_at!) <= Date.now());
    if (!due.length) return;
    if (!this.env.ANTHROPIC_API_KEY) {
      console.warn(JSON.stringify({ event: "mirror_ingest_skipped", reason: "no_api_key", pending: due.length }));
      return;
    }
    const client = createClient(this.env.ANTHROPIC_API_KEY, MEMORY_TIMEOUT_MS);
    for (const row of due) {
      tried.add(row.id);
      try {
        await this.ingestSession(client, row);
      } catch (e) {
        const wait = INGEST_RETRY_MINUTES[row.ingest_attempts];
        const retryable = isRetryable(e) && wait !== undefined;
        console.error(
          JSON.stringify({
            event: "mirror_ingest_failed",
            session_id: row.id,
            retryable,
            attempt: row.ingest_attempts + 1,
            error: String(e),
          }),
        );
        if (retryable) {
          this.sql.exec(
            "UPDATE sessions SET ingest_attempts = ingest_attempts + 1, ingest_after = ? WHERE id = ?",
            new Date(Date.now() + wait * 60_000).toISOString(),
            row.id,
          );
        } else {
          this.sql.exec("UPDATE sessions SET ingest_error = ? WHERE id = ?", e instanceof Error ? e.message : String(e), row.id);
        }
      }
    }
  }

  private async ingestSession(client: Anthropic, row: SessionRow): Promise<void> {
    const started = Date.now();
    const wiki = new Wiki(this.sql, REFERENCE, this.env.RECALL_STRATEGY);
    const sessionDay = londonDate(row.started_at);
    const source = {
      startedAt: row.started_at,
      turns: JSON.parse(row.turns),
      facts: JSON.parse(row.facts),
      routines: renderRoutines(getRoutineDay(this.sql, sessionDay)),
      journal: renderJournalSummary(listRecentJournal(this.sql, 10)),
    };
    const { summary, usage } = await ingest(client, this.sql, wiki, source);
    const pages = this.ctx.storage.transactionSync(() => {
      const current = this.sql.exec<SessionRow>("SELECT * FROM sessions WHERE id = ?", row.id).toArray()[0];
      if (!current || current.ingested_at) return null;
      const now = new Date().toISOString();
      const changed = commit(this.sql, wiki, { op: "ingest", actor: `ingest:${row.id}`, summary, now });
      const saved: Ingested = { summary, pages: changed };
      this.sql.exec("UPDATE sessions SET ingested_at = ?, ingest = ? WHERE id = ?", now, JSON.stringify(saved), row.id);
      return changed;
    });
    console.log(
      JSON.stringify({
        event: "mirror_ingest",
        session_id: row.id,
        pages: pages?.length ?? null,
        total_ms: Date.now() - started,
        usage,
      }),
    );
  }

  private async lintIfDue(): Promise<void> {
    if (!this.env.ANTHROPIC_API_KEY) return;
    const since = getSetting(this.sql, "linted_at") ?? "";
    const ingested = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM sessions WHERE ingested_at > ?", since).one().n;
    if (ingested < LINT_EVERY_INGESTS) return;
    const started = Date.now();
    const at = new Date().toISOString();
    saveSetting(this.sql, "linted_at", at);
    try {
      const wiki = new Wiki(this.sql, REFERENCE, this.env.RECALL_STRATEGY);
      const { summary, usage } = await lint(createClient(this.env.ANTHROPIC_API_KEY, MEMORY_TIMEOUT_MS), this.sql, wiki, lintReport(this.sql));
      const pages = this.ctx.storage.transactionSync(() =>
        commit(this.sql, wiki, { op: "lint", actor: `lint:${at}`, summary, now: new Date().toISOString() }),
      );
      console.log(JSON.stringify({ event: "mirror_lint", pages: pages.length, total_ms: Date.now() - started, usage }));
    } catch (e) {
      console.error(JSON.stringify({ event: "mirror_lint_failed", error: String(e) }));
    }
  }

  private async setNextAlarm(): Promise<void> {
    const now = Date.now();
    const deadlines: number[] = [];
    const open = this.openSession();
    if (open) {
      deadlines.push(
        Date.parse(open.last_message_at) + IDLE_MINUTES * 60_000,
        Date.parse(nextLondonMidnight(new Date(now).toISOString())),
      );
    }
    if (this.env.ANTHROPIC_API_KEY) {
      deadlines.push(...this.pendingIngests().map((row) => Date.parse(row.ingest_after ?? row.ended_at!)));
    }
    if (deadlines.length) {
      await this.ctx.storage.setAlarm(Math.max(Math.min(...deadlines), now + 1_000));
    }
  }
}
