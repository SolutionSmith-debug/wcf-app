// What WCF_MemberForum and WCF_AppForum in Salesforce would answer, for the app's tests. It keeps the same rules
// (a member reaches only their own spaces; a post waits when the settings say so), and it adds fields Salesforce must
// never send, so the tests can prove the app drops them.
import { json } from "./member-helpers";
import { mf, reportedMessages } from "./messages-fake";
import { copyOf } from "./workouts-fake";

export const FORUM_PATH = "/services/apexrest/wcfmemberforum/v1/";
export const STAFF_FORUM_PATH = "/services/apexrest/wcfappforum/v1/";
export const CLASS_A = "a1OWK0000000CLASAA";
export const CLASS_B = "a1OWK0000000CLASBB";
export const MOD = "Mo Moderator";

interface Person { first: string; last: string; classId: string | null; graduate: boolean; photo: string | null }
interface Post {
  /** group = the group it is in, or the topic of a post in the graduates' space. */
  id: string; kind: "class" | "graduates" | "group" | "board" | "wcf" | "standard"; cohort: string | null; group: string | null; parent: string | null;
  /** The reply it answers, or null for the post itself. */
  to: string | null; author: string | null; title: string | null; text: string; at: string; activity: number;
  status: "waiting" | "shown" | "hidden" | "removed"; heldFor: string | null; watch: boolean; shownOn: number | null;
  reports: { by: string; reason: string; open: boolean }[]; decided: Record<string, unknown> | null;
  picture: Uint8Array | null; alt: string | null; workout: string | null;
  /** What a post from WCF carries. about = the Contact it is about; it shows to others only once answer is "yes". */
  card: { feature?: "spotlight" | "reward"; month?: string; about?: string; answer?: "asked" | "yes" | "no"; dog?: string; gift?: string; video?: string } | null;
}
interface Group { id: string; kind: "topic" | "group"; name: string; about: string | null; active: boolean }
interface Choices { on: boolean; version: string | null; notices: boolean; seen: string | null }

const SETTINGS = {
  open: true, posting: true, reviewFirst: false, holdWatched: true, supportNote: true, messages: true, photos: true, reviewPhotos: true, emailNotices: true, board: false,
  reportsToHide: 1, watchPhrases: ["zz watch phrase"],
};
export const ff = {
  people: new Map<string, Person>(),
  posts: [] as Post[],
  groups: [] as Group[],
  /** "contact>group": who has joined what. */
  joined: new Set<string>(),
  /** "blocker>blocked". */
  blocks: new Set<string>(),
  choices: new Map<string, Choices>(),
  /** Class coaches WCF named, and who said they are open to contact and what they can help with. */
  coaches: new Set<string>(),
  openTo: new Map<string, string[]>(),
  /** Photos sent and not yet on a post, by File Id. */
  photos: new Map<string, { by: string; bytes: Uint8Array }>(),
  /** What the hourly email run is told: who has something new, and the address Salesforce holds. */
  due: [] as unknown[],
  noticed: [] as unknown[],
  settings: { ...SETTINGS },
  /** Who the signed-in staff member is to Salesforce. */
  staff: { moderator: true, superAdmin: false, moderators: [MOD] as string[], ownContact: null as string | null },
  /** Answer as if for this Contact instead: a Salesforce mix-up the app must catch. */
  answerAs: null as string | null,
  /** Refuse the next write with this code (409). */
  refuse: null as string | null,
  calls: [] as { route: string; body: Record<string, unknown> }[],
  n: 0,
  page: 20,
  /** How many more replies an opened post has than it was sent. */
  missing: 0,
};
export function resetForum() {
  ff.people.clear();
  ff.posts = [];
  ff.groups = [];
  for (const x of [ff.joined, ff.blocks, ff.choices, ff.photos]) x.clear();
  ff.coaches.clear();
  ff.openTo.clear();
  ff.due = [];
  ff.noticed = [];
  ff.settings = { ...SETTINGS };
  ff.staff = { moderator: true, superAdmin: false, moderators: [MOD], ownContact: null };
  ff.answerAs = null;
  ff.refuse = null;
  ff.calls = [];
  ff.n = 0;
  ff.missing = 0;
}
export const postId = (n: number) => `a2PWK00000POST${String(n).padStart(4, "0")}`;
export const fileId = (n: number) => `069WK00000FORUM${String(n).padStart(3, "0")}`;
export const choicesOf = (id: string): Choices => {
  const c = ff.choices.get(id) ?? { on: false, version: null, notices: true, seen: null };
  ff.choices.set(id, c);
  return c;
};

