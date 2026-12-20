import { Injectable, Logger, MessageEvent, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Observable } from 'rxjs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { Role } from '../../generated/prisma/client.js';
import { AuthService } from '../auth/auth.service.js';
import { ReorderService } from '../inventory/reorder.service.js';
import { canHear, REORDER_INPUT_TABLES } from './live.tables.js';

const CHANNEL = 'pava_changes';

/** Notifications that arrive within this long of each other are handled as one change. */
const MERGE_MS = 150;
/** A live query is never worked out more often than this, however fast the writes come. */
const MIN_GAP_MS = 750;
const HEARTBEAT_MS = 25_000;
const SESSION_CHECK_MS = 60_000;
const LISTEN_PING_MS = 30_000;

export interface LiveWho {
  role: Role;
  permissions: string[];
}

/** A result the server keeps current and pushes, instead of the browser asking for it again. */
export interface LiveQuery<T = unknown> {
  name: string;
  /** Tables whose change can alter the result. */
  tables: readonly string[];
  /** Works the result out for someone with this role and these permissions. */
  run: (who: LiveWho) => Promise<T>;
  /** When the result next changes with no write at all (a day rolling over), as epoch ms. */
  nextChangeAt?: (now: number) => number | null;
}

interface Conn {
  id: string;
  userId: string;
  sid: string | null;
  who: LiveWho;
  queries: Set<string>;
  /** The last result sent per query, so an unchanged one is never sent twice. */
  sent: Map<string, string>;
  send: (type: string, data: string) => void;
  close: () => void;
}

/** One result per query per role-and-permissions: everyone who sees the same thing shares one run. */
interface Entry {
  key: string;
  query: LiveQuery;
  who: LiveWho;
  /** Bumped by every change; a run that finishes under an older number is thrown away. */
  version: number;
  json: string | null;
  flight: Promise<void> | null;
  again: boolean;
  lastStart: number;
  timer: NodeJS.Timeout | null;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

@Injectable()
export class LiveService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Live');

  private readonly queries = new Map<string, LiveQuery>();
  private readonly conns = new Map<string, Conn>();
  private readonly entries = new Map<string, Entry>();

  private stopped = false;
  private everListened = false;
  private listenClient: pg.Client | null = null;
  private pending = new Set<string>();
  private mergeTimer: NodeJS.Timeout | null = null;
  private sessionTimer: NodeJS.Timeout | null = null;

  constructor(
    private auth: AuthService,
    private reorder: ReorderService,
  ) {}

