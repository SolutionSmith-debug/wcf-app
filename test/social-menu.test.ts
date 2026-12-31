// The automatic menu for messages to WCF's Facebook Page and Instagram account (worker/social-menu.ts; A.J.'s plan, approved). What it says,
// whose question it becomes, and when a person has to answer. Every name and message here is made up.
import { describe, expect, it } from "vitest";
import { COVERAGE_VERIFIED } from "../src/legal/coverage";
import { SOCIAL_MAX, isSocialStep, isSocialTopic, reachIn, type SocialStep } from "../src/lib/social";
import { CONTACT_WORDS, CRISIS, PAGES, answer, type Plan, type Reply, type Said, type Where } from "../worker/social-menu";

const HOUR = 3600, DAY = 24 * HOUR;
const FIRST: Where = { step: null, topic: null, wasClosed: false, wasWaiting: false, pending: false, stopped: false, reachBy: null, ago: null };
const at = (step: SocialStep | null, over: Partial<Where> = {}): Where => ({ ...FIRST, step, ago: 5 * 60, ...over });
const words = (text: string, files = 0): Said => ({ kind: "words", text, files });
const pick = (text: string): Said => ({ kind: "pick", text, files: 0 });
const kinds = (p: Plan) => p.replies.map((r) => r.kind);

/** Every reply the menu can give, by walking every choice from every step. */
function everyReply(): Reply[] {
  const out: Reply[] = [CRISIS], steps: (SocialStep | null)[] = [null, "menu", "giving", "helping", "offer", "contact", "confirm", "done", "person"];
  const saids: Said[] = [words("hello"), words("I have a question about my orders"), words("", 1), words("Pat@example.org"), words("stop"), words("start"), words("menu"), words("thanks"),
    ...["resiliency", "dog", "health", "giving", "helping", "donate", "partner", "event", "volunteer", "general", "contact", "here", "nothing", "yes", "no", "menu"].map(pick)];
  for (const step of steps) for (const stopped of [false, true]) for (const reachBy of [null, "pat@example.org"]) for (const said of saids) out.push(...answer({ ...at(step), stopped, reachBy }, said).replies);
  return out;
}

describe("the words", () => {
  const all = everyReply();
  it("fit what Facebook and Instagram take: 1,000 bytes, 13 buttons and 20 letters on each", () => {
    expect(new Set(all.map((r) => r.kind)).size).toBeGreaterThan(8);
    for (const r of all) {
      expect(new TextEncoder().encode(r.text).length, r.kind).toBeLessThanOrEqual(SOCIAL_MAX.answer);
      expect(r.picks?.length ?? 0).toBeLessThanOrEqual(13);
      for (const [title, payload] of r.picks ?? []) { expect(title.length, title).toBeLessThanOrEqual(20); expect(payload).toMatch(/^[a-z]{2,12}$/); }
    }
  });
  it("say it is automatic, that nobody watches it all the time, and the crisis lines", () => {
    const welcome = answer(FIRST, words("hello")).replies[0].text;
    expect(welcome).toContain("This is an automated assistant.");
    expect(welcome).toContain("Do not send medical records or sensitive personal information here.");
    const received = answer(at("offer", { topic: "dog" }), words("Is there an age limit?")).replies[0].text;
    expect(received).toContain("This inbox is not monitored continuously and is not an emergency service.");
    for (const t of [received, CRISIS.text]) { expect(t).toContain("988 and press 1"); expect(t).toContain("838255"); expect(t).toContain("911"); }
    expect(CRISIS.text).toContain("isn't watched all the time");
  });
  it("never say when someone will answer while coverage isn't confirmed, and never ask about health or name anyone at WCF", () => {
    expect(COVERAGE_VERIFIED).toBe(false);
    for (const r of all) {
      expect(r.text, r.kind).not.toMatch(/business day|within \d|24 hours|as soon as|shortly|right away|someone will/i);
      expect(r.text, r.kind).not.toMatch(/diagnos|disabilit|symptom|medication|DD-?214|what happened to you/i);
      expect(r.text, r.kind).not.toMatch(/[\u2013\u2014]/);
    }
  });
  it("link only WCF's own public pages, never one that signs anyone in", () => {
    for (const r of all) for (const [url] of r.text.matchAll(/https?:\/\/\S+/g)) expect(Object.values(PAGES) as string[], url).toContain(url);
    for (const url of Object.values(PAGES)) expect(url).toMatch(/^https:\/\/warriorschoice\.org\/[a-z-]+\/$/);
  });
  it("keep to the steps and topics Salesforce takes", () => {
    for (const step of ["menu", "giving", "helping", "offer", "contact", "confirm", "done", "person"] as const) for (const p of ["resiliency", "dog", "health", "donate", "partner", "event", "volunteer", "general", "contact", "yes", "no"]) {
      const plan = answer(at(step, { reachBy: "x@example.org" }), pick(p));
      expect(isSocialStep(plan.step)).toBe(true);
      expect(plan.topic === null || isSocialTopic(plan.topic)).toBe(true);
    }
    expect(CONTACT_WORDS).toMatch(/^\d{4}-\d{2}-\d{2}/);
  });
});

