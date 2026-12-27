// Sample community and private messages for localhost with DEV_MOCK=1 only. Everyone and everything here is made up.
//
// It answers in the same shapes as the Apex classes WCF_MemberForum, WCF_MemberMessages and WCF_AppForum, so the
// Worker's own shaping and checks run on it exactly as they do on Salesforce's answers, and it follows the same rules
// (salesforce/classes/WCF_Forum.cls): who is in which space, what waits for a moderator, what a report does, who can
// write to whom. Kept until the dev server restarts. Everything starts switched ON here so the pages can be seen; in
// Salesforce it all starts off.

import {
  ALT_MAX, PAGE, POST_MAX, REPLY_MAX, THREAD_MAX, TITLE_MAX, cleanLine, cleanPhrase, cleanPostText, isWcfOnly, monthNow, type Feature,
  type ForumSettings, type HeldFor, type HideReason, type ReportReason, type SpaceKind, type StaffPostStatus,
} from "../src/lib/forum";
import { HELP, type Help } from "../src/lib/contacts";
import { sampleSnapshot } from "./workouts-sample";
import { MESSAGE_MAX, MESSAGE_TERMS, REPORT_CONTEXT, type TalkState } from "../src/lib/messages";

/** What a refusal looks like from here: the status and code Salesforce would have answered with. */
export class SampleStop extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409, readonly code: string) {
    super(code);
  }
}
type Row = Record<string, unknown>;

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
  person(23, "Jamie", "Frost", null, true, true),
  person(24, "Reese", "Lane", null, true),
];
const AVERY = "003SAMPLE0000021", BLAKE = "003SAMPLE0000022", JAMIE = "003SAMPLE0000023", REESE = "003SAMPLE0000024";
const who = (id: string | null): Person | undefined => PEOPLE.find((p) => p.id === id);
const nameOf = (id: string | null) => {
  const p = who(id);
  return p ? { personId: p.id, name: `${p.first} ${p.last}` } : null;
};
const card = (p: Person): Row => ({ person: p.id, first: p.first, initial: p.last.slice(0, 1), photo: p.photo });

/** A made-up workout someone built and shared. */
const TRAVEL = "Hotel Room Twenty\nPush-up | 3 | 10 | 1 min | \nBodyweight squat | 3 | 15 | 1 min | Hold on to the desk if you need to\nPlank | 3 | 30 sec | 1 min | ";

interface Report { by: string; reason: ReportReason; at: string; open: boolean }
interface Group { id: string; kind: "topic" | "group"; name: string; about: string | null; active: boolean; members: Set<string> }
interface Post {
  id: string; n: number; kind: SpaceKind; cohort: string | null; group: string | null; parent: string | null;
  /** The reply it answers; null = the post itself. */
  to: string | null; author: string | null; staff: string | null;
  text: string; at: string; activity: number; status: StaffPostStatus; heldFor: HeldFor | null; watch: boolean; shownOn: number | null;
  decided: { action: "show" | "hide"; by: string; on: string; reason: HideReason | null } | null; reports: Report[]; photo: string | null; alt: string | null; workout: string | null;
  title: string | null; feature: Feature | null; month: string | null; about: string | null; answer: "asked" | "yes" | "no" | null; dog: string | null; gift: string | null; video: Clip | null;
}
interface Clip { key: string; type: string; bytes: number }
const BARE = { to: null, title: null, feature: null, month: null, about: null, answer: null, dog: null, gift: null, video: null } as const;
/** open = it began because one of them is open to contact. */
interface Talk { id: string; a: string; b: string; read: Record<string, number>; open?: boolean }
interface Message { id: string; n: number; talk: string; from: string; text: string; workout: string | null; at: number; status: "shown" | "hidden" | "removed"; reports: Report[] }
interface Choice { on: boolean; version: string | null; email: boolean; seen: number | null; coach: boolean; open: boolean; help: Help[] }
const CHOICE = { on: false, version: null, email: true, seen: null, coach: false, open: false, help: [] };

interface Store {
  settings: ForumSettings; saved: boolean; changedBy: string | null; changedOn: string | null; posts: Post[]; groups: Group[]; talks: Talk[]; messages: Message[];
  blocks: Set<string>; choices: Map<string, Choice>; loose: Set<string>; n: number;
}
let store: Store | null = null;
const next = (s: Store, prefix: string): string => `${prefix}SAMPLE${String(++s.n).padStart(6, "0")}`;
const choice = (s: Store, id: string): Choice => {
  let c = s.choices.get(id);
  if (!c) s.choices.set(id, (c = { ...CHOICE }));
  return c;
};

