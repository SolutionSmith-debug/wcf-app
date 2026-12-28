// "Health studies" on Community: PubMed's answer re-shaped, what is left out, and how rarely PubMed is asked. Who may reach it is
// in member-isolation.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeEnv } from "./helpers";
import { Browser, json, outside } from "./member-helpers";
import { EUTILS, PER_SUBJECT, forgetStudies, kindOf, plainTitle, searchFor, shapeStudies, studiesOn } from "../worker/health-studies";
import { HEALTH_NOTE, HEALTH_SUBJECTS, studyUrl } from "../src/lib/health-studies";
import { TOOLS } from "../worker/agent-tools";

const row = (uid: string, title: string, over: Record<string, unknown> = {}) => ({
  uid, title, fulljournalname: "A journal", source: "A J", pubtype: ["Journal Article"], authors: [{ name: "Someone A" }],
  history: [{ pubstatus: "pubmed", date: "2026/12/22 00:00" }, { pubstatus: "entrez", date: "2026/12/20 06:00" }], ...over,
});
const answer = (...rows: ReturnType<typeof row>[]) => ({ result: { uids: rows.map((r) => r.uid), ...Object.fromEntries(rows.map((r) => [r.uid, r])) } });

beforeEach(forgetStudies);
afterEach(() => vi.restoreAllMocks());

describe("PubMed's answer, re-shaped", () => {
  it("keeps five fields, in the search's order", () => {
    const out = shapeStudies(answer(row("11", "First."), row("22", "Second", { fulljournalname: "", history: [] })), ["22", "11", "33"]);
    expect(out).toEqual([
      { id: "22", title: "Second", journal: "A J", added: null, kind: null },
      { id: "11", title: "First", journal: "A journal", added: "2026-12-20", kind: null },
    ]);
    for (const bad of [null, {}, { result: [] }, { result: "x" }, { error: "API rate limit exceeded" }]) expect(() => shapeStudies(bad, ["11"]), JSON.stringify(bad)).toThrow();
  });

  it("turns a title into plain words", () => {
    expect(plainTitle("Effect of &lt;i&gt;E. coli&lt;/i&gt; &amp; H<sub>2</sub>O\u202E on  &#945;-cells.", 300)).toBe("Effect of E. coli & H2O on \u03B1-cells");
    expect(plainTitle("[A title in translation].", 300)).toBe("A title in translation");
    expect(plainTitle("p &lt; 0.05 <script>alert(1)</script>", 300)).toBe("p < 0.05 <script>alert(1)</script>"); // shown as text, never as markup
    expect(plainTitle("x".repeat(400), 300)).toHaveLength(300);
    for (const bad of ["", "  ", 7, null, undefined]) expect(plainTitle(bad, 300)).toBeNull();
  });

  it("says what sort of study it is only when PubMed or the title does, animals first", () => {
    expect(kindOf("BPC 157 in rats", ["Randomized Controlled Trial"])).toBe("animals");
    expect(kindOf("Joint pain", ["Clinical Trial, Veterinary"])).toBe("animals");
    expect(kindOf("An in vitro look", ["Journal Article"])).toBe("lab");
    expect(kindOf("Sleep in veterans: a study protocol", ["Randomized Controlled Trial"])).toBe("plan");
    expect(kindOf("Sleep", ["Review", "Meta-Analysis"])).toBe("many");
    expect(kindOf("Sleep", ["Clinical Trial, Phase II"])).toBe("trial");
    expect(kindOf("Sleep", ["Case Reports", "Review"])).toBe("case");
    expect(kindOf("Sleep", ["Review"])).toBe("review");
    for (const t of ["Sleep", "Operating strategies", "Collaboration in care", "Protocol heterogeneity in knee injections"]) expect(kindOf(t, ["Journal Article"]), t).toBeNull();
  });

  it("leaves out suicide, self-harm and papers taken back, in the search and again in the answer", () => {
    expect(shapeStudies(answer(row("1", "Insomnia and suicidal thoughts"), row("2", "Self-harm and sleep"), row("3", "Fine", { pubtype: ["Retracted Publication"] }), row("4", "Early", { pubtype: ["Preprint"] }), row("5", "Kept")), ["1", "2", "3", "4", "5"]).map((s) => s.id)).toEqual(["5"]);
    for (const s of HEALTH_SUBJECTS) for (const w of ["suicid*[ti]", '"self-harm"[ti]', '"retracted publication"[pt]', "preprint[pt]"]) expect(searchFor(s.key)).toContain(w);
  });

  it("opens only PubMed", () => expect(studyUrl("123")).toBe("https://pubmed.ncbi.nlm.nih.gov/123/"));
});

