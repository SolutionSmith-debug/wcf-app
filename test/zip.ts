// A zip file written by hand, for the tests that read a PowerPoint or an Excel workbook.
const enc = new TextEncoder();
async function deflate(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
}
/** A zip with these files, the way PowerPoint and Excel write one. lie: say this size for every file, whatever it really is. */
export async function zip(files: Record<string, string | Uint8Array>, lie?: number): Promise<Uint8Array> {
  const out: Uint8Array[] = [], dir: Uint8Array[] = [];
  let at = 0;
  for (const [name, x] of Object.entries(files)) {
    const raw = typeof x === "string" ? enc.encode(x) : x, data = await deflate(raw), n = enc.encode(name);
    const local = new Uint8Array(30 + n.length), l = new DataView(local.buffer), entry = new Uint8Array(46 + n.length), c = new DataView(entry.buffer);
    l.setUint32(0, 0x04034b50, true); l.setUint16(8, 8, true); l.setUint16(26, n.length, true); local.set(n, 30);
    c.setUint32(0, 0x02014b50, true); c.setUint16(10, 8, true); c.setUint32(20, data.length, true); c.setUint32(24, lie ?? raw.length, true); c.setUint16(28, n.length, true); c.setUint32(42, at, true); entry.set(n, 46);
    out.push(local, data); dir.push(entry);
    at += local.length + data.length;
  }
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(10, dir.length, true); v.setUint32(16, at, true);
  return new Uint8Array(await new Blob([...out, ...dir, end]).arrayBuffer());
}
