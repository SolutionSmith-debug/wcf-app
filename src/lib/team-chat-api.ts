// The page's calls for Team chat (worker/team-chat.ts).
import { ApiError, errorText, staffSend } from "./api";
import { saveOnce } from "./save-once";
import type { ChatData, ChatList, ChatSaved, ChatView, NewMessage, NewTask } from "./team-chat";

/** Fired when this person has seen what was new, with how many are left, so the header's count follows. */
export const CHAT_SEEN_EVENT = "wcf:chat-seen";

/** Gives the header its count. */
export const sayNews = (left: number) => { window.dispatchEvent(new CustomEvent(CHAT_SEEN_EVENT, { detail: left })); };

const post = <T>(path: string, body: unknown, key?: string) =>
  staffSend<T>(`/api/team-chat${path}`, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });
const one = (id: string) => `/${encodeURIComponent(id)}`;

export const chatApi = {
  list: (show: ChatView, n: number) => staffSend<ChatData>(`/api/team-chat?show=${show}&n=${n}`),
  news: () => staffSend<{ news: number }>("/api/team-chat/news"),
  write: (m: NewMessage) => saveOnce("team-chat", m, (key) => post<ChatSaved>("", m, key)),
  reply: (id: string, text: string) => saveOnce(`team-chat:${id}`, { text }, (key) => post<ChatSaved>(`${one(id)}/reply`, { text }, key)),
  task: (id: string, t: NewTask) => saveOnce(`team-chat-task:${id}`, t, (key) => post<ChatSaved>(`${one(id)}/task`, t, key)),
  done: (id: string, done: boolean) => post<ChatSaved>(`${one(id)}/done`, { done }),
  remove: (id: string) => post<{ ok: true }>(`${one(id)}/remove`, {}),
  read: (at: string, list: ChatList) => post<{ news: number }>("/read", { at, list }).then((r) => sayNews(r.news)),
};

export function chatErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "salesforce_unavailable": return e instanceof ApiError && e.unsure ? "Salesforce didn't answer. Press it again: nothing is sent twice." : errorText(e);
    case "chat_person": return "That person can't be written to here. They may not have the app any more.";
    case "chat_gone": return "Its writer took this message back. Refresh the page.";
    case "chat_full": return "This talk is too long to add to. Start a new message.";
    case "not_found": return "This message isn't there any more. Refresh the page.";
    default: return errorText(e);
  }
}
