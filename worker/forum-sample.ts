// Sample community for localhost with DEV_MOCK=1 only. Everyone and everything here is made up.
//
// It answers in the same shapes as the Apex classes WCF_MemberForum and WCF_AppForum, so the Worker's own shaping and
// checks run on it exactly as they do on Salesforce's answers, and it follows the same rules (salesforce/classes/
// WCF_Forum.cls): who is in which space, what waits for a moderator, what a report does. Kept until the dev server
// restarts. The settings start OPEN here so the pages can be seen; in Salesforce they start closed.

import { PAGE, POST_MAX, REPLY_MAX, cleanPhrase, cleanPostText, type ForumSettings, type HeldFor, type HideReason, type ReportReason, type SpaceKind, type StaffPostStatus } from "../src/lib/forum";

/** What a refusal looks like from here: the status and code Salesforce would have answered with. */
export class SampleStop extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409, readonly code: string) {
    super(code);
  }
}

export const SAMPLE_CLASS = "a0CSAMPLE000001";
const CLASS_NAME = "Sample January class";
const ME = "003SAMPLE0000001";
const STAFF = "Sample Staff";

interface Person { id: string; first: string; last: string; photo: string | null; classId: string | null; graduate: boolean }
const person = (n: number, first: string, last: string, classId: string | null, graduate: boolean, photo = false): Person => ({
  id: `003SAMPLE${String(n).padStart(7, "0")}`, first, last, classId, graduate, photo: photo ? `069SAMPLE00${String(300 + n).padStart(4, "0")}` : null,
});
// The sample member is in a class and, so the graduates' space can be seen, also counts as finished (as on the Graduates page).
const PEOPLE: Person[] = [
  person(1, "Sam", "Rivera", SAMPLE_CLASS, true),
  person(2, "Pat", "Nowhere", null, false),
  person(11, "Alex", "Park", SAMPLE_CLASS, false, true),
  person(12, "Casey", "Nolan", SAMPLE_CLASS, false),
  person(13, "Drew", "Hale", SAMPLE_CLASS, false),
  person(21, "Avery", "Brook", null, true, true),
  person(22, "Blake", "Cole", null, true),
];
const who = (id: string | null): Person | undefined => PEOPLE.find((p) => p.id === id);

interface Report { by: string; reason: ReportReason; at: string; open: boolean }
interface Post {
  id: string; n: number; kind: SpaceKind; cohort: string | null; parent: string | null; author: string | null; staff: string | null;
  text: string; at: string; activity: number; status: StaffPostStatus; heldFor: HeldFor | null; watch: boolean; shownOn: number | null;
  decided: { action: "show" | "hide"; by: string; on: string; reason: HideReason | null } | null; reports: Report[];
}

interface Store { settings: ForumSettings; saved: boolean; changedBy: string | null; changedOn: string | null; posts: Post[]; n: number }
let store: Store | null = null;

function db(): Store {
  if (store) return store;
  const s: Store = {
    settings: { open: true, posting: true, reviewFirst: true, holdWatched: true, supportNote: true, reportsToHide: 1, watchPhrases: ["sample watch phrase"] },
    saved: true, changedBy: STAFF, changedOn: new Date(Date.now() - 3 * 86_400_000).toISOString(), posts: [], n: 0,
  };
  store = s;
  const ago = (hours: number) => Date.now() - hours * 3_600_000;
  const add = (kind: SpaceKind, parent: Post | null, author: string | null, text: string, hours: number, over: Partial<Post> = {}): Post => {
    const t = ago(hours);
    const p: Post = {
      id: `a0PSAMPLE${String(++s.n).padStart(6, "0")}`, n: s.n, kind, cohort: kind === "class" ? SAMPLE_CLASS : null, parent: parent?.id ?? null,
      author, staff: author ? null : STAFF, text, at: new Date(t).toISOString(), activity: t, status: "shown", heldFor: null, watch: false,
      shownOn: t, decided: null, reports: [], ...over,
    };
    s.posts.push(p);
    if (parent && p.status === "shown") parent.activity = Math.max(parent.activity, t);
    return p;
  };
  const welcome = add("class", null, null, "Welcome to your class space. Say hello, and tell us one thing you hope to get from the next seven weeks.", 72);
  add("class", welcome, "003SAMPLE0000011", "Hello all. Hoping to get better at slowing down before I react.", 70);
  add("class", welcome, ME, "Hi everyone. Looking forward to week two.", 60);
  const walk = add("class", null, "003SAMPLE0000012", "Anyone else doing the breathing practice on a walk instead of sitting? It works better for me.", 30);
  add("class", walk, "003SAMPLE0000013", "Same here. I do it with the dog first thing.", 28);
  add("class", null, ME, "Sample post that is waiting to be read before it shows.", 2, { status: "waiting", heldFor: "review", shownOn: null });
  add("class", walk, "003SAMPLE0000011", "Sample reply a classmate reported.", 5, {
    status: "waiting", heldFor: "reported", reports: [{ by: "003SAMPLE0000013", reason: "unkind", at: new Date(ago(4)).toISOString(), open: true }],
  });
  add("class", null, "003SAMPLE0000013", "Sample post that matched the sample watch phrase.", 1, { status: "waiting", heldFor: "watch", watch: true, shownOn: null });
  const grads = add("graduates", null, null, "This space is for everyone who has finished the course. Share what is working for you.", 200);
  add("graduates", grads, "003SAMPLE0000021", "Six months on and the weekly check-in with my team is still going.", 190);
  add("graduates", null, "003SAMPLE0000022", "Thinking of helping at the next event. Has anyone done the pantry day?", 20);
  return s;
}