function db(): Store {
  if (store) return store;
  const s: Store = {
    settings: {
      open: true, posting: true, reviewFirst: true, holdWatched: true, supportNote: true, messages: true, photos: true, reviewPhotos: true, emailNotices: true, board: true,
      reportsToHide: 1, watchPhrases: ["sample watch phrase"],
    },
    saved: true, changedBy: STAFF, changedOn: new Date(Date.now() - 3 * 86_400_000).toISOString(), posts: [], groups: [], talks: [], messages: [],
    blocks: new Set(), choices: new Map(), loose: new Set(), n: 0,
  };
  store = s;
  const ago = (hours: number) => Date.now() - hours * 3_600_000;
  const add = (kind: SpaceKind, parent: Post | null, author: string | null, text: string, hours: number, over: Partial<Post> = {}): Post => {
    const t = ago(hours);
    const p: Post = {
      id: next(s, "a0P"), n: s.n, kind, cohort: kind === "class" ? SAMPLE_CLASS : null, group: parent?.group ?? null, parent: parent?.id ?? null,
      author, staff: author ? null : STAFF, text, at: new Date(t).toISOString(), activity: t, status: "shown", heldFor: null, watch: false,
      shownOn: t, decided: null, reports: [], photo: null, alt: null, workout: null, ...BARE, ...over,
    };
    s.posts.push(p);
    if (parent && p.status === "shown") parent.activity = Math.max(parent.activity, t);
    return p;
  };
  const group = (kind: Group["kind"], name: string, about: string | null, members: string[] = []): string => {
    const g: Group = { id: next(s, "a0G"), kind, name, about, active: true, members: new Set(members) };
    s.groups.push(g);
    return g.id;
  };
  const sleep = group("topic", "Sleep", "What helps, and what doesn't");
  group("topic", "Work and school", null);
  const family = group("topic", "Family", "Partners, kids and friends");
  const walkers = group("group", "Morning walkers", "Out the door before the day starts, wherever you are.", [ME, AVERY, BLAKE]);
  group("group", "Books and podcasts", "What we're reading and listening to.", [AVERY, JAMIE]);

  const welcome = add("class", null, null, "Say hello, and tell us one thing you hope to get from the next seven weeks.", 72, { title: "Welcome to your class space" });
  const slow = add("class", welcome, "003SAMPLE0000011", "Hello all. Hoping to get better at slowing down before I react.", 70);
  add("class", welcome, ME, "Hi everyone. Looking forward to week two.", 60);
  const same = add("class", welcome, "003SAMPLE0000013", "Same here, Alex. What sets you off most?", 40, { to: slow.id });
  const traffic = add("class", welcome, "003SAMPLE0000011", "Traffic. Every time.", 39, { to: same.id });
  add("class", welcome, "003SAMPLE0000012", "I leave ten minutes early now. It took the edge off.", 3, { to: traffic.id });
  const walk = add("class", null, "003SAMPLE0000012", "Anyone else doing the breathing practice on a walk instead of sitting? It works better for me. I count four steps in and six steps out, and by the second block I've stopped checking my phone.", 30, { title: "Breathing practice on a walk" });
  const dog = add("class", walk, "003SAMPLE0000013", "Same here. I do it with the dog first thing.", 28);
  add("class", walk, "003SAMPLE0000012", "The dog keeps me honest too.", 27, { to: dog.id });
  add("class", null, ME, "Sample post that is waiting to be read before it shows.", 2, { title: "A workout for small rooms", status: "waiting", heldFor: "review", shownOn: null, workout: TRAVEL });
  add("class", walk, "003SAMPLE0000011", "Sample reply a classmate reported.", 5, {
    status: "waiting", heldFor: "reported", reports: [{ by: "003SAMPLE0000013", reason: "unkind", at: new Date(ago(4)).toISOString(), open: true }],
  });
  add("class", null, "003SAMPLE0000013", "Sample post that matched the sample watch phrase.", 1, { title: "Sample subject", status: "waiting", heldFor: "watch", watch: true, shownOn: null });
  const grads = add("graduates", null, null, "This space is for everyone who has finished the course. Share what is working for you.", 200, { title: "Welcome, alumni" });
  add("graduates", grads, AVERY, "Six months on and the weekly check-in with my team is still going.", 190);
  const pantry = add("graduates", null, BLAKE, "Thinking of helping at the next event. Has anyone done the pantry day?", 20, { title: "Has anyone done the pantry day?" });
  const shoes = add("graduates", pantry, JAMIE, "I did the last one. Wear shoes you can stand in.", 5);
  const early = add("graduates", pantry, BLAKE, "Good to know. How early do people get there?", 4, { to: shoes.id });
  const seven = add("graduates", pantry, JAMIE, "Seven, for the setup. There's coffee.", 4, { to: early.id });
  const there = add("graduates", pantry, BLAKE, "Then I'm in.", 3, { to: seven.id });
  const ride = add("graduates", pantry, AVERY, "Room for one more in my truck if anyone needs a ride.", 3, { to: there.id });
  add("graduates", pantry, REESE, "I could use one. Thank you.", 2, { to: ride.id });
  // From before posts had subjects.
  add("graduates", null, JAMIE, "No phone in the bedroom for two weeks now. It has made a bigger difference than I thought it would.", 26, { group: sleep });
  add("graduates", null, AVERY, "On the road again this week. This is what I do in the hotel room.", 12, { title: "Hotel room twenty", workout: TRAVEL });
  add("graduates", null, REESE, "Sample post with a photo that is waiting to be seen.", 1, { title: "Sample subject for a photo", status: "waiting", heldFor: "photo", shownOn: null, group: family, photo: "069SAMPLE000901", alt: "A made-up outline of a person" });
  const loop = add("group", null, AVERY, "Three miles before work today. Who else was out?", 8, { title: "Who was out this morning?", group: walkers, photo: "069SAMPLE000902", alt: "A made-up outline of a person" });
  add("group", loop, BLAKE, "Two for me. Counting it.", 4);

  const road = add("board", null, "003SAMPLE0000013", "I told my family I was fine for two years. I wasn't. Saying it here first felt easier than saying it out loud.", 30, { title: "Two years of saying I was fine" });
  const long = add("board", road, BLAKE, "Thank you for writing this. I said the same thing for a long time.", 26);
  add("board", road, "003SAMPLE0000012", "Telling one person was the hard part for me. It got lighter after that.", 5, { to: long.id });
  add("board", road, null, "Thank you for trusting this space with that.", 4);
  add("board", null, ME, "Some weeks I sit in the parking lot for ten minutes before I walk in. Anyone else?", 52, { title: "Ten minutes in the parking lot" });
  add("board", null, JAMIE, "Sample post on the board that is waiting to be read.", 2, { title: "Sample subject", status: "waiting", heldFor: "review", shownOn: null });

  // What WCF writes: a dog and a person for this month, a reward, one that waits for the sample member's yes, and how a dog should do things.
  const month = monthNow(), art = "A made-up outline of a person";
  add("wcf", null, null, "Koda started with us in the spring and couldn't walk past a trash can without barking at it. This month Koda sat through a whole parade.", 40, {
    title: "Koda, dog of the month", feature: "spotlight", month, dog: "Koda", photo: "069SAMPLE000903", alt: art,
  });
  add("wcf", null, null, "Jamie shows up early, stacks the chairs after, and has driven three classmates to events this fall. Thank you, Jamie.", 30, {
    title: "Thank you, Jamie", feature: "spotlight", month, about: JAMIE, answer: "yes", photo: "069SAMPLE000904", alt: art,
  });
  add("wcf", null, null, "Thirty days in a row, before work, in the cold. That took some doing.", 7, {
    title: "30 mornings in a row", feature: "reward", about: AVERY, answer: "yes", gift: "A WCF cooler", photo: "069SAMPLE000905", alt: art,
  });
  add("wcf", null, null, "Sam hasn't missed a morning walk since the class started, and has two others walking now too.", 6, {
    title: "Sam keeps people moving", feature: "reward", about: ME, answer: "asked", gift: "A WCF jacket", status: "waiting", heldFor: "yes", shownOn: null,
  });
  add("standard", null, null, "Sample text. Dog at your left side, shoulder in line with your leg, leash loose. The dog moves when you move and stops when you stop.", 90, { title: "Heel", photo: "069SAMPLE000906", alt: art });
  add("standard", null, null, "Sample text. The dog goes down the first time it's asked and stays there until you say so, with people walking by.", 60, { title: "Down and stay" });

  // The sample member last looked ten hours ago, so a few things are new.
  s.choices.set(ME, { ...CHOICE, on: true, version: MESSAGE_TERMS.version, seen: ago(10) });
  for (const id of [AVERY, BLAKE, JAMIE, "003SAMPLE0000011", "003SAMPLE0000012"]) s.choices.set(id, { ...CHOICE, on: true, version: MESSAGE_TERMS.version });
  // Drew is named a coach but hasn't chosen to be listed. Casey is Sam's class coach.
  Object.assign(choice(s, "003SAMPLE0000012"), { coach: true, open: true, help: ["class", "after"] });
  choice(s, "003SAMPLE0000013").coach = true;
  Object.assign(choice(s, AVERY), { open: true, help: ["after", "fitness"] });
  Object.assign(choice(s, BLAKE), { open: true, help: ["dogs", "family", "work"] });
  const talk = (a: string, b: string, lines: [string, string, number, Partial<Message>?][], read: Record<string, number>) => {
    const t: Talk = { id: next(s, "a0T"), a, b, read };
    s.talks.push(t);
    for (const [from, text, hours, over] of lines) s.messages.push({ id: next(s, "a0M"), n: s.n, talk: t.id, from, text, workout: null, at: ago(hours), status: "shown", reports: [], ...over });
  };
  talk(AVERY, ME, [
    [AVERY, "Good to see your name on the alumni list. How has it been going?", 50],
    [ME, "Pretty well, thanks. Still walking most mornings.", 49],
    [AVERY, "Same. If you're ever up this way, there's a good loop by the water.", 6],
    [AVERY, "This is the one I told you about, too.", 6, { workout: TRAVEL }],
  ], { [ME]: ago(48), [AVERY]: ago(6) });
  talk(ME, BLAKE, [[ME, "Hi Blake, I saw your post about the pantry day.", 18]], { [ME]: ago(18) });
  talk(JAMIE, REESE, [
    [JAMIE, "Sample message before the one that was reported.", 30],
    [REESE, "Sample answer.", 29],
    [JAMIE, "Sample message that the other person reported.", 28, { workout: TRAVEL, reports: [{ by: REESE, reason: "unkind", at: new Date(ago(27)).toISOString(), open: true }] }],
  ], {});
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
const messagesOn = (s: Store): boolean => s.settings.open && s.settings.messages;
const graduate = (id: string): boolean => who(id)?.graduate === true;
const blocked = (s: Store, by: string, id: string): boolean => s.blocks.has(`${by}:${id}`);

interface Space { kind: SpaceKind; cohort: string | null; group: string | null; name: string | null }
function spacesFor(s: Store, contactId: string): Space[] {
  const p = who(contactId);
  if (!p) return [];
  const mine: Space[] = [
    ...(p.classId ? [{ kind: "class" as const, cohort: p.classId, group: null, name: CLASS_NAME }] : []),
    ...(p.graduate ? [{ kind: "graduates" as const, cohort: null, group: null, name: null }] : []),
    ...(p.graduate ? s.groups.filter((g) => g.kind === "group" && g.active && g.members.has(p.id)).map((g) => ({ kind: "group" as const, cohort: null, group: g.id, name: g.name })) : []),
  ];
  if (!mine.length) return mine;
  const one = (kind: SpaceKind): Space => ({ kind, cohort: null, group: null, name: null });
  return [...mine, ...(s.settings.board ? [one("board")] : []), ...(["wcf", "standard"] as const).filter((k) => s.posts.some((x) => x.kind === k && x.status === "shown")).map(one)];
}
const inSpace = (s: Store, contactId: string, kind: unknown, cohort: unknown, group: unknown): Space => {
  const sp = spacesFor(s, contactId).find((x) => x.kind === kind && x.cohort === (cohort ?? null) && x.group === (group ?? null));
  if (!sp) throw new SampleStop(404, "not_found");
  return sp;
};
/** The space a post is in. In the graduates' space its group is only its topic. */
const spaceOf = (p: Post): [SpaceKind, string | null, string | null] => [p.kind, p.cohort, p.kind === "group" ? p.group : null];
const listed = (s: Store, p: Post, id: string): boolean => {
  const w = who(id);
  if (!w) return false;
  return p.kind === "class" ? w.classId === p.cohort : w.graduate && (p.kind === "graduates" || Boolean(s.groups.find((g) => g.id === p.group)?.members.has(id)));
};
/** A post about a person shows once they said yes, and never to someone who blocked them. */
const agreed = (s: Store, contactId: string, p: Post): boolean => p.answer === null || (p.answer === "yes" && (p.about === contactId || !blocked(s, contactId, p.about!)));
const showing = (s: Store, contactId: string, p: Post): boolean => (p.author === null && agreed(s, contactId, p)) || p.author === null || p.author === contactId || p.kind === "board" || (listed(s, p, p.author) && !blocked(s, contactId, p.author));
const groupName = (s: Store, id: string | null): string | null => s.groups.find((g) => g.id === id)?.name ?? null;

/** One post as this member gets it from Salesforce (before the Worker swaps ids for refs). */
function view(s: Store, p: Post, contactId: string): Row {
  const mine = p.author === contactId, wcf = p.author === null;
  let state = "gone";
  if (p.status === "shown") state = showing(s, contactId, p) ? "shown" : "gone";
  else if (mine && (p.status === "waiting" || p.status === "hidden")) state = p.status;
  if (p.kind === "board") {
    const here = state !== "gone", last = s.choices.get(contactId)?.seen ?? null;
    return {
      id: p.id, to: p.to, state, mine: mine && here, wcf: wcf && here, nameless: here && !wcf, title: here ? p.title : null, text: here ? p.text : null, at: p.at,
      fresh: state === "shown" && !mine && last !== null && (p.shownOn ?? 0) > last,
    };
  }
  const about = who(p.about);
  const card = state === "gone" ? {} : {
    feature: p.feature, month: p.month, about: about ? { first: about.first, initial: about.last.slice(0, 1) } : null, aboutPhoto: p.about === contactId ? null : about?.photo ?? null, aboutMe: p.about === contactId, dog: p.dog, gift: p.gift, video: p.video !== null,
  };
  const a = who(p.author), gone = state === "gone", other = !gone && !mine && !wcf;
  return {
    id: p.id, to: p.to, state, mine: mine && !gone, wcf: wcf && !gone, title: gone ? null : p.title, first: gone || wcf ? null : a?.first ?? null, initial: gone || wcf ? null : a?.last.slice(0, 1) ?? null,
    photo: other ? a?.photo ?? null : null, person: other ? p.author : null, topic: gone || p.kind !== "graduates" ? null : groupName(s, p.group),
    picture: !gone && p.photo !== null, alt: gone ? null : p.alt, workout: gone ? null : p.workout, text: gone ? null : p.text, at: p.at, ...card, shownOn: gone || p.shownOn === null ? null : new Date(p.shownOn).toISOString(),
  };
}

type Before = { at: number; id: string } | null | undefined;
const older = (s: Store, tops: Post[], before: Before): Post[] => {
  if (!before) return tops;
  const last = s.posts.find((p) => p.id === before.id);
  return tops.filter((p) => p.activity < before.at || (p.activity === before.at && p.n < (last?.n ?? 0)));
};
const cut = (tops: Post[]) => {
  const page = tops.slice(0, PAGE), last = page.at(-1);
  return { page, more: tops.length > PAGE && last ? { at: last.activity, id: last.id } : null };
};

function threads(s: Store, contactId: string, sp: Space, topic: string | null, before: Before): Row {
  const tops = s.posts.filter((p) => !p.parent && p.kind === sp.kind && p.cohort === sp.cohort && (sp.kind !== "group" || p.group === sp.group) && (topic === null || p.group === topic)
    && (p.status === "shown" || p.author === contactId || p.shownOn !== null)).sort((a, b) => b.activity - a.activity || b.n - a.n);
  const { page, more } = cut(older(s, tops, before));
  const posts = page.flatMap((t) => {
    const replies = s.posts.filter((r) => r.parent === t.id && view(s, r, contactId).state !== "gone"), v = view(s, t, contactId), board = t.kind === "board", seen = s.choices.get(contactId)?.seen ?? null;
    const newest = Math.max(0, ...replies.filter((r) => r.author !== contactId).map((r) => r.shownOn ?? 0));
    return v.state === "gone" && replies.length === 0 ? [] : [{ ...v, count: replies.length, newest: board || !newest ? null : new Date(newest).toISOString(), ...(board ? { newReply: seen !== null && newest > seen } : {}) }];
  });
  return { ...sp, posts, more };
}

/** One post with the replies under it, the ones that no longer show marked "gone". */
function thread(s: Store, contactId: string, id: unknown): Row {
  const t = s.posts.find((p) => p.id === id && !p.parent);
  if (!t) throw new SampleStop(404, "not_found");
  const sp = inSpace(s, contactId, ...spaceOf(t)), v = view(s, t, contactId);
  const under = s.posts.filter((r) => r.parent === t.id && (r.status === "shown" || r.author === contactId || r.shownOn !== null)).sort((a, b) => a.n - b.n), all = under.slice(0, THREAD_MAX);
  const replies = all.map((r) => view(s, r, contactId));
  if (v.state === "gone" && (t.about !== null || replies.every((r) => r.state === "gone"))) throw new SampleStop(404, "not_found");
  return { ...sp, post: { ...v, replies }, missing: under.length - all.length };
}

// ── the member's side (WCF_MemberForum) ──────────────────────────────────────

/** Posts from WCF about this member that wait for their yes. */
const asksOf = (s: Store, contactId: string): Post[] => (s.settings.open ? s.posts.filter((p) => p.about === contactId && p.answer === "asked" && p.status === "waiting") : []);
const askCard = (p: Post): Row => {
  const me = who(p.about)!;
  return { feature: p.feature, month: p.month, about: { first: me.first, initial: me.last.slice(0, 1) }, aboutMe: true, dog: p.dog, gift: p.gift, video: p.video !== null };
};

function feed(s: Store, contactId: string): Row {
  const open = s.settings.open, mine = open ? spacesFor(s, contactId) : [], grad = open && graduate(contactId), me = s.choices.get(contactId), seen = me?.seen ?? null;
  const joined = new Set(mine.map((x) => x.group));
  const fresh = (g: string) => seen !== null && s.posts.some((p) => p.kind === "group" && p.group === g && p.status === "shown" && (p.shownOn ?? 0) > seen && p.author !== contactId && showing(s, contactId, p));
  const inUse = (kind: Group["kind"]) => (grad ? s.groups.filter((g) => g.kind === kind && g.active).sort((a, b) => a.name.localeCompare(b.name)) : []);
  return {
    contactId, open, posting: posting(s), photos: open && s.settings.photos, messages: messagesOn(s),
    spaces: mine.filter((x) => x.kind !== "group").map((x) => threads(s, contactId, x, null, null)),
    topics: inUse("topic").map((t) => ({ id: t.id, name: t.name, about: t.about })),
    groups: inUse("group").map((g) => ({ id: g.id, name: g.name, about: g.about, joined: joined.has(g.id), members: g.members.size, fresh: joined.has(g.id) && fresh(g.id) })),
    asks: asksOf(s, contactId).map((p) => ({ ...view(s, p, contactId), state: "waiting", wcf: true, title: p.title, text: p.text, picture: p.photo !== null, alt: p.alt, ...askCard(p), count: 0 })),
    since: seen === null ? null : new Date(seen).toISOString(), notices: open && s.settings.emailNotices ? { on: me?.email ?? true } : null,
  };
}

function news(s: Store, contactId: string): Row {
  const me = s.choices.get(contactId), seen = me?.seen ?? null;
  const replies = !s.settings.open || seen === null ? 0 : s.posts.filter((r) => r.parent && r.status === "shown" && (r.shownOn ?? 0) > seen && r.author !== contactId && showing(s, contactId, r)
    && s.posts.some((p) => (p.id === r.parent || p.parent === r.parent) && p.author === contactId && p.status === "shown")
    && spacesFor(s, contactId).some((x) => x.kind === r.kind && x.cohort === r.cohort && (r.kind !== "group" || x.group === r.group))).length;
  return { contactId, replies, messages: messagesOn(s) && me?.on ? talksOf(s, contactId).filter((t) => t.unread).length : 0, asks: asksOf(s, contactId).length };
}

/** A post that shows to this member right now, or "not found". */
function shownTo(s: Store, contactId: string, id: unknown): Post {
  const p = s.posts.find((x) => x.id === id);
  if (!p || p.status !== "shown") throw new SampleStop(404, "not_found");
  inSpace(s, contactId, ...spaceOf(p));
  if (!showing(s, contactId, p)) throw new SampleStop(404, "not_found");
  return p;
}

function topicIn(s: Store, id: unknown, sp: Space): string | null {
  if (id === undefined || id === null) return null;
  if (sp.kind !== "graduates") throw new SampleStop(400, "bad_request");
  if (!s.groups.some((g) => g.id === id && g.kind === "topic" && g.active)) throw new SampleStop(409, "no_topic");
  return id as string;
}

function fresh(s: Store, contactId: string, sp: Space, parent: Post | null, text: string, over: Partial<Post> = {}): Row {
  const set = s.settings;
  const watch = watched(`${over.title ?? ""} ${text} ${over.alt ?? ""} ${over.workout ?? ""}`, set.watchPhrases), hold = watch && set.holdWatched, photo = Boolean(over.photo) && set.reviewPhotos;
  const wait = set.reviewFirst || hold || photo, t = Date.now();
  const p: Post = {
    id: next(s, "a0P"), n: s.n, kind: sp.kind, cohort: sp.cohort, group: sp.group, parent: parent?.id ?? null, author: contactId, staff: null, text,
    at: new Date(t).toISOString(), activity: t, status: wait ? "waiting" : "shown", heldFor: !wait ? null : hold ? "watch" : over.photo ? "photo" : "review", watch,
    shownOn: wait ? null : t, decided: null, reports: [], photo: null, alt: null, workout: null, ...BARE, ...over,
  };
  s.posts.push(p);
  if (parent && !wait) parent.activity = t;
  const v = view(s, p, contactId);
  return { contactId, post: parent ? v : { ...v, count: 0 }, support: watch && set.supportNote, ...(parent ? { thread: parent.id } : {}) };
}

const textIn = (x: unknown, max: number): string => {
  const t = cleanPostText(x, max);
  if (!t) throw new SampleStop(400, "bad_text");
  return t;
};
/** A copy of one of their own workouts, as it is now. */
const workoutIn = (me: string, id: unknown): string | null => {
  const w = id === undefined ? null : sampleSnapshot(me, id);
  if (id !== undefined && !w) throw new SampleStop(404, "not_found");
  return w;
};
const mayPost = (s: Store) => {
  if (!posting(s)) throw new SampleStop(409, "paused");
};
const alreadyBy = (reports: Report[], id: string) => reports.some((r) => r.by === id);
const report = (by: string, reason: unknown): Report => ({ by, reason: reason as ReportReason, at: new Date().toISOString(), open: true });

/** One call to the member's side: the path and body Salesforce would get. */
export function sampleMember(path: string, contactId: string, b: Row): Row {
  const s = db();
  if (path === "/feed") return feed(s, contactId);
  if (path === "/new") return news(s, contactId);
  if (!s.settings.open) throw new SampleStop(409, "closed");
  switch (path) {
    case "/page": {
      const sp = inSpace(s, contactId, b.kind, b.cohort, b.group);
      if (b.topic && sp.kind !== "graduates") throw new SampleStop(400, "bad_request");
      return { contactId, ...threads(s, contactId, sp, (b.topic as string | undefined) ?? null, b.before as Before) };
    }
    case "/thread":
      return { contactId, ...thread(s, contactId, b.post) };
    case "/photo": {
      if (!s.settings.photos) throw new SampleStop(409, "no_photos");
      mayPost(s);
      const id = `069SAMPLE${String(1000 + ++s.n).padStart(6, "0")}`;
      s.loose.add(id);
      return { contactId, photo: id };
    }
    case "/post": {
      const sp = inSpace(s, contactId, b.kind, b.cohort, b.group);
      if (isWcfOnly(sp.kind)) throw new SampleStop(404, "not_found");
      mayPost(s);
      if (sp.kind === "board" && (b.photo || b.workout)) throw new SampleStop(400, "bad_request");
      const title = textIn(b.title, TITLE_MAX), text = textIn(b.text, POST_MAX), topic = topicIn(s, b.topic, sp), photo = (b.photo as string | undefined) ?? null, workout = workoutIn(contactId, b.workout);
      if (photo && !s.loose.delete(photo)) throw new SampleStop(404, "not_found");
      return fresh(s, contactId, sp, null, text, { title, group: sp.group ?? topic, photo, alt: photo ? cleanLine(b.alt, ALT_MAX) : null, workout });
    }
    case "/reply": {
      const on = shownTo(s, contactId, b.post);
      if (isWcfOnly(on.kind)) throw new SampleStop(404, "not_found");
      const thread = on.parent ? shownTo(s, contactId, on.parent) : on;
      mayPost(s);
      return fresh(s, contactId, { kind: thread.kind, cohort: thread.cohort, group: thread.kind === "group" ? thread.group : null, name: null }, thread, textIn(b.text, REPLY_MAX), { to: on.parent ? on.id : null });
    }
    case "/report": {
      // A reply keeps showing under a post that no longer does, so only the reply itself has to be showing.
      const p = shownTo(s, contactId, b.post);
      if (p.author === contactId) throw new SampleStop(409, "own_post");
      if (p.author === null) throw new SampleStop(409, "wcf_post");
      if (!alreadyBy(p.reports, contactId)) {
        p.reports.push(report(contactId, b.reason));
        const need = s.settings.reportsToHide;
        if (need > 0 && p.reports.filter((r) => r.open).length >= need) {
          p.status = "waiting";
          p.heldFor = "reported";
        }
      }
      return { contactId, ok: true };
    }
    case "/remove": {
      const p = s.posts.find((x) => x.id === b.post && x.author === contactId);
      if (!p) throw new SampleStop(404, "not_found");
      p.status = "removed";
      p.heldFor = null;
      for (const r of p.reports) r.open = false;
      return { contactId, ok: true };
    }
    case "/group": {
      const g = s.groups.find((x) => x.id === b.group && x.kind === "group" && x.active);
      if (!g || !graduate(contactId)) throw new SampleStop(404, "not_found");
      if (b.in) g.members.add(contactId);
      else g.members.delete(contactId);
      return { contactId, group: g.id, joined: b.in, members: g.members.size };
    }
    case "/about": {
      const p = s.posts.find((x) => x.id === b.post && x.about === contactId);
      const asking = p?.answer === "asked" && p.status === "waiting";
      if (!p || (b.yes ? !asking : !asking && p.answer !== "yes")) throw new SampleStop(404, "not_found");
      p.answer = b.yes ? "yes" : "no";
      p.status = b.yes ? "shown" : "hidden";
      p.heldFor = null;
      if (b.yes) p.shownOn = p.activity = Date.now();
      return { contactId, yes: b.yes === true };
    }
    case "/video": {
      const p = asksOf(s, contactId).find((x) => x.id === b.post) ?? shownTo(s, contactId, b.post);
      if (!p.video) throw new SampleStop(404, "not_found");
      return { contactId, key: p.video.key, type: p.video.type };
    }
    case "/seen":
      choice(s, contactId).seen = Date.now();
      return { contactId, ok: true };
    case "/notices":
      choice(s, contactId).email = b.on === true;
      return { contactId, on: b.on === true };
  }
  throw new SampleStop(404, "not_found");
}

/** The picture on a post, for a member who can see the post, or (null) for a moderator. */
export function samplePicture(contactId: string | null, postId: string, jpeg: () => Uint8Array): Uint8Array | null {
  const s = db();
  const p = s.posts.find((x) => x.id === postId);
  try {
    return p?.photo && (contactId === null || (p.author === contactId && p.status !== "removed") || asksOf(s, contactId).includes(p) || shownTo(s, contactId, postId)) ? jpeg() : null;
  } catch {
    return null;
  }
}

// ── private messages (WCF_MemberMessages) ────────────────────────────────────

const other = (t: Talk, id: string): string => (t.a === id ? t.b : t.a);
const linesOf = (s: Store, t: Talk) => s.messages.filter((m) => m.talk === t.id).sort((a, b) => a.at - b.at || a.n - b.n);
const writes = (id: string): boolean => graduate(id) || who(id)?.classId != null;
/** In one class, or both finished. */
const peers = (a: string, b: string): boolean => a !== b && ((graduate(a) && graduate(b)) || (who(a)?.classId != null && who(a)?.classId === who(b)?.classId));
/** On the list of people open to contact today (WCF_ForumContacts.open), and conversations that began that way. */
const isOpen = (s: Store, id: string): boolean => {
  const c = s.choices.get(id);
  return c !== undefined && c.open && c.on && writes(id) && (graduate(id) || c.coach);
};
const begun = (s: Store, a: string, b: string): boolean => s.talks.some((t) => t.open && ((t.a === a && t.b === b) || (t.a === b && t.b === a)));
const known = (s: Store, me: string, id: string): boolean => peers(me, id) || (me !== id && writes(me) && (isOpen(s, id) || begun(s, me, id)));
const reachable = (s: Store, me: string, id: string): boolean => known(s, me, id) && s.choices.get(id)?.on === true && !blocked(s, me, id) && !blocked(s, id, me);
const seesPerson = (s: Store, me: string, id: string): boolean => known(s, me, id) && !blocked(s, me, id);

function talksOf(s: Store, me: string) {
  return s.talks.filter((t) => (t.a === me || t.b === me) && seesPerson(s, me, other(t, me))).map((t) => {
    const all = linesOf(s, t), last = all.filter((m) => m.status === "shown").at(-1) ?? null;
    return { t, last, at: last?.at ?? all.at(-1)?.at ?? 0, unread: all.some((m) => m.status === "shown" && m.from !== me && m.at > (t.read[me] ?? 0)) };
  }).sort((a, b) => b.at - a.at);
}
function stateOf(s: Store, me: string, id: string, t: Talk | null): TalkState {
  if (!reachable(s, me, id)) return "off";
  const all = t ? linesOf(s, t) : [], back = all.filter((m) => m.status === "removed").length;
  // Taking back the one that was waiting lets them write another, three times (WCF_MemberMessages.UNSENT_MAX).
  return all.every((m) => m.from === me) && (all.length > back || back >= 3) ? "wait" : "ok";
}
const seen = (m: Message, me: string): Row =>
  ({ id: m.id, mine: m.from === me, hidden: m.status === "hidden", text: m.text, workout: m.workout, reported: alreadyBy(m.reports, me), at: new Date(m.at).toISOString() });

/** One call to private messages: the path and body Salesforce would get. */
export function sampleMessages(path: string, me: string, b: Row): Row {
  const s = db(), mine = s.choices.get(me) ?? null, takes = mine?.on === true, current = takes && b.version === mine?.version;
  if (path === "/list") {
    const mayWrite = writes(me), on = mayWrite && messagesOn(s), show = on && takes;
    return {
      contactId: me, member: mayWrite, on, takes, version: mine?.version ?? null,
      talks: show ? talksOf(s, me).map(({ t, last, at, unread }) => ({
        ...card(who(other(t, me))!), talk: t.id, at: new Date(at).toISOString(), last: last?.text.replace(/\s+/g, " ").slice(0, 90) ?? null, mine: last?.from === me, unread,
      })) : [],
      people: show ? PEOPLE.filter((p) => reachable(s, me, p.id)).sort((x, y) => x.first.localeCompare(y.first)).map(card) : [],
      blocked: mayWrite ? PEOPLE.filter((p) => blocked(s, me, p.id)).map(card) : [],
    };
  }
  if (path === "/contacts") {
    const member = writes(me), on = member && messagesOn(s);
    const people = PEOPLE.filter((p) => on && p.id !== me && isOpen(s, p.id) && !blocked(s, me, p.id) && !blocked(s, p.id, me)).map((p) => ({ ...card(p), coach: choice(s, p.id).coach, help: choice(s, p.id).help }));
    return {
      contactId: me, member, on, people: people.sort((x, y) => Number(y.coach) - Number(x.coach)),
      me: { may: graduate(me) || mine?.coach === true, open: mine?.open === true, coach: mine?.coach === true, help: mine?.help ?? [], takes, version: mine?.version ?? null },
    };
  }
  if (!writes(me)) throw new SampleStop(404, "not_found");
  if (path === "/listed") {
    const c = choice(s, me);
    if (b.on && !graduate(me) && !c.coach) throw new SampleStop(404, "not_found");
    if (b.on && (!messagesOn(s) || !current)) throw new SampleStop(409, "off");
    c.open = b.on === true;
    c.help = c.open ? HELP.map((h) => h.value).filter((h) => (b.help as unknown[]).includes(h)) : [];
    return { contactId: me, open: c.open, help: c.help };
  }
  if (path === "/block" ? !s.settings.open : !messagesOn(s)) throw new SampleStop(409, "closed");
  if (path === "/block") {
    const p = who(b.person as string);
    if (!p || p.id === me) throw new SampleStop(404, "not_found");
    if (b.on) s.blocks.add(`${me}:${p.id}`);
    else s.blocks.delete(`${me}:${p.id}`);
    return { contactId: me, ok: true };
  }
  if (path === "/turn") {
    const c = choice(s, me);
    c.on = b.on === true;
    if (c.on) c.version = b.version as string;
    return { contactId: me, takes: c.on, version: c.version };
  }
  const found = b.talk ? s.talks.find((t) => t.id === b.talk && (t.a === me || t.b === me)) : undefined;
  if (b.talk && !found) throw new SampleStop(404, "not_found");
  if (path === "/open" || path === "/send") {
    if (!current) throw new SampleStop(409, "off");
    const id = found ? other(found, me) : (b.person as string);
    if (!seesPerson(s, me, id)) throw new SampleStop(404, "not_found");
    let t = found ?? s.talks.find((x) => (x.a === me && x.b === id) || (x.a === id && x.b === me)) ?? null;
    if (path === "/open") {
      if (t) t.read[me] = Date.now();
      return { contactId: me, with: card(who(id)!), talk: t?.id ?? null, state: stateOf(s, me, id, t), more: null,
        messages: t ? linesOf(s, t).filter((m) => m.status === "shown" || (m.status === "hidden" && m.from === me)).map((m) => seen(m, me)) : [] };
    }
    const state = stateOf(s, me, id, t);
    if (state !== "ok") throw new SampleStop(409, state === "off" ? "not_taking" : "wait_reply");
    const text = textIn(b.text, MESSAGE_MAX), workout = workoutIn(me, b.workout);
    if (!t) s.talks.push((t = { id: next(s, "a0T"), a: me, b: id, read: {}, open: !peers(me, id) }));
    const m: Message = { id: next(s, "a0M"), n: s.n, talk: t.id, from: me, text, workout, at: Date.now(), status: "shown", reports: [] };
    s.messages.push(m);
    t.read[me] = m.at;
    return { contactId: me, talk: t.id, message: seen(m, me), state: stateOf(s, me, id, t), support: s.settings.supportNote && watched(`${text} ${workout ?? ""}`, s.settings.watchPhrases) };
  }
  const m = s.messages.find((x) => x.id === b.message && s.talks.some((t) => t.id === x.talk && (t.a === me || t.b === me)));
  if (!m) throw new SampleStop(404, "not_found");
  if (path === "/report") {
    if (m.status !== "shown") throw new SampleStop(404, "not_found");
    if (m.from === me) throw new SampleStop(409, "own_post");
    if (!alreadyBy(m.reports, me)) m.reports.push(report(me, b.reason));
  } else {
    if (m.from !== me) throw new SampleStop(404, "not_found");
    m.status = "removed";
  }
  return { contactId: me, ok: true };
}

// ── the staff side (WCF_AppForum). The sample staff member moderates and is a super admin. ─────────────────────────

function staffView(s: Store, p: Post): Row {
  const parent = p.parent ? s.posts.find((x) => x.id === (p.to ?? p.parent)) : null, nameless = p.kind === "board" && p.author !== null, author = nameless ? null : nameOf(p.author);
  return {
    id: p.id, ref: `POST-${String(p.n).padStart(6, "0")}`, kind: p.kind, cohort: p.cohort, group: p.kind === "group" ? p.group : null,
    space: p.cohort ? CLASS_NAME : p.kind === "group" ? groupName(s, p.group) : null, topic: p.kind === "graduates" ? groupName(s, p.group) : null,
    picture: p.photo !== null, alt: p.alt, workout: p.workout, replyTo: p.to ?? p.parent, replyToText: parent ? `${parent.title ? `${parent.title}\n` : ""}${parent.text}`.slice(0, 300) : null,
    author, nameless, postedBy: author ? null : p.staff, text: p.text, at: p.at, status: p.status,
    title: p.title, feature: p.feature, month: p.month, about: nameOf(p.about), answer: p.answer, dog: p.dog, gift: p.gift, video: p.video !== null,
    heldFor: p.heldFor, watch: p.watch, reports: p.reports.filter((r) => r.open).map((r) => ({ reason: r.reason, at: r.at })), decided: p.decided, own: false,
  };
}
const staffGroups = (s: Store): Row[] => [...s.groups].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name)).map((g) => ({
  id: g.id, kind: g.kind, name: g.name, about: g.about, active: g.active, members: g.members.size, posts: s.posts.filter((p) => !p.parent && p.group === g.id && p.status !== "removed").length,
}));

