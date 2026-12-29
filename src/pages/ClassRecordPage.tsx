import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { FeelTag, StageTag } from "../components/ClassRecordParts";
import { LoadError } from "../components/LoadError";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import {
  FEELS, HAPPENED, PART_LABEL, REC_MAX as MAX, WAYS, cameOf, clockMinutes, clockText, happenedTag, missing, nightName, partText, sameCount, wayLabel,
  type AppSays, type Check, type ClassRecord, type RecordChange, type RecordDetail, type RecordInput,
} from "../lib/class-records";
import { recordErrorText, recordsApi } from "../lib/class-records-api";
import { longDay, shortDate } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";

/** One class night (Seth and A.J., Dec 29 2026): the form for whoever taught it, then the record, its two checks and everything that changed. */
export function ClassRecordPage({ cohort, week, again }: { cohort: string; week: number; again: number }) {
  const { data, err, retry } = useData(() => recordsApi.one(cohort, { week, again }), `${cohort}/${week}/${again}`, { text: recordErrorText });
  const [now, setNow] = useState<RecordDetail | null>(null), [said, setSaid] = useState<string | null>(null), [fixing, setFixing] = useState(false);
  const d = now ?? data, r = d?.record ?? null;
  const saved = (x: RecordDetail, words: string) => { setNow(x); setSaid(words); setFixing(false); window.scrollTo({ top: 0 }); };
  return (
    <>
      <div className="page-head">
        <h1>{nightName({ week, again })}</h1>
        <p className="fresh">{d ? `${d.cohort.name} · ${d.night.sessionId}` : "Class record"}</p>
      </div>
      {err && !d && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      <Said text={said} />
      {d && !r && !d.can.file && <div className="panel"><p>This class is planned for {longDay(d.night.date) || "a day that isn’t set yet"}. Its record can be filed from that day on.</p></div>}
      {d && !r && d.can.file && (
        <Section id="cr-file" title="What happened" hint={d.night.due ? `Due ${longDay(d.night.due)}. It takes about five minutes.` : undefined}>
          <RecordForm d={d} submit="File the record" run={(f) => recordsApi.file(cohort, { week, again }, f)} onDone={(x) => saved(x, "The record is filed. Two other people check it next.")} />
        </Section>
      )}
      {d && r && (
        <>
          {r.back && !fixing && <div className="error" role="note"><p><strong>Sent back by {r.back.name}, {shortDate(r.back.on)}.</strong> {r.back.note}</p></div>}
          <Section id="cr-record" title="What happened">
            <p className="cr-top"><StageTag stage={d.night.stage} /> <FeelTag feel={r.feel} /></p>
            {fixing ? (
              <RecordForm d={d} was={r} submit="Save the correction" run={(f, why) => recordsApi.change(r.id, r.seen, why, f)} onDone={(x) => saved(x, "Saved. What it said before is kept under What changed, and the checks start again.")} onCancel={() => setFixing(false)} />
            ) : (
              <>
                <Facts d={d} r={r} />
                {d.can.change && <p><button type="button" className={r.back ? "btn-red" : "btn-line"} onClick={() => { setSaid(null); setFixing(true); }}>Correct this record</button></p>}
              </>
            )}
          </Section>
          {!fixing && <Checks key={r.seen} d={d} r={r} onDone={saved} />}
          {d.changes.length > 0 && <Changes rows={d.changes} />}
        </>
      )}
    </>
  );
}

function Facts({ d, r }: { d: RecordDetail; r: ClassRecord }) {
  const cancelled = r.happened === "cancelled", planned = [longDay(d.planned.date), clockText(d.planned.at)].filter(Boolean).join(", ");
  const facts: [string, ReactNode][] = [
    ["What happened", happenedTag(r.happened)], ["Planned", planned || "Held in place of a missed class"],
    ...(cancelled ? [] : [
      ["Held", `${longDay(r.heldOn)}, ${clockText(r.start)} to ${clockText(r.end)}`], ["Teaching time", `${r.minutes} minutes`], ["Where", wayLabel(r.way)],
      ["People there", `${r.present} of ${r.expected} expected, ${(r.expected ?? 0) - (r.present ?? 0)} missing`],
      ["Slides in the app", r.slides && r.deck ? `${r.deck.title ?? "This week’s slides"} (${r.deck.number}, saved ${shortDate(r.deck.on)})` : "Not ticked as used"], ["Other materials", r.materials ?? "None"],
    ] satisfies [string, ReactNode][]),
    ["Handed to the safety lead", r.handoff ? "Yes, something was" : "No"], ["Taught by", r.taught], ["Filed", `${shortDate(r.filedOn)}${r.filedBy ? `, signed in as ${r.filedBy}` : ""}`],
  ];
  const words: [string, string | null][] = [["What was covered", r.covered], ["How it went", r.went], ["What they were asked to do next", r.assignment], ["Out of the ordinary", r.off]];
  return (
    <>
      <dl className="facts dates">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {words.filter(([, v]) => v).map(([k, v]) => <div key={k}><h3>{k}</h3><p className="cr-words">{v}</p></div>)}
    </>
  );
}

/** What the app's own attendance says, in words. */
function appWords(a: AppSays): string {
  if (!a.people) return "The app has no attendance for this day.";
  const { part } = a.people;
  return `The app’s attendance: ${cameOf(a.people)} of ${a.expected} came${part ? `, ${part} of them for part of it` : ""}.`;
}

// ── the form ─────────────────────────────────────────────────────────────────

type Typed = Record<"heldOn" | "start" | "end" | "minutes" | "expected" | "present" | "covered" | "materials" | "assignment" | "went" | "off" | "taught" | "why", string>;
const text = (s: string): string | null => s.trim() || null;
const number = (s: string): number | null => (/^\d{1,4}$/.test(s.trim()) ? Number(s) : null);

function RecordForm({ d, was, submit, run, onDone, onCancel }: {
  d: RecordDetail; was?: ClassRecord; submit: string; run: (f: RecordInput, why: string) => Promise<RecordDetail>; onDone: (x: RecordDetail) => void; onCancel?: () => void;
}) {
  const base = useId(), box = useRef<HTMLFormElement>(null), { app } = d;
  const [happened, setHappened] = useState(was?.happened ?? null), [way, setWay] = useState(was?.way ?? null), [feel, setFeel] = useState(was?.feel ?? null);
  const [slides, setSlides] = useState(was?.slides ?? false), [handoff, setHandoff] = useState(was?.handoff ?? false);
  const s = (n: string | number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const [v, setV] = useState<Typed>({
    // The counts start as the app's own once there are any. The times never do: people join early and leave late.
    heldOn: was ? s(was.heldOn) : s(d.planned.date), start: s(was?.start), end: s(was?.end), minutes: s(was?.minutes), expected: was ? s(was.expected) : app.people ? s(app.expected) : "", present: was ? s(was.present) : s(app.people && cameOf(app.people)),
    covered: s(was?.covered), materials: s(was?.materials), assignment: s(was?.assignment), went: s(was?.went), off: s(was?.off), taught: was ? s(was.taught) : s(d.signer), why: "",
  });
  const [err, setErr] = useState<{ field: string; text: string } | null>(null), [busy, setBusy] = useState(false);
  const id = (k: string) => `${base}-${k}`, set = (k: keyof Typed) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const long = clockMinutes(v.start, v.end), minutes = v.minutes || (long && long > 0 ? String(long) : ""), held = happened !== "cancelled";
  const wrong = (k: string) => (err?.field === k ? { "aria-invalid": true as const, "aria-describedby": id("err") } : {});
  const stop = (field: string, words: string) => { setErr({ field, text: words }); window.requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-field="${field}"]`)?.focus()); };

  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (!happened) return stop("happened", "Say whether the class was held.");
    const on = <T,>(x: T) => (held ? x : null);
    const f: RecordInput = {
      happened, heldOn: on(text(v.heldOn)), start: on(text(v.start)), end: on(text(v.end)), minutes: on(number(minutes)), way: on(way), expected: on(number(v.expected)), present: on(number(v.present)), covered: on(text(v.covered)),
      slides: held && slides, materials: on(text(v.materials)), assignment: on(text(v.assignment)), feel: on(feel), went: on(text(v.went)), off: text(v.off), handoff, taught: v.taught.trim(),
    };
    const no = missing(f, d.planned.date, d.today);
    if (no) return stop(no.field, no.text);
    if (was && !text(v.why)) return stop("why", "Say why you are changing the record.");
    setErr(null);
    setBusy(true);
    try {
      onDone(await run(f, v.why.trim()));
    } catch (x) {
      setErr({ field: "", text: recordErrorText(x) });
      setBusy(false);
    }
  };
  const input = (k: keyof Typed, label: string, type: "date" | "time" | "text" | "number", hint?: ReactNode, optional = false) => (
    <div className="field">
      <label htmlFor={id(k)}>{label}{optional && <span className="opt"> (optional)</span>}</label>
      {hint && <p className="hint" id={id(`${k}-h`)}>{hint}</p>}
      <input id={id(k)} data-field={k} type={type === "number" ? "text" : type} inputMode={type === "number" ? "numeric" : undefined} maxLength={k === "taught" || k === "materials" || k === "why" ? MAX[k] : type === "number" ? 4 : undefined} max={type === "date" ? d.today : undefined}
        autoComplete={k === "taught" ? "name" : "off"} value={k === "minutes" ? minutes : v[k]} onChange={set(k)} aria-describedby={hint ? id(`${k}-h`) : undefined} {...wrong(k)} />
    </div>
  );
  const area = (k: "covered" | "assignment" | "went" | "off", label: string, rows: number, hint?: string, optional = false) => (
    <div className="field">
      <label htmlFor={id(k)}>{label}{optional && <span className="opt"> (optional)</span>}</label>
      {hint && <p className="hint" id={id(`${k}-h`)}>{hint}</p>}
      <textarea id={id(k)} data-field={k} rows={rows} maxLength={MAX[k]} value={v[k]} onChange={set(k)} aria-describedby={hint ? id(`${k}-h`) : undefined} {...wrong(k)} />
    </div>
  );
  const pick = <T extends string>(k: string, legend: string, all: readonly { key: T; label: string }[], value: T | null, choose: (x: T) => void, look?: (x: T) => string) => (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="radios">
        {all.map((o, i) => (
          <label key={o.key} className={look?.(o.key)}><input type="radio" name={id(k)} data-field={i === 0 ? k : undefined} checked={value === o.key} onChange={() => choose(o.key)} {...wrong(k)} /><span>{o.label}</span></label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <form ref={box} className="stack cr-form" onSubmit={(e) => void go(e)} onChange={() => setErr(null)} noValidate>
      <div className="notice-plain">
        <p><strong>Write about the class, never about a person in it.</strong> Anything about one person goes in Class notes.</p>
        <p><a className="link-btn" href={`/resiliency/notes?cohort=${encodeURIComponent(d.cohort.id)}`} onClick={onLink}>Open Class notes</a></p>
      </div>
      {pick("happened", "Was the class held?", HAPPENED, happened, setHappened)}
      {held && (
        <>
          <div className="cr-two">{input("heldOn", "Day it was held", "date")}{input("start", "Started", "time")}{input("end", "Ended", "time")}{input("minutes", "Minutes of teaching", "number")}</div>
          {(app.start || d.planned.at) && <p className="hint">{d.planned.at && `Planned for ${clockText(d.planned.at)}. `}{app.start && `On Zoom, the first person joined at ${clockText(app.start)}${app.end ? ` and the last one left at ${clockText(app.end)}` : ""}.`} Minutes of teaching leaves out any break.</p>}
          {pick("way", "Where was it?", WAYS, way, setWay)}
          <div className="cr-two">{input("expected", "People expected", "number")}{input("present", "People there", "number")}</div>
          <p className="hint">Count everyone who came, for part of it too. {appWords(app)}{!was && app.people && " Change the numbers above if they are wrong."}</p>
          {area("covered", "What was covered", 4, "The topics and activities, and anything left for another week.")}
          <label className="check" htmlFor={id("slides")}><input id={id("slides")} type="checkbox" checked={slides} onChange={(e) => setSlides(e.target.checked)} /><span>This week&rsquo;s slides in the app were used</span></label>
          {input("materials", "Other materials", "text", "A handout, a video, another slide deck.", true)}
          {area("assignment", "What they were asked to do next", 2, undefined, true)}
          {pick("feel", "How did the class go?", FEELS, feel, setFeel, (k) => `cr-pick cr-${k}`)}
          {area("went", "In a few words", 3, "What worked, what didn’t, and what you would change next time.")}
        </>
      )}
      {area("off", held ? "Anything out of the ordinary" : "Why it was cancelled", 2, held ? "Started late, held on another day, cut short, sound trouble." : undefined, held && happened !== "part")}
      <div>
        <label className="check" htmlFor={id("hand")}><input id={id("hand")} type="checkbox" checked={handoff} onChange={(e) => setHandoff(e.target.checked)} aria-describedby={id("hand-h")} /><span>Something from this class went to the safety lead</span></label>
        <p className="hint" id={id("hand-h")}>Tick it only to say that it did. Never write here who it was or what it was about.</p>
      </div>
      {was && input("why", "Why are you changing the record?", "text")}
      {input("taught", held ? "Your name, as the one who taught it" : "Your name, as the one who was going to teach it", "text", "First and last name.")}
      {err && <p className="error" role="alert" id={id("err")}>{err.text}</p>}
      <p className="form-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : submit}</button>{onCancel && <button type="button" className="btn-line" onClick={onCancel}>Cancel</button>}</p>
    </form>
  );
}

// ── the two checks ───────────────────────────────────────────────────────────

const WHY = {
  role: "Someone with the Class planning role checks this.", yours: "You filed or changed this record, so someone else checks it.", counted: "You checked the attendance, so someone else does the review.",
} as const;

function Checks({ d, r, onDone }: { d: RecordDetail; r: ClassRecord; onDone: (x: RecordDetail, words: string) => void }) {
  const { stage } = d.night, cancelled = r.happened === "cancelled", [back, setBack] = useState(false);
  const line = (what: string, c: Check | null, waits: string) => (
    <li><strong>{what}</strong><span className="row-meta">{c ? `${c.name}, ${shortDate(c.on)}` : waits}</span>{c?.note && <span className="cr-words">{c.note}</span>}</li>
  );
  const same = sameCount(r, d.app);
  return (
    <Section id="cr-checks" title="Checks" hint="Two people other than whoever filed it. A check says the record is right. It doesn’t approve an invoice or a payment.">
      <ol className="rows cr-list cr-checks">
        {line("Attendance", r.counted, cancelled ? "Nothing to check: the class was cancelled" : stage === "back" ? "Waits for the fix" : "Not checked yet")}
        {line("Review", r.reviewed, stage === "counted" ? "Not reviewed yet" : "After the attendance")}
      </ol>
      {(d.can.count || d.can.review) && !back && (
        <CheckForm key={stage} signer={d.signer} which={d.can.count ? "count" : "review"} needsNote={d.can.count && !same} run={(name, note) => recordsApi.check(r.id, r.seen, d.can.count ? "count" : "review", name, note)}
          onDone={(x) => onDone(x, d.can.count ? "Attendance is checked. The review is next, by someone else." : "The record is reviewed.")}>
          {d.can.count ? (
            <>
              <p>The record says {r.present} of {r.expected} were there. {appWords(d.app)}</p>
              {!same && <p className="notice-plain">{d.app.people ? "Those aren’t the same." : "There is nothing in the app to hold it against."} Look at the Zoom report, or ask whoever taught it. Then say below where the right numbers come from, or send the record back.</p>}
            </>
          ) : <p>Read the whole record. Is it complete, and does it say what happened?</p>}
        </CheckForm>
      )}
      {!d.can.count && !d.can.review && d.can.why && (stage === "filed" || stage === "counted") && <p className="hint">{WHY[d.can.why]}</p>}
      {d.can.back && (back
        ? <CheckForm signer={d.signer} which="back" needsNote run={(name, fix) => recordsApi.back(r.id, r.seen, name, fix ?? "")} onDone={(x) => onDone(x, "Sent back. Whoever filed it sees what to fix.")} onCancel={() => setBack(false)} />
        : <p><button type="button" className="btn-line" onClick={() => setBack(true)}>Send it back for a fix</button></p>)}
    </Section>
  );
}

function CheckForm({ which, signer, needsNote, run, onDone, onCancel, children }: {
  signer: string | null; which: "count" | "review" | "back"; needsNote: boolean; run: (name: string, note: string | null) => Promise<RecordDetail>; onDone: (x: RecordDetail) => void; onCancel?: () => void; children?: ReactNode;
}) {
  const id = useId(), [name, setName] = useState(signer ?? ""), [note, setNote] = useState(""), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const go = async (e: FormEvent) => {
    e.preventDefault();
    if (needsNote && !note.trim()) return setErr(which === "back" ? "Say what needs fixing." : "Say where the right numbers come from.");
    if (!/\p{L}.*\p{L}/u.test(name)) return setErr("Type your own first and last name.");
    setErr(null);
    setBusy(true);
    try {
      onDone(await run(name.trim(), note.trim() || null));
    } catch (x) {
      setErr(recordErrorText(x));
      setBusy(false);
    }
  };
  return (
    <form className="stack cr-form" onSubmit={(e) => void go(e)} onChange={() => setErr(null)} noValidate>
      {children}
      <div className="field">
        <label htmlFor={`${id}-t`}>{which === "back" ? "What needs fixing" : which === "count" && needsNote ? "Where the right numbers come from" : "Note"}{!needsNote && <span className="opt"> (optional)</span>}</label>
        <p className="hint" id={`${id}-h`}>Never name anyone in the class.</p>
        <textarea id={`${id}-t`} rows={2} maxLength={MAX.note} value={note} onChange={(e) => setNote(e.target.value)} aria-describedby={`${id}-h`} />
      </div>
      <div className="field"><label htmlFor={`${id}-n`}>Your first and last name</label><input id={`${id}-n`} type="text" autoComplete="name" maxLength={MAX.name} value={name} onChange={(e) => setName(e.target.value)} /></div>
      {err && <p className="error" role="alert">{err}</p>}
      <p className="form-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : which === "back" ? "Send it back" : which === "count" ? "Attendance is right" : "Mark it reviewed"}</button>
        {onCancel && <button type="button" className="btn-line" onClick={onCancel}>Cancel</button>}
      </p>
    </form>
  );
}

function Changes({ rows }: { rows: RecordChange[] }) {
  return (
    <Section id="cr-changes" title="What changed" count={rows.length} hint="Nothing is written over: what a record said before stays here.">
      <ul className="rows cr-list">
        {rows.map((h) => (
          <li key={h.id}>
            <span className="cr-main">
              <strong>{PART_LABEL[h.what] ?? h.what}</strong>
              {h.what === "checks" ? <span className="cr-words">{h.was}</span> : h.what === "back" ? <span className="cr-words">{h.now}</span> : h.what === "same" ? null
                : <span className="cr-words"><span className="sr-only">From </span><del>{shown(h.what, h.was)}</del> to {shown(h.what, h.now)}</span>}
              <span className="row-meta">{[shortDate(h.on), h.what === "back" ? h.why : h.by, h.what !== "back" && h.why && `Why: ${h.why}`].filter(Boolean).join(" · ")}</span>
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}
const shown = (what: string, v: string | null) => (what === "heldOn" && v ? shortDate(v) : partText(what, v));
