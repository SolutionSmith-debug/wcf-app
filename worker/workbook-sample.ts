// A made-up workbook for local development with DEV_MOCK=1 (localhost only). Both sides work from the same lists, so a
// question the sample member asks is one the sample staff member can answer. Every prompt, name and word here is invented:
// WCF's own prompts are course material and live in Salesforce only.

import { mockLessons } from "./checkin-mock";
import { mockTraining } from "./training-mock";
import { list } from "./donor-data";
import { isLesson, type Branch, type EntryKind, type Side, type WorkbookCue } from "../src/lib/workbook";

export class SampleStop extends Error {
  constructor(readonly status: 400 | 404 | 409, readonly code: string) {
    super(code);
  }
}

const JORDAN = "003SAMPLE0000001";
const PEOPLE: Record<string, string> = { [JORDAN]: "Jordan Reyes", "003SAMPLE0000002": "Dana Whitfield", "003SAMPLE0000003": "Marcus Bell", "003SAMPLE0000004": "Alicia Moreno" };
const back = (days: number): string => new Date(Date.now() - days * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const TITLES: Record<string, string> = { "class-1": "Packing for the walk", "class-2": "Reading the map", "class-3": "Weather and pace" };

interface Prompt { id: string; side: Side | null; n: number | null; section: string | null; text: string; help: string | null; shared: boolean; again: boolean; carry: boolean; lesson: string | null; order: number; shown: boolean; edits: number }
interface Cue extends WorkbookCue { id: string; order: number; shown: boolean; edits: number }
interface Entry {
  id: string; member: string; side: Side; n: number; slide: { n: number; title: string } | null; kind: EntryKind; topic: string | null; prompt: string | null; asked: string | null; text: string;
  shared: boolean; on: string; answered: boolean; answer: string | null; answeredBy: string | null; answeredOn: string | null; seen: boolean; faq: string | null;
}
interface Common { id: string; side: Side | null; question: string; answer: string | null }

const next = { p: 0, e: 0, f: 0, c: 0, r: 0 };
const id = (k: keyof typeof next): string => `${{ p: "a1P", e: "a1W", f: "a1Q", c: "a1C", r: "a1R" }[k]}SAMPLE${String(++next[k]).padStart(6, "0")}`;
const prompt = (p: Partial<Prompt> & Pick<Prompt, "text">): Prompt => ({ id: id("p"), side: null, n: null, section: null, help: null, shared: false, again: false, carry: false, lesson: null, order: next.p * 10, shown: true, edits: 0, ...p });
/** As a question names the lesson it stands under: a part of the reading by its title, a short lesson from the Check-in page by "lesson." and its name. */
const PACE = "How weather, pace and mood push each other", TURN = "Pick your turnaround time";
const prompts: Prompt[] = [
  prompt({ side: "class", n: 3, section: "Before you set out", text: "Which part of the trail do you expect to be hardest?" }),
  prompt({ side: "class", n: 3, section: "Before you set out", text: "Who will know where you are?", help: "One name is enough." }),
  prompt({ side: "class", section: "Trail words", text: "Turnaround time: what does it mean to you?", help: "The time you head back, whether or not you reached the top.", shared: true }),
  prompt({ side: "class", section: "Check-in with your hiking partner", text: "How did the last few days go?", help: "Where you are. What you noticed. What you need. What you’ll do next.", again: true }),
  prompt({ side: "dogs", section: "Trail words", text: "Turnaround time: what does it mean for you and your dog?", help: "The time you head back, whether or not you reached the top.", shared: true }),
  prompt({ side: "dogs", n: 1, section: "Make a plan", text: "Where will the two of you practice this week?" }),
  prompt({ side: "dogs", text: "A draft nobody sees yet.", shown: false }),
  prompt({ side: "class", n: 1, section: "Pack it for later", text: "The one thing I’m glad I packed", carry: true }),
  prompt({ side: "class", n: 2, section: "Pack it for later", text: "The landmark I look for first", carry: true }),
  prompt({ side: "class", n: 3, section: "Pack it for later", text: "The sky that tells me to turn around", carry: true }),
  prompt({ side: "class", n: 7, section: "The next trail", text: "In your own words: what did these walks teach you?" }),
  prompt({ side: "class", n: 7, section: "The next trail", text: "Where will you walk next, and who is coming?", help: "The trail. The day. The first thing you’ll pack." }),
  // Questions WCF placed under one lesson of their week. The rest stand with the guided reflections.
  prompt({ side: "class", n: 3, text: "When did one of the three last push the other two?", lesson: PACE }),
  prompt({ side: "class", n: 3, text: "Where would you step in first?", help: "The weather, your pace, or your mood.", lesson: PACE }),
  prompt({ side: "class", n: 3, text: "What time will you turn around on your next walk?", help: "A time on the clock, picked at home.", lesson: TURN }),
  prompt({ side: "class", n: 1, text: "What will you leave at home this time?", lesson: "lesson.pack-light" }),
  // Two that members find with the guided reflections, and the staff list says why: a lesson that isn't shown yet, and one that was renamed.
  prompt({ side: "class", n: 5, text: "Where is your first rest stop?", lesson: "A draft page nobody sees yet" }),
  prompt({ side: "class", n: 2, text: "Which landmark would you know from the other side?", lesson: "Landmarks, an older name" }),
];

interface Part { id: string; week: number | null; title: string; when: string | null; body: string; order: number; shown: boolean; edits: number }
const part = (week: number | null, title: string, when: string | null, body: string, shown = true): Part => ({ id: id("r"), week, title, when, body, order: next.r * 10, shown, edits: 0 });
/** What the sample weeks have to read: all invented, all about a hike, with each kind of mark the pages know. */
const parts: Part[] = [
  part(1, "What a good pack is, and isn’t", null, "A good pack is one you can carry all day. It isn’t the one with the most in it.\n\n| It is | It isn’t |\n| Light enough to forget about | Everything you own |\n| Packed the night before | Packed in the parking lot |\n| Yours to change as you go | A test of how strong you are |"),
  part(1, "Before, during and after a walk", "you have a walk coming up and don’t know where to start", "[flow]\n- Before: check the weather and tell someone where you’ll be.\n- During: stop before you’re tired.\n- After: dry your boots and say how it went.\n\n## Try it\n\n1. Pick one short walk this week.\n2. Tell one person about it.\n3. Write down what you’d change."),
  part(2, "Landmarks", "you’ve lost track of where you are", "Stop walking. Look for the last thing you were sure of.\n\n- Something tall\n- Something that doesn’t move\n- Something you’d know from the other side"),
  part(3, "How weather, pace and mood push each other", "one bad mile is turning into a bad day", "Each one changes the next, and it goes round again. You can step in at any point.\n\n[loop]\n- The weather turns\n- You walk faster\n- You get tired\n- Everything looks worse\n\nSlowing down is the easiest place to start."),
  part(4, "Is it a cloud, or the weather?", "you’re sure the whole day is ruined", "A made-up page about one cloud. Look at the rest of the sky before you decide."),
  part(6, "A week that keeps you walking", null, "| Habit | Keep it small |\n| Sleep | Boots by the door, lights out at the same time |\n| Food | Something warm before you leave |\n| Company | One person who’ll ask how it went |"),
  part(null, "After the last walk", null, "The trail stays where it is. Come back to any page here when you need it.\n\n## The first month\n\n- One walk a week.\n- One message to someone from the group."),
  part(null, "Who to call from the trail", "you need another person, not another page", "A made-up list. The real one comes from Salesforce."),
  part(5, "A draft page nobody sees yet", null, "Still being written.", false),
  part(3, TURN, "the top looks close and the sky doesn’t", "Pick the time you head back before you leave the house. On the trail the top always looks close.\n\n## Try it\n\n1. Count the hours of light.\n2. Halve them.\n3. Write the time on your hand."),
  part(3, "The pace of the slowest boot", null, "A group walks at the pace of whoever is slowest today. Some days that is you.\n\n- Put the slowest walker in front.\n- Stop when they stop.\n- Nobody waits alone."),
];
/** Every lesson of a class week that a question can stand under, a draft page too. */
const choices = () => everythingToRead(true).flatMap((p) => (p.week === null ? [] : [{ week: p.week, value: "lesson" in p ? `lesson.${p.lesson}` : p.title, title: p.title, shown: "id" in p ? p.shown : true }]));
const everythingToRead = (all: boolean) => [...parts.filter((p) => all || p.shown), ...mockLessons().map((l) => ({ lesson: l.key, week: Number(l.week), title: l.title, when: l.key === "rest-stops" ? "you’re running on empty" : null, body: l.body, order: 500 }))]
  .sort((a, b) => (a.week ?? 8) - (b.week ?? 8) || a.order - b.order);

/** Invented, like everything here: a made-up term for each branch every week, and three more on its full list. */
const TERMS: Record<Branch, string> = { Army: "RUCK", Marines: "TREAD", Navy: "BUOY", "Air Force": "GLIDE", "Space Force": "ORBIT", "Coast Guard": "TIDE" };
const WEEKLY = ["Weigh the pack, then leave one thing home", "Find three landmarks before you set off", "Look up, look back, choose your pace", "Is that a cloud, or the weather?", "Stop, drink, stretch, then decide", "Dry your boots tonight", "Walk it again, slower"];
const cue = (branch: Branch, week: number | null, name: string, meaning: string, more: Partial<Cue> = {}): Cue => ({ id: id("c"), branch, week, cue: name, meaning, use: null, goesWith: null, order: next.c, shown: true, edits: 0, ...more });
const cues: Cue[] = (Object.keys(TERMS) as Branch[]).flatMap((b) => [
  ...WEEKLY.map((m, i) => cue(b, i + 1, `${TERMS[b]} ${i + 1}`, m)),
  cue(b, null, TERMS[b], "Rest, unpack, check, keep going", { use: "A short stop halfway up.", goesWith: "2" }),
  cue(b, null, `${TERMS[b]} BAG`, "Bring it, air it, get it dry", { use: "The evening after a wet walk.", goesWith: "1/6" }),
  cue(b, null, "Try it on the trail", "Pick one of these before you leave the house, and say it out loud at the gate."),
]);
/** The branches on each sample member's own record. */
const SERVED: Record<string, Branch[]> = { [JORDAN]: ["Coast Guard"] };

const commons: Common[] = [
  { id: id("f"), side: "class", question: "What if I miss a week?", answer: "Watch the recording, then answer that week’s questions. It counts the same." },
  { id: id("f"), side: "dogs", question: "How long should one practice be?", answer: "Five minutes, a few times a day. Stop while it’s still going well." },
  { id: id("f"), side: null, question: "Can my family read along?", answer: null },
];

const entries: Entry[] = [];
const add = (member: string, side: Side, n: number, days: number, kind: EntryKind, text: string, more: Partial<Entry> = {}): Entry => {
  const e: Entry = {
    id: id("e"), member, side, n, slide: null, kind, topic: null, prompt: null, asked: null, text, shared: true, on: back(days),
    answered: false, answer: null, answeredBy: null, answeredOn: null, seen: false, faq: null, ...more,
  };
  entries.push(e);
  return e;
};
const [, DANA, MARCUS, ALICIA] = Object.keys(PEOPLE) as [string, string, string, string];
const told = (answer: string | null, days: number, seen = true): Partial<Entry> => ({ answered: true, answer, answeredBy: "Sample Coordinator", answeredOn: back(days), seen });
const answers = (p: Prompt): Partial<Entry> => ({ prompt: p.id, asked: p.text });
add(JORDAN, "class", 3, 4, "Note", "Leave earlier than I think I need to.");
add(JORDAN, "class", 3, 3, "Question", "What do I do if the weather turns halfway?", told("Head back at the turnaround time you picked, whatever the summit looks like. We’ll go over it in the next class.", 1, false));
add(JORDAN, "class", 3, 3, "Answer", "The last climb. My knee talks to me there.", answers(prompts[0]!));
add(JORDAN, "class", 2, 9, "Thought", "The part about marking where you are before you need to.", { topic: "What stood out" });
add(JORDAN, "dogs", 1, 2, "Note", "Kitchen first, then the yard.", { slide: { n: 1, title: "Start where it’s quiet" } });
add(DANA, "class", 3, 5, "Question", "Do I have to finish the whole loop?");
add(MARCUS, "class", 2, 3, "Question", "I couldn’t come last week. Can I still catch up?", { faq: commons[0]!.id });
add(ALICIA, "class", 1, 2, "Question", "Is there a recording if I miss one?");
add(DANA, "class", 1, 16, "Question", "What happens if I’m away for a week?", { ...told(commons[0]!.answer, 15), faq: commons[0]!.id });
add(MARCUS, "class", 3, 12, "Question", "Can my wife read this with me?", { ...told(null, 10), faq: commons[2]!.id });
add(DANA, "dogs", 1, 4, "Question", "He loses interest after a few minutes. Is that normal?", { slide: { n: 2, title: "Short and often" } });
add(ALICIA, "dogs", 0, 1, "Question", "How many times a day is too many?", { faq: commons[1]!.id });
add(MARCUS, "dogs", 1, 20, "Question", "How long should we practice?", { ...told(commons[1]!.answer, 18), faq: commons[1]!.id });
add(DANA, "class", 3, 4, "Thought", "I read the page on pace twice and still wasn’t sure.", { topic: "What was unclear" });
add(MARCUS, "class", 3, 4, "Thought", "Picking the time to turn around before leaving home.", { topic: "What stood out" });
add(ALICIA, "class", 3, 3, "Thought", "Going to try it on Saturday’s walk with my brother.", { topic: "How I'll use this" });
add(DANA, "class", 3, 2, "Note", "Ask my sister about the second weekend.");
add(MARCUS, "class", 3, 1, "Answer", "The start. I always go too fast.", answers(prompts[0]!));
add(DANA, "dogs", 1, 3, "Note", "Shorter in the heat.", { slide: { n: 2, title: "Short and often" } });
add(ALICIA, "class", 3, 2, "Thought", "Slowing down is allowed.", { topic: "What stood out" });
add(DANA, "class", 3, 2, "Answer", "Knowing when to stop, even when I could keep going.", answers(prompts[2]!));
add(MARCUS, "dogs", 1, 6, "Thought", "Shorter videos would help.", { topic: "What I'd change" });
add(DANA, "dogs", 1, 5, "Answer", "When her ears go flat, we’re done for the day.", answers(prompts[4]!));
add(JORDAN, "class", 1, 14, "Answer", "Dry socks. Always the dry socks.", answers(prompts[7]!));
add(JORDAN, "class", 2, 8, "Answer", "The water tower by the old mill.", answers(prompts[8]!));
// Written under a lesson: a note carries the lesson's place in its week and its title, an answer stands with its question.
add(JORDAN, "class", 3, 2, "Note", "Slowing down is the one I can reach.", { slide: { n: 1, title: PACE } });
add(JORDAN, "class", 3, 2, "Answer", "Last Sunday. The rain came in and I started to rush.", answers(prompts[12]!));
add(JORDAN, "class", 3, 1, "Note", "Break the new boots in before the long walk.", { slide: { n: 2, title: "An older page about boots" } });
add(ALICIA, "class", 3, 40, "Note", "Front of the line on bad-knee days.", { slide: { n: 3, title: "The pace of the slowest boot" } });
add(ALICIA, "class", 3, 40, "Answer", "Two in the afternoon, whatever the top looks like.", answers(prompts[14]!));

// ── member side ──────────────────────────────────────────────────────────────

const stateOf = (cid: string, n: number) => list(mockTraining(cid).modules, 20).find((m) => m.number === n);
const titleOf = (side: Side, n: number): string | null => {
  const t = side === "class" ? TITLES[`class-${n}`] : stateOf(JORDAN, n)?.title;
  return typeof t === "string" ? t : null;
};
/** The same phrase as the sample community's (forum-sample.ts). */
const watched = (s: string): boolean => /sample watch phrase/i.test(s);

export function sampleMemberWorkbook(path: string, contactId: string, b: Record<string, unknown>): Record<string, unknown> {
  const mine = entries.filter((e) => e.member === contactId), out = (x: Record<string, unknown>) => ({ contactId, ...x });
  const row = (e: Entry) => ({ ...e, fresh: e.answered && !e.seen });
  const own = (): Entry => {
    const e = mine.find((x) => x.id === b.entry);
    if (!e) throw new SampleStop(404, "not_found");
    return e;
  };
  if (path === "/all") {
    const places = new Map<string, { side: Side; n: number; written: number; news: number }>();
    for (const e of mine) {
      const p = places.get(`${e.side}-${e.n}`) ?? { side: e.side, n: e.n, written: 0, news: 0 };
      p.written += 1;
      if (e.answered && !e.seen) p.news += 1;
      places.set(`${e.side}-${e.n}`, p);
    }
    return out({ places: [...places.values()] });
  }
  if (path === "/remove") {
    entries.splice(entries.indexOf(own()), 1);
    return out({ removed: true });
  }
  const mineAgain = () => prompts.filter((p) => p.carry).sort((x, y) => x.n! - y.n!).flatMap((p) => {
    const e = mine.find((x) => x.prompt === p.id);
    return e || p.shown ? [{ n: p.n, asked: p.text, text: e?.text ?? null }] : [];
  });
  // As in Salesforce: the class side is for someone in a class, or who finished one. Sample Ids ending in 2 are in none.
  if (contactId.endsWith("2") && (path === "/book" || b.side === "class")) throw new SampleStop(404, "not_found");
  if (path === "/book") {
    return out({
      weeks: [1, 2, 3, 4, 5, 6, 7].map((w) => ({ n: w, title: titleOf("class", w) })), reading: everythingToRead(false), carried: mineAgain(), missing: 0,
      entries: mine.filter((e) => e.side === "class").reverse().map((e) => {
        const p = prompts.find((x) => x.id === e.prompt);
        return { ...row(e), place: p?.order ?? null, lesson: p?.shown && p.n === e.n ? p.lesson : null };
      }),
    });
  }
  const side = b.side as Side, n = b.n as number;
  if (!isLesson(side, n) || (side === "dogs" && (stateOf(contactId, n)?.state ?? "locked") === "locked")) throw new SampleStop(404, "not_found");
  const here = prompts.filter((p) => p.shown && (p.side === null || p.side === side) && (p.n === null || p.n === n)).sort((x, y) => x.order - y.order);
  if (path === "/lesson") {
    return out({
      side, n, title: titleOf(side, n), prompts: here.map((p) => ({ ...p, every: p.n === null })), entries: mine.filter((e) => e.side === side && e.n === n).reverse().map(row),
      ...(side === "class" ? { cues: cues.filter((x) => x.shown && (x.week === null || x.week === n)), branches: SERVED[contactId] ?? [], reading: everythingToRead(false).filter((r) => r.week === n), ...(n === 7 ? { carried: mineAgain() } : {}) } : {}),
    });
  }
  if (path === "/seen") {
    for (const e of mine) if (e.side === side && e.n === n && e.answered) e.seen = true;
    return out({ seen: 1 });
  }
  if (path !== "/save") throw new SampleStop(404, "not_found");
  const words = b.text as string, kind = b.kind as EntryKind;
  if (b.entry !== null) {
    const e = own();
    if (e.kind !== kind || e.shared !== b.shared || e.side !== side || e.n !== n) throw new SampleStop(400, "bad_details");
    if (e.answered) throw new SampleStop(409, "answered");
    Object.assign(e, { text: words, topic: b.topic });
    return out({ entry: row(e), support: watched(words) });
  }
  const p = b.prompt === null ? null : here.find((x) => x.id === b.prompt);
  if (p === undefined) throw new SampleStop(404, "not_found");
  if (p && !p.again && mine.some((e) => e.prompt === p.id && e.side === side && e.n === n)) throw new SampleStop(409, "changed");
  if (b.shared !== true) throw new SampleStop(409, "changed");
  const e = add(contactId, side, n, 0, kind, words, { topic: b.topic as string | null, slide: b.slide as Entry["slide"], ...(p ? answers(p) : {}) });
  return out({ entry: row(e), support: watched(words) });
}

// ── staff side ───────────────────────────────────────────────────────────────

/** The signed-in sample staff member works on both sides. */
export function sampleStaffWorkbook(path: string, b: Record<string, unknown> | null, me: string): Record<string, unknown> {
  const sides: Side[] = ["class", "dogs"];
  const row = (e: Entry) => ({ ...e, title: titleOf(e.side, e.n), personId: e.member, person: PEOPLE[e.member] ?? null });
  const asked = entries.filter((e) => e.kind === "Question");
  const faqs = () => commons.map((f) => {
    const with_ = asked.filter((e) => e.faq === f.id);
    return { ...f, asked: with_.length, lastOn: with_.map((e) => e.on).sort().at(-1) ?? null };
  });
  const none = { class: 0, dogs: 0 };
  const view = (p: Prompt) => {
    const all = entries.filter((e) => e.prompt === p.id);
    return { ...p, version: `sample${String(p.edits).padStart(4, "0")}`, answers: all.filter((e) => e.shared).length, used: all.length > 0 };
  };
  const find = <T extends { id: string }>(all: T[], what: unknown): T => {
    const x = all.find((y) => y.id === what);
    if (!x) throw new SampleStop(404, "not_found");
    return x;
  };
  if (path === "/questions") {
    const open = asked.filter((e) => !e.answered).sort((x, y) => x.on.localeCompare(y.on)), done = asked.filter((e) => e.answered).sort((x, y) => (y.answeredOn ?? "").localeCompare(x.answeredOn ?? ""));
    return { sides, questions: [...open, ...done].map(row), faqs: faqs(), missing: { open: none, done: none } };
  }
  if (path === "/tabs") return { sides, notes: sides, admin: true };
  const one = /^\/(said|notes)(?:\/(class|dogs)\/(\d+))?$/.exec(path);
  if (one) {
    const [, what, side, n] = one;
    const heard = (e: Entry) => e.kind === "Thought" || (e.kind === "Answer" && prompts.some((p) => p.id === e.prompt && p.shared));
    const rows = entries.filter((e) => e.shared && e.kind !== "Question" && heard(e) === (what === "said") && (!side || (e.side === side && e.n === Number(n)))).sort((x, y) => y.on.localeCompare(x.on)).map((e) => ({ ...row(e), place: prompts.find((p) => p.id === e.prompt)?.order ?? null }));
    return { sides, [what!]: rows, missing: none };
  }
  if (path === "/prompts") return { sides, admin: true, prompts: [...prompts].sort((x, y) => x.order - y.order).map(view), lessons: choices() };
  const cueList = () => ({ admin: true, cues: cues.map((x) => ({ ...x, version: `sample${String(x.edits).padStart(4, "0")}` })) });
  if (path === "/cues") return cueList();
  const versionOf = (x: { edits: number }) => `sample${String(x.edits).padStart(4, "0")}`;
  const readingList = () => ({ admin: true, parts: everythingToRead(true).flatMap((p) => ("id" in p ? [{ ...p, version: versionOf(p) }] : [])), lessons: everythingToRead(true).filter((p) => "lesson" in p) });
  if (path === "/reading") return readingList();
  if (!b) throw new SampleStop(404, "not_found");
  if (path.startsWith("/reading/")) {
    const same = (asks: Record<string, unknown>): Part => {
      const x = find(parts, asks.id);
      if (versionOf(x) !== asks.version) throw new SampleStop(409, "changed");
      return x;
    };
    if (path === "/reading/show" || path === "/reading/hide") {
      for (const x of (b.parts as Record<string, unknown>[]).map(same)) Object.assign(x, { shown: path === "/reading/show", edits: x.edits + 1 });
    } else {
      const { id: rid, version: _version, ...words } = b;
      const x = rid === null ? null : same(b);
      if (path === "/reading/remove") {
        if (x!.shown) throw new SampleStop(409, "changed");
        parts.splice(parts.indexOf(x!), 1);
      } else if (x) {
        // A new title on the same week goes to the questions under it too, as in Salesforce.
        const title = words.title as string;
        if (x.week !== null && x.week === words.week && title !== x.title && !parts.some((y) => y !== x && y.week === x.week && y.title === x.title)) {
          for (const q of prompts) if (q.side === "class" && q.n === x.week && q.lesson === x.title) Object.assign(q, { lesson: title, edits: q.edits + 1 });
        }
        Object.assign(x, words, { edits: x.edits + 1 });
      } else parts.push({ ...part(null, "", null, "", false), ...(words as Pick<Part, "week" | "title" | "when" | "body" | "order">) });
    }
    return readingList();
  }
  if (path.startsWith("/cues/")) {
    const { id: cid, version: at, ...words } = b;
    if (path === "/cues/show" || path === "/cues/hide") for (const x of cues) { if (x.branch === b.branch) Object.assign(x, { shown: path === "/cues/show", edits: x.edits + 1 }); }
    else if (path === "/cues/save" && cid === null) cues.push({ ...(words as unknown as Cue), id: id("c"), shown: false, edits: 0 });
    else {
      const x = find(cues, cid);
      if (`sample${String(x.edits).padStart(4, "0")}` !== at) throw new SampleStop(409, "changed");
      if (path === "/cues/remove") cues.splice(cues.indexOf(x), 1);
      else Object.assign(x, words, { edits: x.edits + 1 });
    }
    return cueList();
  }
  if (path === "/answer") {
    const e = find(asked, b.id);
    if (e.answered !== b.change) throw new SampleStop(409, e.answered ? "answered" : "changed");
    Object.assign(e, { answered: true, answer: b.answer, answeredBy: me, answeredOn: back(0), seen: false });
    return { question: row(e), faqs: faqs() };
  }
  if (path === "/faq/link") {
    const e = find(asked, b.id);
    e.faq = b.faq === null ? null : find(commons, b.faq).id;
    return { question: row(e), faqs: faqs() };
  }
  if (path === "/faq/save") {
    const f = b.id === null ? { id: id("f"), side: null, question: "", answer: null } : find(commons, b.id);
    Object.assign(f, { side: b.side, question: b.question, answer: b.answer });
    if (b.id === null) commons.push(f);
    if (b.link !== null) find(asked, b.link).faq = f.id;
    return { id: f.id, faqs: faqs() };
  }
  if (path === "/faq/remove") {
    commons.splice(commons.indexOf(find(commons, b.id)), 1);
    for (const e of asked) if (e.faq === b.id) e.faq = null;
    return { id: b.id, faqs: faqs() };
  }
  const { id: pid, version, ...words } = b;
  /** Only a lesson of that class week, by the name the list gave it. One that was already there stays until someone changes it. */
  const lessonFits = (was: Prompt | null): boolean => words.lesson === null || (words.side === "class" && typeof words.n === "number" &&
    ((was !== null && was.lesson === words.lesson && was.n === words.n) || choices().some((x) => x.week === words.n && x.value === words.lesson)));
  if (path === "/prompts/save" && !lessonFits(pid === null ? null : find(prompts, pid))) throw new SampleStop(400, "bad_details");
  if (path === "/prompts/save" && pid === null) {
    const p = prompt({ ...(words as unknown as Prompt), shown: false });
    prompts.push(p);
    return view(p);
  }
  const p = find(prompts, pid);
  if (view(p).version !== version) throw new SampleStop(409, "changed");
  if (path === "/prompts/remove") {
    if (view(p).used) throw new SampleStop(409, "used");
    prompts.splice(prompts.indexOf(p), 1);
    return { removed: true };
  }
  Object.assign(p, path === "/prompts/save" ? words : { shown: path === "/prompts/show" }, { edits: p.edits + 1 });
  return view(p);
}