/** Start again from the first sample posts (tests). */
export function resetForumSample(): void {
  store = null;
}

// ── the rules (WCF_Forum) ────────────────────────────────────────────────────

const plain = (s: string): string => cleanPhrase(s) ?? "";
const watched = (text: string, phrases: string[]): boolean => phrases.some((p) => ` ${plain(text)} `.includes(` ${p} `));
/** Sample staff always moderate, so posting only stops when the settings say so. */
const posting = (s: Store): boolean => s.settings.open && s.settings.posting;

function spacesFor(contactId: string): { kind: SpaceKind; cohort: string | null; name: string | null }[] {
  const p = who(contactId);
  if (!p) return [];
  return [
    ...(p.classId ? [{ kind: "class" as const, cohort: p.classId, name: CLASS_NAME }] : []),
    ...(p.graduate ? [{ kind: "graduates" as const, cohort: null, name: null }] : []),
  ];
}
const inSpace = (contactId: string, kind: unknown, cohort: unknown) => spacesFor(contactId).find((s) => s.kind === kind && s.cohort === (cohort ?? null));
const listed = (kind: SpaceKind, cohort: string | null, id: string): boolean => {
  const p = who(id);
  return Boolean(p && (kind === "class" ? p.classId === cohort : p.graduate));
};

/** One post as this member gets it from Salesforce (before the Worker swaps ids for refs). */
function view(p: Post, contactId: string): Record<string, unknown> {
  const mine = p.author === contactId, wcf = p.author === null;
  let state = "gone";
  if (p.status === "shown") state = mine || wcf || listed(p.kind, p.cohort, p.author!) ? "shown" : "gone";
  else if (mine && (p.status === "waiting" || p.status === "hidden")) state = p.status;
  const a = who(p.author);
  const gone = state === "gone";
  return {
    id: p.id, state, mine: mine && !gone, wcf: wcf && !gone, first: gone || wcf ? null : a?.first ?? null, initial: gone || wcf ? null : a?.last.slice(0, 1) ?? null,
    photo: gone || mine || wcf ? null : a?.photo ?? null, text: gone ? null : p.text, at: p.at,
  };
}

function threads(s: Store, contactId: string, kind: SpaceKind, cohort: string | null, before: { at: number; id: string } | null): Record<string, unknown> {
  let tops = s.posts.filter((p) => !p.parent && p.kind === kind && p.cohort === cohort && (p.status === "shown" || p.author === contactId || p.shownOn !== null))
    .sort((a, b) => b.activity - a.activity || b.n - a.n);
  if (before) {
    const last = s.posts.find((p) => p.id === before.id);
    tops = tops.filter((p) => p.activity < before.at || (p.activity === before.at && p.n < (last?.n ?? 0)));
  }
  const page = tops.slice(0, PAGE);
  const more = tops.length > PAGE ? { at: page[page.length - 1].activity, id: page[page.length - 1].id } : null;
  const posts = page.flatMap((t) => {
    const replies = s.posts.filter((r) => r.parent === t.id && (r.status === "shown" || r.author === contactId)).sort((a, b) => a.n - b.n)
      .map((r) => view(r, contactId)).filter((r) => r.state !== "gone");
    const v = view(t, contactId);
    return v.state === "gone" && replies.length === 0 ? [] : [{ ...v, replies }];
  });
  return { posts, more };
}

// ── the member's side (WCF_MemberForum) ──────────────────────────────────────

export function sampleFeed(contactId: string): Record<string, unknown> {
  const s = db();
  const spaces = s.settings.open ? spacesFor(contactId).map((sp) => ({ ...threads(s, contactId, sp.kind, sp.cohort, null), ...sp })) : [];
  return { contactId, open: s.settings.open, posting: posting(s), spaces };
}

function mustBeOpen(s: Store): void {
  if (!s.settings.open) throw new SampleStop(409, "closed");
}

