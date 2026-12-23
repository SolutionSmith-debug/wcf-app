// What WCF_MemberForum and WCF_AppForum in Salesforce would answer, for the app's tests. It keeps the same rules
// (a member reaches only their own spaces; a post waits when the settings say so), and it adds fields Salesforce must
// never send, so the tests can prove the app drops them.
import { json } from "./member-helpers";

export const FORUM_PATH = "/services/apexrest/wcfmemberforum/v1/";
export const STAFF_FORUM_PATH = "/services/apexrest/wcfappforum/v1/";
export const CLASS_A = "a1OWK0000000CLASAA";
export const CLASS_B = "a1OWK0000000CLASBB";
export const MOD = "Mo Moderator";

interface Person { first: string; last: string; classId: string | null; graduate: boolean; photo: string | null }
interface Post {
  id: string; kind: "class" | "graduates"; cohort: string | null; parent: string | null; author: string | null; text: string; at: string; activity: number;
  status: "waiting" | "shown" | "hidden" | "removed"; heldFor: string | null; watch: boolean; shownOn: number | null;
  reports: { by: string; reason: string; open: boolean }[]; decided: Record<string, unknown> | null;
}

export const ff = {
  people: new Map<string, Person>(),
  posts: [] as Post[],
  settings: { open: true, posting: true, reviewFirst: false, holdWatched: true, supportNote: true, reportsToHide: 1, watchPhrases: ["zz watch phrase"] },
  /** Who the signed-in staff member is to Salesforce. */
  staff: { moderator: true, superAdmin: false, moderators: [MOD] as string[], ownContact: null as string | null },
  /** Answer as if for this Contact instead: a Salesforce mix-up the app must catch. */
  answerAs: null as string | null,
  /** Refuse the next write with this code (409). */
  refuse: null as string | null,
  calls: [] as { route: string; body: Record<string, unknown> }[],
  n: 0,
  page: 20,
};
export function resetForum() {
  ff.people.clear();
  ff.posts = [];
  ff.settings = { open: true, posting: true, reviewFirst: false, holdWatched: true, supportNote: true, reportsToHide: 1, watchPhrases: ["zz watch phrase"] };
  ff.staff = { moderator: true, superAdmin: false, moderators: [MOD], ownContact: null };
  ff.answerAs = null;
  ff.refuse = null;
  ff.calls = [];
  ff.n = 0;
}
export const postId = (n: number) => `a2PWK00000POST${String(n).padStart(4, "0")}`;

/** Put a post straight into the fake, as if it had been written earlier. */
export function seed(over: Partial<Post> & { kind: Post["kind"]; text: string }): Post {
  const t = Date.UTC(2026, 11, 20, 12, 0, 0) + ++ff.n * 60_000;
  const p: Post = {
    id: postId(ff.n), cohort: over.kind === "class" ? CLASS_A : null, parent: null, author: null, at: new Date(t).toISOString(), activity: t,
    status: "shown", heldFor: null, watch: false, shownOn: t, reports: [], decided: null, ...over,
  };
  ff.posts.push(p);
  return p;
}

const spacesOf = (id: string) => {
  const p = ff.people.get(id);
  return p ? [...(p.classId ? [{ kind: "class" as const, cohort: p.classId, name: p.classId === CLASS_A ? "Class A" : "Class B" }] : []), ...(p.graduate ? [{ kind: "graduates" as const, cohort: null, name: null }] : [])] : [];
};
const inSpace = (id: string, kind: unknown, cohort: unknown) => spacesOf(id).find((s) => s.kind === kind && s.cohort === (cohort ?? null));
const listed = (p: Post, id: string) => {
  const a = ff.people.get(id);
  return Boolean(a && (p.kind === "class" ? a.classId === p.cohort : a.graduate));
};

function view(p: Post, viewer: string): Record<string, unknown> {
  const mine = p.author === viewer, wcf = p.author === null;
  let state = "gone";
  if (p.status === "shown") state = mine || wcf || listed(p, p.author!) ? "shown" : "gone";
  else if (mine && (p.status === "waiting" || p.status === "hidden")) state = p.status;
  const a = p.author ? ff.people.get(p.author) : undefined;
  const gone = state === "gone";
  return {
    id: p.id, state, mine: mine && !gone, wcf: wcf && !gone, first: gone || wcf ? null : a?.first, initial: gone || wcf ? null : a?.last.slice(0, 1),
    photo: gone || mine || wcf ? null : a?.photo ?? null, text: gone ? null : p.text, at: p.at,
    // Things Salesforce must never send. The app has to drop every one.
    authorId: p.author, lastName: a?.last, email: "leak@example.org", heldFor: p.heldFor, watch: p.watch, reporters: p.reports.map((r) => r.by), staffName: MOD,
  };
}

