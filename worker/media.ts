// Files: what a file really is (from its first bytes, never its name), and sending one back,
// in pieces when a video player asks for them.

/** The file's real type from its first bytes, or null when it is none of the kinds the app takes. */
export function sniff(head: Uint8Array): string | null {
  const at = (i: number, ...b: number[]) => b.every((x, j) => head[i + j] === x);
  const ascii = (i: number, n: number) => String.fromCharCode(...head.slice(i, i + n));
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf"; // %PDF-
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (head.length >= 12 && ascii(4, 4) === "ftyp") {
    const brand = ascii(8, 4);
    if (["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].includes(brand)) return "image/heic";
    if (brand === "qt  ") return "video/quicktime";
    if (/^[A-Za-z0-9 ]{4}$/.test(brand)) return "video/mp4";
  }
  return null;
}

/** A safe file name to show and to keep: no folders, no control characters, not too long. */
export function cleanFileName(x: unknown, fallback: string): string {
  const raw = typeof x === "string" ? x : "";
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  return clean || fallback;
}

const EXT: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "video/mp4": "mp4", "video/quicktime": "mov",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

/**
 * One piece of a video, passed to storage as it arrives. A copy of this Worker has 128 MB for everyone it is serving, so holding whole
 * 8 MB pieces would run out with about a dozen people sending at once. More or fewer bytes than were announced is an error.
 */
export function asItComes(body: ReadableStream<Uint8Array>, bytes: number): ReadableStream<Uint8Array> {
  const { readable, writable } = new FixedLengthStream(bytes);
  body.pipeTo(writable).catch(() => undefined);   // the reading side fails too, and that is the one that is waited for
  return readable;
}

/** Headers for sending a file. Pictures and videos show in the page; anything else downloads. Because of Content-Disposition, the Worker gives it a locked-down policy. */
export function fileHeaders(type: string, name: string): Headers {
  const h = new Headers();
  const inline = type.startsWith("image/") && type !== "image/heic" || type.startsWith("video/");
  const safe = name.replace(/[^A-Za-z0-9 ._-]/g, "_").slice(0, 100) || "file";
  const withExt = EXT[type] && !safe.toLowerCase().endsWith(`.${EXT[type]}`) ? `${safe}.${EXT[type]}` : safe;
  h.set("Content-Type", type);
  h.set("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${withExt}"`);
  return h;
}

/** "bytes=a-b", "bytes=a-" or "bytes=-n" against a file of `size` bytes. null = the whole file; "bad" = can't be served. */
export function parseRange(header: string | undefined | null, size: number): { offset: number; length: number } | null | "bad" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "bad";
  if (m[1] === "") {
    const n = Math.min(Number(m[2]), size);
    return n > 0 ? { offset: size - n, length: n } : "bad";
  }
  const start = Number(m[1]);
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || end < start) return "bad";
  return { offset: start, length: end - start + 1 };
}

/** One photo or video from app storage, whole or the piece asked for. */
export async function serveStored(bucket: R2Bucket, key: string, type: string, name: string, rangeHeader: string | undefined): Promise<Response> {
  const head = await bucket.head(key);
  if (!head) return Response.json({ error: "not_found" }, { status: 404 });
  const range = parseRange(rangeHeader, head.size);
  const h = fileHeaders(type, name);
  h.set("Accept-Ranges", "bytes");
  if (range === "bad") {
    h.set("Content-Range", `bytes */${head.size}`);
    return new Response(null, { status: 416, headers: h });
  }
  const obj = await bucket.get(key, range ? { range } : undefined);
  if (!obj) return Response.json({ error: "not_found" }, { status: 404 });
  if (!range) {
    h.set("Content-Length", String(head.size));
    return new Response(obj.body, { status: 200, headers: h });
  }
  h.set("Content-Length", String(range.length));
  h.set("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`);
  return new Response(obj.body, { status: 206, headers: h });
}

/** The first bytes of a stored file, to check what it really is. */
export async function storedHead(bucket: R2Bucket, key: string): Promise<Uint8Array | null> {
  const obj = await bucket.get(key, { range: { offset: 0, length: 64 } });
  return obj ? new Uint8Array(await obj.arrayBuffer()) : null;
}
