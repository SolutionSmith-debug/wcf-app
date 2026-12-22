// What WCF_MemberPhoto in Salesforce would answer, for the app's tests, and small made-up JPEGs to send it.
import { json } from "./member-helpers";

const seg = (m: number, body: number[]) => [0xff, m, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
const text = (s: string) => [...new TextEncoder().encode(s)];

/**
 * A tiny JPEG laid out the way a camera or canvas writes one (header, tables, frame, picture data, end), with
 * whatever hidden extras a test asks for. Nothing draws it, but every marker is where a decoder expects it.
 */
export function testJpeg(w: number, h: number, o: { exif?: string; comment?: string; after?: number[]; thumb?: boolean; end?: boolean; progressive?: boolean } = {}): Uint8Array {
  const scan = [...seg(0xda, [1, 1, 0, 0, 0x3f, 0]), 0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78];
  return Uint8Array.from([
    0xff, 0xd8,
    ...seg(0xe0, [...text("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, ...(o.thumb ? [1, 1, 9, 9, 9] : [0, 0])]),
    ...(o.exif ? seg(0xe1, [...text("Exif"), 0, 0, ...text(o.exif)]) : []),
    ...(o.comment ? seg(0xfe, text(o.comment)) : []),
    ...seg(0xdb, [0, ...Array<number>(64).fill(1)]),
    ...seg(o.progressive ? 0xc2 : 0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 1, 1, 0x11, 0]),
    ...seg(0xc4, [0, 1, ...Array<number>(15).fill(0), 0]),
    ...scan,
    ...(o.progressive ? [...seg(0xc4, [0x10, 1, ...Array<number>(15).fill(0), 0]), ...scan] : []),
    ...(o.end === false ? [] : [0xff, 0xd9]),
    ...(o.after ?? []),
  ]);
}

export const pf = {
  /** Each Contact's photo: its File Id and bytes. */
  photos: new Map<string, { doc: string; bytes: Uint8Array }>(),
  /** "viewer>other": pairs Salesforce agrees may see each other (classmates, or both finished). */
  sees: new Set<string>(),
  /** Answer as if for this Contact instead: a Salesforce mix-up the app must catch. */
  answerAs: null as string | null,
  /** Refuse a save with this error code. */
  refuse: null as string | null,
  calls: [] as { route: string; contact: string | null; photo: string | null; bytes: number }[],
  n: 0,
};
export function resetPhotos() {
  pf.photos.clear();
  pf.sees.clear();
  pf.answerAs = null;
  pf.refuse = null;
  pf.calls = [];
  pf.n = 0;
}
export const photoDoc = (n: number) => `069WK00000PHOTO${String(n).padStart(3, "0")}`;

export const PHOTO_PATH = "/services/apexrest/wcfmemberphoto/v1/";
export async function photoFake(u: URL, init?: RequestInit): Promise<Response> {
  const route = `${init?.method ?? "GET"} ${u.pathname.slice(PHOTO_PATH.length)}`;
  const contact = u.searchParams.get("contact"), photo = u.searchParams.get("photo");
  const body = init?.body ? new Uint8Array(await new Response(init.body).arrayBuffer()) : new Uint8Array(0);
  pf.calls.push({ route, contact, photo, bytes: body.length });
  if (!contact) return json({ error: "bad_request" }, 400);
  const who = pf.answerAs ?? contact;
  const picture = (bytes: Uint8Array) => new Response(bytes, { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": who } });
  switch (route) {
    case "GET me":
      return json({ contactId: who, photo: pf.photos.has(contact), documentId: "069WK0000000LEAKAA" });
    case "GET photo": {
      const p = pf.photos.get(contact);
      return p ? picture(p.bytes) : json({ error: "not_found" }, 404);
    }
    case "GET peer": {
      const owner = [...pf.photos].find(([, p]) => p.doc === photo)?.[0];
      return owner && pf.sees.has(`${contact}>${owner}`) ? picture(pf.photos.get(owner)!.bytes) : json({ error: "not_found" }, 404);
    }
    case "POST photo":
      if (pf.refuse) return json({ error: pf.refuse }, 400);
      pf.photos.set(contact, { doc: photoDoc(++pf.n), bytes: body });
      return json({ contactId: who, photo: true, documentId: "069WK0000000LEAKAA" });
    case "POST remove":
      pf.photos.delete(contact);
      return json({ contactId: who, photo: false });
  }
  return json({ error: "not_found" }, 404);
}
