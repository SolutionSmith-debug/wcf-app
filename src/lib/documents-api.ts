// The pages' calls for documents (worker/documents.ts).
import { ApiError, errorText, staffSend } from "./api";
import { MAX_FILE, type DocDetails, type DocList } from "./documents";
import { saveOnce } from "./save-once";

const at = (place: string) => `/api/documents/${encodeURIComponent(place)}`;
const post = (place: string, step: string, body: Record<string, unknown>) => staffSend<DocList>(`${at(place)}/${step}`, { method: "POST", body: JSON.stringify(body) });
function sendFile(place: string, step: string, details: Record<string, string | null>, file: Blob, name: string, key?: string): Promise<DocList> {
  const form = new FormData();
  for (const [k, v] of Object.entries(details)) if (v !== null) form.append(k, v);
  form.append("file", file, name);
  return staffSend<DocList>(`${at(place)}/${step}`, { method: "POST", body: form, ...(key ? { headers: { "X-WCF-Save": key } } : {}) });
}
const same = (f: File) => [f.name, f.size, f.lastModified];

/** A photo is made smaller first, which also leaves out where it was taken. Any other file goes as it is. */
async function ready(f: File): Promise<{ blob: Blob; name: string }> {
  if (!f.type.startsWith("image/") && !/\.(jpe?g|png|heic|heif)$/i.test(f.name)) {
    if (f.size > MAX_FILE) throw new ApiError(413, "too_big");
    return { blob: f, name: f.name };
  }
  const { shrinkPhoto } = await import("../member/upload");
  const small = await shrinkPhoto(f, 2400);
  return small ? { blob: small.blob, name: f.name.replace(/\.\w+$/, ".jpg") } : { blob: f, name: f.name };
}

export const docApi = {
  list: (place: string) => staffSend<DocList>(at(place)),
  /** One picture or PDF opens or downloads. Without a version, the newest. */
  fileUrl: (place: string, doc: string, version?: string) => `${at(place)}/file/${encodeURIComponent(doc)}${version ? `/${encodeURIComponent(version)}` : ""}`,
  add: (place: string, d: DocDetails, f: File) => saveOnce(`document:${place}:${f.name}`, [d, same(f)], async (key) => { const r = await ready(f); return sendFile(place, "add", { ...d }, r.blob, r.name, key); }),
  newer: async (place: string, doc: string, seen: string, f: File) => { const r = await ready(f); return sendFile(place, "newer", { doc, seen }, r.blob, r.name); },
  save: (place: string, doc: string, seen: string, d: DocDetails) => post(place, "save", { doc, seen, ...d }),
  off: (place: string, doc: string) => post(place, "off", { doc }),
  back: (place: string, doc: string) => post(place, "back", { doc }),
};

export function docErrorText(e: unknown): string {
  switch (e instanceof ApiError ? e.code : "") {
    case "forbidden": return "Your Salesforce access doesn't include these documents.";
    case "too_big": return "That file is over 4.5 MB. Make it smaller, or add it under Files in Salesforce: a file on a dog there shows here too.";
    case "bad_file": return "The app takes PDFs, photos, and Word, Excel and PowerPoint files without macros. This one is something else, or it's damaged.";
    case "no_file": return "That file is empty. Pick it again.";
    case "bad_name": return "Give the document a different name.";
    case "bad_date": return "Check the dates.";
    case "doc_changed": return "This document changed after you opened the page. Refresh it, look at what's there now, then make your change again.";
    case "doc_elsewhere": return "This file belongs to a record in Salesforce, such as a vaccination. Change it there.";
    case "not_found": return "This document isn't here any more. Refresh the page.";
    case "salesforce_unavailable": return e instanceof ApiError && e.unsure ? "Salesforce didn't answer, so this may or may not be saved. Press the button again: it won't be saved twice." : errorText(e);
    default: return errorText(e);
  }
}