export function samplePage(contactId: string, b: { kind: SpaceKind; cohort: string | null; before: { at: number; id: string } }): Record<string, unknown> {
  const s = db();
  mustBeOpen(s);
  const sp = inSpace(contactId, b.kind, b.cohort);
  if (!sp) throw new SampleStop(404, "not_found");
  return { contactId, kind: sp.kind, cohort: sp.cohort, ...threads(s, contactId, sp.kind, sp.cohort, b.before) };
}

function fresh(s: Store, contactId: string, kind: SpaceKind, cohort: string | null, parent: Post | null, text: string): Record<string, unknown> {
  const watch = watched(text, s.settings.watchPhrases);
  const hold = watch && s.settings.holdWatched;
  const wait = s.settings.reviewFirst || hold;
  const t = Date.now();
  const p: Post = {
    id: `a0PSAMPLE${String(++s.n).padStart(6, "0")}`, n: s.n, kind, cohort, parent: parent?.id ?? null, author: contactId, staff: null, text,
    at: new Date(t).toISOString(), activity: t, status: wait ? "waiting" : "shown", heldFor: !wait ? null : hold ? "watch" : "review", watch,
    shownOn: wait ? null : t, decided: null, reports: [],
  };
  s.posts.push(p);
  if (parent && !wait) parent.activity = t;
  const v = view(p, contactId);
  return { contactId, post: parent ? v : { ...v, replies: [] }, support: watch && s.settings.supportNote, ...(parent ? { thread: parent.id } : {}) };
}

/** A post that shows to this member right now, or "not found". */
function shownTo(s: Store, contactId: string, id: string): Post {
  const p = s.posts.find((x) => x.id === id);
  if (!p || p.status !== "shown" || !inSpace(contactId, p.kind, p.cohort)) throw new SampleStop(404, "not_found");
  if (p.author && p.author !== contactId && !listed(p.kind, p.cohort, p.author)) throw new SampleStop(404, "not_found");
  return p;
}

export function samplePost(contactId: string, b: { kind: SpaceKind; cohort: string | null; text: string }): Record<string, unknown> {
  const s = db();
  mustBeOpen(s);
  const sp = inSpace(contactId, b.kind, b.cohort);
  if (!sp) throw new SampleStop(404, "not_found");
  if (!posting(s)) throw new SampleStop(409, "paused");
  const text = cleanPostText(b.text, POST_MAX);
  if (!text) throw new SampleStop(400, "bad_text");
  return fresh(s, contactId, sp.kind, sp.cohort, null, text);
}

export function sampleReply(contactId: string, b: { post: string; text: string }): Record<string, unknown> {
  const s = db();
  mustBeOpen(s);
  const on = shownTo(s, contactId, b.post);
  const thread = on.parent ? shownTo(s, contactId, on.parent) : on;
  if (!posting(s)) throw new SampleStop(409, "paused");
  const text = cleanPostText(b.text, REPLY_MAX);
  if (!text) throw new SampleStop(400, "bad_text");
  return fresh(s, contactId, thread.kind, thread.cohort, thread, text);
}

export function sampleReport(contactId: string, b: { post: string; reason: ReportReason }): Record<string, unknown> {
  const s = db();
  mustBeOpen(s);
  const p = shownTo(s, contactId, b.post);
  if (p.parent) shownTo(s, contactId, p.parent);
  if (p.author === contactId) throw new SampleStop(409, "own_post");
  if (p.author === null) throw new SampleStop(409, "wcf_post");
  if (!p.reports.some((r) => r.by === contactId)) {
    p.reports.push({ by: contactId, reason: b.reason, at: new Date().toISOString(), open: true });
    const need = s.settings.reportsToHide;
    if (need > 0 && p.reports.filter((r) => r.open).length >= need) {
      p.status = "waiting";
      p.heldFor = "reported";
    }
  }
  return { contactId, ok: true };
}

export function sampleRemove(contactId: string, b: { post: string }): Record<string, unknown> {
  const s = db();
  mustBeOpen(s);
  const p = s.posts.find((x) => x.id === b.post && x.author === contactId);
  if (!p) throw new SampleStop(404, "not_found");
  p.status = "removed";
  p.heldFor = null;
  for (const r of p.reports) r.open = false;
  return { contactId, ok: true };
}

// ── the staff side (WCF_AppForum). The sample staff member moderates and is a super admin. ─────────────────────────

function staffView(s: Store, p: Post): Record<string, unknown> {
  const a = who(p.author);
  const parent = p.parent ? s.posts.find((x) => x.id === p.parent) : null;
  return {
    id: p.id, ref: `POST-${String(p.n).padStart(6, "0")}`, kind: p.kind, cohort: p.cohort, space: p.cohort ? CLASS_NAME : null,
    replyTo: p.parent, replyToText: parent ? parent.text.slice(0, 300) : null,
    author: a ? { personId: a.id, name: `${a.first} ${a.last}` } : null, postedBy: a ? null : p.staff, text: p.text, at: p.at, status: p.status,
    heldFor: p.heldFor, watch: p.watch, reports: p.reports.filter((r) => r.open).map((r) => ({ reason: r.reason, at: r.at })), decided: p.decided, own: false,
  };
}

