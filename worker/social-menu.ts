// The automatic menu for messages to WCF's Facebook Page and Instagram account (A.J.'s plan, approved; words from its scripts).
// Decides only: what to say, whose question it is and whether a person has to answer. social-hook.ts saves and sends.
//
// It never asks about health, never says anyone is watching, and never says when someone will answer while COVERAGE_VERIFIED is false
// (src/legal/coverage.ts). Once a person at WCF has answered, it keeps out of the chat. People may have no buttons (Instagram on a
// computer shows none), so every choice has a number too.

import { COVERAGE_VERIFIED } from "../src/legal/coverage";
import { ORG, SITE } from "../src/legal/links";
import { reachIn, type SocialStep, type SocialTopic } from "../src/lib/social";

/** WCF's own public pages. None of them signs anyone in. */
export const PAGES = {
  resiliency: `${SITE}/resiliency-program-apply/`, dog: `${SITE}/service-dog-application/`, health: `${SITE}/contact-us/`, donate: `${SITE}/donation-information/`,
  partner: `${SITE}/corporate-partnership/`, event: `${SITE}/events/`, volunteer: `${SITE}/volunteer/`,
} as const;
/** Which words about being contacted someone said yes to. New words are a new version. */
export const CONTACT_WORDS = "2026-12-31";

export type Pick = [title: string, payload: string];
export interface Reply { kind: string; text: string; picks?: Pick[] }
/** How the chat stood before this message (WCF_SocialService "in"). */
export interface Where {
  step: SocialStep | null; topic: SocialTopic | null; wasClosed: boolean;
  /** Someone at WCF already has to answer, or something waits for a person if the menu doesn't get there. */
  wasWaiting: boolean; pending: boolean;
  stopped: boolean; reachBy: string | null;
  /** Seconds since their message before this one; null for the first. */
  ago: number | null;
}
export interface Said {
  /** note: something that isn't a question, such as a mention in a story or a sticker. */
  kind: "words" | "pick" | "note";
  text: string; files: number;
}
export interface Plan {
  step: SocialStep; topic: SocialTopic | null; needs: "now" | "later" | "no";
  restart: boolean; stop: "stop" | "start" | null; reachBy: string | null; reachOk: boolean; reachNo: boolean; replies: Reply[];
}

export const CRISIS_LINES = "In an emergency, call 911. For the Veterans Crisis Line, call 988 and press 1, or text 838255. It is open day and night.";
/** Sent at once when words on the watch list come in. */
export const CRISIS: Reply = {
  kind: "crisis",
  text: "It sounds like things may be hard right now, and you don't have to wait to talk to someone.\n\nCall 988 and press 1, or text 838255, any time, for the Veterans Crisis Line. If anyone is in immediate danger, call 911.\n\n"
    + `This inbox isn't watched all the time, and ${ORG} is not a crisis service.`,
};
const HELLO = `Thank you for contacting ${ORG}. This is an automated assistant. We support combat veterans and first responders through resiliency programming, progressive care access and specialized service animal integration.`;
const CAREFUL = "Do not send medical records or sensitive personal information here.";
export const THANKS = ["Thank you. Your inquiry has been received.", COVERAGE_VERIFIED && "Our goal is to respond within one business day.", "This inbox is not monitored continuously and is not an emergency service.", CRISIS_LINES].filter(Boolean).join(" ");
const FILES: Reply = { kind: "files", text: "Please don't send photos, files or medical records here. We don't keep files from this chat, and nobody will review them." };

interface Choice { title: string; pick: string; line: string; words: string[] }
const c = (title: string, pick: string, line: string, ...words: string[]): Choice => ({ title, pick, line, words });
const MENUS: Record<"menu" | "giving" | "helping" | "offer" | "confirm", Choice[]> = {
  menu: [
    c("Resiliency", "resiliency", "Resiliency program", "resiliency program", "resilience"),
    c("Service dogs", "dog", "Service dogs", "service dog", "dog", "dogs", "service dog program"),
    c("Health and wellness", "health", "Health and wellness", "health", "wellness", "healthcare"),
    c("Donate or partner", "giving", "Donate, sponsor, partner, or come to an event", "donations", "partner"),
    c("Volunteer or other", "helping", "Volunteer, or something else", "other"),
  ],
  giving: [c("Donate", "donate", "Donate", "donation", "give"), c("Sponsor or partner", "partner", "Sponsor or partner with us", "sponsor", "sponsorship", "partnership"), c("Events", "event", "Events", "event")],
  helping: [c("Volunteer", "volunteer", "Volunteer", "volunteering"), c("Something else", "general", "Something else", "something else")],
  offer: [c("Contact me", "contact", "Contact me by email or phone", "contact me", "call me", "email me"), c("Answer me here", "here", "Answer me here", "here"), c("No, that's all", "nothing", "No, that's all", "no", "nope", "no thanks", "no thank you", "that's all", "thats all")],
  confirm: [c("Yes", "yes", "Yes", "y", "yes please", "yep", "ok", "okay"), c("No", "no", "No", "n", "nope")],
};
/** Everything a button can send, wherever the chat is by then. */
const PICKS = new Set(["menu", ...Object.values(MENUS).flat().map((x) => x.pick)]);
const numbered = (step: keyof typeof MENUS): string => MENUS[step].map((x, i) => `${i + 1}. ${x.line}`).join("\n");
const picks = (step: keyof typeof MENUS): Pick[] => MENUS[step].map((x) => [x.title, x.pick]);
const ask = (kind: string, step: keyof typeof MENUS, before: string): Reply => ({ kind, text: `${before}\n\n${numbered(step)}`, picks: picks(step) });

