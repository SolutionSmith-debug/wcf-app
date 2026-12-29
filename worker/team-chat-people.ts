// Who wrote what in Team chat, and whom it is for, when several people share one staff login (staff-people.ts). Salesforce keeps the
// words and knows only the logins; the app keeps whose they are (staff_chat: never the words) and puts the person back on each answer.
//
// Salesforce has already left out what the login may not see. On top of that, a message to one person under a shared login is seen by
// that person and its writer only. One to somebody under the writer's own login can't be sent "to" them in Salesforce, so there it goes
// to the login's own track or leadership, and for_profile here keeps it between the two.

import { CHAT_MOST, type ChatData, type ChatPerson, type ChatTask, type ChatThread, type ChatView, type ChatWords, type NewMessage } from "../src/lib/team-chat";
import type { TrackKey } from "../src/lib/tracks";
import { everyoneIn, isProfileId, personById, type Person } from "./staff-people";
import type { Env, StaffSession } from "./types";

interface Row {
  id: string; talk_id: string; login_id: string; profile_id: string; name: string; at: string; audience: string; person_login: string | null;
  for_profile: string | null; for_name: string | null; talk_login: string | null; talk_profile: string | null; todo: number; done: number; removed: number;
}
/** Just saved and not marked yet: nobody is shown it for this long, so one meant for a single person never slips out. */
const FRESH_MS = 120_000, NEW_MS = 7 * 86_400_000;
const all = async <T>(env: Env, sql: string, ...x: unknown[]): Promise<T[]> => (await env.DB.prepare(sql).bind(...x).all<T>()).results;

export class ChatPeople {
  private constructor(private env: Env, private s: StaffSession, private staff: Person[]) {}
  static async open(env: Env, s: StaffSession): Promise<ChatPeople> { return new ChatPeople(env, s, await everyoneIn(env)); }

  private get me(): string | null { return this.s.profileId ?? null; }
  /** What was written before there were profiles is the login's. It is somebody's own only while they are alone on it. */
  private get alone(): boolean { return !this.me || this.staff.filter((p) => p.active && p.login_id === this.s.sfUserId).length === 1; }

  /** Whether a talk that Salesforce shows this login is for this person too. r: any row of it. */
  private sees(r: Row, track: TrackKey | null): boolean {
    if (!this.me) return r.for_profile === null;
    if (r.talk_profile === this.me) return true;
    if (r.for_profile) return r.for_profile === this.me;
    if (r.audience === "person") return r.person_login === this.s.sfUserId || (r.talk_profile === null && r.talk_login === this.s.sfUserId);
    return r.audience === "everyone" || track === null || r.audience === track;
  }
  private rowsOf(talks: string[]): Promise<Row[]> {
    return all<Row>(this.env, "SELECT * FROM staff_chat WHERE talk_id IN (SELECT value FROM json_each(?))", JSON.stringify(talks));
  }

  /** The talks as this person has them: the ones for somebody else are left out, and each line has the name of whoever wrote it. */
  async threads(raw: ChatThread[], track: TrackKey | null): Promise<ChatThread[]> {
    if (!raw.length) return raw;
    const rows = new Map((await this.rowsOf(raw.map((t) => t.id))).map((r) => [r.id, r]));
    const steps = new Map((await all<{ task_id: string; at: string; name: string }>(this.env, "SELECT * FROM staff_chat_steps WHERE task_id IN (SELECT value FROM json_each(?))",
      JSON.stringify(raw.flatMap((t) => t.tasks.map((k) => k.id))))).map((x) => [`${x.task_id} ${x.at}`, x.name]));
    const shared = new Set(this.staff.map((p) => p.login_name)), fresh = new Date(Date.now() - FRESH_MS).toISOString();
    const words = <T extends ChatWords>(w: T): T => {
      const r = rows.get(w.id);
      return r ? { ...w, who: r.name, mine: this.me ? r.profile_id === this.me : w.mine } : { ...w, mine: w.mine && this.alone };
    };
    return raw.flatMap((t) => {
      const r = rows.get(t.id);
      if (r ? !this.sees(r, track) : shared.has(t.who) && t.at > fresh) return [];
      return [{
        ...words(t), ...(r?.for_profile ? { to: "person" as const, personId: r.for_profile, person: r.for_name } : {}),
        answers: t.answers.map(words),
        tasks: t.tasks.map((k): ChatTask => {
          const at = k.steps.map((x) => ({ ...x, who: steps.get(`${k.id} ${x.at}`) ?? x.who })), last = at.at(-1);
          return { ...words(k), steps: at, doneBy: k.doneOn && last?.done ? last.who : k.doneBy };
        }),
      }];
    });
  }

