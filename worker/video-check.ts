// Whether a video in the app's storage is what it says and no longer tells where it was taken: sponsorship videos
// (donor-media.ts) and proof for the leaderboard (leaderboard.ts).

import { isVideoType } from "./donor-data";
import { sniff } from "./media";
import { TELLS, details, topBoxes } from "../src/lib/mp4";

/** Whether the stored file is a video with its hidden details gone. The browser takes them out; this makes sure. */
export async function isClean(bucket: R2Bucket, key: string, size: number): Promise<string | null> {
  const read = async (offset: number, length: number) => {
    const o = await bucket.get(key, { range: { offset, length } });
    if (!o) throw new Error("the video is gone");
    return new Uint8Array(await o.arrayBuffer());
  };
  const type = sniff(await read(0, Math.min(64, size)));
  if (!isVideoType(type)) return null;
  const top = await topBoxes(size, read), moov = top?.find((x) => x.type === "moov");
  if (!top || !moov || top.some((x) => TELLS.has(x.type))) return null;
  return details(await read(moov.start, moov.end - moov.start))?.length === 0 ? type : null;
}
