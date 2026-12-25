// Reading a PowerPoint in the browser. The files are built here from made-up words; the zip is written by hand.
import { describe, expect, it } from "vitest";
import { PptxError, Zip, parseXml, readPptx } from "../src/lib/pptx";

const enc = new TextEncoder();
async function deflate(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
}
/** A zip with these files, the way PowerPoint writes one. lie: say this size for every file, whatever it really is. */
async function zip(files: Record<string, string | Uint8Array>, lie?: number): Promise<Uint8Array> {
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
const p = (t: string, lvl = 0) => `<a:p>${lvl ? `<a:pPr lvl="${lvl}"/>` : ""}<a:r><a:t>${t}</a:t></a:r></a:p>`;
const sp = (type: string | null, body: string) => `<p:sp><p:nvSpPr><p:nvPr>${type === null ? "" : `<p:ph type="${type}"/>`}</p:nvPr></p:nvSpPr><p:txBody>${body}</p:txBody></p:sp>`;
const sld = (body: string, attr = "") => `<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"${attr}><p:cSld><p:spTree>${body}</p:spTree></p:cSld></p:sld>`;
const rels = (r: [string, string, string][]) => `<Relationships>${r.map(([id, type, to]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${to}"/>`).join("")}</Relationships>`;
const pic = (id: string, size: number) => `<p:pic><p:blipFill><a:blip r:embed="${id}"/></p:blipFill><p:spPr><a:xfrm><a:ext cx="${size}" cy="${size}"/></a:xfrm></p:spPr></p:pic>`;
/** Slides in the order given; the files are numbered the other way round, as after someone moves slides about. */
function show(slides: { xml: string; rels?: [string, string, string][] }[], more: Record<string, string | Uint8Array> = {}) {
  const n = slides.length, file = (i: number) => `slide${n - i}.xml`;
  const files: Record<string, string | Uint8Array> = {
    "ppt/presentation.xml": `<p:presentation xmlns:r="r"><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i}"/>`).join("")}</p:sldIdLst></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": rels(slides.map((_, i) => [`rId${i}`, "slide", `slides/${file(i)}`])), ...more,
  };
  slides.forEach((s, i) => { files[`ppt/slides/${file(i)}`] = s.xml; if (s.rels) files[`ppt/slides/_rels/${file(i)}.rels`] = rels(s.rels); });
  return files;
}