/** A topic or a group, and who is in it. */
export function group(kind: Group["kind"], name: string, over: Partial<Group> & { members?: string[] } = {}): Group {
  const { members = [], ...rest } = over;
  const g: Group = { id: `a2GWK0000GROUP${String(ff.groups.length + 1).padStart(4, "0")}`, kind, name, about: null, active: true, ...rest };
  ff.groups.push(g);
  for (const m of members) ff.joined.add(`${m}>${g.id}`);
  return g;
}

/** Put a post straight into the fake, as if it had been written earlier. */
export function seed(over: Partial<Post> & { kind: Post["kind"]; text: string }): Post {
  const t = Date.UTC(2026, 11, 20, 12, 0, 0) + ++ff.n * 60_000;
  const p: Post = {
    id: postId(ff.n), cohort: over.kind === "class" ? CLASS_A : null, group: null, parent: null, to: null, author: null, title: null, at: new Date(t).toISOString(), activity: t,
    status: "shown", heldFor: null, watch: false, shownOn: t, reports: [], decided: null, picture: null, alt: null, workout: null, card: null, ...over,
  };
  ff.posts.push(p);
  return p;
}

const spacesOf = (id: string) => {
  const p = ff.people.get(id);
  const own = p ? [
    ...(p.classId ? [{ kind: "class" as const, cohort: p.classId, group: null, name: p.classId === CLASS_A ? "Class A" : "Class B" }] : []),
    ...(p.graduate ? [{ kind: "graduates" as const, cohort: null, group: null, name: null }] : []),
    ...(p.graduate ? ff.groups.filter((g) => g.kind === "group" && g.active && ff.joined.has(`${id}>${g.id}`)).map((g) => ({ kind: "group" as const, cohort: null, group: g.id, name: g.name })) : []),
  ] : [];
  const wrote = (["wcf", "standard"] as const).filter((k) => ff.posts.some((x) => x.kind === k && x.status === "shown"));
  return own.length ? [...own, ...[...(ff.settings.board ? ["board" as const] : []), ...wrote].map((kind) => ({ kind, cohort: null, group: null, name: null }))] : own;
};
const inSpace = (id: string, kind: unknown, cohort: unknown, grp: unknown) => spacesOf(id).find((s) => s.kind === kind && s.cohort === (cohort ?? null) && s.group === (grp ?? null));
/** The space a post is in: a topic is only a label on it. */
const placeOf = (p: Post) => [p.kind, p.cohort, p.kind === "group" ? p.group : null] as const;
const topicOf = (raw: unknown) => ff.groups.find((g) => g.id === raw && g.kind === "topic" && g.active) ?? null;
const listed = (p: Post, id: string, viewer?: string) => {
  const a = ff.people.get(id);
  if (p.kind === "board") return true;
  return Boolean(a && !(viewer && ff.blocks.has(`${viewer}>${id}`)) && (p.kind === "class" ? a.classId === p.cohort : a.graduate && (p.kind === "graduates" || ff.joined.has(`${id}>${p.group}`))));
};

