// The page's calls for the executive roadmap (worker/roadmap.ts).
import { ApiError, errorText, staffSend } from "./api";
import { BOOK_ROWS, roadField, type BookDone, type BookRow, type HeldLines, type RoadDetail, type RoadKind, type RoadList, type RoadSave } from "./roadmap";
import { saveOnce } from "./save-once";

const BASE = "/api/roadmap";
const at = (id: string) => `${BASE}/${encodeURIComponent(id)}`;
const post = <T,>(path: string, body: unknown, key?: string) =>
  staffSend<T>(path, { method: "POST", body: JSON.stringify(body), ...(key ? { headers: { "X-WCF-Save": key } } : {}) });

export const roadApi = {
  list: () => staffSend<RoadList>(BASE),
  one: (id: string) => staffSend<RoadDetail>(at(id)),
  save: (s: RoadSave) => saveOnce(`roadmap:${s.id ?? "new"}`, s, (key) => post<RoadDetail>(BASE, s, key)),
  off: (id: string, off: boolean, seen: string) => saveOnce(`roadmap-off:${id}`, { off, seen }, (key) => post<RoadDetail>(`${at(id)}/off`, { off, seen }, key)),
  sheet: () => staffSend<HeldLines>(`${BASE}/sheet`),
  /** Sent in parts. Sending a part again is safe: a line that is there already is left alone. onPart: how many rows are done. */
  async bringIn(rows: BookRow[], onPart: (done: number) => void): Promise<BookDone[]> {
    const out: BookDone[] = [];
    for (let i = 0; i < rows.length; i += BOOK_ROWS) {
      out.push(...(await post<{ done: BookDone[] }>(`${BASE}/workbook`, { rows: rows.slice(i, i + BOOK_ROWS) })).done);
      onPart(out.length);
    }
    return out;
  },
};

const WHY: Record<string, string> = {
  required: "can't be empty.", too_long: "is too long.", not_a_day: "isn't a day on the calendar.", future: "can't be a day still to come.", not_a_choice: "has to be one of the choices.",
  not_a_link: "has to be a full address that starts with https://.", not_an_email: "isn't an email address.", login: "looks like it holds a user name or password. Take it out: sign-in details never go here.",
};
export function roadErrorText(e: unknown, kind?: RoadKind): string {
  const b = e instanceof ApiError && e.body && typeof e.body === "object" ? (e.body as { field?: unknown; why?: unknown }) : {};
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "The executive roadmap is for leadership and the people they pick. A super admin can give you the Executive roadmap role on Staff access.";
    case "salesforce_unavailable": return e instanceof ApiError && e.unsure ? "Salesforce didn't answer, so this may or may not be saved. Refresh the page and look before you save again." : errorText(e);
    case "road_exists": return "That ID is on the roadmap already. Pick another one. It may be on a line that was taken off.";
    case "road_changed": return "This line changed after you opened it. Refresh the page, look at what's there now, then make your change again.";
    case "road_off": return "This line was taken off the roadmap. Put it back first.";
    case "road_code": return "An ID has letters, numbers, dots and hyphens only, such as M-12.";
    case "road_nothing": return "Nothing here is different yet. Change something, or write a note.";
    case "road_value": {
      const f = b.field === "note" ? "The note" : kind && typeof b.field === "string" ? roadField(kind, b.field)?.label : undefined;
      return `${f ?? "One of the boxes"} ${WHY[String(b.why)] ?? "needs another look."}`;
    }
    case "not_found": return "This line isn't on the roadmap any more.";
    default: return errorText(e);
  }
}