function threads(viewer: string, kind: string, cohort: string | null, before: { at: number; id: string } | null) {
  let tops = ff.posts.filter((p) => !p.parent && p.kind === kind && p.cohort === cohort && (p.status === "shown" || p.author === viewer || p.shownOn !== null))
    .sort((a, b) => b.activity - a.activity || (a.id < b.id ? 1 : -1));
  if (before) tops = tops.filter((p) => p.activity < before.at || (p.activity === before.at && p.id < before.id));
  const page = tops.slice(0, ff.page);
  const posts = page.flatMap((t) => {
    const replies = ff.posts.filter((r) => r.parent === t.id && (r.status === "shown" || r.author === viewer)).map((r) => view(r, viewer)).filter((r) => r.state !== "gone");
    const v = view(t, viewer);
    return v.state === "gone" && !replies.length ? [] : [{ ...v, replies }];
  });
  return { posts, more: tops.length > ff.page ? { at: page[page.length - 1].activity, id: page[page.length - 1].id } : null };
}

const no = (code: string, status = 404) => json({ error: code }, status);

export function forumFake(u: URL, init?: RequestInit): Response {
  const route = `${init?.method ?? "GET"} ${u.pathname.slice(FORUM_PATH.length)}`;
  if (route === "GET feed") {
    const id = u.searchParams.get("contact") ?? "";
    ff.calls.push({ route, body: { contact: id } });
    if ([...u.searchParams.keys()].length !== 1 || !ff.people.has(id)) return no("not_found");
    const spaces = ff.settings.open ? spacesOf(id).map((s) => ({ ...threads(id, s.kind, s.cohort, null), ...s, cohortOwner: "005WK0000000LEAKAA" })) : [];
    return json({ contactId: ff.answerAs ?? id, open: ff.settings.open, posting: ff.settings.open && ff.settings.posting && ff.staff.moderators.length > 0, spaces, watchPhrases: ff.settings.watchPhrases });
  }
  const b = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
  ff.calls.push({ route, body: b });
  const id = String(b.contact);
  if (u.search || !ff.people.has(id)) return no("not_found");
  if (!ff.settings.open) return no("closed", 409);
  if (ff.refuse) return no(ff.refuse, 409);
  const who = ff.answerAs ?? id;
  const shownTo = (pid: unknown): Post | null => {
    const p = ff.posts.find((x) => x.id === pid);
    return p && p.status === "shown" && inSpace(id, p.kind, p.cohort) && (!p.author || p.author === id || listed(p, p.author)) ? p : null;
  };
  const fresh = (kind: Post["kind"], cohort: string | null, parent: Post | null, text: string) => {
    const watch = ff.settings.watchPhrases.some((w) => ` ${text.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim()} `.includes(` ${w} `));
    const hold = watch && ff.settings.holdWatched, wait = ff.settings.reviewFirst || hold;
    const p = seed({ kind, cohort, parent: parent?.id ?? null, author: id, text, status: wait ? "waiting" : "shown", heldFor: !wait ? null : hold ? "Watch phrase" : "Review first", watch });
    if (wait) p.shownOn = null;
    const v = view(p, id);
    return json({ contactId: who, post: parent ? v : { ...v, replies: [] }, support: watch && ff.settings.supportNote, ...(parent ? { thread: parent.id } : {}) });
  };
  const posting = ff.settings.posting && ff.staff.moderators.length > 0;
  switch (route) {
    case "POST page": {
      const s = inSpace(id, b.kind, b.cohort);
      return s ? json({ contactId: who, kind: s.kind, cohort: s.cohort, ...threads(id, s.kind, s.cohort, b.before as { at: number; id: string }) }) : no("not_found");
    }
    case "POST post": {
      const s = inSpace(id, b.kind, b.cohort);
      if (!s) return no("not_found");
      return posting ? fresh(s.kind, s.cohort, null, String(b.text)) : no("paused", 409);
    }
    case "POST reply": {
      const on = shownTo(b.post);
      const thread = on?.parent ? shownTo(on.parent) : on;
      if (!on || !thread) return no("not_found");
      return posting ? fresh(thread.kind, thread.cohort, thread, String(b.text)) : no("paused", 409);
    }
    case "POST report": {
      const p = shownTo(b.post);
      if (!p) return no("not_found");
      if (p.author === id) return no("own_post", 409);
      if (!p.author) return no("wcf_post", 409);
      if (!p.reports.some((r) => r.by === id)) {
        p.reports.push({ by: id, reason: String(b.reason), open: true });
        if (ff.settings.reportsToHide > 0 && p.reports.filter((r) => r.open).length >= ff.settings.reportsToHide) Object.assign(p, { status: "waiting", heldFor: "Reported" });
      }
      return json({ contactId: who, ok: true, hidden: p.status === "waiting", reportId: "a2RWK0000000LEAKAA" });
    }
    case "POST remove": {
      const p = ff.posts.find((x) => x.id === b.post && x.author === id);
      if (!p) return no("not_found");
      p.status = "removed";
      return json({ contactId: who, ok: true });
    }
    default:
      return no("not_found");
  }
}

