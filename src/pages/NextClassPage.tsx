import "../styles/classes.css";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { MAX_MISSES, REASON_MAX, missWords, nextInLine, type MissedPerson, type MissRule, type NextClass, type NextPerson, type SeatChange } from "../lib/class-plan";
import { classApi, classErrorText } from "../lib/class-plan-api";
import { fullDay, fullDays, shortDate, timeOfDay } from "../lib/format";
import { navigate, onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { FirstRows } from "../components/FirstRows";
import { Said } from "../components/Said";
import { PersonLink, Section } from "../components/Section";
import { Filter } from "../components/Filter";

/**
 * Next class (Seth and A.J., Dec 23 2026: "I'd like to look at that list so that we can bump off, move people into the
 * cohort that are actually going to attend"): who has a place, who is waiting, and who has missed sessions in a class now.
 * Salesforce holds the seat rules, so a change made here is refused when the list has moved on.
 */
export function NextClassPage({ cohort }: { cohort: string | null }) {
  const { data, err } = useData(() => classApi.next(cohort), cohort ?? "", { text: classErrorText });
  const [d, setD] = useState<NextClass | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setD(data); setSaid(null); setProblem(null); }, [data]);

  /** One change. The answer is the whole list as it is now, so what's on screen is never a guess. */
  const run = async (work: () => Promise<NextClass>, done: string): Promise<boolean> => {
    setBusy(true);
    setSaid(null);
    setProblem(null);
    try {
      const next = await work();
      // A step on a class running now answers with the first planned class. Stay on the one being looked at.
      setD((was) => (was?.cohort && next.cohort?.id !== was.cohort.id ? { ...was, missed: next.missed, rule: next.rule } : next));
      setSaid(done);
      return true;
    } catch (e) {
      setProblem(classErrorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p className="back"><a href="/resiliency" onClick={onLink}>Resiliency</a></p>
      <div className="page-head">
        <h1>Next class</h1>
        <p className="fresh">Who is expected, who is waiting, and who has missed sessions.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          {d.classes.length > 1 && (
            <Filter label="Class">
              {d.classes.map((c) => <button key={c.id} type="button" className="chip" aria-pressed={d.cohort?.id === c.id} onClick={() => navigate(`/resiliency/next?cohort=${c.id}`)}>{c.name}</button>)}
            </Filter>
          )}
          <Said text={said} />
          {problem && <p className="error" role="alert">{problem}</p>}
          {d.cohort ? <Lists key={d.cohort.id} d={d} k={d.cohort} busy={busy} run={run} /> : <p className="notice-plain">No class is being planned yet. Once one is set up in Salesforce, the people expected in it show here.</p>}
          <Missed d={d} busy={busy} run={run} />
        </>
      )}
    </>
  );
}

type Run = (work: () => Promise<NextClass>, done: string) => Promise<boolean>;

/** The dates someone picked, and whether this class starts inside them. */
const dates = (p: NextPerson): string => (p.from && p.to ? `can start ${fullDays(p.from, p.to)}` : "any time works");
const Name = ({ p }: { p: NextPerson }) => (p.own ? <span>{p.name} <span className="muted small">(you)</span></span> : <PersonLink id={p.personId} name={p.name} />);

