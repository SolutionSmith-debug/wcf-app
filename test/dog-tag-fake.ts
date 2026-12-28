// A stand-in for the Apex class WCF_MemberDogTag, keyed by Contact. Every answer carries things the Worker must drop.
import { json } from "./member-helpers";
import { fake } from "./handler-fake";
import { testJpeg } from "./photo-fake";
import { ownBlocks } from "../src/lib/about-you";
import type { TagText } from "../src/lib/dog-tag";

export const TAG_BASE = "/services/apexrest/wcfmemberdogtag/v1/";
type Row = TagText & { contact: string; dogId: string; code: string | null; up: boolean; shows: string[]; times: number } & Record<string, unknown>;
export const tf = { rows: [] as Row[], calls: [] as { route: string; url: string; body: Record<string, unknown> }[], lie: null as string | null, codeLie: null as string | null, made: 0 };
export function resetTags(): void { Object.assign(tf, { rows: [], calls: [], lie: null, codeLie: null, made: 0 }); }

const code = () => "abcdefgh2345678".concat("23456789"[tf.made++]);

export function tagFake(u: URL, init?: RequestInit): Response | undefined {
  if (!u.pathname.startsWith(TAG_BASE)) return undefined;
  const route = u.pathname.slice(TAG_BASE.length), b = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>;
  tf.calls.push({ route, url: u.href, body: b });
  if (route === "open" || route === "photo") {
    const r = tf.rows.find((x) => x.code === b.code && x.up);
    if (!r) return json({ error: "not_found" }, 404);
    if (route === "photo") return new Response(testJpeg(480, 480), { headers: { "Content-Type": "image/jpeg", "X-WCF-Contact": tf.codeLie ?? r.code! } });
    r.times++;
    const on = (k: string, v: unknown) => (r.shows.includes(k) ? v : null);
    return json({ code: tf.codeLie ?? r.code, dogName: on("name", "Ranger"), photo: r.shows.includes("photo"), care: on("care", r.care), health: on("health", r.health), kinName: on("kin", r.kinName), kinRelation: on("kin", r.kinRelation),
      kinPhone: on("kin", r.kinPhone), vetName: on("vet", r.vetName), vetPhone: on("vet", r.vetPhone), person: on("person", "Ann Sample"),
      own: { ...Object.fromEntries(ownBlocks.filter((x) => r.shows.includes(x.key)).flatMap((x) => x.fields.map((f) => [f.key, (r.own as Record<string, string> | undefined)?.[f.key] ?? null]))), leaked: "leak" },
      lastName: "Leakson", contactId: r.contact, dogId: r.dogId, insurer: "Leak Mutual", policy: "LEAK-1", shows: r.shows, times: r.times });
  }
  const contact = (u.searchParams.get("contact") ?? b.contact) as string, dogId = (u.searchParams.get("dog") ?? b.dog) as string | undefined;
  const dogs = fake.dogs[contact] ?? [];
  if (route === "record") {
    if (!dogs.some((d) => d.id === dogId)) return json({ error: "not_your_dog" }, 400);
    return json({ contactId: tf.lie ?? contact, dogId, handler: `Handler of ${dogs[0].name}`, dogName: dogs[0].name, breed: "Belgian Malinois", placedOn: "2026-06-01", conditions: "leak", incidents: ["leak"],
      insurer: "Sample Mutual", policy: "UMB-000123", passed: [{ kind: "Public Access Test", test: "Sample test", passedOn: "2026-05-20", until: null, score: 91, notes: "staff leak", evaluator: "Pat Staff" }],
      training: [{ kind: "Task Training", earned: null, startedOn: "2026-01-05", endedOn: "2026-05-01", hours: 240, trainer: "Pat Staff" }],
      modules: [{ n: 1, title: "Sample module", passedOn: "2026-07-01", signedOn: null, score: 88 }], papers: [{ kind: "Insurance", what: null, dated: "2026-08-01", due: "2027-08-01", note: "staff leak" }],
      sessions: [{ day: "2026-12-02", minutes: 20, skills: ["Heel"], note: "private note", loggedAt: "2026-12-03T02:00:00.000Z", staffNote: "staff leak",
        where: { time: "14:05", zone: "America/New_York", place: "Near Sampletown, FL", name: "Hardware store", lat: 26.934, lng: -80.1, weather: { tempF: 72.3, humidity: 64, dewF: 59.4, pressure: 30.05, windMph: 8, windFrom: "ESE", sky: "Partly Cloudy", station: "Sample Airport (KSMP)", miles: 3.2, at: "2026-12-02T18:53:00.000Z" } } }, { day: "2026-12-01", minutes: 45, skills: ["Sit", "Down"], note: "private note" }], more: false,
      levels: [{ skill: "Heel", percent: 80, setOn: "2026-12-02" }] });
  }
  if (route !== "me") {
    if (!dogs.some((d) => d.id === dogId)) return json({ error: "not_your_dog" }, 400);
    let r = tf.rows.find((x) => x.contact === contact && x.dogId === dogId);
    if (!r) tf.rows.push(r = { contact, dogId: dogId!, code: null, up: false, shows: [], times: 0, care: null, health: null, kinName: null, kinRelation: null, kinPhone: null, vetName: null, vetPhone: null });
    if (route === "save") Object.assign(r, { ...b, dog: undefined });
    else if (route === "start") {
      if (!(r.shows.includes("care") && r.care) && !(r.shows.includes("kin") && r.kinPhone) && !r.shows.includes("seizure")) return json({ error: "nothing_shown" }, 400);
      Object.assign(r, { up: true, code: r.code ?? code(), agreed: b.terms });
    } else if (route === "stop") r.up = false;
    else if (route === "lost") Object.assign(r, { up: false, code: code(), times: 0 });
    else if (route === "insurance") Object.assign(r, { insurer: b.insurer, policy: b.policy, insurerPhone: b.phone, policyEnds: b.ends });
    else return json({ error: "not_found" }, 404);
  }
  // The dogs as WCF_MemberHandler.dogList sends them, and something the Worker must drop.
  return json({ contactId: tf.lie ?? contact, fullName: "Ann Sample", lastName: "Leakson", dogs: dogs.map((d) => ({ ...d, photo: !!fake.photos[d.id], microchip: "leak" })), pages: tf.rows.filter((x) => x.contact === contact).map((x) => ({ ...x, staffNote: "staff leak" })) });
}
