// A photo or video staff picked, made ready to send: under sponsorships (SponsorMedia.tsx) and on posts from WCF (WcfPostForm.tsx).

import { SPONSOR_VIDEO_BYTES } from "../lib/donor-pages";
import { VIDEO_BIG, VIDEO_NO } from "../lib/donor-pages-api";
import { cleanVideo } from "../lib/mp4";
import { stillOf } from "../lib/video-still";
import { wholeJpeg } from "../member/photo-crop";
import { guessType } from "../member/upload";

const NO_PHOTO: Record<Exclude<Awaited<ReturnType<typeof wholeJpeg>>, object>, string> = {
  cant_open: "That picture can't be opened on this device. Choose a JPG or PNG photo.",
  too_small: "That picture is too small. Choose a bigger photo.",
  too_thin: "That picture is too long and thin. Choose another photo.",
  too_big: "That picture is too big. Choose another photo.",
};
export type Ready = { kind: "photo"; jpeg: string; preview: string } | { kind: "video"; video: Blob; type: string; jpeg: string; preview: string };

/** The photo or video as it will be sent, with where it was taken left out, or why it can't be. */
export async function ready(f: File): Promise<Ready | string> {
  const type = guessType(f);
  if (!type.startsWith("video/")) {
    const r = await wholeJpeg(f);
    return typeof r === "string" ? NO_PHOTO[r] : { kind: "photo", jpeg: r.base64, preview: r.preview };
  }
  if (f.size > SPONSOR_VIDEO_BYTES) return VIDEO_BIG;
  if (type !== "video/mp4" && type !== "video/quicktime") return VIDEO_NO;
  const still = await stillOf(f), video = still && (await cleanVideo(f));
  if (!still || !video) return VIDEO_NO;
  const r = await wholeJpeg(new File([still], "still.jpg", { type: "image/jpeg" }));
  return typeof r === "string" ? VIDEO_NO : { kind: "video", video, type, jpeg: r.base64, preview: r.preview };
}