function view(p: Post, viewer: string): Record<string, unknown> {
  const mine = p.author === viewer, wcf = p.author === null;
  let state = "gone";
  if (p.status === "shown") state = mine || wcf || listed(p, p.author!, viewer) ? "shown" : "gone";
  else if (mine && (p.status === "waiting" || p.status === "hidden")) state = p.status;
  const a = p.author ? ff.people.get(p.author) : undefined;
  const gone = state === "gone";
  return {
    id: p.id, state, mine: mine && !gone, wcf: wcf && !gone, first: gone || wcf ? null : a?.first, initial: gone || wcf ? null : a?.last.slice(0, 1),
    photo: gone || mine || wcf ? null : a?.photo ?? null, text: gone ? null : p.text, at: p.at, shownOn: p.shownOn && state === "shown" ? new Date(p.shownOn).toISOString() : null,
    topic: gone || p.kind !== "graduates" ? null : ff.groups.find((g) => g.id === p.group)?.name ?? null, picture: !gone && p.picture !== null, alt: gone ? null : p.alt, workout: gone ? null : p.workout,
    to: p.to, title: gone ? "LEAK title" : p.title, feature: p.card?.feature ?? (wcf ? null : "reward"), month: p.card?.month ?? null, about: p.card?.about ? { first: ff.people.get(p.card.about)!.first, initial: ff.people.get(p.card.about)!.last.slice(0, 1), id: p.card.about } : null,
    // Sent to the person themself too, to prove the app drops it there.
    aboutPhoto: p.card?.about ? ff.people.get(p.card.about)!.photo : "069WK0000000LEAKAA",
    aboutMe: p.card?.about === viewer, dog: p.card?.dog ?? null, gift: p.card?.gift ?? null, video: Boolean(p.card?.video), answer: p.card?.answer,
    // On the board Salesforce sends no name, photo, person or time. All of it is sent here, to prove the app drops it.
    nameless: p.kind === "board" && !p.parent && !wcf && !gone, fresh: p.kind === "board" && !mine && !gone,
    // Sent for a class post too here, to prove the app gives nobody in a class a handle to anyone.
    person: gone || mine || wcf ? null : p.author, photoFileId: p.picture ? "069WK0000000LEAKAA" : null,
    // Things Salesforce must never send. The app has to drop every one.
    authorId: p.author, lastName: a?.last, email: "leak@example.org", heldFor: p.heldFor, watch: p.watch, reporters: p.reports.map((r) => r.by), staffName: MOD,
  };
}

const under = (t: Post, viewer: string) => ff.posts.filter((r) => r.parent === t.id).map((r) => view(r, viewer));
/** What a list says about the replies. Their words, and the time of a reply on the board, are sent here too, to prove the app drops both. */
function listing(t: Post, viewer: string) {
  const replies = under(t, viewer).filter((r) => r.state !== "gone"), others = replies.filter((r) => !r.mine);
  return { count: replies.length, newest: others.at(-1)?.shownOn ?? null, newReply: others.length > 0, replies };
}

type Place = { kind: string; cohort: string | null; group: string | null };
const sameSpace = (p: Post, s: Place) => p.kind === s.kind && p.cohort === s.cohort && (p.kind !== "group" || p.group === s.group);
function threads(viewer: string, s: Place, topic: string | null, before: { at: number; id: string } | null) {
  let tops = ff.posts.filter((p) => !p.parent && sameSpace(p, s) && (!topic || p.group === topic) && (p.status === "shown" || p.author === viewer || p.shownOn !== null))
    .sort((a, b) => b.activity - a.activity || (a.id < b.id ? 1 : -1));
  if (before) tops = tops.filter((p) => p.activity < before.at || (p.activity === before.at && p.id < before.id));
  const page = tops.slice(0, ff.page);
  const posts = page.flatMap((t) => {
    const v = view(t, viewer), l = listing(t, viewer);
    return v.state === "gone" && !l.count ? [] : [{ ...v, ...l }];
  });
  return { posts, more: tops.length > ff.page ? { at: page[page.length - 1].activity, id: page[page.length - 1].id } : null };
}

/** Posts from WCF about this member that wait for their yes. */
const asksOf = (id: string) => ff.posts.filter((p) => p.card?.about === id && p.card.answer === "asked" && p.status === "waiting");