function Lists({ d, k, busy, run }: { d: NextClass; k: NonNullable<NextClass["cohort"]>; busy: boolean; run: Run }) {
  const [open, setOpen] = useState<string | null>(null);
  const enrolled = d.expected.filter((p) => p.state === "enrolled").length, held = d.expected.length - enrolled;
  const free = Math.max(0, k.capacity - d.expected.length);
  const save = (v: SeatChange, done: string) => run(() => classApi.change(v), done).then((ok) => { if (ok) setOpen(null); });
  return (
    <>
      <section className="panel" aria-labelledby="nc-name">
        <div className="panel-head"><h2 id="nc-name">{k.name}</h2><span className="progress">{k.offering ? "Offering seats" : "Not offering seats yet"}</span></div>
        <dl className="facts">
          <div><dt>Starts</dt><dd>{k.start ? fullDay(k.start) : "Not set"}</dd></div>
          <div><dt>Meets</dt><dd>{k.dayTime ?? "Not set"}</dd></div>
          <div><dt>Said yes</dt><dd>{enrolled}{k.capacity > 0 && ` of ${k.capacity}`}</dd></div>
          <div><dt>Place held, no answer yet</dt><dd>{held}</dd></div>
          {k.capacity > 0 && <div><dt>Open seats</dt><dd>{free}</dd></div>}
        </dl>
        {!k.offering && <p className="hint">Until this class offers seats, you can take people out but not add anyone. Set Seat Assignment to &ldquo;Offer seats&rdquo; on the class in Salesforce to start.</p>}
      </section>

      <Section id="nc-expected" title="Expected in this class" count={d.expected.length} hint="Someone you take out keeps their place in line for a later class.">
        {d.expected.length === 0 ? <p className="empty">Nobody has a place yet.</p> : (
          <ul className="rows">
            {d.expected.map((p) => (
              <li key={p.ref} className="nc-row">
                <Name p={p} />
                <span className="row-meta">{[p.state === "enrolled" ? "Said yes" : "Place held, no answer yet", p.since && `waiting since ${shortDate(p.since)}`, dates(p)].filter(Boolean).join(" · ")}</span>
                {p.fits === false && <span className="tag">Outside their dates</span>}
                {!p.own && open !== p.ref && (
                  <span className="nc-acts">
                    {p.state === "held" && <button type="button" className="btn-line" disabled={busy} onClick={() => void run(() => classApi.confirm(p.ref!), `${p.name} is in the class.`)}>They said yes<span className="sr-only">: {p.name}</span></button>}
                    <button type="button" className="btn-line" disabled={busy} onClick={() => setOpen(p.ref)}>Take out<span className="sr-only"> {p.name}</span></button>
                  </span>
                )}
                {open === p.ref && <SeatForm k={k} out={p} waiting={d.waiting} expected={d.expected} full={false} busy={busy} onSave={save} onCancel={() => setOpen(null)} />}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="nc-waiting" title="Waiting for a class" count={d.waitingTotal} hint="The longest wait first. Open seats go to the first person whose dates fit.">
        {d.waiting.length === 0 ? <p className="empty">Nobody is waiting.</p> : (
          <FirstRows rows={d.waiting} what="people">{(shown) => (
            <ul className="rows">
              {shown.map((p) => (
                <li key={p.personId} className="nc-row">
                  <Name p={p} />
                  <span className="row-meta">{[p.since && `waiting since ${shortDate(p.since)}`, dates(p), p.before && "had a place in this class before"].filter(Boolean).join(" · ")}</span>
                  {p.fits === false && <span className="tag">Outside their dates</span>}
                  {!p.own && k.offering && open !== p.personId && <button type="button" className="btn-line" disabled={busy} onClick={() => setOpen(p.personId)}>Move up<span className="sr-only">: {p.name}</span></button>}
                  {open === p.personId && <SeatForm k={k} into={p} waiting={d.waiting} expected={d.expected} full={free === 0} busy={busy} onSave={save} onCancel={() => setOpen(null)} />}
                </li>
              ))}
            </ul>
          )}</FirstRows>
        )}
        {d.waitingTotal > d.waiting.length && <p className="hint">Only the {d.waiting.length} who have waited longest are listed.</p>}
      </Section>
    </>
  );
}

/** Take someone out and say who gets the seat, or move someone up and say whose seat it is. */
function SeatForm({ k, out, into, waiting, expected, full, busy, onSave, onCancel }: {
  k: NonNullable<NextClass["cohort"]>; out?: NextPerson; into?: NextPerson; waiting: NextPerson[]; expected: NextPerson[]; full: boolean; busy: boolean;
  onSave: (v: SeatChange, done: string) => Promise<void>; onCancel: () => void;
}) {
  const id = useId(), first = useRef<HTMLSelectElement>(null);
  const [pick, setPick] = useState(""), [reason, setReason] = useState("");
  const [gap, setGap] = useState<string | null>(null);
  useEffect(() => first.current?.focus(), []);
  const next = nextInLine(waiting);
  const person = into ?? waiting.find((p) => p.personId === pick) ?? null;
  const leaving = out ?? expected.find((p) => p.ref === pick) ?? null;
  const ahead = !!person && !!next && person.personId !== next.personId;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (full && !leaving) return setGap("Pick whose seat it is. The class is full.");
    if (ahead && !reason.trim()) return setGap(`${next!.name} has waited longer. Say why ${person!.name} goes first.`);
    setGap(null);
    const done = person ? `A place is held for ${person.name}${leaving ? `, and ${leaving.name} is waiting for a later class` : ""}.`
      : `${leaving!.name} is waiting for a later class.${k.offering && next ? " The seat was offered to the next person in line." : ""}`;
    void onSave({ cohort: k.id, out: leaving?.ref ?? null, person: person?.personId ?? null, reason: ahead ? reason.trim() : null }, done);
  };
  return (
    <form className="nc-form" onSubmit={save} aria-label={out ? `Take ${out.name} out` : `Move ${into!.name} up`}>
      <div className="field">
        <label htmlFor={`${id}-p`}>{out ? "Who gets the seat?" : "Whose seat?"}</label>
        <select id={`${id}-p`} ref={first} value={pick} onChange={(e) => { setPick(e.target.value); setGap(null); }}>
          {out ? (
            <>
              <option value="">{k.offering ? (next ? `The next in line (${next.name})` : "Nobody right now") : "Leave it open"}</option>
              {k.offering && waiting.filter((p) => !p.own && p.personId !== next?.personId).map((p) => <option key={p.personId} value={p.personId}>{p.name}{p.fits === false ? " (outside their dates)" : ""}</option>)}
            </>
          ) : (
            <>
              <option value="">{full ? "Pick someone to take out" : "An open seat"}</option>
              {expected.filter((p) => !p.own).map((p) => <option key={p.ref} value={p.ref!}>{p.name} ({p.state === "enrolled" ? "said yes" : "no answer yet"})</option>)}
            </>
          )}
        </select>
      </div>
      {ahead && (
        <div className="field">
          <label htmlFor={`${id}-r`}>Why {person!.name} goes ahead of {next!.name}</label>
          <input id={`${id}-r`} value={reason} maxLength={REASON_MAX} autoComplete="off" aria-describedby={`${id}-h`} onChange={(e) => setReason(e.target.value)} />
          <span className="hint" id={`${id}-h`}>Saved with the offer in Salesforce. Leave out health and family details.</span>
        </div>
      )}
      {gap && <p className="error" role="alert">{gap}</p>}
      {out?.state === "enrolled" && <p className="hint">{out.name} already said yes and may have been told their dates. The app doesn&rsquo;t email them about this, so let them know.</p>}
      <p className="form-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : out ? (person ? "Swap them" : "Take out") : "Hold a place"}</button>
        <button type="button" className="btn-line" onClick={onCancel}>Cancel</button>
      </p>
    </form>
  );
}

// ── missed sessions ──────────────────────────────────────────────────────────

const weekList = (w: number[]): string => `${w.length === 1 ? "week" : "weeks"} ${w.length < 3 ? w.join(" and ") : `${w.slice(0, -1).join(", ")} and ${w.at(-1)}`}`;

function Missed({ d, busy, run }: { d: NextClass; busy: boolean; run: Run }) {
  const [sure, setSure] = useState<string | null>(null);
  const r = d.rule;
  const state = (m: MissedPerson) => (m.keep ? "Staying in this class" : m.atLimit ? (r.on ? "Moves at the next daily check" : "At the limit") : null);
  return (
    <Section id="nc-missed" title="Missed sessions in classes now" count={d.missed.length}
      hint="Counted from Zoom attendance. Not counted: a night Zoom sent nothing for, a night they joined part of, or a make-up that is done or still open.">
      <p className="notice-plain">
        {r.on ? <>Someone who misses {missWords(r)} is moved to the next class at the daily check. They keep their place in line and get one email.</>
          : <>Nobody is moved by itself. The rule is set to {missWords(r)}, and a super admin can switch it on.</>}
      </p>
      {d.canSetRule && <RuleForm key={`${r.on}${r.misses}${r.inARow}`} r={r} busy={busy} run={run} />}
      {d.missed.length === 0 ? <p className="empty">Nobody in a class now has missed a session.</p> : (
        <ul className="rows">
          {d.missed.map((m) => (
            <li key={m.enrollment} className="nc-row">
              <PersonLink id={m.personId} name={m.name} />
              <span className="row-meta">{[m.cohort, m.weeks.length > 0 && `missed ${weekList(m.weeks)}`, m.open.length > 0 && `make-up open for ${weekList(m.open)}`].filter(Boolean).join(" · ")}</span>
              {state(m) && <span className="tag">{state(m)}</span>}
              {sure === m.enrollment ? (
                <div className="nc-form" role="group" aria-label={`Move ${m.name}`}>
                  <p>Move {m.name} to the next class? They leave this one now, their Zoom link stops working, and they get an email that their place moves to the next class.</p>
                  <p className="form-actions">
                    <button type="button" className="btn-red" disabled={busy} onClick={() => void run(() => classApi.roll(m.enrollment), `${m.name} is waiting for the next class.`).then(() => setSure(null))}>Move them</button>
                    <button type="button" className="btn-line" onClick={() => setSure(null)}>Cancel</button>
                  </p>
                </div>
              ) : (
                <span className="nc-acts">
                  {m.canMove && !m.keep && m.weeks.length > 0 && <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(m.enrollment)}>Move to the next class<span className="sr-only">: {m.name}</span></button>}
                  <button type="button" className="btn-line" disabled={busy} onClick={() => void run(() => classApi.keep(m.enrollment, !m.keep), m.keep ? `The rule applies to ${m.name} again.` : `${m.name} stays in this class.`)}>
                    {m.keep ? "Use the rule again" : "Keep in this class"}<span className="sr-only">: {m.name}</span>
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Super admins only. Salesforce refuses anyone else. */
function RuleForm({ r, busy, run }: { r: MissRule; busy: boolean; run: Run }) {
  const id = useId();
  const [v, setV] = useState(r);
  const same = v.on === r.on && v.misses === r.misses && v.inARow === r.inARow;
  return (
    <form className="nc-rule" aria-label="The missed-session rule" onSubmit={(e) => { e.preventDefault(); void run(() => classApi.rule(v), v.on ? `Saved. Missing ${missWords(v)} now moves someone to the next class.` : "Saved. Nobody is moved by itself."); }}>
      <div className="field">
        <label htmlFor={`${id}-n`}>Move after missing</label>
        <select id={`${id}-n`} value={v.misses} onChange={(e) => setV({ ...v, misses: Number(e.target.value) })}>
          {Array.from({ length: MAX_MISSES }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {n === 1 ? "session" : "sessions"}</option>)}
        </select>
      </div>
      <label className="check"><input type="checkbox" checked={v.inARow} onChange={(e) => setV({ ...v, inARow: e.target.checked })} /><span>Only when in a row</span></label>
      <label className="check"><input type="checkbox" checked={v.on} onChange={(e) => setV({ ...v, on: e.target.checked })} /><span>Move people automatically</span></label>
      <button type="submit" className="btn-line" disabled={busy || same}>Save the rule</button>
    </form>
  );
}
