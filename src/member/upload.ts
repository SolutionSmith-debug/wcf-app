// Getting files from the handler's device to the app: photos made smaller (which also drops where
// they were taken), videos sent in pieces with progress, receipts and records sent whole.

import { ApiError } from "../lib/api";
import type { HandlerUpload } from "../lib/handler";
import { saveOnce } from "../lib/save-once";

const JSON_HEADERS = { Accept: "application/json", "X-WCF-App": "1" };

async function answer<T>(res: Response): Promise<T> {
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new ApiError(res.status, typeof body.error === "string" ? body.error : `http_${res.status}`, body);
  return body as T;
}

/** The type the app will check for, from the browser's word or the name's ending. */
export function guessType(f: File): string {
  if (f.type) return f.type === "image/heif" ? "image/heic" : f.type;
  const ext = f.name.toLowerCase().split(".").pop() ?? "";
  return ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", heic: "image/heic", heif: "image/heic", pdf: "application/pdf", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime" } as Record<string, string>)[ext] ?? "";
}

/**
 * A photo redrawn as a JPEG no wider or taller than `max` pixels. Redrawing keeps only the picture, so
 * the camera's hidden details (like where it was taken) are left behind. null when this browser can't
 * open the picture (some HEIC photos); the original is sent then.
 */
export async function shrinkPhoto(f: File, max: number): Promise<{ blob: Blob; canvas: HTMLCanvasElement } | null> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
  return blob ? { blob, canvas } : null;
}

export interface MediaMeta { kind: "photo" | "video"; dog: string; date: string; note: string; name: string }

/** One piece, with progress. fetch can't report upload progress, so this uses XMLHttpRequest. */
function putPart(url: string, token: string, body: Blob, onBytes: (n: number) => void, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", url);
    x.setRequestHeader("X-WCF-App", "1");
    x.setRequestHeader("X-Upload", token);
    x.setRequestHeader("Accept", "application/json");
    x.responseType = "json";
    x.upload.onprogress = (e) => onBytes(e.loaded);
    x.onload = () => {
      const b = (x.response ?? {}) as { etag?: unknown; error?: unknown };
      if (x.status === 200 && typeof b.etag === "string") resolve(b.etag);
      else reject(new ApiError(x.status, typeof b.error === "string" ? b.error : `http_${x.status}`, b as Record<string, unknown>));
    };
    x.onerror = () => reject(new ApiError(0, "network"));
    x.ontimeout = () => reject(new ApiError(0, "network"));
    const stop = () => x.abort();
    signal.addEventListener("abort", stop, { once: true });
    x.onabort = () => reject(new DOMException("Stopped", "AbortError"));
    x.send(body);
  });
}

/**
 * Send a file in pieces to `at`, which has /start, /part/:n, /finish and /abort. Each piece is tried up to three times;
 * stopping throws the pieces away. first and last: what goes with /start and /finish. Gives back /finish's answer.
 * finishAgain: only where finishing the same file twice is one record.
 */
export async function sendInPieces<T>(at: string, file: Blob, first: Record<string, unknown>, last: Record<string, unknown>, onProgress: (sent: number, total: number) => void, signal: AbortSignal, finishAgain = false): Promise<T> {
  const start = await answer<{ token: string; partSize: number }>(await fetch(`${at}/start`, {
    method: "POST", credentials: "same-origin", headers: { ...JSON_HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ ...first, size: file.size }), signal,
  }));
  const abort = () => fetch(`${at}/abort`, {
    method: "POST", credentials: "same-origin", headers: { ...JSON_HEADERS, "Content-Type": "application/json" }, body: JSON.stringify({ token: start.token }),
  }).catch(() => undefined);
  try {
    const parts: { n: number; etag: string }[] = [];
    const count = Math.ceil(file.size / start.partSize);
    for (let i = 0; i < count; i++) {
      const piece = file.slice(i * start.partSize, Math.min(file.size, (i + 1) * start.partSize));
      for (let tries = 1; ; tries++) {
        try {
          const etag = await putPart(`${at}/part/${i + 1}`, start.token, piece, (n) => onProgress(i * start.partSize + n, file.size), signal);
          parts.push({ n: i + 1, etag });
          break;
        } catch (e) {
          const again = e instanceof ApiError && (e.code === "network" || e.status >= 500) && tries < 3 && !signal.aborted;
          if (!again) throw e;
          await new Promise((r) => setTimeout(r, 1500 * tries));
        }
      }
    }
    onProgress(file.size, file.size);
    for (let tries = 1; ; tries++) {
      try {
        return await answer<T>(await fetch(`${at}/finish`, {
          method: "POST", credentials: "same-origin", headers: { ...JSON_HEADERS, "Content-Type": "application/json" }, body: JSON.stringify({ ...last, token: start.token, parts }),
        }));
      } catch (e) {
        // fetch throws a TypeError when the connection drops, which is when the answer is most often the only thing lost.
        const again = finishAgain && (e instanceof TypeError || (e instanceof ApiError && e.status >= 500 && e.status !== 507)) && tries < 3;
        if (!again) throw e;
        await new Promise((r) => setTimeout(r, 1500 * tries));
      }
    }
  } catch (e) {
    void abort();
    throw e;
  }
}

/** A dog handler's training photo or video. */
export const sendMedia = async (file: Blob, type: string, meta: MediaMeta, onProgress: (sent: number, total: number) => void, signal: AbortSignal): Promise<HandlerUpload> =>
  (await sendInPieces<{ upload: HandlerUpload }>("/api/member/handler/media", file, { ...meta, type }, {}, onProgress, signal, true)).upload;

/** A receipt or dog record, whole, with its details. */
export async function sendFile(fields: Record<string, string>, file: Blob, name: string): Promise<HandlerUpload> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  form.set("file", file, name);
  // Sent again after a lost answer, it is still one receipt or record.
  return saveOnce("file", { ...fields, name, size: file.size }, async (key) => {
    const res = await fetch("/api/member/handler/file", { method: "POST", credentials: "same-origin", headers: { ...JSON_HEADERS, "X-WCF-Save": key }, body: form });
    return (await answer<{ upload: HandlerUpload }>(res)).upload;
  });
}
