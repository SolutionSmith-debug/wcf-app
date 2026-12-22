// A profile photo keeps only what draws the picture: no camera details, no location, nothing tacked on after it.
import { describe, expect, it } from "vitest";
import { cleanJpeg } from "../worker/jpeg";
import { testJpeg } from "./photo-fake";

const has = (b: Uint8Array, s: string) => new TextDecoder("latin1").decode(b).includes(s);

describe("cleanJpeg", () => {
  it("keeps a plain JPEG as it is, and reads its size", () => {
    const plain = testJpeg(480, 360);
    expect(cleanJpeg(plain)).toEqual({ bytes: plain, width: 480, height: 360 });
    const prog = testJpeg(64, 2048, { progressive: true });
    expect(cleanJpeg(prog)).toEqual({ bytes: prog, width: 64, height: 2048 });
  });

  it("drops the camera's details, the location, comments, a thumbnail and anything after the picture", () => {
    const sent = testJpeg(480, 480, { exif: "GPS 26.9342 -80.0942 PhoneMaker", comment: "secret", thumb: true, after: [...new TextEncoder().encode("VIDEO"), 0xff, 0xd9, 1, 2] });
    expect(has(sent, "GPS") && has(sent, "secret") && has(sent, "VIDEO")).toBe(true);
    const c = cleanJpeg(sent)!;
    expect(c.bytes).toEqual(testJpeg(480, 480));
    for (const s of ["GPS", "Exif", "secret", "VIDEO", "PhoneMaker"]) expect(has(c.bytes, s), s).toBe(false);
    // A file that is already clean stays the same when cleaned again.
    expect(cleanJpeg(c.bytes)!.bytes).toEqual(c.bytes);
  });

  it("refuses anything that isn't a whole, well-formed JPEG", () => {
    const ok = testJpeg(100, 100);
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...ok]);
    const at = (b: Uint8Array, i: number, v: number) => { const x = Uint8Array.from(b); x[i] = v; return x; };
    const sof = ok.findIndex((v, i) => v === 0xff && ok[i + 1] === 0xc0);
    const sos = ok.findIndex((v, i) => v === 0xff && ok[i + 1] === 0xda);
    const bad: Record<string, Uint8Array> = {
      empty: new Uint8Array(0),
      png,
      "no end": testJpeg(100, 100, { end: false }),
      "cut short": ok.subarray(0, sos + 6),
      "length past the end": at(ok, 5, 0xff),
      "zero width": at(at(ok, sof + 7, 0), sof + 8, 0),
      "picture data before the frame": Uint8Array.from([0xff, 0xd8, ...ok.subarray(sos)]),
      "two frames": Uint8Array.from([...ok.subarray(0, sos), ...ok.subarray(sof, sof + 13), ...ok.subarray(sos)]),
      "end with no picture": Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]),
      "stray restart": Uint8Array.from([0xff, 0xd8, 0xff, 0xd0, ...ok.subarray(2)]),
      "junk between blocks": Uint8Array.from([...ok.subarray(0, sof), 0x00, ...ok.subarray(sof)]),
    };
    for (const [why, b] of Object.entries(bad)) expect(cleanJpeg(b), why).toBeNull();
  });
});