function reported(s: Store): Row[] {
  const line = (m: Message): Row => ({ from: nameOf(m.from), text: m.text, workout: m.workout, at: new Date(m.at).toISOString(), status: m.status });
  return s.messages.filter((m) => m.reports.some((r) => r.open)).sort((a, b) => a.at - b.at).map((m) => {
    const all = linesOf(s, s.talks.find((t) => t.id === m.talk)!), at = all.indexOf(m);
    return { ...line(m), id: m.id, ref: `MSG-${String(m.n).padStart(6, "0")}`, reports: m.reports.filter((r) => r.open).map((r) => ({ reason: r.reason, at: r.at })), before: all.slice(Math.max(0, at - REPORT_CONTEXT), at).map(line) };
  });
}

function overview(s: Store): Row {
  const queue = s.posts.filter((p) => (p.status === "waiting" && p.heldFor !== "yes") || (p.status === "shown" && p.reports.some((r) => r.open)));
  const space = (kind: SpaceKind, cohort: string | null, group: string | null, name: string | null): Row => {
    const ps = s.posts.filter((p) => p.kind === kind && (kind !== "group" || p.group === group) && p.status !== "removed");
    return { kind, cohort, group, name, posts: ps.length, lastPostOn: ps.map((p) => p.at).sort().at(-1) ?? null };
  };
  return {
    asOf: new Date().toISOString(), canSet: true, moderator: true, settings: s.settings, builtIn: !s.saved, changedBy: s.changedBy, changedOn: s.changedOn,
    moderators: [STAFF, "Dana Sample"], queue: queue.map((p) => staffView(s, p)), own: 0,
    spaces: [
      space("wcf", null, null, null), space("standard", null, null, null), space("graduates", null, null, null), space("board", null, null, null), ...s.groups.filter((g) => g.kind === "group" && g.active).map((g) => space("group", null, g.id, g.name)), space("class", SAMPLE_CLASS, null, CLASS_NAME),
    ],
    messages: reported(s), groups: staffGroups(s), coaches: coachesOf(s),
  };
}
const coachesOf = (s: Store): Row[] => PEOPLE.filter((p) => s.choices.get(p.id)?.coach).map((p) => ({ ...nameOf(p.id), listed: isOpen(s, p.id) }));