  /** Whom this person can write to: a login with people under it is those people. */
  private people(logins: ChatPerson[], track: TrackKey | null): ChatPerson[] {
    if (!this.me) return logins;
    const under = (login: string, t: TrackKey | null): ChatPerson[] => this.staff.filter((p) => p.active && p.login_id === login && p.id !== this.me).map((p) => ({ id: p.id, name: p.name, track: t }));
    return [...logins.flatMap((l) => { const them = under(l.id, l.track); return them.length ? them : [l]; }), ...under(this.s.sfUserId, track)].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The whole page. d: what Salesforce gave the login, asked for as long as it can be (CHAT_MOST), then cut to n here. */
  async page(d: ChatData, show: ChatView, n: number): Promise<ChatData> {
    const threads = await this.threads(d.threads, d.track);
    if (!this.me) return { ...d, threads };
    const talk = new Map(threads.flatMap((t) => t.tasks.map((k) => [k.id, { t, k }] as const)));
    const tasks = d.tasks.filter((x) => {
      const it = talk.get(x);
      return !!it && (show !== "asked" || it.k.mine) && (show !== "me" || it.t.to !== "person" || !it.k.mine);
    });
    const listed = show === "all" || show === "board";
    const total = listed ? d.total - (d.threads.length - threads.length) : d.total - (d.tasks.length - tasks.length);
    const cut = tasks.slice(0, n), kept = new Set(cut.map((x) => talk.get(x)!.t.id));
    const news = await this.news(d.track), last = await this.lastOnBoard();
    const mine = last && last.at === d.board.at ? { who: last.name, mine: last.profile_id === this.me } : { mine: d.board.mine && this.alone };
    return {
      ...d, people: this.people(d.people, d.track), threads: listed ? threads.slice(0, n) : threads.filter((t) => kept.has(t.id)), tasks: cut, total: Math.max(0, total),
      waiting: show === "me" ? Math.max(0, total) : Math.max(0, d.waiting - (await this.notMine(d.track))), news: news.board + news.rest, board: { ...d.board, ...mine, news: news.board },
    };
  }
  private lastOnBoard = () => this.env.DB.prepare("SELECT * FROM staff_chat WHERE audience = 'everyone' AND todo = 0 AND removed = 0 ORDER BY at DESC, id DESC LIMIT 1").first<Row>();

  /** Things to do that Salesforce counts for the login but that wait on somebody else under it, or are between two other people. */
  private async notMine(track: TrackKey | null): Promise<number> {
    return (await all<Row>(this.env, "SELECT * FROM staff_chat WHERE todo = 1 AND done = 0 AND removed = 0 AND (for_profile IS NOT NULL OR audience = 'person')")).filter((r) => {
      const counted = r.audience === "person" ? r.login_id !== this.s.sfUserId && [r.person_login, r.talk_login].includes(this.s.sfUserId) : r.audience === (track ?? "leadership");
      return counted && (!this.sees(r, track) || r.profile_id === this.me);
    }).length;
  }
  /** Whether something to do on Home waits on this person, and who asked. null: it isn't theirs. */
  async asks<T extends { id: string }>(items: T[], track: TrackKey | null): Promise<(T & { asker: string | null; toOne: boolean })[]> {
    const rows = new Map((await all<Row>(this.env, "SELECT * FROM staff_chat WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(items.map((i) => i.id)))).map((r) => [r.id, r]));
    return items.flatMap((i) => {
      const r = rows.get(i.id), toOne = !!r && (r.for_profile !== null || r.audience === "person");
      return r && (!this.sees(r, track) || (toOne && r.profile_id === this.me)) ? [] : [{ ...i, asker: r?.name ?? null, toOne }];
    });
  }

  // ── what is new ────────────────────────────────────────────────────────────

  private async marks(): Promise<{ board: string; rest: string }> {
    const r = await this.env.DB.prepare("SELECT board_at, rest_at FROM staff_chat_reads WHERE profile_id = ?").bind(this.me).first<{ board_at: string; rest_at: string }>();
    const week = new Date(Date.now() - NEW_MS).toISOString();
    return { board: r?.board_at ?? week, rest: r?.rest_at ?? week };
  }
  /** Written by someone else since this person last looked. */
  async news(track: TrackKey | null): Promise<{ board: number; rest: number }> {
    const m = await this.marks(), out = { board: 0, rest: 0 };
    for (const r of await all<Row>(this.env, "SELECT * FROM staff_chat WHERE at > ? AND removed = 0 AND profile_id <> ? ORDER BY at DESC LIMIT 2000", m.board < m.rest ? m.board : m.rest, this.me)) {
      const k = r.audience === "everyone" ? "board" : "rest";
      if (r.at > m[k] && this.sees(r, track)) out[k]++;
    }
    return out;
  }
  async read(at: string, board: boolean): Promise<void> {
    const m = await this.marks(), now_ = new Date().toISOString(), to = at > now_ ? now_ : at;
    if (board) m.board = to > m.board ? to : m.board; else m.rest = to > m.rest ? to : m.rest;
    await this.env.DB.prepare(
      `INSERT INTO staff_chat_reads (profile_id, board_at, rest_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (profile_id) DO UPDATE SET board_at = max(board_at, ?2), rest_at = max(rest_at, ?3)`,
    ).bind(this.me, m.board, m.rest).run();
  }

  // ── writing ────────────────────────────────────────────────────────────────

  /** How a message goes to Salesforce, and the one person it is for. null: nobody by that name can be written to. */
  async send(to: ChatThread["to"], person: string | null, track: TrackKey | null): Promise<{ to: NewMessage["to"]; person: string | null; for: Person | null; quiet: boolean } | null> {
    if (to !== "person" || !isProfileId(person)) return { to, person, for: null, quiet: false };
    const p = await personById(this.env, person);
    if (!this.me || !p || p.active !== 1 || p.id === this.me) return null;
    // quiet: Salesforce would email everyone else on that track.
    return p.login_id === this.s.sfUserId ? { to: track ?? "leadership", person: null, for: p, quiet: true } : { to: "person", person: p.login_id, for: p, quiet: false };
  }
  /** Before a change: whether this person may touch it. own: only its writer. */
  async may(about: string, own: boolean, track: TrackKey | null): Promise<boolean> {
    const r = await this.env.DB.prepare("SELECT * FROM staff_chat WHERE id = ?").bind(about).first<Row>();
    if (!r) return !own || this.alone;
    if (!own || !this.me) return this.sees(r, track);
    return r.profile_id === this.me;
  }
  /** The talk something is in was kept to two people under one login, so nobody else is emailed about it. */
  async quiet(about: string): Promise<boolean> {
    const r = await this.env.DB.prepare("SELECT * FROM staff_chat WHERE id = ?").bind(about).first<Row>();
    return !!r?.for_profile && r.audience !== "person";
  }

  /** Marks what was just saved as this person's. t: the talk as Salesforce gave it back, before names are put on. Pressing again finds it marked. */
  async wrote(t: ChatThread, kind: "post" | "reply" | "task", text: string, whom: Person | null): Promise<void> {
    if (!this.me) return;
    const rows = await this.rowsOf([t.id]), had = new Set(rows.map((r) => r.id)), talk = rows.find((r) => r.id === t.id) ?? rows[0];
    const own = (kind === "task" ? t.tasks.filter((k) => k.id !== t.id) : t.answers).filter((w) => w.mine).sort((a, b) => b.at.localeCompare(a.at));
    const it: ChatWords | undefined = kind === "post" ? t : own.find((w) => w.text === text) ?? own.find((w) => !had.has(w.id));
    if (!it || had.has(it.id)) return;
    const post = kind === "post";
    await this.env.DB.prepare(
      `INSERT OR IGNORE INTO staff_chat (id, talk_id, login_id, profile_id, name, at, audience, person_login, for_profile, for_name, talk_login, talk_profile, todo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(it.id, t.id, this.s.sfUserId, this.me, this.s.displayName, it.at, t.to, t.personId, post ? whom?.id ?? null : talk?.for_profile ?? null, post ? whom?.name ?? null : talk?.for_name ?? null,
      post ? this.s.sfUserId : talk?.talk_login ?? (t.mine ? this.s.sfUserId : this.staff.find((p) => p.login_name === t.who)?.login_id ?? null), post ? this.me : talk?.talk_profile ?? null, kind === "task" || (post && t.tasks.length > 0) ? 1 : 0).run();
  }
  /** Something was checked off or opened again. When somebody else had done it a moment before, the last line is theirs and stays so. */
  async checked(t: ChatThread, about: string, done: boolean): Promise<void> {
    await this.env.DB.prepare("UPDATE staff_chat SET done = ? WHERE id = ?").bind(done ? 1 : 0, about).run();
    const last = t.tasks.find((k) => k.id === about)?.steps.at(-1);
    if (!this.me || !last || last.done !== done || last.who !== (this.s.loginName ?? "") || Date.now() - Date.parse(last.at) > FRESH_MS) return;
    await this.env.DB.prepare("INSERT OR IGNORE INTO staff_chat_steps (task_id, at, name) VALUES (?, ?, ?)").bind(about, last.at, this.s.displayName).run();
  }
  async tookBack(about: string): Promise<void> {
    await this.env.DB.prepare("UPDATE staff_chat SET removed = 1 WHERE id = ?").bind(about).run();
  }
}
/** What to ask Salesforce for, so there is still a full page after the ones for somebody else are left out. */
export const askFor = (s: StaffSession, n: number): number => (s.profileId ? CHAT_MOST : n);