describe("asking PubMed", () => {
  const e = makeEnv({ HEALTH_STUDIES: "1", PUBMED_CONTACT: "" });
  function pubmed(state: { down?: boolean; busy?: number } = {}) {
    return outside((u) => {
      if (u.hostname !== "eutils.ncbi.nlm.nih.gov") return undefined;
      if (state.down) return json({ error: "down" }, 503);
      if (state.busy) { state.busy--; return json({ error: "API rate limit exceeded" }, 429); }
      return u.pathname.endsWith("esearch.fcgi") ? json({ esearchresult: { idlist: ["11", "x", "11", "22"] } }) : json(answer(row("11", "First"), row("22", "Second")));
    });
  }

  it("sends a fixed subject and nothing about anyone, once for a whole class", async () => {
    const seen = pubmed();
    const all = await Promise.all(Array.from({ length: 15 }, () => studiesOn(e, "peptides", 1000)));
    expect(all.every((s) => s.length === 2)).toBe(true);
    expect(seen).toHaveLength(2);
    const [search, summary] = seen.map((s) => new URL(s.url));
    expect(search.href.startsWith(`${EUTILS}/esearch.fcgi?`)).toBe(true);
    expect(Object.fromEntries(search.searchParams)).toEqual({ db: "pubmed", retmode: "json", tool: "wcf-member-app", term: searchFor("peptides"), sort: "most recent", retmax: String(PER_SUBJECT) });
    expect(summary.searchParams.get("id")).toBe("11,22");
    // The next hour asks nothing; after it, once more. Another subject is asked for by itself.
    await studiesOn(e, "peptides", 1000 + 3_599_000);
    expect(seen).toHaveLength(2);
    await studiesOn(e, "peptides", 1000 + 3_600_000);
    await studiesOn(e, "sleep", 1000);
    expect(seen).toHaveLength(6);
  });

  it("gives WCF's address only where one is set", async () => {
    const seen = pubmed();
    await studiesOn({ ...e, PUBMED_CONTACT: "web@example.org" }, "sleep", 1000);
    expect(seen.map((s) => new URL(s.url).searchParams.get("email"))).toEqual(["web@example.org", "web@example.org"]);
  });

  it("asks again when PubMed says too many are asking, and sends WCF's key where there is one", async () => {
    const seen = pubmed({ busy: 1 });
    expect(await studiesOn({ ...e, PUBMED_KEY: "k1" }, "sleep", 1000)).toHaveLength(2);
    expect(seen.map((s) => new URL(s.url).searchParams.get("api_key"))).toEqual(["k1", "k1", "k1"]);
  });

  it("lets Try again work a few seconds after PubMed was too busy", async () => {
    const state = { busy: 4 }, seen = pubmed(state);
    await expect(studiesOn(e, "sleep", 1000)).rejects.toThrow("http_429");
    expect(seen).toHaveLength(4);
    await expect(studiesOn(e, "sleep", 3000)).rejects.toThrow("resting");
    expect(await studiesOn(e, "sleep", 6000)).toHaveLength(2);
  }, 15_000);

  it("shows the last list for a day when PubMed is down, and leaves PubMed alone for a minute", async () => {
    const state: { down?: boolean } = {}, seen = pubmed(state);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await studiesOn(e, "longevity", 1000);
    state.down = true;
    const later = 1000 + 2 * 3_600_000;
    expect(await studiesOn(e, "longevity", later)).toHaveLength(2);
    expect(await studiesOn(e, "longevity", later + 59_000)).toHaveLength(2);
    expect(seen).toHaveLength(3);
    await expect(studiesOn(e, "longevity", 1000 + 25 * 3_600_000)).rejects.toThrow();
    await expect(studiesOn(e, "sleep", 1000)).rejects.toThrow();
    const n = seen.length;
    await expect(studiesOn(e, "sleep", 2000)).rejects.toThrow("resting");
    expect(seen).toHaveLength(n);
  });
});

describe("what the page may say", () => {
  it("says nobody at WCF read it, and that it isn't medical advice", () => {
    const all = HEALTH_NOTE.join(" ");
    expect(all).toMatch(/not medical advice/);
    expect(all).toMatch(/nobody at Warriors Choice Foundation has read or checked/);
  });
  it("is never an agent tool", () => expect(JSON.stringify(TOOLS)).not.toMatch(/pubmed|health.stud/i));
  it("shows made-up studies on localhost and asks no one", async () => {
    const seen = outside();
    const m = new Browser(makeEnv({ DEV_MOCK: "1" }), "http://localhost:5173");
    expect((await m.go("/api/member/sample")).status).toBe(302);
    for (const { key } of HEALTH_SUBJECTS) {
      const r = await m.post("/api/member/health-studies", { subject: key });
      expect(r.status).toBe(200);
      for (const s of (r.body as unknown as { studies: { title: string }[] }).studies) expect(s.title).toMatch(/^Sample: /);
    }
    expect(seen).toEqual([]);
  });
});