// ── the staff class ──────────────────────────────────────────────────────────

const HELD: Record<string, string> = { "Review first": "review", "Watch phrase": "watch", Reported: "reported" };
function staffView(p: Post): Record<string, unknown> {
  const a = p.author ? ff.people.get(p.author) : undefined;
  const own = p.author !== null && p.author === ff.staff.ownContact;
  const parent = p.parent ? ff.posts.find((x) => x.id === p.parent) : null;
  return {
    id: p.id, ref: `POST-${p.id.slice(-4)}`, kind: p.kind, cohort: p.cohort, space: p.cohort === CLASS_A ? "Class A" : p.cohort ? "Class B" : null,
    replyTo: p.parent, replyToText: parent?.text ?? null, author: a ? { personId: p.author, name: `${a.first} ${a.last}`, email: "leak@example.org" } : null,
    postedBy: a ? null : MOD, text: p.text, at: p.at, status: p.status, heldFor: p.heldFor ? HELD[p.heldFor] : null, watch: p.watch,
    reports: p.reports.filter((r) => r.open).map((r) => ({ reason: r.reason, at: p.at, reporter: r.by, reporterName: "Leak Name" })), decided: p.decided, own,
    score: 27, flag: "High-Risk Result",
  };
}
function overview(): Record<string, unknown> {
  const queue = ff.posts.filter((p) => p.status === "waiting" || (p.status === "shown" && p.reports.some((r) => r.open)));
  return {
    asOf: "2026-12-23T15:00:00Z", canSet: ff.staff.superAdmin, moderator: ff.staff.moderator, settings: ff.settings, builtIn: false, changedBy: "Pat Boss", changedOn: "2026-12-22T15:00:00Z",
    moderators: ff.staff.moderators, moderatorIds: ["005WK0000000LEAKAA"],
    queue: ff.staff.moderator ? queue.map(staffView) : [], own: 0,
    spaces: ff.staff.moderator ? [{ kind: "graduates", cohort: null, name: null, posts: 2, lastPostOn: "2026-12-22T15:00:00Z" }, { kind: "class", cohort: CLASS_A, name: "Class A", posts: 3, lastPostOn: null, facilitator: "Leak Name" }] : [],
  };
}

export function staffForumFake(u: URL, init?: RequestInit): Response {
  const route = `${init?.method ?? "GET"} ${u.pathname.slice(STAFF_FORUM_PATH.length)}`;
  const b = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  ff.calls.push({ route, body: b });
  const { moderator, superAdmin } = ff.staff;
  if (u.search) return no("not_found");
  if (!moderator && !superAdmin) return no("not_allowed", 403);
  if (route === "GET overview") return json(overview());
  if (route === "POST settings" ? !superAdmin : !moderator) return no("not_allowed", 403);
  switch (route) {
    case "POST settings": {
      if (b.open === true && ff.staff.moderators.length === 0) return no("no_moderator", 409);
      ff.settings = b as typeof ff.settings;
      return json(overview());
    }
    case "POST space": {
      if (b.kind === "class" && b.cohort !== CLASS_A && b.cohort !== CLASS_B) return no("not_found");
      const tops = ff.posts.filter((p) => !p.parent && p.kind === b.kind && p.cohort === (b.cohort ?? null));
      // One post from another space slips in: the app must leave it out.
      const stray = ff.posts.find((p) => !p.parent && (p.kind !== b.kind || p.cohort !== (b.cohort ?? null)));
      return json({
        asOf: "2026-12-23T15:00:00Z", space: { kind: b.kind, cohort: b.cohort ?? null, name: b.kind === "class" ? "Class A" : null },
        threads: [...tops, ...(stray ? [stray] : [])].map((t) => ({ ...staffView(t), replies: ff.posts.filter((r) => r.parent === t.id).map(staffView) })), more: null,
      });
    }
    case "POST decide": {
      const p = ff.posts.find((x) => x.id === b.post);
      if (!p) return no("not_found");
      if (p.author && p.author === ff.staff.ownContact) return no("own_record", 403);
      if (p.status === "removed") return no("gone", 409);
      p.status = b.action === "show" ? "shown" : "hidden";
      p.heldFor = null;
      p.shownOn ??= b.action === "show" ? Date.now() : null;
      p.decided = { action: b.action, by: MOD, on: "2026-12-23T15:00:00Z", reason: b.reason ?? null };
      for (const r of p.reports) r.open = false;
      return json({ ok: true, post: staffView(p) });
    }
    case "POST say": {
      const on = b.parent ? ff.posts.find((x) => x.id === b.parent) : null;
      if (b.parent && !on) return no("not_found");
      const p = seed({ kind: (on?.kind ?? b.kind) as Post["kind"], cohort: on ? on.cohort : ((b.cohort as string | null) ?? null), parent: on ? on.parent ?? on.id : null, author: null, text: String(b.text) });
      return json({ ok: true, post: staffView(p) });
    }
    default:
      return no("not_found");
  }
}