  onModuleInit() {
    void this.listenForever();
    this.sessionTimer = setInterval(() => void this.checkSessions(), SESSION_CHECK_MS);
    this.sessionTimer.unref();
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.mergeTimer) clearTimeout(this.mergeTimer);
    if (this.sessionTimer) clearInterval(this.sessionTimer);
    for (const entry of this.entries.values()) if (entry.timer) clearTimeout(entry.timer);
    for (const conn of [...this.conns.values()]) conn.close();
    await this.listenClient?.end().catch(() => undefined);
  }

  register(query: LiveQuery) {
    this.queries.set(query.name, query);
  }

  // ───────────────────────── Postgres side ─────────────────────────

  /**
   * One dedicated connection that stays on LISTEN. It must reach Postgres directly: a pooler in
   * transaction mode hands the connection to someone else between statements and LISTEN is lost.
   */
  private async listenForever() {
    const connectionString = process.env.LIVE_DATABASE_URL || process.env.DIRECT_URL || process.env.DATABASE_URL;
    let attempt = 0;

    while (!this.stopped) {
      const client = new pg.Client({ connectionString, keepAlive: true });
      let ping: NodeJS.Timeout | null = null;

      // Registered before connecting: an 'error' with no listener would take the whole process down.
      const closed = new Promise<void>((resolve) => {
        client.on('error', (err) => {
          this.log.warn(`Change listener dropped: ${err.message}`);
          resolve();
        });
        client.on('end', () => resolve());
      });

      try {
        await client.connect();
        client.on('notification', (msg) => this.onNotification(msg.payload));
        await client.query(`LISTEN ${CHANNEL}`);
        this.listenClient = client;
        attempt = 0;

        if (this.everListened) {
          // Whatever was written while we were deaf was missed: treat everything as changed.
          this.log.log('Change listener restored; refreshing everything');
          this.onChanges(new Set(['*']));
        } else {
          this.log.log('Listening for database changes');
        }
        this.everListened = true;

        // A silent network drop looks like a healthy idle connection; a query every so often shows it up.
        ping = setInterval(() => {
          client.query('SELECT 1').catch(() => void client.end().catch(() => undefined));
        }, LISTEN_PING_MS);
        ping.unref();

        await closed;
      } catch (err) {
        this.log.warn(`Could not listen for changes: ${(err as Error).message}`);
      } finally {
        if (ping) clearInterval(ping);
        this.listenClient = null;
        client.removeAllListeners('notification');
        await client.end().catch(() => undefined);
      }

      if (this.stopped) break;
      const wait = Math.min(30_000, 1_000 * 2 ** attempt++);
      await sleep(wait);
    }
  }

  private onNotification(table: string | undefined) {
    if (!table) return;
    this.pending.add(table);
    if (this.mergeTimer) return;
    this.mergeTimer = setTimeout(() => {
      this.mergeTimer = null;
      const tables = this.pending;
      this.pending = new Set();
      this.onChanges(tables);
    }, MERGE_MS);
  }

  // ───────────────────────── fan-out ─────────────────────────

  private onChanges(tables: ReadonlySet<string>) {
    const everything = tables.has('*');

    if (everything || [...tables].some((t) => REORDER_INPUT_TABLES.has(t))) this.reorder.invalidate();

    // 1. Tell each connection which of the changed tables it is allowed to hear about.
    for (const conn of this.conns.values()) {
      const heard = everything ? ['*'] : [...tables].filter((t) => canHear(conn.who.role, conn.who.permissions, t));
      if (heard.length > 0) conn.send('change', JSON.stringify({ tables: heard }));
    }

    // 2. Re-run every live query one of those tables can affect.
    for (const entry of this.entries.values()) {
      if (everything || entry.query.tables.some((t) => tables.has(t))) this.touch(entry);
    }
  }

  private touch(entry: Entry) {
    entry.version++;
    void this.refresh(entry);
  }

  private keyFor(name: string, who: LiveWho) {
    return `${name}|${who.role}|${[...who.permissions].sort().join(',')}`;
  }

  private subscribersOf(entry: Entry) {
    const out: Conn[] = [];
    for (const conn of this.conns.values()) {
      if (conn.queries.has(entry.query.name) && this.keyFor(entry.query.name, conn.who) === entry.key) out.push(conn);
    }
    return out;
  }

  private entryFor(name: string, who: LiveWho) {
    const key = this.keyFor(name, who);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        key,
        query: this.queries.get(name)!,
        who: { role: who.role, permissions: [...who.permissions] },
        version: 0,
        json: null,
        flight: null,
        again: false,
        lastStart: 0,
        timer: null,
      };
      this.entries.set(key, entry);
    }
    return entry;
  }

  /** Drops results nobody is watching any more, so a closed dashboard costs nothing. */
  private sweep() {
    for (const entry of [...this.entries.values()]) {
      if (this.subscribersOf(entry).length > 0) continue;
      if (entry.timer) clearTimeout(entry.timer);
      this.entries.delete(entry.key);
    }
  }

  /** Works the result out (once, however many are waiting) and sends it to whoever has not got this version. */
  private refresh(entry: Entry): Promise<void> {
    if (entry.flight) {
      entry.again = true;
      return entry.flight;
    }

    entry.flight = (async () => {
      do {
        entry.again = false;

        const wait = MIN_GAP_MS - (Date.now() - entry.lastStart);
        if (wait > 0) await sleep(wait);
        if (this.stopped || this.subscribersOf(entry).length === 0) return;

        entry.lastStart = Date.now();
        const startedAt = entry.version;

        try {
          const json = JSON.stringify(await entry.query.run(entry.who));
          if (entry.version !== startedAt) {
            // A write landed while this was being worked out; go round again with fresh data.
            entry.again = true;
            continue;
          }
          entry.json = json;
          this.deliver(entry);
        } catch (err) {
          this.log.warn(`Live query "${entry.query.name}" failed: ${(err as Error).message}`);
        }
      } while (entry.again);
    })().finally(() => {
      entry.flight = null;
      this.scheduleTimeBased(entry);
    });

    return entry.flight;
  }

  private deliver(entry: Entry, only?: Conn) {
    if (entry.json === null) return;
    const body = `{"q":${JSON.stringify(entry.query.name)},"data":${entry.json}}`;

    for (const conn of only ? [only] : this.subscribersOf(entry)) {
      if (conn.sent.get(entry.query.name) === entry.json) continue;
      conn.sent.set(entry.query.name, entry.json);
      conn.send('snapshot', body);
    }
  }

  /** Some results change with the clock rather than a write (Today at midnight). */
  private scheduleTimeBased(entry: Entry) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    if (!entry.query.nextChangeAt || this.stopped || !this.entries.has(entry.key)) return;

    const at = entry.query.nextChangeAt(Date.now());
    if (at === null) return;

    entry.timer = setTimeout(() => this.touch(entry), Math.max(1_000, at - Date.now()));
    entry.timer.unref();
  }

  // ───────────────────────── connections ─────────────────────────

  /** Whether a session may still hold a stream open (the same rules refreshing it would apply). */
  async assertSession(sid: string | undefined) {
    return sid ? this.auth.liveSession(sid) : null;
  }

  connect(user: { sub: string; sid?: string; role: Role; permissions: string[]; exp?: number }): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const conn: Conn = {
        id: randomUUID(),
        userId: user.sub,
        sid: user.sid ?? null,
        who: { role: user.role, permissions: user.permissions ?? [] },
        queries: new Set(),
        sent: new Map(),
        send: (type, data) => subscriber.next({ type, data }),
        close: () => subscriber.complete(),
      };
      this.conns.set(conn.id, conn);

      subscriber.next({ type: 'ready', data: JSON.stringify({ id: conn.id }) });

      // Proxies cut a connection that stays silent; this also tells the browser the stream is alive.
      const heartbeat = setInterval(() => subscriber.next({ type: 'ping', data: '{}' }), HEARTBEAT_MS);

      // A token with no session behind it can only be trusted until it expires.
      const expiry =
        !conn.sid && user.exp
          ? setTimeout(() => subscriber.complete(), Math.max(0, user.exp * 1000 - Date.now()))
          : null;

      return () => {
        clearInterval(heartbeat);
        if (expiry) clearTimeout(expiry);
        this.conns.delete(conn.id);
        this.sweep();
      };
    });
  }

  /** Sets which live queries a connection wants. Returns false if the connection is not this person's. */
  setQueries(connId: string, userId: string, names: string[]) {
    const conn = this.conns.get(connId);
    if (!conn || conn.userId !== userId) return false;

    const wanted = new Set(names);
    for (const name of wanted) if (!this.queries.has(name)) throw new Error(`Unknown live query "${name}"`);

    for (const name of [...conn.queries]) {
      if (!wanted.has(name)) {
        conn.queries.delete(name);
        conn.sent.delete(name);
      }
    }

    for (const name of wanted) {
      if (conn.queries.has(name)) continue;
      conn.queries.add(name);
      conn.sent.delete(name);
      this.start(conn, name);
    }

    this.sweep();
    return true;
  }

  private start(conn: Conn, name: string) {
    const entry = this.entryFor(name, conn.who);
    if (entry.json !== null && !entry.flight) this.deliver(entry, conn);
    else void this.refresh(entry);
  }

  // ───────────────────────── sessions ─────────────────────────

  /** Closes streams whose session ended, and picks up permission changes on the ones that did not. */
  private async checkSessions() {
    const bySession = new Map<string, Conn[]>();
    for (const conn of this.conns.values()) {
      if (!conn.sid) continue;
      bySession.set(conn.sid, [...(bySession.get(conn.sid) ?? []), conn]);
    }

    for (const [sid, conns] of bySession) {
      let who: LiveWho | null;
      try {
        who = await this.auth.liveSession(sid);
      } catch (err) {
        this.log.warn(`Session check failed: ${(err as Error).message}`);
        continue;
      }

      if (!who) {
        for (const conn of conns) conn.close();
        continue;
      }

      for (const conn of conns) {
        const same = conn.who.role === who.role && [...conn.who.permissions].sort().join() === [...who.permissions].sort().join();
        if (same) continue;

        conn.who = who;
        conn.sent.clear();
        for (const name of conn.queries) this.start(conn, name);
        this.sweep();
      }
    }
  }
}
