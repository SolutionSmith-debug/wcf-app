// Made-up documents for local development (DEV_MOCK=1, localhost only), in the shape Salesforce answers with (WCF_AppDocuments). Every
// name, date and note is invented, and each file is a page that says it is a sample.

import { isDocTab, isProgramPlace } from "../src/lib/documents";
import { addDays } from "../src/lib/format";
import { mockDog, mockDogs } from "./dogs-sample";
import { todayEt } from "./mock";
import { SalesforceError } from "./salesforce";

interface Version { version: string; type: string; bytes: Uint8Array; addedAt: string; addedBy: string }
interface Doc { doc: string; dogs: string[]; area: string | null; name: string; under: string | null; kind: string | null; on: string | null; until: string | null; note: string | null; versions: Version[]; offAt: string | null; offBy: string | null; n: number }

let rows: Doc[] | null = null, made = 100;
const keys = new Map<string, string>();
const nextId = (start: string) => `${start}SAMPLE${String(++made).padStart(7, "0")}`;
const dog = (n: number) => `a0XSAMPLE${String(n).padStart(7, "0")}`;
const iso = (ago: number, hour = 15) => `${addDays(todayEt(), -ago)}T${String(hour).padStart(2, "0")}:04:05Z`;

/** A one-page PDF with a line on it. */
export function samplePdf(words: string): Uint8Array {
  const page = `BT /F1 18 Tf 40 720 Td (SAMPLE DOCUMENT) Tj 0 -30 Td (${words.replace(/[^A-Za-z0-9 .,-]/g, "")}) Tj ET`;
  const parts = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${page.length} >>\nstream\n${page}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let s = "%PDF-1.4\n";
  const at = parts.map((p, i) => { const n = s.length; s += `${i + 1} 0 obj\n${p}\nendobj\n`; return n; }), xref = s.length;
  s += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(s);
}

function build(): Doc[] {
  const ahead = (n: number) => addDays(todayEt(), n);
  const one = (where: Partial<Doc>, name: string, kind: string | null, more: Partial<Doc> = {}, ago = 20, versions = 1): Doc => ({
    doc: nextId("069"), dogs: [], area: null, name, under: null, kind, on: null, until: null, note: null, offAt: null, offBy: null, n: 1,
    versions: Array.from({ length: versions }, (_, i) => ({ version: nextId("068"), type: "pdf", bytes: samplePdf(`${name}, version ${versions - i}`), addedAt: iso(ago + i * 90), addedBy: i ? "Casey Sample" : "Sample Staff" })), ...where, ...more,
  });
  const luna = { dogs: [dog(9001)] };
  return [
    one(luna, "Rabies certificate", "Vaccination record", { on: ahead(-340), until: ahead(25), note: "Three-year shot." }, 12, 2),
    one(luna, "Breeder contract", "Breeder or ownership papers", { on: ahead(-1200) }, 200),
    one(luna, "Hip x-ray report", null, {}, 3),
    one(luna, "Clinic visit summary", null, { under: "Vet visit" }, 40),
    one(luna, "Old county license", "License or registration", { until: ahead(-30), offAt: iso(1), offBy: "Sample Staff" }, 400),
    one({ dogs: [dog(9002), dog(9003)] }, "Litter health form", "Travel form", { on: ahead(-90) }, 88),
    one({ dogs: [dog(9005)] }, "Pet insurance card", "Insurance", { until: ahead(-4) }, 150),
    one({ dogs: [dog(9004)] }, "Obedience certificate", "Training or certificate", { on: ahead(-60) }, 58),
    one({ area: "resiliency" }, "Welcome handout", "Handout or guide", { note: "Print two-sided." }, 9, 3),
    one({ area: "resiliency" }, "Room set-up checklist", "Form or template", {}, 30),
    one({ area: "resiliency" }, "Last year's flyer", "Handout or guide", { offAt: iso(6), offBy: "Casey Sample" }, 380),
    one({ area: "k9" }, "Kennel lease", "Agreement or contract", { until: ahead(45) }, 70),
    one({ area: "k9" }, "Placement agreement, blank", "Form or template", {}, 25, 2),
    one({ area: "community" }, "Event insurance", "Insurance or license", { until: ahead(200) }, 90),
    one({ area: "community" }, "Volunteer guide", "Handout or guide", {}, 14),
  ];
}
const store = (): Doc[] => (rows ??= build());
const seenOf = (d: Doc): string => [...`${d.doc.slice(-7)}${String(d.n).padStart(5, "0")}`].map((x) => x.charCodeAt(0).toString(16)).join("").slice(0, 24).padEnd(24, "0");
const names = () => new Map((mockDogs().dogs as { id: string; name: string }[]).map((d) => [d.id, d.name]));

