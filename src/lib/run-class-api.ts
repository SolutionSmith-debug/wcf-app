// The staff calls for running a class (worker/run-class.ts), and what to say when one doesn't work.
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { CallRoom } from "./class-call";
import { PICTURE_MAX, PICTURE_SIDE, type Deck, type DeckInput, type RunClass } from "./run-class";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(`/api/run-class${path}`, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
const post = <T,>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });

export const runApi = {
  board: (cohort: string | null) => call<RunClass>(cohort ? `?cohort=${encodeURIComponent(cohort)}` : ""),
  zoom: (cohort: string) => post<{ ok: true }>("/zoom", { cohort }),
  start: (cohort: string) => post<{ url: string }>("/start", { cohort }),
  room: (cohort: string) => post<CallRoom>("/room", { cohort }),
  deck: (week: number, version?: string) => call<Deck>(`/slides/${week}${version ? `?version=${encodeURIComponent(version)}` : ""}`),
  save: (week: number, d: DeckInput) => post<Deck>(`/slides/${week}`, d),
  picture: async (week: number, jpeg: Blob): Promise<string> => (await call<{ id: string }>(`/picture/${week}`, { method: "POST", body: jpeg, headers: { "Content-Type": "image/jpeg" } })).id,
};
export const pictureSrc = (id: string): string => `/api/run-class/picture/${encodeURIComponent(id)}`;

export function runErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "This page is for staff who run classes (the \"Class planning\" role or the Class facilitator track). A super admin can give it to you on Staff access.";
    case "not_found": return "That isn't there any more, or you don't have access to it in Salesforce.";
    case "changed": return "Someone else saved these slides since you opened them, so yours weren't saved over theirs. Your changes are still here.";
    case "too_long": return "That's more than one week can hold. Shorten the longest notes or take out a few slides, then save again.";
    case "too_big": case "bad_file": return "That picture can't be used. Try another one, or save it as a JPG or PNG first.";
    case "not_tonight": return "Class can be started from two hours before it begins until an hour after it ends.";
    case "no_meeting": case "zoom_missing": return "Zoom doesn't have a meeting for this class. Check \"Zoom for this class\" below.";
    case "zoom_down": return "Zoom didn't answer. Try again in a minute, or start the meeting from Zoom itself.";
    case "not_ready": return "The class needs all seven dates, on the same weekday, with a start time and a length before Zoom can be set up.";
    case "already": return "Zoom is already set up for this class, and everyone has a link.";
    case "busy": return "Zoom is being set up right now. That usually takes a minute or two, so look again then.";
    case "class_over": return "This class is finished, so Zoom can't be set up for it.";
    default: return errorText(e);
  }
}

/** A picture redrawn as a JPEG small enough to save. null when this browser can't open it. */
export async function slidePicture(file: Blob): Promise<Blob | null> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { return null; }
  for (let side = PICTURE_SIDE; side >= 600; side -= 300) {
    const scale = Math.min(1, side / Math.max(bmp.width, bmp.height)), canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const x = canvas.getContext("2d");
    if (!x) break;
    x.fillStyle = "#fff";
    x.fillRect(0, 0, canvas.width, canvas.height);
    x.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
    if (blob && blob.size <= PICTURE_MAX) { bmp.close(); return blob; }
  }
  bmp.close();
  return null;
}