const MENU = "Please select how we can assist. Press a button, or reply with a number:";
const welcome = (): Reply => ask("welcome", "menu", `${HELLO}\n\n${CAREFUL}\n\n${MENU}`);
const FOLLOW = "Would you like someone at WCF to follow up with you?";
const TOPICS: Record<Exclude<SocialTopic, "grants" | "general">, string> = {
  resiliency: `Our resiliency program is free and takes seven weeks. It is also the starting point for a service dog. To ask about joining, use our secure form:\n${PAGES.resiliency}`,
  dog: `Everyone starts with our free seven-week resiliency program, and finishing it comes before being considered for a service dog. An application does not guarantee a dog. Read how it works and apply on our secure form:\n${PAGES.dog}`,
  health: `Please don't share medical details here: nobody can answer medical questions in this chat. To ask about health and wellness support, use our contact form:\n${PAGES.health}`,
  donate: `Thank you for supporting our mission. You can give on our donation page:\n${PAGES.donate}`,
  partner: `Thank you for thinking of us. Tell us about your organization and what you have in mind on our partnership page:\n${PAGES.partner}`,
  event: `Our events are listed here:\n${PAGES.event}`,
  volunteer: `Thank you for offering to help. You can sign up to volunteer here:\n${PAGES.volunteer}`,
};
const CONTACT: Reply = {
  kind: "contact",
  text: "If you would like our team to contact you outside this chat, please provide your preferred email or phone number, and confirm we may contact you about this inquiry. We use it only for that.",
};
const confirm = (by: string): Reply => ask("confirm", "confirm", `We have ${by}. May we contact you there about this inquiry?`);

const plain = (s: string): string => s.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
const STOP = new Set(["stop", "stop all", "stopall", "unsubscribe", "stop messages"]), START = new Set(["start", "unstop"]);
const GREETING = new Set(["", "hi", "hello", "hey", "hi there", "hello there", "hey there", "good morning", "good afternoon", "good evening", "get started", "start", "menu", "test"]);
const THANK = new Set(["thanks", "thank you", "thx", "ty", "thank you so much", "thanks so much", "thank you very much", "many thanks", "thanks a lot", ""]);
/** To something the menu said, these need nobody. To something a person asked, they are an answer. */
const FINE = new Set([...THANK, "ok", "okay", "k", "great", "got it", "perfect", "cool", "sounds good", "will do", "no problem"]);
/** Several short messages in a row are one thought. */
const BURST_S = 20, QUIET_S = 7 * 86_400, QUIET_PERSON_S = 30 * 86_400;

/** The choice someone made: a button, its number, or its name on its own. */
function chosen(step: SocialStep | null, said: Said): string | null {
  if (said.kind === "pick") return PICKS.has(said.text) ? said.text : null;
  const t = plain(said.text), list = step !== null && step in MENUS ? MENUS[step as keyof typeof MENUS] : [];
  if (t === "menu") return "menu";
  if (/^[1-9]$/.test(t)) return list[Number(t) - 1]?.pick ?? null;
  return list.find((x) => [plain(x.title), plain(x.line), ...x.words].includes(t))?.pick ?? null;
}

