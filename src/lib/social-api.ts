// The staff pages' calls for Social messages (worker/social.ts).
import { ApiError, errorText, staffSend } from "./api";
import { saveOnce } from "./save-once";
import type { SocialChat, SocialList, SocialNumbers, SocialOutcome, SocialSaved, SocialShow, SocialTopic } from "./social";

const BASE = "/api/social";
const one = (id: string, step: string, body: object) => staffSend<SocialSaved>(`${BASE}/${encodeURIComponent(id)}/${step}`, { method: "POST", body: JSON.stringify(body) });
/** Something new: the same press never adds it twice, or sends it twice. */
const added = (path: string, body: object) => saveOnce(`social:${path}`, body, (key) => staffSend<SocialSaved>(`${BASE}/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "X-WCF-Save": key } }));

export interface SocialAdd { name: string; topic: SocialTopic; text: string; on: string }
export interface SocialLog { way: "in" | "staff"; text: string; on: string }

export const socialApi = {
  list: (show: SocialShow) => staffSend<SocialList>(`${BASE}/list/${show}`),
  numbers: () => staffSend<SocialNumbers>(`${BASE}/numbers`),
  chat: (id: string) => staffSend<SocialChat>(`${BASE}/chat/${encodeURIComponent(id)}`),
  add: (m: SocialAdd) => added("add", { name: m.name, topic: m.topic, text: m.text, on: m.on }),
  answer: (id: string, text: string) => added(`${encodeURIComponent(id)}/answer`, { text }),
  log: (id: string, m: SocialLog) => added(`${encodeURIComponent(id)}/log`, { way: m.way, text: m.text, on: m.on }),
  /** was: the topic on the page, so nobody sorts it over someone else's change. */
  topic: (id: string, was: SocialTopic | null, topic: SocialTopic) => one(id, "topic", { was, topic }),
  link: (id: string, person: string | null) => one(id, "link", { person }),
  close: (id: string, outcome: SocialOutcome) => one(id, "close", { outcome }),
  again: (id: string) => one(id, "again", {}),
  clear: (id: string) => one(id, "clear", {}),
};

export function socialError(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Your sign-in doesn’t include Social messages. Ask an admin on Team chat.";
    case "not_found": return "This one isn’t yours to open. It may have been sorted to someone else, or it needs a safety responder.";
    case "changed": return "Someone changed this one just now. Refresh the page to see where it stands.";
    case "closed": return "This one is closed, so nothing was sent. Open it again first.";
    case "urgent_first": return "A safety responder has to look after this one before it can be closed.";
    case "by_hand": return "LinkedIn messages are answered on LinkedIn. Add here what you said.";
    case "over": return "Meta lets WCF answer for a short time after someone’s last message, and that time is over. They have to write again first.";
    case "away": return "This person can’t get messages from WCF any more. They may have blocked the Page or closed their account.";
    case "meta_refused": return "Meta didn’t take it, so it didn’t go out. Answer in Meta Business Suite for now, and tell an admin on Team chat.";
    case "switched_off": return "Facebook and Instagram aren’t connected here, so nothing was sent.";
    case "not_sent": return "Meta didn’t answer, so it didn’t go out. Press Send again in a minute.";
    case "unsure": return "This may already have gone out, so it wasn’t sent again. Look in Meta Business Suite before you write it again.";
    case "not_noted": return "It went out, but Salesforce hasn’t noted it yet. Press Send again: it can’t arrive twice.";
    case "message_too_long": return "That’s longer than one message can be. Shorten it, or send it in two.";
    case "empty": return "Write an answer first.";
    case "same_topic": return "Pick another topic first.";
    case "no_person": return "That record isn’t in Salesforce any more.";
    default: return errorText(e);
  }
}
