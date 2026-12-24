// A still picture from a video on the staff member's own device, which also proves a browser can play it.

import { fitted } from "./photo";

/** A still from early in the video, as a JPEG. Null when this browser can't play it, which means many donors' can't either. */
export async function stillOf(f: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(f), v = document.createElement("video");
  const until = (event: string) => new Promise<boolean>((ok) => {
    const t = setTimeout(() => ok(false), 15_000);
    v.addEventListener(event, () => { clearTimeout(t); ok(true); }, { once: true });
    v.addEventListener("error", () => { clearTimeout(t); ok(false); }, { once: true });
  });
  try {
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    const ready = until("loadeddata");
    v.src = url;
    if (!(await ready) || !v.videoWidth) return null;
    const there = until("seeked");
    v.currentTime = Math.min(1, (Number.isFinite(v.duration) ? v.duration : 0) / 2);
    if (!(await there)) return null;
    const size = fitted(v.videoWidth, v.videoHeight, 1280), canvas = document.createElement("canvas");
    canvas.width = size.w;
    canvas.height = size.h;
    canvas.getContext("2d")?.drawImage(v, 0, 0, size.w, size.h);
    return await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}