describe("a first message", () => {
  it("gets the welcome and five choices, and a plain hello needs nobody yet", () => {
    for (const hi of ["Hello", "hi!", "Get Started", "Good morning", "👋"]) {
      const p = answer(FIRST, words(hi));
      expect(kinds(p), hi).toEqual(["welcome"]);
      expect(p).toMatchObject({ step: "menu", needs: "no", restart: true, topic: null });
      expect(p.replies[0].picks).toHaveLength(5);
      for (const n of [1, 2, 3, 4, 5]) expect(p.replies[0].text).toContain(`\n${n}. `);
    }
  });
  it("with a real question waits for a person if the menu doesn't get there", () => {
    expect(answer(FIRST, words("Do you have a program near Ocala?"))).toMatchObject({ step: "menu", needs: "later", restart: true });
  });
  it("straight from a button is answered as that choice", () => {
    expect(answer(FIRST, pick("dog"))).toMatchObject({ step: "offer", topic: "dog", restart: true });
    expect(kinds(answer(FIRST, pick("dog")))).toEqual(["topic"]);
  });
  it("from a button set up in Meta counts as its words", () => {
    expect(answer(FIRST, pick("GET_STARTED"))).toMatchObject({ step: "menu", needs: "no" });
    expect(answer(FIRST, pick("Where are you located?"))).toMatchObject({ step: "menu", needs: "later" });
    expect(answer(at("offer"), pick("Where are you located?"))).toMatchObject({ needs: "now" });
  });
  it("in several short ones gets one welcome", () => {
    expect(answer({ ...FIRST, ago: 4 }, words("and one more thing"))).toMatchObject({ needs: "later", replies: [] });
  });
});

