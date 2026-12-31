// The staff calls for board meetings (worker/board-meetings.ts), and what to say when one doesn't work.
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { BOARD_NO, type BoardChat, type BoardHome, type ItemFull, type MeetingFull } from "./board-meetings";
import type { CallRoom } from "./class-call";
import { saveOnce } from "./save-once";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(`/api/board-meetings${path}`, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
type Body = Record<string, unknown>;
const post = <T,>(what: string, body: Body, headers?: Record<string, string>) => call<T>(`/${what}`, { method: "POST", body: JSON.stringify(body), headers });

export const boardApi = {
  home: () => call<BoardHome>(""),
  meeting: (id: string) => call<MeetingFull>(`/meeting/${encodeURIComponent(id)}`),
  item: (id: string) => call<ItemFull>(`/item/${encodeURIComponent(id)}`),
  chat: (n: number, about: { item?: string; meeting?: string } = {}) =>
    call<BoardChat>(`/chat?${new URLSearchParams({ n: String(n), ...(about.item ? { item: about.item } : {}), ...(about.meeting ? { meeting: about.meeting } : {}) })}`),
  /** One step on something that is already there. */
  step: (what: string, body: Body) => post<{ id: string | null }>(what, body),
  /** Something new, saved once however often the button is pressed after a lost answer. */
  add: (what: string, body: Body) => saveOnce(`board/${what}`, body, (key) => post<{ id: string | null }>(what, body, { "X-WCF-Save": key })),
  host: (id: string) => post<{ url: string }>("host", { id }),
  room: (id: string) => post<CallRoom>("room", { id }),
};
export const boardPdf = (id: string, what: "agenda" | "minutes"): string => `/api/board-meetings/meeting/${encodeURIComponent(id)}/${what}.pdf`;

export function boardErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (Object.hasOwn(BOARD_NO, e.code)) return BOARD_NO[e.code];
    if (e.code === "forbidden") return BOARD_NO.no_board_role;
    if (e.code === "not_found") return "That isn\u2019t there any more. Load the page again.";
  }
  return errorText(e);
}