export function sampleOverview(): Record<string, unknown> {
  const s = db();
  const queue = s.posts.filter((p) => p.status === "waiting" || (p.status === "shown" && p.reports.some((r) => r.open)));
  const count = (kind: SpaceKind) => s.posts.filter((p) => p.kind === kind && p.status !== "removed");
  const last = (ps: Post[]) => (ps.length ? ps.map((p) => p.at).sort().at(-1)! : null);
  return {
    asOf: new Date().toISOString(), canSet: true, moderator: true, settings: s.settings, builtIn: !s.saved, changedBy: s.changedBy, changedOn: s.changedOn,
    moderators: [STAFF, "Dana Sample"], queue: queue.map((p) => staffView(s, p)), own: 0,
    spaces: [
      { kind: "graduates", cohort: null, name: null, posts: count("graduates").length, lastPostOn: last(count("graduates")) },
      { kind: "class", cohort: SAMPLE_CLASS, name: CLASS_NAME, posts: count("class").length, lastPostOn: last(count("class")) },
    ],
  };
}

export function sampleSpace(b: { kind: SpaceKind; cohort: string | null; before: { at: number; id: string } | null }): Record<string, unknown> {
  const s = db();
  if (b.kind === "class" && b.cohort !== SAMPLE_CLASS) throw new SampleStop(404, "not_found");
  let tops = s.posts.filter((p) => !p.parent && p.kind === b.kind && p.cohort === b.cohort).sort((x, y) => y.activity - x.activity || y.n - x.n);
  if (b.before) {
    const { at, id } = b.before;
    const last = s.posts.find((p) => p.id === id);
    tops = tops.filter((p) => p.activity < at || (p.activity === at && p.n < (last?.n ?? 0)));
  }
  const page = tops.slice(0, PAGE);
  return {
    asOf: new Date().toISOString(), space: { kind: b.kind, cohort: b.cohort, name: b.cohort ? CLASS_NAME : null },
    threads: page.map((t) => ({ ...staffView(s, t), replies: s.posts.filter((r) => r.parent === t.id).sort((x, y) => x.n - y.n).map((r) => staffView(s, r)) })),
    more: tops.length > PAGE ? { at: page[page.length - 1].activity, id: page[page.length - 1].id } : null,
  };
}

export function sampleDecide(b: { post: string; action: "show" | "hide"; reason: HideReason | null }, by: string): Record<string, unknown> {
  const s = db();
  const p = s.posts.find((x) => x.id === b.post);
  if (!p) throw new SampleStop(404, "not_found");
  if (p.status === "removed") throw new SampleStop(409, "gone");
  const t = Date.now();
  const first = b.action === "show" && p.shownOn === null;
  p.status = b.action === "show" ? "shown" : "hidden";
  p.heldFor = null;
  p.decided = { action: b.action, by, on: new Date(t).toISOString(), reason: b.action === "hide" ? b.reason : null };
  if (first) {
    p.shownOn = t;
    const thread = p.parent ? s.posts.find((x) => x.id === p.parent) : p;
    if (thread) thread.activity = t;
  }
  for (const r of p.reports) r.open = false;
  return { ok: true, post: staffView(s, p) };
}

export function sampleSay(b: { kind: SpaceKind | null; cohort: string | null; parent: string | null; text: string }, by: string): Record<string, unknown> {
  const s = db();
  const on = b.parent ? s.posts.find((x) => x.id === b.parent) : null;
  if (b.parent && !on) throw new SampleStop(404, "not_found");
  const thread = on ? (on.parent ? s.posts.find((x) => x.id === on.parent) ?? on : on) : null;
  if (!thread && b.kind === "class" && b.cohort !== SAMPLE_CLASS) throw new SampleStop(404, "not_found");
  const t = Date.now();
  const p: Post = {
    id: `a0PSAMPLE${String(++s.n).padStart(6, "0")}`, n: s.n, kind: thread?.kind ?? b.kind!, cohort: thread ? thread.cohort : b.cohort, parent: thread?.id ?? null,
    author: null, staff: by, text: b.text, at: new Date(t).toISOString(), activity: t, status: "shown", heldFor: null, watch: false, shownOn: t, decided: null, reports: [],
  };
  s.posts.push(p);
  if (thread) thread.activity = t;
  return { ok: true, post: staffView(s, p) };
}

export function sampleSettings(next: ForumSettings, by: string): Record<string, unknown> {
  const s = db();
  s.settings = next;
  s.saved = true;
  s.changedBy = by;
  s.changedOn = new Date().toISOString();
  return sampleOverview();
}
