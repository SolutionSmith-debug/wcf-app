// Small made-up video files, laid out box by box the way a phone writes them. Nothing plays them.

const enc = new TextEncoder();
export const box = (type: string, ...body: (Uint8Array | string)[]): Uint8Array => {
  const parts = body.map((b) => (typeof b === "string" ? enc.encode(b) : b)), size = 8 + parts.reduce((n, p) => n + p.length, 0), out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set(enc.encode(type), 4);
  let at = 8;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const u32 = (...n: number[]) => { const b = new Uint8Array(n.length * 4), v = new DataView(b.buffer); n.forEach((x, i) => v.setUint32(i * 4, x)); return b; };
/** One track with one chunk of `sizes` samples at `at`. */
const trak = (handler: string, at: number, sizes: number[], ...extra: Uint8Array[]) => box("trak", ...extra,
  box("mdia", box("hdlr", u32(0, 0), handler, u32(0, 0, 0)), box("minf", box("stbl",
    box("stsz", u32(0, 0, sizes.length, ...sizes)), box("stsc", u32(0, 1, 1, sizes.length, 1)), box("stco", u32(0, 1, at))))));

/**
 * hidden: with a place in the file's details, on a track, and in a track of sensor readings.
 * drone: with the flight line a drone writes as a subtitle track and as a text track, and the frame count some cameras keep.
 */
export function testMp4(o: { hidden?: boolean; drone?: boolean; pad?: number } = {}): Uint8Array {
  const ftyp = box("ftyp", "isom", u32(0), "isommp42"), picture = enc.encode("PICTURE"), gps = enc.encode("GPS-A.GPS-B."), first = ftyp.length + 8;
  const home = enc.encode(o.drone ? "HOME(W: 080.000000, N: 28.000000)" : ""), line = enc.encode(o.drone ? "GPS (-80.0000, 28.0000, 18)" : ""), frame = o.drone ? enc.encode("FRM7") : new Uint8Array(0);
  const homeAt = first + picture.length + gps.length, lineAt = homeAt + home.length, frameAt = lineAt + line.length;
  const mdat = box("mdat", picture, gps, home, line, frame, new Uint8Array(o.pad ?? 0)), place = box("udta", box("loci", "+28.0000-080.0000/"));
  const moov = box("moov", trak("vide", first, [picture.length], ...(o.hidden ? [place] : [])), ...(o.hidden ? [trak("meta", first + picture.length, [6, 6]), place, box("meta", "+28.0000-080.0000/")] : []),
    ...(o.drone ? [trak("sbtl", homeAt, [home.length]), trak("text", lineAt, [line.length]), trak("tmcd", frameAt, [frame.length])] : []));
  const all = [ftyp, mdat, moov, ...(o.hidden ? [box("uuid", "+28.0000-080.0000/")] : [])], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}