const no = (code: string, status = 404) => json({ error: code }, status);

const sizeOf = (g: Group) => [...ff.joined].filter((j) => j.endsWith(`>${g.id}`)).length;
const fits = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));

export async function forumFake(u: URL, init?: RequestInit): Promise<Response> {
  const route = `${init?.method ?? "GET"} ${u.pathname.slice(FORUM_PATH.length)}`;
  const params = [...u.searchParams.keys()].sort().join();
  if (route === "GET due" && !params) {
    ff.calls.push({ route, body: {} });
    return json({ people: ff.due });
  }
  if (route.startsWith("GET ")) {
    const id = u.searchParams.get("contact") ?? "", post = u.searchParams.get("post");
    ff.calls.push({ route, body: { contact: id, ...(post ? { post } : {}) } });
    if (params !== (route === "GET photo" ? "contact,post" : route === "GET video" ? "contact,post" : "contact") || !ff.people.has(id)) return no("not_found");
    if (route === "GET new") return json({ contactId: ff.answerAs ?? id, replies: 2, messages: 1, asks: asksOf(id).length, from: ["Bo Example"], posts: ["LEAK"] });
    if (route === "GET photo") {
      const p = ff.posts.find((x) => x.id === post);
      const v = p?.picture && inSpace(id, ...placeOf(p)) ? view(p, id) : null;
      return v?.picture ? new Response(p!.picture, { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": ff.answerAs ?? id } }) : no("not_found");
    }
    if (route === "GET video") {
      const p = ff.posts.find((x) => x.id === post);
      const mayPlay = p?.card?.video && (inSpace(id, ...placeOf(p)) && p.status === "shown" || asksOf(id).includes(p));
      return mayPlay ? json({ contactId: ff.answerAs ?? id, key: p.card!.video, type: "video/mp4" }) : no("not_found");
    }
    if (route !== "GET feed") return no("not_found");
    const { settings } = ff, me = ff.people.get(id)!, mine = settings.open ? spacesOf(id) : [];
    // A group's posts are sent too, to prove the app waits until the member opens it.
    const spaces = mine.map((s) => ({ ...threads(id, s, null, null), ...s, cohortOwner: "005WK0000000LEAKAA" }));
    const inUse = (kind: Group["kind"]) => ff.groups.filter((g) => g.kind === kind && g.active);
    return json({
      contactId: ff.answerAs ?? id, open: settings.open, posting: settings.open && settings.posting && ff.staff.moderators.length > 0, photos: settings.photos, messages: settings.messages, spaces,
      asks: settings.open ? asksOf(id).map((p) => ({ ...view({ ...p, status: "shown" }, id), state: "waiting", shownOn: null, count: 0, newest: null })) : [],
      topics: me.graduate ? inUse("topic").map((g) => ({ ...g, createdBy: MOD })) : [],
      groups: me.graduate ? inUse("group").map((g) => ({ ...g, joined: ff.joined.has(`${id}>${g.id}`), members: sizeOf(g), fresh: true, who: ["Bo Example"] })) : [],
      since: choicesOf(id).seen, notices: settings.emailNotices ? { on: choicesOf(id).notices, email: "leak@example.org" } : null, watchPhrases: settings.watchPhrases,
    });
  }
  if (route === "POST photo") {
    const id = u.searchParams.get("contact") ?? "", bytes = new Uint8Array(await new Response(init?.body).arrayBuffer());
    ff.calls.push({ route, body: { contact: id, bytes: bytes.length } });
    if (params !== "contact" || !ff.people.has(id)) return no("not_found");
    if (!ff.settings.photos) return no("no_photos", 409);
    const doc = fileId(ff.photos.size + 1);
    ff.photos.set(doc, { by: id, bytes });
    return json({ contactId: ff.answerAs ?? id, photo: doc });
  }
  const b = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
  ff.calls.push({ route, body: b });
  if (route === "POST noticed") {
    ff.noticed.push(...(b.contacts as unknown[]));
    return json({ ok: true });
  }
  const id = String(b.contact);
  if (u.search || !ff.people.has(id)) return no("not_found");
  if (!ff.settings.open) return no("closed", 409);
  if (ff.refuse) return no(ff.refuse, 409);
  const who = ff.answerAs ?? id;
  const shownTo = (pid: unknown): Post | null => {
    const p = ff.posts.find((x) => x.id === pid);
    return p && p.status === "shown" && inSpace(id, ...placeOf(p)) && (!p.author || p.author === id || listed(p, p.author, id)) ? p : null;
  };
  const fresh = (s: Place, parent: Post | null, more: { to?: string | null; title?: string; topic?: string; photo?: Uint8Array; alt?: string; workout?: string | null } = {}) => {
    const text = String(b.text), title = more.title ?? null;
    const watch = ff.settings.watchPhrases.some((w) => ` ${`${title ?? ""} ${text}`.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim()} `.includes(` ${w} `));
    const hold = watch && ff.settings.holdWatched, pic = Boolean(more.photo) && ff.settings.reviewPhotos, wait = ff.settings.reviewFirst || hold || pic;
    const p = seed({
      kind: s.kind as Post["kind"], cohort: s.cohort, group: s.group ?? more.topic ?? null, parent: parent?.id ?? null, to: more.to ?? null, author: id, title, text, status: wait ? "waiting" : "shown",
      heldFor: !wait ? null : hold ? "Watch phrase" : pic ? "Photo" : "Review first", watch, picture: more.photo ?? null, alt: more.alt ?? null, workout: more.workout ?? null,
    });
    if (wait) p.shownOn = null;
    const v = view(p, id);
    return json({ contactId: who, post: parent ? v : { ...v, count: 0, newest: null }, support: watch && ff.settings.supportNote, ...(parent ? { thread: parent.id } : {}) });
  };
  const posting = ff.settings.posting && ff.staff.moderators.length > 0;
  switch (route) {
    case "POST page": {
      const s = inSpace(id, b.kind, b.cohort, b.group);
      if (!s || !fits(b, ["contact", "kind", "cohort", "group", "topic", "before"]) || (b.topic && !topicOf(b.topic))) return no("not_found");
      return json({ contactId: who, ...s, ...threads(id, s, (b.topic as string) ?? null, (b.before as { at: number; id: string }) ?? null) });
    }
    case "POST thread": {
      const t = ff.posts.find((x) => x.id === b.post && !x.parent), s = t && inSpace(id, ...placeOf(t));
      if (!t || !s || !fits(b, ["contact", "post"]) || (t.status === "waiting" && t.author !== id)) return no("not_found");
      return json({ contactId: who, ...s, cohortOwner: "005WK0000000LEAKAA", post: { ...view(t, id), ...listing(t, id), replies: under(t, id) }, missing: ff.missing });
    }
    case "POST post": {
      const s = inSpace(id, b.kind, b.cohort, b.group);
      if (!s || s.kind === "wcf" || s.kind === "standard") return no("not_found");
      if (!posting) return no("paused", 409);
      if (b.topic && (s.kind !== "graduates" || !topicOf(b.topic))) return no("no_topic", 409);
      const pic = b.photo ? ff.photos.get(String(b.photo)) : undefined;
      if (b.photo && pic?.by !== id) return no("bad_request", 400);
      const plan = copyOf(id, b.workout);
      if (plan === undefined) return no("not_found");
      return typeof b.title !== "string" ? no("bad_text", 400) : fresh(s, null, { title: b.title, workout: plan, topic: b.topic as string | undefined, photo: pic?.bytes, alt: b.alt as string | undefined });
    }
    case "POST reply": {
      const on = shownTo(b.post);
      const thread = on?.parent ? shownTo(on.parent) : on;
      if (!on || !thread) return no("not_found");
      return posting ? fresh({ kind: thread.kind, cohort: thread.cohort, group: thread.kind === "group" ? thread.group : null }, thread, { to: on.parent ? on.id : null }) : no("paused", 409);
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
    case "POST group": {
      const g = ff.groups.find((x) => x.id === b.group && x.kind === "group" && x.active);
      if (!g || !ff.people.get(id)!.graduate) return no("not_found");
      if (b.in) ff.joined.add(`${id}>${g.id}`); else ff.joined.delete(`${id}>${g.id}`);
      return json({ contactId: who, group: g.id, joined: b.in, members: sizeOf(g), who: ["Bo Example"] });
    }
    case "POST about": {
      const p = ff.posts.find((x) => x.id === b.post && x.card?.about === id && (x.card.answer === "asked" || (x.card.answer === "yes" && b.yes === false)));
      if (!p) return no("not_found");
      p.card!.answer = b.yes ? "yes" : "no";
      Object.assign(p, b.yes ? { status: "shown", heldFor: null, shownOn: Date.now() } : { status: "hidden", heldFor: null });
      return json({ contactId: who, yes: b.yes });
    }
    case "POST seen":
      choicesOf(id).seen = new Date().toISOString();
      return json({ contactId: who, ok: true });
    case "POST notices":
      choicesOf(id).notices = b.on === true;
      return json({ contactId: who, on: b.on });
    default:
      return no("not_found");
  }
}

// ── the staff class ──────────────────────────────────────────────────────────

const HELD: Record<string, string> = { "Review first": "review", "Watch phrase": "watch", Reported: "reported", Photo: "photo", Yes: "yes" };
function staffView(p: Post): Record<string, unknown> {
  const a = p.author ? ff.people.get(p.author) : undefined;
  const own = p.author !== null && p.author === ff.staff.ownContact;
  const answers = p.parent ? ff.posts.find((x) => x.id === (p.to ?? p.parent)) : null;
  return {
    id: p.id, ref: `POST-${p.id.slice(-4)}`, kind: p.kind, cohort: p.cohort, group: p.kind === "group" ? p.group : null,
    space: p.cohort === CLASS_A ? "Class A" : p.cohort ? "Class B" : p.kind === "group" ? ff.groups.find((g) => g.id === p.group)?.name : null,
    topic: p.kind === "graduates" ? ff.groups.find((g) => g.id === p.group)?.name ?? null : null, picture: p.picture !== null, alt: p.alt, photoFileId: "069WK0000000LEAKAA",
    replyTo: answers?.id ?? null, replyToText: answers ? [answers.title, answers.text].filter(Boolean).join("\n") : null, nameless: p.kind === "board" && p.author !== null, author: a ? { personId: p.author, name: `${a.first} ${a.last}`, email: "leak@example.org" } : null,
    postedBy: a ? null : MOD, text: p.text, at: p.at, status: p.status, heldFor: p.heldFor ? HELD[p.heldFor] : null, watch: p.watch,
    reports: p.reports.filter((r) => r.open).map((r) => ({ reason: r.reason, at: p.at, reporter: r.by, reporterName: "Leak Name" })), decided: p.decided, own,
    title: p.title, feature: p.card?.feature ?? null, month: p.card?.month ?? null, dog: p.card?.dog ?? null, gift: p.card?.gift ?? null, video: Boolean(p.card?.video), videoKey: p.card?.video,
    about: p.card?.about ? { personId: p.card.about, name: `${ff.people.get(p.card.about)!.first} ${ff.people.get(p.card.about)!.last}`, email: "leak@example.org" } : null, answer: p.card?.answer ?? null,
    score: 27, flag: "High-Risk Result",
  };
}
const staffCoaches = () => [...ff.coaches].map((id) => ({ personId: id, name: `${ff.people.get(id)!.first} ${ff.people.get(id)!.last}`, listed: ff.openTo.has(id), help: ff.openTo.get(id), email: "leak@example.org" }));
const staffGroups = () => ff.groups.map((g) => ({ ...g, posts: ff.posts.filter((p) => p.group === g.id).length, members: g.kind === "group" ? sizeOf(g) : 0, who: ["Leak Name"] }));
function overview(): Record<string, unknown> {
  const queue = ff.posts.filter((p) => p.status === "waiting" || (p.status === "shown" && (p.reports.some((r) => r.open) || (p.watch && !p.decided))));
  return {
    asOf: "2026-12-23T15:00:00Z", canSet: ff.staff.superAdmin, moderator: ff.staff.moderator, settings: ff.settings, builtIn: false, changedBy: "Pat Boss", changedOn: "2026-12-22T15:00:00Z",
    moderators: ff.staff.moderators, moderatorIds: ["005WK0000000LEAKAA"],
    queue: ff.staff.moderator ? queue.map(staffView) : [], own: 0,
    messages: ff.staff.moderator ? reportedMessages() : [], groups: ff.staff.moderator ? staffGroups() : [], coaches: ff.staff.moderator ? staffCoaches() : [],
    spaces: ff.staff.moderator ? [{ kind: "graduates", cohort: null, name: null, posts: 2, lastPostOn: "2026-12-22T15:00:00Z" }, { kind: "class", cohort: CLASS_A, name: "Class A", posts: 3, lastPostOn: null, facilitator: "Leak Name" }] : [],
  };
}

export function staffForumFake(u: URL, init?: RequestInit): Response {
  const route = `${init?.method ?? "GET"} ${u.pathname.slice(STAFF_FORUM_PATH.length)}`;
  if (route === "GET photo") {
    const post = u.searchParams.get("post") ?? "", p = ff.posts.find((x) => x.id === post);
    ff.calls.push({ route, body: { post } });
    if (!ff.staff.moderator) return no("not_allowed", 403);
    return p?.picture ? new Response(p.picture, { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": ff.answerAs ?? post } }) : no("not_found");
  }
  if (route === "GET video") {
    const post = u.searchParams.get("post") ?? "", p = ff.posts.find((x) => x.id === post);
    ff.calls.push({ route, body: { post } });
    return ff.staff.moderator && p?.card?.video ? json({ key: p.card.video, type: "video/mp4" }) : no("not_found");
  }
  if (route === "POST photo") {
    ff.calls.push({ route, body: {} });
    return ff.staff.moderator ? json({ photo: fileId(1) }) : no("not_allowed", 403);
  }
  const b = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
  ff.calls.push({ route, body: b });
  const { moderator, superAdmin } = ff.staff;
  if (u.search) return no("not_found");
  if (!moderator && !superAdmin) return no("not_allowed", 403);
  if (route === "GET overview") return json(overview());
  if (route === "POST settings" ? !superAdmin : !moderator) return no("not_allowed", 403);
  if (ff.refuse && route !== "POST space") return no(ff.refuse, 409);
  switch (route) {
    case "POST settings": {
      if (b.open === true && ff.staff.moderators.length === 0) return no("no_moderator", 409);
      ff.settings = b as typeof ff.settings;
      return json(overview());
    }
    case "POST space": {
      if (b.kind === "class" && b.cohort !== CLASS_A && b.cohort !== CLASS_B) return no("not_found");
      const s = { kind: String(b.kind), cohort: (b.cohort as string) ?? null, group: (b.group as string) ?? null };
      const tops = ff.posts.filter((p) => !p.parent && sameSpace(p, s));
      // One post from another space slips in: the app must leave it out.
      const stray = ff.posts.find((p) => !p.parent && !sameSpace(p, s));
      return json({
        asOf: "2026-12-23T15:00:00Z", space: { ...s, name: s.kind === "class" ? "Class A" : ff.groups.find((g) => g.id === s.group)?.name ?? null },
        threads: [...tops, ...(stray ? [stray] : [])].map((t) => ({ ...staffView(t), replies: ff.posts.filter((r) => r.parent === t.id).map(staffView) })), more: null,
      });
    }
    case "POST decide": {
      const p = ff.posts.find((x) => x.id === b.post);
      if (!p) return no("not_found");
      if (p.author && p.author === ff.staff.ownContact) return no("own_record", 403);
      if (p.status === "removed") return no("gone", 409);
      if (b.action === "show" && p.card?.answer && p.card.answer !== "yes") return no("needs_yes", 409);
      p.status = b.action === "show" ? "shown" : "hidden";
      p.heldFor = null;
      p.shownOn ??= b.action === "show" ? Date.now() : null;
      p.decided = { action: b.action, by: MOD, on: "2026-12-23T15:00:00Z", reason: b.reason ?? null };
      for (const r of p.reports) r.open = false;
      return json({ ok: true, post: staffView(p) });
    }
    case "POST writer": {
      const p = ff.posts.find((x) => x.id === b.post && x.kind === "board" && x.author);
      if (!p) return no("not_found");
      if (p.author === ff.staff.ownContact) return no("own_record", 403);
      const a = ff.people.get(p.author!)!;
      return json({ ok: true, post: p.id, author: { personId: p.author, name: `${a.first} ${a.last}`, email: "leak@example.org" }, score: 27 });
    }
    case "POST message": {
      const m = mf.messages.find((x) => x.id === b.message && x.reports.some((r) => r.open)), t = m && mf.talks.find((x) => x.id === m.talk);
      if (!m || !t) return no("not_found");
      if (ff.staff.ownContact && [t.a, t.b].includes(ff.staff.ownContact)) return no("own_record", 403);
      if (b.action === "hide") m.status = "hidden";
      for (const r of m.reports) r.open = false;
      return json({ ok: true });
    }
    case "POST group": {
      if (ff.groups.some((g) => g.id !== b.id && g.kind === b.kind && g.name.toLowerCase() === String(b.name).toLowerCase())) return no("same_name", 409);
      const g = b.id ? ff.groups.find((x) => x.id === b.id) : group(b.kind as Group["kind"], String(b.name));
      if (!g) return no("not_found");
      Object.assign(g, { name: b.name, about: b.about, active: b.active });
      return json({ ok: true, groups: staffGroups() });
    }
    case "POST coach": {
      const id = String(b.person);
      if (id === ff.staff.ownContact) return no("own_record", 403);
      if (!ff.people.has(id)) return no("not_member", 409);
      if (b.on) ff.coaches.add(id); else ff.coaches.delete(id);
      return json({ ok: true, coaches: staffCoaches() });
    }
    case "POST unvideo": {
      const p = ff.posts.find((x) => x.id === b.post), key = p?.card?.video;
      if (!key) return no("not_found");
      delete p.card!.video;
      return json({ ok: true, key });
    }
    case "POST say": {
      const on = b.parent ? ff.posts.find((x) => x.id === b.parent) : null;
      if (b.parent && !on) return no("not_found");
      const about = b.about as string | undefined, has = ["feature", "month", "dog", "gift", "about", "video"].some((k) => b[k] !== undefined);
      if (about && about === ff.staff.ownContact) return no("own_record", 403);
      if (about && !ff.people.has(about)) return no("not_member", 409);
      const p = seed({
        ...(about ? { status: "waiting" as const, heldFor: "Yes", shownOn: null } : {}), picture: b.photo ? new Uint8Array([1]) : null, alt: (b.alt as string | undefined) ?? null,
        card: has ? { feature: b.feature as "spotlight", month: b.month as string, about, answer: about ? "asked" : undefined, dog: b.dog as string, gift: b.gift as string, video: b.video as string } : null,
         kind: (on?.kind ?? b.kind) as Post["kind"], cohort: on ? on.cohort : ((b.cohort as string | null) ?? null), group: on ? on.group : ((b.group ?? b.topic ?? null) as string | null), parent: on ? on.parent ?? on.id : null, to: on?.parent ? on.id : null, author: null, title: (b.title as string | undefined) ?? null, text: String(b.text) });
      return json({ ok: true, post: staffView(p) });
    }
    default:
      return no("not_found");
  }
}