describe("reading a PowerPoint", () => {
  it("takes the words, sub-points, notes, order and hidden slides", async () => {
    const d = await readPptx(await zip(show([
      { xml: sld(sp("ctrTitle", p("Planning &amp; packing")) + sp("sldNum", p("1"))) },
      { xml: sld(sp("title", p("In the pack")) + sp("body", p("Water") + p("Cold &#x2014; not ice", 1) + p("")), ' show="0"'), rels: [["rId2", "notesSlide", "../notesSlides/notesSlide1.xml"]] },
      { xml: sld(sp(null, p("Only a text box") + p("Second line"))) },
    ], { "ppt/notesSlides/notesSlide1.xml": sld(sp("sldImg", "") + sp("body", p("Say hello") + p("Then wait")) + sp("sldNum", p("2"))) })));
    expect(d.slides.map((s) => s.title)).toEqual(["Planning & packing", "In the pack", "Only a text box"]);
    expect(d.slides[1]).toMatchObject({ text: "Water\n  Cold \u2014 not ice", notes: "Say hello\nThen wait", hidden: true });
    expect(d.slides[2].text).toBe("Second line");
    expect(d.left).toEqual([]);
  });

  it("keeps the largest picture and says what it left out", async () => {
    const png = new Uint8Array([1, 2, 3, 4]);
    const d = await readPptx(await zip(show([{
      xml: sld(sp("title", p("Pictures")) + pic("rId1", 10) + pic("rId2", 90) + `<p:graphicFrame><a:graphicData uri="http://x/chart"/></p:graphicFrame>`
        + `<p:graphicFrame><a:graphicData uri="http://x/table"><a:tbl><a:tr><a:tc><a:txBody>${p("Day")}</a:txBody></a:tc><a:tc><a:txBody>${p("Miles")}</a:txBody></a:tc></a:tr></a:tbl></a:graphicData></p:graphicFrame>`),
      rels: [["rId1", "image", "../media/a.png"], ["rId2", "image", "../media/b.jpg"]],
    }], { "ppt/media/a.png": new Uint8Array([9]), "ppt/media/b.jpg": png })));
    expect(d.slides[0].picture).toEqual({ name: "ppt/media/b.jpg", bytes: png });
    expect(d.slides[0].text).toBe("Day | Miles");
    expect(d.left.map((l) => l.what)).toEqual(["a chart or diagram", "1 more picture (a slide here holds one)"]);
  });

  it("keeps the largest picture of a slide the way PowerPoint itself writes one", async () => {
    // PowerPoint puts an a:ext that is no size (in an a:extLst) in a picture's name and in the picture, before the a:ext that is its size.
    const real = (id: string, size: number) => `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture 3"><a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}"><a16:creationId id="{0}"/></a:ext></a:extLst></p:cNvPr><p:cNvPicPr/><p:nvPr/></p:nvPicPr>`
      + `<p:blipFill><a:blip r:embed="${id}"><a:extLst><a:ext uri="{28A0092B-C50C-407E-A947-70E740481C1C}"><a14:useLocalDpi val="0"/></a:ext></a:extLst></a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
      + `<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${size}" cy="${size}"/></a:xfrm></p:spPr></p:pic>`;
    const photo = new Uint8Array([1, 2, 3, 4]);
    const d = await readPptx(await zip(show([{
      xml: sld(sp("title", p("A small logo, then the photo")) + real("rId1", 10) + real("rId2", 90)),
      rels: [["rId1", "image", "../media/logo.png"], ["rId2", "image", "../media/photo.jpg"]],
    }], { "ppt/media/logo.png": new Uint8Array([9]), "ppt/media/photo.jpg": photo })));
    expect(d.slides[0].picture).toEqual({ name: "ppt/media/photo.jpg", bytes: photo });
  });

  it("stops at 80 slides and at too many words", async () => {
    const d = await readPptx(await zip(show(Array.from({ length: 83 }, (_, i) => ({ xml: sld(sp("title", p(`S${i}`)) + sp("body", p(i ? "x" : "y".repeat(3000)))) })))));
    expect([d.slides.length, d.more, d.slides[0].text.length]).toEqual([80, 3, 2000]);
    expect(d.left).toEqual([{ slide: 1, what: "the end of a very long text" }]);
  });

  it("refuses what isn't a PowerPoint, plainly", async () => {
    const no = async (b: Uint8Array) => { try { await readPptx(b); return "read"; } catch (e) { return e instanceof PptxError ? e.code : String(e); } };
    expect(await no(enc.encode("hello".repeat(50)))).toBe("bad_file");
    expect(await no(new Uint8Array([0xd0, 0xcf, ...Array(200).fill(0)]))).toBe("old_format");
    expect(await no(await zip({ "word/document.xml": "<x/>".repeat(40) }))).toBe("bad_file");
    expect(await no(await zip(show([])))).toBe("no_slides");
    expect(await no((await zip(show([{ xml: sld("") }]))).slice(0, 300))).toBe("bad_file");
  });

  it("stops unpacking a file that lies about its size", async () => {
    const z = new Zip(await zip({ "big.xml": new Uint8Array(200_000) }, 10));
    expect(await z.read("big.xml", 1000)).toBeNull();
    expect((await z.read("big.xml", 300_000))?.length).toBe(200_000);
  });

  it("reads XML without following anything in it", () => {
    const x = parseXml(`<!DOCTYPE a [<!ENTITY e SYSTEM "file:///x">]><a:b c="1 &gt; 0"><!-- no --><d>&e; <![CDATA[<raw>]]></d></a:b>`);
    expect(x.kids[0]).toMatchObject({ name: "b", at: { c: "1 > 0" } });
    expect(x.kids[0].kids[0].text).toBe("&e; <raw>");
  });
});