function told(d: Doc, dogId: string | null): Record<string, unknown> {
  const v = (x: Version) => ({ version: x.version, type: x.type, size: x.bytes.length, addedAt: x.addedAt, addedBy: x.addedBy });
  const { doc, name, under, kind, on, until, note, offAt, offBy } = d;
  return { ...v(d.versions[0]), doc, name, under, kind, on, until, note, offAt, offBy, dogId, dogName: dogId && names().get(dogId), earlier: d.versions.slice(1).map(v), seen: seenOf(d) };
}
const here = (d: Doc, place: string) => (isProgramPlace(place) ? d.area === place : d.dogs.includes(place));

export function sampleDocuments(place: string): unknown {
  if (!isDocTab(place) && !mockDog(place)) throw new SalesforceError("not_found", "not found");
  const all = store().flatMap((d) => (place === "dogs" ? d.dogs.filter(() => !d.under).map((x) => told(d, x)) : here(d, place) ? [told(d, isProgramPlace(place) ? null : place)] : []));
  const ago = (n: number) => addDays(todayEt(), -n), rec = (n: number, what: string, on: string, due: string | null) => ({ id: dog(9800 + n), what, on, due });
  return {
    place, mayChange: true, documents: all.filter((d) => !d.offAt), off: all.filter((d) => d.offAt),
    ...(isDocTab(place) ? {} : place === dog(9001) || place === dog(101)
      ? { shots: [rec(1, "Rabies", ago(340), ago(-25)), rec(2, "Dewormer", ago(33), ago(-57)), rec(3, "Dewormer", ago(124), ago(34)), rec(4, "Distemper combination", ago(341), null)], visits: [rec(5, "Yearly check", ago(40), null)] }
      : { shots: [], visits: [] }),
  };
}
export function sampleDocumentFile(place: string, doc: string, version?: string): { bytes: Uint8Array; name: string; type: string } {
  const d = store().find((x) => x.doc === doc && here(x, place)), v = d?.versions.find((x) => !version || x.version === version);
  // What a handler sent opens by the same address.
  const sent = !d && !isDocTab(place) && ((mockDog(place)?.papers ?? []) as { documentId?: string }[]).some((p) => p.documentId === doc);
  if (sent) return { bytes: samplePdf("Sent by a handler"), name: "Dog record", type: "pdf" };
  if (!d || !v) throw new SalesforceError("not_found", "not found");
  return { bytes: v.bytes, name: d.name, type: v.type };
}

export async function sampleDocumentChange(step: string, b: Record<string, unknown>, bytes?: Uint8Array): Promise<unknown> {
  const place = String(b.place), at = `${new Date().toISOString().slice(0, 19)}Z`, by = "Sample Staff";
  const text = (k: string) => (typeof b[k] === "string" ? (b[k] as string) : null), details = () => ({ name: text("name")!, kind: text("kind"), on: text("on"), until: text("until"), note: text("note") });
  const answer = (doc: string) => ({ ...(sampleDocuments(place) as object), doc });
  if (step === "add") {
    const had = keys.get(String(b.key));
    if (had) return answer(had);
    const doc = nextId("069");
    store().unshift({ doc, dogs: isProgramPlace(place) ? [] : [place], area: isProgramPlace(place) ? place : null, under: null, ...details(), offAt: null, offBy: null, n: 1, versions: [{ version: nextId("068"), type: String(b.type), bytes: bytes!, addedAt: at, addedBy: by }] });
    keys.set(String(b.key), doc);
    return answer(doc);
  }
  const d = store().find((x) => x.doc === b.doc && here(x, place));
  const stop = (code: string) => new SalesforceError("upstream", "sample", code);
  if (!d) throw new SalesforceError("not_found", "not found");
  if (d.under) throw stop("elsewhere");
  if (step === "off" || step === "back") Object.assign(d, step === "off" ? { offAt: at, offBy: by } : { offAt: null, offBy: null });
  else {
    if (d.offAt || b.seen !== seenOf(d)) throw stop("changed");
    if (step === "newer") d.versions.unshift({ version: nextId("068"), type: String(b.type), bytes: bytes!, addedAt: at, addedBy: by });
    else Object.assign(d, details());
  }
  d.n++;
  return answer(d.doc);
}