describe("the choices", () => {
  it("take a button, its number or its name, each to its own page", () => {
    for (const [n, name, topic, page] of [["1", "Resiliency", "resiliency", PAGES.resiliency], ["2", "service dogs", "dog", PAGES.dog], ["3", "Health and wellness", "health", PAGES.health]] as const) {
      for (const said of [pick(topic), words(n), words(` ${name}. `)]) {
        const p = answer(at("menu"), said);
        expect(p, said.text).toMatchObject({ step: "offer", topic, needs: "no" });
        expect(p.replies[0].text).toContain(page);
        expect(p.replies[0].picks!.map(([, to]) => to)).toEqual(["contact", "here", "nothing"]);
      }
    }
    expect(answer(at("menu"), words("4"))).toMatchObject({ step: "giving" });
    expect(answer(at("giving"), words("2"))).toMatchObject({ step: "offer", topic: "partner" });
    expect(answer(at("menu"), words("5"))).toMatchObject({ step: "helping" });
    expect(answer(at("helping"), words("1"))).toMatchObject({ step: "offer", topic: "volunteer" });
  });
  it("say that a dog comes after the course and isn't promised", () => {
    const t = answer(at("menu"), pick("dog")).replies[0].text;
    expect(t).toContain("seven-week resiliency program");
    expect(t).toContain("does not guarantee a dog");
  });
  it("a number only means something where there is a list, and one that isn't on it goes to a person", () => {
    expect(answer(at("menu"), words("9"))).toMatchObject({ step: "done", topic: "general", needs: "now" });
    expect(answer(at("done", { topic: "dog" }), words("2"))).toMatchObject({ topic: "dog", needs: "now" });
  });
  it("MENU always opens the menu again, and an old button still works", () => {
    expect(answer(at("done", { topic: "dog" }), words("Menu"))).toMatchObject({ step: "menu", needs: "no" });
    expect(answer(at("done", { topic: "dog" }), pick("volunteer"))).toMatchObject({ step: "offer", topic: "volunteer" });
  });
  it("saying no more help is needed closes it off without a person", () => {
    expect(answer(at("offer", { topic: "event" }), words("No"))).toMatchObject({ step: "done", topic: "event", needs: "no" });
  });
});

describe("words of their own", () => {
  it("go to a person, once told that they arrived", () => {
    const p = answer(at("offer", { topic: "volunteer" }), words("Can my daughter come along?"));
    expect(p).toMatchObject({ step: "done", topic: "volunteer", needs: "now" });
    expect(kinds(p)).toEqual(["received"]);
    expect(answer(at("done", { topic: "volunteer", wasWaiting: true, pending: true }), words("She is 15"))).toMatchObject({ needs: "now", replies: [] });
  });
  it("a thank you or an ok needs nobody, and what waited still waits", () => {
    for (const t of ["Thank you!", "ok", "👍", "Got it."]) {
      const p = answer(at("offer", { topic: "event" }), words(t));
      expect(p.replies, t).toEqual([]);
      expect(p.needs, t).toBe("no");
      expect(answer(at("done", { pending: true, wasWaiting: true }), words(t)).needs).toBe("later");
    }
  });
  it("once a person at WCF has answered, the menu says nothing", () => {
    for (const said of [words("Could you send that again?"), words("yes"), words("2"), pick("dog")]) expect(answer(at("person"), said)).toMatchObject({ step: "person", needs: "now", replies: [] });
    for (const said of [words("Thank you so much"), pick("nothing")]) expect(answer(at("person"), said)).toMatchObject({ needs: "no", replies: [] });
    expect(kinds(answer(at("person"), words("menu")))).toEqual(["menu"]);
  });
});

describe("starting over", () => {
  it("after a closed one, and after a week of quiet, is a new question", () => {
    expect(answer(at("person", { topic: "dog", wasClosed: true, ago: 2 * DAY }), words("Me again"))).toMatchObject({ step: "menu", topic: null, restart: true, needs: "later" });
    expect(answer(at("offer", { topic: "dog", ago: 8 * DAY }), words("Hi"))).toMatchObject({ step: "menu", restart: true });
    expect(answer(at("offer", { topic: "dog", ago: 6 * DAY }), words("Is it far?"))).toMatchObject({ topic: "dog", restart: false, needs: "now" });
  });
  it("never while a person still has to answer, and a talk with a person stays one for a month", () => {
    expect(answer(at("done", { topic: "dog", wasWaiting: true, pending: true, ago: 8 * DAY }), words("Hello?"))).toMatchObject({ restart: false, needs: "now" });
    expect(answer(at("person", { ago: 20 * DAY }), words("One more thing"))).toMatchObject({ step: "person", restart: false });
    expect(answer(at("person", { ago: 31 * DAY }), words("One more thing"))).toMatchObject({ step: "menu", restart: true });
  });
});

