import { useEffect, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import { COMMON_TESTS, heatKeys, paperKeys, type MemberDogHealth, type MemberHeat, type MemberPaper } from "../lib/dog-health";
import type { HandlerInfo } from "../lib/handler";
import type { LabLine } from "../lib/labs";
import { shortDate, todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { DnaReport } from "../components/DnaReport";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { HeatForm, HeatKey, HeatMonths, HeatStrip, dogError, heatWhy, heatWords } from "../components/HeatForm";
import { LabLines } from "../components/LabLines";
import { memberApi, memberError } from "./api";
import { LabRows, checkedLines, typed, useLabReader } from "./LabForm";
import { Message, OutLink, useAction, useMemberRead } from "./parts";

type Dog = MemberDogHealth["dogs"][number];
type Change = (work: () => Promise<MemberDogHealth>, done: string, then?: () => void) => void;

/**
 * "Health and travel", reached from My dog: heats for a female dog, lab results with the range on the paper, what a DNA report
 * says, shots and licenses, and travel papers. Files are added with My dog's record form. Nothing here says what a result means.
 */
export function DogHealthPage({ info, onEnd }: { info: HandlerInfo | null; onEnd: (why: string) => void }) {
  if (!info) return <><h1>Health and travel</h1><p className="empty">Loading…</p></>;
  if (!info.handler) {
    return (
      <>
        <h1>Health and travel</h1>
        <p className="notice-plain">This page is for service dog handlers. It opens once your dog is placed with you. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      </>
    );
  }
  return <Loaded onEnd={onEnd} />;
}

function Loaded({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.dogHealth, onEnd);
  const [d, setD] = useState<MemberDogHealth | null>(null);
  useEffect(() => { if (r.data) setD(r.data); }, [r.data]);
  const [at, setAt] = useState(0);
  const a = useAction(dogError(memberError));
  const change: Change = (work, done, then) => void a.run(async () => { setD(await work()); then?.(); }, done);
  const dog = d?.dogs[at] ?? d?.dogs[0];
  return (
    <>
      <h1>Health and travel</h1>
      {r.problem && !d && <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {!d && !r.problem && <p className="empty">Loading…</p>}
      {d && d.dogs.length > 1 && (
        <Filter label="Dog" wrap>
          {d.dogs.map((x, i) => <button key={`${x.name}-${i}`} type="button" className="chip" aria-pressed={x === dog} onClick={() => { a.setMsg(null); setAt(i); }}>{x.name}</button>)}
        </Filter>
      )}
      <Message msg={a.msg} near />
      {dog && (
        <div key={at}>
          {!dog.male && <Heat dog={dog} busy={a.busy} change={change} />}
          <Labs papers={dog.papers.filter((p) => p.category === "Lab result")} busy={a.busy} change={change} />
          <Dna dog={dog} />
          <Shots papers={dog.papers.filter((p) => p.category === "Vaccination record" || p.category === "License or registration")} />
          <Travel dog={dog} />
        </div>
      )}
    </>
  );
}

const AddRecord = ({ children }: { children: string }) => <p className="row-actions"><a className="btn-line" href="/member/dog#record-h" onClick={onLink}>{children}</a></p>;
const FileLink = ({ p }: { p: MemberPaper }) => <OutLink className="link-btn" href={fileUrl(p)}>Open the file<span className="sr-only">: {p.dueFor ?? p.category}</span></OutLink>;

// ── heats ────────────────────────────────────────────────────────────────────

function Heat({ dog, busy, change }: { dog: Dog; busy: boolean; change: Change }) {
  const [open, setOpen] = useState(false);
  const days = dog.heats.map((h) => h.on), why = heatWhy(days), keys = heatKeys(dog.heats);
  return (
    <section className="panel" aria-labelledby="heat-h">
      <div className="panel-head"><h2 id="heat-h">{dog.name}&rsquo;s heats</h2></div>
      <p className="heat-now"><strong>{heatWords(days)}</strong></p>
      {why && <p className="hint">{why}</p>}
      {days.length > 0 && <><HeatMonths /><HeatStrip days={days} /><HeatKey /></>}
      {open
        ? <HeatForm dog={dog.name} busy={busy} onCancel={() => setOpen(false)} onSave={(v) => change(() => memberApi.markHeat({ dog: dog.ref, ...v }), "Saved. WCF staff can see it too.", () => setOpen(false))} />
        : <p className="row-actions"><button type="button" className="btn-red" onClick={() => setOpen(true)}>Mark the first signs</button></p>}
      {dog.heats.length > 0 && (
        <FirstRows rows={dog.heats} what="heats" first={6}>
          {(shown) => (
            <ul className="sent">
              {shown.map((h, i) => <HeatRow key={keys[i]} h={h} dog={dog.name} busy={busy} change={change} />)}
            </ul>
          )}
        </FirstRows>
      )}
      <p className="hint after">Worried about how your dog is doing? Call your vet.</p>
    </section>
  );
}

/** One heat. Whoever marked it can put it right or take it off at any time. */
function HeatRow({ h, dog, busy, change }: { h: MemberHeat; dog: string; busy: boolean; change: Change }) {
  const [step, setStep] = useState<"change" | "remove" | null>(null);
  const close = () => setStep(null), which = <span className="sr-only">: first signs {shortDate(h.on)}</span>;
  if (step === "change")
    return <li><HeatForm dog={dog} was={h} busy={busy} onCancel={close} onSave={(v) => change(() => memberApi.changeHeat({ heat: h.ref, ...v }), "Changed. WCF staff can see it too.", close)} /></li>;
  return (
    <li>
      <p className="sent-head"><strong>First signs {shortDate(h.on)}</strong></p>
      {(h.signs.length > 0 || !h.mine) && <p className="sent-meta">{h.mine ? h.signs.join(", ") : "Marked by WCF or another handler"}</p>}
      {h.note && <p className="sent-note">{h.note}</p>}
      {h.mine && step === null && (
        <div className="row-actions">
          <button type="button" className="link-btn" disabled={busy} onClick={() => setStep("change")}>Change it{which}</button>
          <button type="button" className="link-btn" disabled={busy} onClick={() => setStep("remove")}>Take it off{which}</button>
        </div>
      )}
      {step === "remove" && (
        <div className="row-actions">
          <p className="hint">It comes off WCF&rsquo;s page too, and can&rsquo;t be put back.</p>
          <button type="button" className="btn-stop" disabled={busy} onClick={() => change(() => memberApi.removeHeat(h.ref), "Taken off.", close)}>Yes, take it off</button>
          <button type="button" className="btn-line" disabled={busy} onClick={close}>Keep it</button>
        </div>
      )}
    </li>
  );
}

// ── lab results ──────────────────────────────────────────────────────────────

const fileUrl = (p: MemberPaper) => `/api/member/handler/uploads/${encodeURIComponent(p.ref)}/file`;
/** The paper they already sent, back on this device to be read here. */
async function paperFile(p: MemberPaper): Promise<Blob> {
  const r = await fetch(fileUrl(p), { credentials: "same-origin" });
  if (!r.ok) throw new Error("file");
  return r.blob();
}

function Labs({ papers, busy, change }: { papers: MemberPaper[]; busy: boolean; change: Change }) {
  // Which lab result's tests are being typed, by the row's name: its ref is new every time the page is read again.
  const [open, setOpen] = useState<string | null>(null);
  const keys = paperKeys(papers), dated = papers.map((p) => ({ date: p.date, lines: p.tests }));
  return (
    <section className="panel" aria-labelledby="labs-h">
      <div className="panel-head"><h2 id="labs-h">Lab results</h2></div>
      <p className="hint">Add the paper on My dog, then read it in here. The app shows the range on the paper. It doesn&rsquo;t say what a result means: ask your vet.</p>
      {papers.length === 0 ? <p className="empty">No lab results yet.</p> : (
        <FirstRows rows={papers} what="lab results" first={6}>
          {(shown) => (
            <ul className="sent">
              {shown.map((p, i) => {
                const day = p.date ? shortDate(p.date) : p.fileName;
                return (
                  <li key={keys[i]}>
                    <p className="sent-head"><strong>{day}</strong> · <FileLink p={p} /></p>
                    {open === keys[i] ? (
                      <TestsForm paper={p} day={day} busy={busy} onCancel={() => setOpen(null)} onSave={(tests) => change(() => memberApi.labTests(p.ref, tests), "Saved.", () => setOpen(null))} />
                    ) : (
                      <>
                        {p.tests.length > 0 && <LabLines lines={p.tests} date={p.date} papers={dated} whose="dog" caption={`Lab result, ${day}`} />}
                        <p className="row-actions"><button type="button" className={p.tests.length ? "link-btn" : "btn-line"} onClick={() => setOpen(keys[i])}>{p.tests.length ? "Change the results" : "Add the results"}<span className="sr-only">, {day}</span></button></p>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </FirstRows>
      )}
      <AddRecord>Add a lab result</AddRecord>
    </section>
  );
}

function TestsForm({ paper, day, busy, onSave, onCancel }: { paper: MemberPaper; day: string; busy: boolean; onSave: (t: LabLine[]) => void; onCancel: () => void }) {
  const [rows, setRows] = useState(() => typed(paper.tests));
  const [problem, setProblem] = useState<string | null>(null);
  const reader = useLabReader((r) => setRows(typed(r.lines)));
  const save = (e: FormEvent) => {
    e.preventDefault();
    const r = checkedLines(rows);
    if ("problem" in r) return setProblem(r.problem);
    setProblem(null);
    onSave(r.lines);
  };
  return (
    <form className="lab-form" onSubmit={save} aria-label={`Results, ${day}`}>
      <p className="row-actions"><button type="button" className="btn-line" disabled={busy || reader.reading} onClick={() => void reader.read(() => paperFile(paper))}>Read the paper for me</button></p>
      <p className="hint">It&rsquo;s read on this device. {paper.tests.length > 0 ? "What it finds replaces the rows below." : "Or type the rows yourself."}</p>
      {reader.note}
      <LabRows rows={rows} whose="dog" extra={COMMON_TESTS} onChange={setRows} />
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy || reader.reading}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

// ── DNA ──────────────────────────────────────────────────────────────────────

function Dna({ dog }: { dog: Dog }) {
  const papers = dog.papers.filter((p) => p.category === "DNA report");
  return (
    <section className="panel" aria-labelledby="dna-h">
      <div className="panel-head"><h2 id="dna-h">DNA</h2></div>
      {dog.dna ? <DnaReport d={dog.dna} /> : <p className="empty">{papers.length ? `WCF hasn’t added what ${dog.name}’s report says yet.` : "No DNA report yet."}</p>}
      {papers.length > 0 && <PaperRows papers={papers} />}
      <AddRecord>Add a DNA report</AddRecord>
    </section>
  );
}

// ── shots, licenses and travel ───────────────────────────────────────────────

function PaperRows({ papers }: { papers: MemberPaper[] }) {
  return (
    <FirstRows rows={papers} what="records">
      {(shown) => (
        <ul className="sent">
          {shown.map((p, i) => (
            <li key={`${p.fileName}-${i}`}>
              <p className="sent-head"><strong>{p.dueFor ?? p.category}</strong>{p.date && ` · ${shortDate(p.date)}`} · <FileLink p={p} /></p>
              <p className="sent-meta">{p.dueFor && p.category}{p.dueFor && p.dueOn && " · "}{p.dueOn && `${p.dueOn < todayEt() ? "Was due" : "Next due"} ${shortDate(p.dueOn)}`}</p>
            </li>
          ))}
        </ul>
      )}
    </FirstRows>
  );
}

function Shots({ papers }: { papers: MemberPaper[] }) {
  return (
    <section className="panel" aria-labelledby="shots-h">
      <div className="panel-head"><h2 id="shots-h">Shots and licenses</h2></div>
      {papers.length === 0 ? <p className="empty">No shot records or licenses yet.</p> : <PaperRows papers={papers} />}
      <AddRecord>Add a shot record or license</AddRecord>
    </section>
  );
}

// The forms and what they ask for, read on transportation.gov and cdc.gov on Dec 24 2026.
const DOT_FORM = "https://www.transportation.gov/sites/dot.gov/files/2024-09/Service%20Animal%20-%20Air%20Transportation%20Form%20FINAL%209.20.24.pdf";
const DOT_RELIEF = "https://www.transportation.gov/individuals/aviation-consumer-protection/service-animals/Relief_Form";
const CDC_DOGS = "https://www.cdc.gov/importation/dogs/dog-import-form-instructions.html";

function Travel({ dog }: { dog: Dog }) {
  const forms = dog.papers.filter((p) => p.category === "Travel form");
  // The newest rabies record that says when the next one is due: the DOT form asks for both.
  const rabies = dog.papers.filter((p) => p.category === "Vaccination record" && /rabies/i.test(p.dueFor ?? "")).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0];
  return (
    <section className="panel" aria-labelledby="travel-h">
      <div className="panel-head"><h2 id="travel-h">Travel papers</h2></div>
      <h3>Flying in the U.S.</h3>
      <p>Airlines can ask for the U.S. Department of Transportation&rsquo;s service animal form. Check with your airline when you book, because they set how early they need it.</p>
      <p>Have these ready:</p>
      <ul>
        <li>Your name, phone and email</li>
        <li>{dog.name}&rsquo;s weight and a description</li>
        <li>The date of the rabies shot and when it runs out.{rabies ? <> Your record says {rabies.date ? shortDate(rabies.date) : "no date"}{rabies.dueOn && <>, next due {shortDate(rabies.dueOn)}</>}. <FileLink p={rabies} /></> : " You haven't added a rabies record here."}</li>
        <li>Your vet&rsquo;s name and phone</li>
        <li>The name and phone of who trained {dog.name}</li>
      </ul>
      <p>You sign it yourself, and it has to be true.</p>
      <p className="row-actions">
        <OutLink className="btn-line" href={DOT_FORM}>Service animal form (PDF)</OutLink>
        <OutLink className="btn-line" href={DOT_RELIEF}>Form for flights of 8 hours or more</OutLink>
      </p>
      <h3>Leaving the U.S.</h3>
      <p>Each country has its own rules, and the CDC has rules for bringing a dog back into the U.S. Check both before you book. <OutLink className="go" href={CDC_DOGS}>CDC dog import form</OutLink></p>
      <h3>Your copies</h3>
      {forms.length === 0 ? <p className="empty">No travel papers yet.</p> : <PaperRows papers={forms} />}
      <AddRecord>Add a travel paper</AddRecord>
    </section>
  );
}