export function answer(w: Where, said: Said): Plan {
  // A button this menu doesn't have, such as one set up in Meta, counts as its words.
  const known = said.kind === "pick" && PICKS.has(said.text), stay: SocialStep = w.step ?? "menu", words = known || said.kind === "note" ? "" : plain(said.text);
  const plan = (p: Partial<Plan>): Plan => ({ step: stay, topic: w.topic, needs: "no", restart: false, stop: null, reachBy: null, reachOk: false, reachNo: false, replies: [], ...p });
  /** Nothing new to answer: what waited before still does. */
  const asBefore = w.pending ? "later" as const : "no" as const;

  if (said.kind === "note") return plan({ needs: asBefore });
  if (said.kind === "words" && STOP.has(words) && !said.files) {
    return plan({ needs: asBefore, stop: "stop", replies: w.stopped ? [] : [{ kind: "stop", text: "You won't get automatic messages here any more. What you write still reaches WCF. To turn them back on, write START." }] });
  }
  if (w.stopped) {
    if (START.has(words)) return plan({ step: "menu", restart: !w.pending, needs: asBefore, stop: "start", replies: [welcome()] });
    return plan({ step: "person", needs: "now" });
  }

  const pick = chosen(w.step, said), quiet = w.ago !== null && w.ago > (w.step === "person" ? QUIET_PERSON_S : QUIET_S);
  // The first one is still being answered.
  if (w.step === null && w.ago !== null && w.ago < BURST_S) return plan({ needs: "later" });
  if (w.step === null || w.wasClosed || (quiet && !w.wasWaiting)) {
    const from: Where = { ...w, step: "menu", topic: null, reachBy: null };
    if (said.kind === "pick" && pick && pick !== "menu") return { ...choice(from, pick), restart: true };
    return { ...plan({ step: "menu", topic: null, needs: GREETING.has(words) && !said.files ? asBefore : "later" }), restart: true, replies: said.files ? [FILES, welcome()] : [welcome()] };
  }
  if (pick === "menu") return plan({ step: "menu", needs: asBefore, replies: [ask("menu", "menu", MENU)] });
  if (w.step === "person") return plan({ needs: (known ? pick === "nothing" : THANK.has(words) && !said.files) ? asBefore : "now" });
  if (pick) return choice(w, pick);

  if (w.step === "contact" || w.step === "confirm") {
    const by = reachIn(said.text);
    if (by) return plan({ step: "confirm", needs: asBefore === "no" ? "later" : asBefore, reachBy: by, replies: [confirm(by)] });
  }
  if (FINE.has(words) && !said.files && said.text.trim()) return plan({ needs: asBefore });
  const burst = w.ago !== null && w.ago < BURST_S;
  if (said.files && !said.text.trim()) return plan({ needs: "later", replies: burst ? [] : [FILES] });
  // Words of their own: a person has to read them.
  const topic = w.topic ?? "general", files = said.files && !burst ? [FILES] : [];
  if (w.wasWaiting) return plan({ topic, needs: "now", replies: files });
  if (burst && (w.step === "menu" || w.step === "giving" || w.step === "helping")) return plan({ needs: "later", replies: files });
  if (w.step === "contact") return plan({ topic, needs: "now", replies: [...files, { kind: "received", text: `${THANKS}\n\nIf you would like us to contact you outside this chat, write your email address or phone number.` }] });
  if (w.step === "confirm") return plan({ topic, needs: "now", replies: files });
  return plan({ step: "done", topic, needs: "now", replies: [...files, { kind: "received", text: THANKS, picks: w.reachBy ? undefined : [["Contact me", "contact"]] }] });
}

/** One of the menu's own choices. */
function choice(w: Where, pick: string): Plan {
  const asBefore = w.pending ? "later" as const : "no" as const;
  const plan = (p: Partial<Plan>): Plan => ({ step: w.step ?? "menu", topic: w.topic, needs: asBefore, restart: false, stop: null, reachBy: null, reachOk: false, reachNo: false, replies: [], ...p });
  switch (pick) {
    case "giving": return plan({ step: "giving", replies: [ask("giving", "giving", "Thank you for supporting our mission. Which one fits?")] });
    case "helping": return plan({ step: "helping", replies: [ask("helping", "helping", "Which one fits?")] });
    case "general": return plan({ step: "offer", topic: "general", replies: [{ kind: "topic", text: "Tell us in one message what you need, and it goes to our team.", picks: [["Contact me", "contact"]] }] });
    case "contact": return plan({ step: "contact", topic: w.topic ?? "general", needs: "later", replies: [CONTACT] });
    case "here": return plan({ step: "offer", topic: w.topic ?? "general", needs: "later", replies: [{ kind: "topic", text: "Write your question here in one message, and it goes to our team. Please leave out medical details." }] });
    case "nothing": return plan({ step: "done", needs: "no", replies: [{ kind: "done", text: "Thank you for reaching out. If you need anything else, write MENU at any time." }] });
    case "yes": return w.step === "confirm" && w.reachBy ? plan({ step: "done", topic: w.topic ?? "general", needs: "now", reachOk: true, replies: [{ kind: "received", text: THANKS }] }) : plan({ needs: "now" });
    case "no": return w.step === "confirm" ? plan({ step: "offer", needs: "later", reachNo: true, replies: [{ kind: "topic", text: "We won't contact you outside this chat. You can write your question here instead, and it goes to our team." }] }) : plan({ needs: asBefore });
    default: {
      const t = pick as keyof typeof TOPICS;
      return plan({ step: "offer", topic: t, replies: [ask("topic", "offer", `${TOPICS[t]}\n\n${FOLLOW}`)] });
    }
  }
}
