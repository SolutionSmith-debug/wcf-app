import { useId, useState, type FormEvent, type ReactNode } from "react";
import { api, errorText } from "../lib/api";
import { KIN_WORDS, dogAge, type DogFacts, type DogFamily, type DogParent, type DogProfile, type StaffHeat, type StaffPaper } from "../lib/dog-health";
import { shortDate, todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { DogFace, staffDogPhoto } from "../components/DogPhoto";
import { DnaForm } from "../components/DnaForm";
import { DnaReport } from "../components/DnaReport";
import { DogTraining } from "../components/DogTraining";
import { FirstRows } from "../components/FirstRows";
import { HeatForm, HeatKey, HeatMonths, HeatStrip, dogError, heatWhy, heatWords } from "../components/HeatForm";
import { LabLines } from "../components/LabLines";
import { PersonLink, Section } from "../components/Section";

/** One change at a time: while it saves, what went wrong, and what it did. The answer is the whole dog, so the page shows it at once. */
function useChange(onDog: (d: DogProfile) => void) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (work: () => Promise<DogProfile>, done: string): Promise<boolean> => {
    setBusy(true);
    setMsg(null);
    try {
      onDog(await work());
      setMsg({ ok: true, text: done });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: dogError(errorText)(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, run, said: msg && <p className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p> };
}

/** One dog: who has it, its training record, its heats, its family with a link to each relative, and the papers its handlers sent. */
export function DogProfilePage({ id }: { id: string }) {
  const { data, err, retry } = useData(() => api.dog(id), `dog-${id}`);
  const [changed, setChanged] = useState<DogProfile | null>(null);
  const d = changed ?? data;
  if (err) return <><h1>Dog</h1><LoadError err={err} retry={retry} /></>;
  if (!d) return <><h1>Dog</h1><p className="empty">Loading…</p></>;
  return (
    <>
      <div className="dog-photo-head">
        <DogFace src={d.photoRef ? staffDogPhoto(d.photoRef) : null} name={d.name} />
        <div><h1 className="as-written">{d.name}</h1><Holder d={d} /></div>
      </div>
      <section className="panel" aria-labelledby="facts">
        <div className="panel-head"><h2 id="facts">About {d.name}</h2></div>
        <dl className="dog-facts">
          {d.earlierNames.length > 0 && <Fact label="Earlier names">{d.earlierNames.map((n) => `${n.name} (until ${shortDate(n.until)})`).join(", ")}</Fact>}
          <Fact label="Sex">{d.sex}</Fact>
          <Fact label="Born">{d.bornOn && `${shortDate(d.bornOn)} (${dogAge(d.bornOn, todayEt())})`}</Fact>
          <Fact label="Breed">{d.breed}</Fact>
          <Fact label="Status">{d.status}</Fact>
          <Fact label="Microchip">{d.chip}</Fact>
          <Fact label="Program dog number">{d.programId}</Fact>
        </dl>
      </section>
      <p><a className="go" href={`/service-dog/dogs/${d.id}/feeding`} onClick={onLink}>Feeding tracker</a> <span className="muted">Plan, daily log, and how it went over time.</span></p>
      <DogTraining id={d.id} name={d.name} />
      {d.sex !== "Male" && <Heats d={d} onDog={setChanged} />}
      <Family d={d} onDog={setChanged} />
      <Dna d={d} onDog={setChanged} />
      <Papers papers={d.papers} />
    </>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div><dt>{label}</dt><dd>{children || "Not recorded"}</dd></div>;

function Holder({ d }: { d: DogProfile }) {
  const now = d.handlers.filter((h) => h.now), before = d.handlers.filter((h) => !h.now);
  const names = (list: DogProfile["handlers"]) => list.map((h, i) => <span key={`${h.personId}-${i}`}>{i > 0 && ", "}<PersonLink id={h.personId} name={h.name} />{h.on && ` since ${shortDate(h.on)}`}</span>);
  return (
    <>
      <p className="sent-meta">{now.length ? <>With {names(now)}</> : "Not with a handler right now."}</p>
      {before.length > 0 && <p className="sent-meta">Before: {before.map((h, i) => <span key={`${h.personId}-${i}`}>{i > 0 && ", "}<PersonLink id={h.personId} name={h.name} /></span>)}</p>}
    </>
  );
}

// ── heats ────────────────────────────────────────────────────────────────────

function Heats({ d, onDog }: { d: DogProfile; onDog: (d: DogProfile) => void }) {
  const [open, setOpen] = useState(false);
  const c = useChange(onDog);
  const days = d.heats.map((h) => h.on), why = heatWhy(days);
  return (
    <Section id="heat" title="Heats" count={d.heats.length}>
      <p className="heat-now"><strong>{heatWords(days)}</strong></p>
      {why && <p className="hint">{why}</p>}
      {days.length > 0 && <><HeatMonths /><HeatStrip days={days} /><HeatKey /></>}
      {d.heats.length > 0 && <ul className="sent">{d.heats.map((h) => <HeatRow key={h.id} h={h} mayChange={d.mayChange} busy={c.busy} onStep={(s) => void c.run(() => api.heatStep(h.id, s), s === "seen" ? "Marked as seen." : "Taken off.")} />)}</ul>}
      {c.said}
      {d.mayChange && (open
        ? <HeatForm dog={d.name} busy={c.busy} onCancel={() => setOpen(false)} onSave={(v) => void c.run(() => api.addHeat(d.id, v), "Heat saved.").then((ok) => { if (ok) setOpen(false); })} />
        : <p className="row-actions"><button type="button" className="btn-line" onClick={() => setOpen(true)}>Add a heat</button></p>)}
    </Section>
  );
}

function HeatRow({ h, mayChange, busy, onStep }: { h: StaffHeat; mayChange: boolean; busy: boolean; onStep: (s: "seen" | "remove") => void }) {
  const [sure, setSure] = useState(false);
  return (
    <li>
      <p className="sent-head"><strong>First signs {shortDate(h.on)}</strong>{!h.seen && <> <span className="tag">To look at</span></>}</p>
      <p className="sent-meta">{h.byStaff ? "Added by staff" : `Marked by ${h.byHandler ?? "a handler"}`}{h.signs.length > 0 && ` · ${h.signs.join(", ")}`}</p>
      {h.note && <p className="sent-note">{h.note}</p>}
      {mayChange && (
        <div className="row-actions">
          {!sure && !h.seen && <button type="button" className="btn-line" disabled={busy} onClick={() => onStep("seen")}>I&rsquo;ve seen it<span className="sr-only">: first signs {shortDate(h.on)}</span></button>}
          {!sure && <button type="button" className="link-btn" disabled={busy} onClick={() => setSure(true)}>Take it off<span className="sr-only">: first signs {shortDate(h.on)}</span></button>}
          {sure && (
            <>
              {!h.byStaff && <p className="hint">It comes off the handler&rsquo;s page too, and can&rsquo;t be put back.</p>}
              <button type="button" className="btn-stop" disabled={busy} onClick={() => onStep("remove")}>Yes, take it off</button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

// ── family ───────────────────────────────────────────────────────────────────

/** One relative. Its name opens that dog's page. note: what a DNA report adds, in words. */
function Kin({ d, what, note }: { d: DogFacts | null; what: string; note?: string | null }) {
  if (!d) return <span className="kin unknown"><strong>Not recorded</strong><span>{what}</span></span>;
  return <a className="kin cut" href={`/service-dog/dogs/${d.id}`} onClick={onLink}><strong>{d.name}</strong><span>{[what, d.status].filter(Boolean).join(" · ")}</span>{note && <span>{note}</span>}</a>;
}
/** Whether this dog's own report confirms a parent, and whether that parent has a report. */
function parentNote(d: DogProfile, k: "father" | "mother", p: DogParent | null): string | null {
  const said = d.dna?.staff?.[k], own = p && d.familyDna.onFile.includes(p.id) ? "DNA on file" : null;
  return [said === "Confirmed" ? "Confirmed by DNA" : said === "Does not match" ? "DNA does not match" : null, own].filter(Boolean).join(" · ") || null;
}
const Side = ({ p, what, note }: { p: DogParent | null; what: "Father" | "Mother"; note: string | null }) => (
  <div className="tree-side">
    {p && (p.sire || p.dam) && <><div className="tree-top"><Kin d={p.sire} what="Grandfather" /><Kin d={p.dam} what="Grandmother" /></div><div className="tree-line" aria-hidden="true" /></>}
    <Kin d={p} what={what} note={note} />
  </div>
);

function Relatives({ title, rows, dna }: { title: string; rows: { d: DogFacts; what: string }[]; dna: string[] }) {
  if (!rows.length) return null;
  return (
    <>
      <h3>{title} ({rows.length})</h3>
      <FirstRows rows={rows} what="dogs">{(shown) => <ul className="kin-list">{shown.map((r) => <li key={r.d.id}><Kin d={r.d} what={r.what} note={dna.includes(r.d.id) ? "DNA on file" : null} /></li>)}</ul>}</FirstRows>
    </>
  );
}

const pup = (d: DogFacts, son: string, daughter: string, either: string) => (d.sex === "Male" ? son : d.sex === "Female" ? daughter : either);
function Family({ d, onDog }: { d: DogProfile; onDog: (d: DogProfile) => void }) {
  const f = d.family;
  const [open, setOpen] = useState(false);
  const c = useChange(onDog);
  const known = f.sire || f.dam;
  return (
    <Section id="family" title="Family" hint={f.litter ? `${f.litter.name}${f.litter.bornOn ? `, born ${shortDate(f.litter.bornOn)}` : ""}. Pick a dog to open its page.` : undefined}>
      {known ? (
        <div className="tree" role="group" aria-label={`Parents and grandparents of ${d.name}`}>
          <div className="tree-sides"><Side p={f.sire} what="Father" note={parentNote(d, "father", f.sire)} /><Side p={f.dam} what="Mother" note={parentNote(d, "mother", f.dam)} /></div>
          <div className="tree-join" aria-hidden="true" /><div className="tree-line" aria-hidden="true" />
          <div className="tree-me"><span className="kin me"><strong>{d.name}</strong><span>This dog{d.dna && " · DNA on file"}</span></span></div>
        </div>
      ) : <p className="empty">The parents aren&rsquo;t recorded yet.</p>}
      <Relatives title="Brothers and sisters" dna={d.familyDna.onFile} rows={f.siblings.map((s) => ({ d: s, what: `${pup(s, "Brother", "Sister", "Sibling")}: ${KIN_WORDS[s.kin].toLowerCase()}` }))} />
      <Relatives title="Puppies" dna={d.familyDna.onFile} rows={f.puppies.map((p) => ({ d: p, what: `${pup(p, "Son", "Daughter", "Puppy")}${p.withName ? ` with ${p.withName}` : ""}` }))} />
      <Relatives title="Grandpuppies" dna={d.familyDna.onFile} rows={f.grandpuppies.map((p) => ({ d: p, what: pup(p, "Grandson", "Granddaughter", "Grandpuppy") }))} />
      {c.said}
      {d.mayChange && (open
        ? <Parents d={d} family={f} busy={c.busy} onCancel={() => setOpen(false)} onSave={(v) => void c.run(() => api.dogParents(d.id, v), "Parents saved.").then((ok) => { if (ok) setOpen(false); })} />
        : <p className="row-actions"><button type="button" className="btn-line" onClick={() => setOpen(true)}>{known ? "Change the parents" : "Add the parents"}</button></p>)}
    </Section>
  );
}

function Parents({ d, family, busy, onSave, onCancel }: { d: DogProfile; family: DogFamily; busy: boolean; onSave: (v: { sire: string | null; dam: string | null }) => void; onCancel: () => void }) {
  const id = useId();
  const { data, err, retry } = useData(api.dogs, "dogs-for-parents");
  const [sire, setSire] = useState(family.sire?.id ?? ""), [dam, setDam] = useState(family.dam?.id ?? "");
  const litter = family.siblings.filter((s) => s.kin === "littermate");
  const mine = new Set([d.id, ...litter.map((s) => s.id)]);
  const pick = (label: string, value: string, set: (v: string) => void, not: "Male" | "Female") => (
    <div className="field">
      <label htmlFor={`${id}-${label}`}>{label}</label>
      <select id={`${id}-${label}`} value={value} onChange={(e) => set(e.target.value)}>
        <option value="">Not known</option>
        {data!.dogs.filter((x) => x.sex !== not && !mine.has(x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}{x.bornOn ? `, born ${x.bornOn.slice(0, 4)}` : ""}</option>)}
      </select>
    </div>
  );
  if (err) return <LoadError err={err} retry={retry} />;
  if (!data) return <p className="empty">Loading the dogs…</p>;
  return (
    <form className="stack" aria-label={`Parents of ${d.name}`} onSubmit={(e: FormEvent) => { e.preventDefault(); onSave({ sire: sire || null, dam: dam || null }); }}>
      {litter.length > 0 && <p>This is saved for the whole litter: {[d.name, ...litter.map((s) => s.name)].join(", ")}.</p>}
      {pick("Father", sire, setSire, "Female")}
      {pick("Mother", dam, setDam, "Male")}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save parents"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
      <p className="hint">Only dogs already in Salesforce are in these lists.</p>
    </form>
  );
}

// ── DNA ──────────────────────────────────────────────────────────────────────

function Dna({ d, onDog }: { d: DogProfile; onDog: (d: DogProfile) => void }) {
  const [step, setStep] = useState<"edit" | "remove" | null>(null);
  const c = useChange(onDog);
  const close = (ok: boolean) => { if (ok) setStep(null); };
  const wrong = [d.dna?.staff?.father === "Does not match" && "father", d.dna?.staff?.mother === "Does not match" && "mother"].filter(Boolean).join(" or ");
  return (
    <Section id="dna" title="DNA" hint="Typed from the lab's report. The parents' own reports show beside it when they have one.">
      {wrong && <p className="notice-plain">The report doesn&rsquo;t match the {wrong} on record. Check the family tree above.</p>}
      {step !== "edit" && (d.dna ? <DnaReport d={d.dna} family={d.familyDna} name={d.name} /> : <p className="empty">No DNA report is typed in yet.</p>)}
      {c.said}
      {d.mayChange && step === null && (
        <div className="row-actions">
          <button type="button" className="btn-line" onClick={() => setStep("edit")}>{d.dna ? "Change the report" : "Add a DNA report"}</button>
          {d.dna && <button type="button" className="link-btn" onClick={() => setStep("remove")}>Take it off</button>}
        </div>
      )}
      {step === "edit" && <DnaForm was={d.dna} dog={d.name} father={d.family.sire?.name ?? null} mother={d.family.dam?.name ?? null} busy={c.busy} onCancel={() => setStep(null)} onSave={(v) => void c.run(() => api.saveDogDna(d.id, v), "DNA report saved.").then(close)} />}
      {step === "remove" && (
        <div className="row-actions">
          <p className="hint">It comes off the handler&rsquo;s page too, and can&rsquo;t be put back. The file they sent stays.</p>
          <button type="button" className="btn-stop" disabled={c.busy} onClick={() => void c.run(() => api.removeDogDna(d.id), "Taken off.").then(close)}>Yes, take it off</button>
          <button type="button" className="btn-line" disabled={c.busy} onClick={() => setStep(null)}>Keep it</button>
        </div>
      )}
    </Section>
  );
}

// ── papers ───────────────────────────────────────────────────────────────────

const GROUPS: { id: string; title: string; kinds: string[] | null; none: string }[] = [
  { id: "labs", title: "Lab results", kinds: ["Lab result"], none: "No lab results sent yet." },
  { id: "shots", title: "Shots and licenses", kinds: ["Vaccination record", "License or registration"], none: "No shot records or licenses sent yet." },
  { id: "travel", title: "Travel papers", kinds: ["Travel form"], none: "No travel papers sent yet." },
  { id: "other", title: "Other records", kinds: null, none: "" },
];
function Papers({ papers }: { papers: StaffPaper[] }) {
  const named = GROUPS.flatMap((g) => g.kinds ?? []);
  return (
    <>
      {GROUPS.map((g) => {
        const rows = papers.filter((p) => (g.kinds ? g.kinds.includes(p.category) : !named.includes(p.category)));
        if (!g.kinds && !rows.length) return null;
        return (
          <Section key={g.id} id={g.id} title={g.title} count={rows.length} hint={g.id === "labs" ? "What the handler read from the paper, with the range printed on it." : undefined}>
            {rows.length === 0 ? <p className="empty">{g.none}</p> : <FirstRows rows={rows} what="records">{(shown) => <ul className="sent">{shown.map((p) => <Paper key={p.id} p={p} papers={rows} />)}</ul>}</FirstRows>}
          </Section>
        );
      })}
    </>
  );
}

function Paper({ p, papers }: { p: StaffPaper; papers: StaffPaper[] }) {
  const title = p.dueFor ? `${p.category}: ${p.dueFor}` : p.category;
  return (
    <li>
      <p className="sent-head"><strong>{title}</strong>{p.date && ` · ${shortDate(p.date)}`}</p>
      <p className="sent-meta">
        {p.handlerName && `Sent by ${p.handlerName}`}{p.dueOn && ` · ${p.dueOn < todayEt() ? "was due" : "next due"} ${shortDate(p.dueOn)}`}
        {p.fileUrl && <> · <a className="link-btn" href={p.fileUrl} target="_blank" rel="noopener noreferrer">Open in Salesforce<span className="sr-only"> ({title}, opens in a new tab)</span></a></>}
      </p>
      {p.note && <p className="sent-note">{p.note}</p>}
      {p.category === "Lab result" && (p.tests.length > 0
        ? <LabLines lines={p.tests} date={p.date} papers={papers.map((x) => ({ date: x.date, lines: x.tests }))} whose="dog" caption={`Lab result${p.date ? `, ${shortDate(p.date)}` : ""}`} />
        : <p className="sent-meta">The results aren&rsquo;t filled in yet.</p>)}
    </li>
  );
}