describe("being contacted outside the chat", () => {
  it("asks for an address or a number, then for a yes to that one", () => {
    const asked = answer(at("offer", { topic: "partner" }), pick("contact"));
    expect(asked).toMatchObject({ step: "contact", needs: "later", reachOk: false });
    expect(asked.replies[0].text).toContain("confirm we may contact you");
    const given = answer(at("contact", { topic: "partner", pending: true }), words("Sure, pat@example.org"));
    expect(given).toMatchObject({ step: "confirm", reachBy: "pat@example.org", reachOk: false, needs: "later" });
    expect(given.replies[0].text).toContain("pat@example.org");
    const yes = answer(at("confirm", { topic: "partner", pending: true, reachBy: "pat@example.org" }), words("Yes"));
    expect(yes).toMatchObject({ step: "done", topic: "partner", needs: "now", reachOk: true, reachNo: false });
  });
  it("a no takes the address away, and a yes to nothing is not a yes", () => {
    expect(answer(at("confirm", { reachBy: "pat@example.org" }), words("no"))).toMatchObject({ reachNo: true, reachOk: false, step: "offer" });
    expect(answer(at("confirm"), pick("yes"))).toMatchObject({ reachOk: false, needs: "now" });
    expect(answer(at("offer", { reachBy: "pat@example.org" }), pick("yes")).reachOk).toBe(false);
  });
  it("reads an email address or a US phone number, and nothing else", () => {
    expect(reachIn("Call 352-555-0142 after 5")).toBe("(352) 555-0142");
    expect(reachIn("+1 (352) 555 0142")).toBe("(352) 555-0142");
    expect(reachIn("first.last+wcf@mail.example.org please")).toBe("first.last+wcf@mail.example.org");
    for (const t of ["12/25/2026 at 10", "I served 2004 to 2012", "@sample_helper", "order 1234567890123456", "152-555-0142"]) expect(reachIn(t), t).toBeNull();
  });
  it("words instead of an address go to a person", () => {
    expect(answer(at("contact", { topic: "dog" }), words("I would rather not"))).toMatchObject({ step: "contact", needs: "now" });
  });
});

describe("files, stickers and mentions", () => {
  it("asks people not to send files, once, and a person still looks at the chat", () => {
    const p = answer(at("menu"), words("", 2));
    expect(kinds(p)).toEqual(["files"]);
    expect(p.needs).toBe("later");
    expect(answer(at("menu", { ago: 3 }), words("", 1)).replies).toEqual([]);
    expect(answer(FIRST, words("", 1))).toMatchObject({ needs: "later", replies: [{ kind: "files" }, { kind: "welcome" }] });
  });
  it("a sticker or a mention in a story isn't a question", () => {
    for (const w of [FIRST, at("menu"), at("done", { pending: false })]) expect(answer(w, { kind: "note", text: "(Sent a sticker)", files: 0 })).toMatchObject({ needs: "no", replies: [], restart: false });
    expect(answer(at("done", { pending: true }), { kind: "note", text: "(Sent a sticker)", files: 0 }).needs).toBe("later");
  });
});

describe("STOP and START", () => {
  it("STOP ends the automatic messages, once told, and what they write still reaches a person", () => {
    const p = answer(at("menu"), words("Stop"));
    expect(p).toMatchObject({ stop: "stop", needs: "no" });
    expect(p.replies).toHaveLength(1);
    const off = at("menu", { stopped: true });
    expect(answer(off, words("STOP")).replies).toEqual([]);
    for (const said of [words("Do you ship to Ohio?"), words("menu"), pick("dog")]) expect(answer(off, said)).toMatchObject({ needs: "now", replies: [], stop: null });
  });
  it("only the word on its own counts, and START turns them back on", () => {
    expect(answer(at("offer", { topic: "dog" }), words("I can't stop thinking about this")).stop).toBeNull();
    const back = answer(at("menu", { stopped: true }), words("start"));
    expect(back).toMatchObject({ stop: "start", step: "menu" });
    expect(kinds(back)).toEqual(["welcome"]);
  });
});
