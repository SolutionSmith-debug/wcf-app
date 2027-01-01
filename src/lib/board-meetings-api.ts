// The staff calls for board meetings (worker/board-meetings.ts), and what to say when one doesn't work.
import type { BoardDoor } from "../components/board/door";
import type { BoardLinks } from "../components/BoardParts";
import { ApiError, SIGNED_OUT_EVENT, api, errorText, send } from "./api";
import { BOARD_NO, type BoardChat, type BoardHome, type BoardPerson, type ItemFull, type MeetingFull, type SeatAccount } from "./board-meetings";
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
  people: () => call<{ people: BoardPerson[] }>("/people"),
  /** The invitation to an account: where it would go, and then the email itself. */
  inviteTo: (id: string) => post<{ to: string; same: string[] }>("invite", { id, confirm: false }),
  invite: (id: string) => post<{ account: SeatAccount; held: boolean }>("invite", { id, confirm: true }),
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

export const BOARD_LINKS: BoardLinks = { meeting: (id) => `/board/meeting/${id}`, item: (id) => `/board/item/${id}` };
/** Running the board from the Team Room. The Chair's and the Secretary's own pages have a door of their own (src/member/board-door.ts). */
export const STAFF_BOARD: BoardDoor = {
  api: { ...boardApi, owners: async () => (await api.staff()).staff.map((s) => ({ id: s.id, name: s.name })) },
  says: boardErrorText, pdf: boardPdf, links: BOARD_LINKS, staff: true,
};