/** One call to the moderators' side: the path and body Salesforce would get. by = the signed-in sample staff member. */
export function sampleStaff(path: string, b: Row, by: string): Row {
  const s = db(), t = Date.now();
  const missing = (yes: boolean) => {
    if (yes) throw new SampleStop(404, "not_found");
  };
  const spaceMissing = () => (b.kind === "class" && b.cohort !== SAMPLE_CLASS) || (b.kind === "group" && !s.groups.some((g) => g.id === b.group && g.kind === "group"));
  switch (path) {
    case "/overview": return overview(s);
    case "/space": {
      missing(spaceMissing());
      const { kind } = b, cohort = (b.cohort as string | undefined) ?? null, group = (b.group as string | undefined) ?? null;
      const tops = s.posts.filter((p) => !p.parent && p.kind === kind && p.cohort === cohort && (kind !== "group" || p.group === group)).sort((x, y) => y.activity - x.activity || y.n - x.n);
      const { page, more } = cut(older(s, tops, b.before as Before));
      return {
        asOf: new Date().toISOString(), space: { kind, cohort, group, name: cohort ? CLASS_NAME : groupName(s, group) },
        threads: page.map((p) => ({ ...staffView(s, p), replies: s.posts.filter((r) => r.parent === p.id).sort((x, y) => x.n - y.n).map((r) => staffView(s, r)) })), more,
      };
    }
    case "/decide": {
      const p = s.posts.find((x) => x.id === b.post);
      if (!p) throw new SampleStop(404, "not_found");
      if (p.status === "removed") throw new SampleStop(409, "gone");
      if (b.action === "show" && p.answer !== null && p.answer !== "yes") throw new SampleStop(409, "needs_yes");
      const show = b.action === "show", first = show && p.shownOn === null;
      p.status = show ? "shown" : "hidden";
      p.heldFor = null;
      p.decided = { action: show ? "show" : "hide", by, on: new Date(t).toISOString(), reason: show ? null : (b.reason as HideReason) };
      if (first) {
        p.shownOn = t;
        const thread = p.parent ? s.posts.find((x) => x.id === p.parent) : p;
        if (thread) thread.activity = t;
      }
      for (const r of p.reports) r.open = false;
      return { ok: true, post: staffView(s, p) };
    }
    case "/writer": {
      const p = s.posts.find((x) => x.id === b.post && x.kind === "board" && x.author !== null);
      if (!p) throw new SampleStop(404, "not_found");
      return { ok: true, post: p.id, author: nameOf(p.author) };
    }
    case "/message": {
      const m = s.messages.find((x) => x.id === b.message && x.reports.some((r) => r.open));
      if (!m) throw new SampleStop(404, "not_found");
      if (b.action === "hide" && m.status === "shown") m.status = "hidden";
      for (const r of m.reports) r.open = false;
      return { ok: true };
    }
    case "/photo": {
      const id = `069SAMPLE${String(1000 + ++s.n).padStart(6, "0")}`;
      s.loose.add(id);
      return { photo: id };
    }
    case "/video": {
      const p = s.posts.find((x) => x.id === b.post && x.video);
      if (!p) throw new SampleStop(404, "not_found");
      return { key: p.video!.key, type: p.video!.type };
    }
    case "/unvideo": {
      const p = s.posts.find((x) => x.id === b.post && x.video);
      if (!p) throw new SampleStop(404, "not_found");
      const { key, bytes } = p.video!;
      p.video = null;
      return { key, bytes };
    }
    case "/coach": {
      if (b.on && !writes(b.person as string)) throw new SampleStop(409, "not_member");
      choice(s, b.person as string).coach = b.on === true;
      return { ok: true, coaches: coachesOf(s) };
    }
    case "/say": {
      const on = b.parent ? s.posts.find((x) => x.id === b.parent && x.answer === null) : null;
      missing(b.parent ? !on : spaceMissing());
      const thread = on ? (on.parent ? s.posts.find((x) => x.id === on.parent) ?? on : on) : null;
      const about = (b.about as string | undefined) ?? null, photo = (b.photo as string | undefined) ?? null, word = (k: string) => (b[k] as string | undefined) ?? null;
      if (about && spacesFor(s, about).length === 0) throw new SampleStop(409, "not_member");
      if (photo && !s.loose.delete(photo)) throw new SampleStop(404, "not_found");
      const topic = thread ? null : topicIn(s, b.topic, { kind: b.kind as SpaceKind, cohort: null, group: null, name: null });
      const p: Post = {
        id: next(s, "a0P"), n: s.n, kind: thread?.kind ?? (b.kind as SpaceKind), cohort: thread ? thread.cohort : (b.cohort as string | undefined) ?? null,
        group: thread ? thread.group : (b.group as string | undefined) ?? topic, parent: thread?.id ?? null, author: null, staff: by, text: b.text as string,
        at: new Date(t).toISOString(), activity: t, status: about ? "waiting" : "shown", heldFor: about ? "yes" : null, watch: false, shownOn: about ? null : t, decided: null, reports: [],
        to: on?.parent ? on.id : null, photo, alt: word("alt"), workout: null, title: word("title"), feature: word("feature") as Feature | null, month: word("month"), about, answer: about ? "asked" : null, dog: word("dog"), gift: word("gift"),
        video: b.video ? { key: b.video as string, type: b.videoType as string, bytes: b.videoBytes as number } : null,
      };
      s.posts.push(p);
      if (thread) thread.activity = t;
      return { ok: true, post: staffView(s, p) };
    }
    case "/group": {
      const kind = b.kind as Group["kind"], name = b.name as string, g = b.id ? s.groups.find((x) => x.id === b.id && x.kind === kind) : null;
      missing(Boolean(b.id) && !g);
      if (b.active && s.groups.some((x) => x !== g && x.kind === kind && x.active && x.name.toLowerCase() === name.toLowerCase())) throw new SampleStop(409, "same_name");
      const set = { name, about: (b.about as string | null) ?? null, active: b.active === true };
      if (g) Object.assign(g, set);
      else s.groups.push({ id: next(s, "a0G"), kind, members: new Set(), ...set });
      return { ok: true, groups: staffGroups(s) };
    }
    case "/settings":
      s.settings = b as unknown as ForumSettings;
      s.saved = true;
      s.changedBy = by;
      s.changedOn = new Date(t).toISOString();
      return overview(s);
  }
  throw new SampleStop(404, "not_found");
}
