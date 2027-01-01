import { useEffect, useState } from "react";
import { AppAccount } from "../components/AppAccount";
import { FirstRows } from "../components/FirstRows";
import { LoadError } from "../components/LoadError";
import { PersonLink, Section } from "../components/Section";
import { Recorded, TaskFields, Totals, dueWords, useSave } from "../components/volunteers/OutreachParts";
import { reasonWords } from "../lib/followups";
import { fullDay } from "../lib/format";
import { outreachApi, outreachStaffError } from "../lib/outreach-api";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import type { OutreachVolunteer, StaffTask } from "../lib/volunteer-outreach";

type Changed = (now: OutreachVolunteer, said: string) => void;

/** One outreach volunteer: their tasks, what they recorded, and their app account. Super admins and community relations; never their own record. */
export function OutreachVolunteerPage({ id }: { id: string }) {
  const { data, err, retry } = useData(() => outreachApi.one(id), id, { text: outreachStaffError });
  const [now, setNow] = useState<OutreachVolunteer | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => { setNow(data); setSaid(null); }, [data]);
  if (err) return <><h1>Outreach volunteer</h1><LoadError err={err} retry={retry} /></>;
  if (!now) return <><h1>Outreach volunteer</h1><p className="empty">Loading…</p></>;
  const v = now, active = v.named?.active === true;
  const changed: Changed = (x, words) => { setNow(x); setSaid(words); };
  return (
    <>
      <div className="page-head">
        <h1>{v.name}</h1>
        <p className="fresh">{active ? `Outreach volunteer${v.named?.since ? ` since ${fullDay(v.named.since)}` : ""}.` : v.named ? `Was an outreach volunteer${v.named.endedOn ? ` until ${fullDay(v.named.endedOn)}` : ""}.` : "Not an outreach volunteer."}
          {active && (v.agreedOn ? ` Agreed to the volunteer policies on ${fullDay(v.agreedOn)}.` : " They haven’t agreed to the volunteer policies yet. The app asks them first.")}</p>
        <p className="row-actions"><PersonLink id={v.personId} name="Their whole record" /></p>
      </div>
      <div role="status" aria-live="polite">{said && <p className="ok">{said}</p>}</div>
      {!active && <Again v={v} onChanged={changed} />}
      <Tasks v={v} active={active} onChanged={changed} />
      <Section id="ov-recorded" title="What they recorded" count={v.entries.length + v.moreEntries}>
        <Totals t={v.totals} />
        {v.entries.length === 0 ? <p className="empty">Nothing yet.</p> : (
          <FirstRows rows={v.entries} what="recorded">{(shown) => <ul className="ov-entries">{shown.map((e) => <Entry key={e.id} e={e} onChanged={changed} />)}</ul>}</FirstRows>
        )}
        {v.moreEntries > 0 && <p className="hint">{v.moreEntries.toLocaleString("en-US")} older {v.moreEntries === 1 ? "one isn’t" : "ones aren’t"} listed. The totals count all of them.</p>}
      </Section>
      <AppAccount personId={v.personId} name={v.name} email={v.email} account={v.account} />
      {active && <Stop v={v} onChanged={changed} />}
    </>
  );
}

function Tasks({ v, active, onChanged }: { v: OutreachVolunteer; active: boolean; onChanged: Changed }) {
  const [adding, setAdding] = useState(false);
  const s = useSave(outreachStaffError);
  return (
    <Section id="ov-tasks" title="Their tasks" count={v.tasks.length}>
      {v.tasks.length === 0 ? <p className="empty">No open tasks.</p> : <ul className="ov-tasks">{v.tasks.map((t) => <Task key={t.id} t={t} today={v.today} onChanged={onChanged} />)}</ul>}
      {active && (
        <>
          <div className="row-actions">
            <button type="button" className="btn-line" aria-expanded={adding} onClick={() => { s.setErr(null); setAdding(!adding); }}>{adding ? "Close" : "Give them a task"}</button>
            <a className="go" href="/work?filter=community" onClick={onLink}>Inquiries to hand over</a>
          </div>
          {adding && <TaskFields today={v.today} busy={s.busy} err={s.err} button="Give them this task" onSave={(t) => void s.run(async () => { onChanged(await outreachApi.task(v.personId, t), "The task is on their page. The app doesn’t email them about it."); setAdding(false); })} />}
          <p className="hint">Nothing here emails them. They see a new task when they open the app.</p>
        </>
      )}
      {v.done.length > 0 && (
        <details className="ov-done">
          <summary>Finished ({(v.done.length + v.moreDone).toLocaleString("en-US")})</summary>
          <ul className="rows">
            {v.done.map((t) => <li key={t.id}><span className="row-main">{t.title}<span className="row-meta ov-facts">{[fullDay(t.doneOn), !t.fromWcf && "their own task", t.note].filter(Boolean).join(" · ")}</span></span></li>)}
          </ul>
          {v.moreDone > 0 && <p className="hint">{v.moreDone.toLocaleString("en-US")} older {v.moreDone === 1 ? "one isn’t" : "ones aren’t"} listed.</p>}
        </details>
      )}
    </Section>
  );
}
function Task({ t, today, onChanged }: { t: StaffTask; today: string; onChanged: Changed }) {
  const s = useSave(outreachStaffError), due = dueWords(t.due, today);
  return (
    <li>
      <p className="ov-head"><strong>{t.title}</strong>{due && <span className={t.due! < today ? "tag-overdue" : "tag"}>{due}</span>}</p>
      <p className="row-meta">{[t.fromWcf ? "From WCF" : "Their own task", t.since && `added ${fullDay(t.since)}`].filter(Boolean).join(" · ")}</p>
      {t.inquiry && <p>{t.inquiry.name ? <>Inquiry from {t.inquiry.name}{t.inquiry.reason && ` (${reasonWords(t.inquiry.reason).toLowerCase()})`}. The follow-up stays open for staff.</> : "The volunteer can’t see this inquiry any more. Take it back and answer it from the follow-up."}</p>}
      {t.details && <p className="details-text">{t.details}</p>}
      {t.fromWcf && <div className="row-actions"><button type="button" className="btn-line" disabled={s.busy} onClick={() => void s.run(async () => onChanged(await outreachApi.takeBack(t.id), t.inquiry ? "Staff have the inquiry back." : "The task is off their list."))}>{s.busy ? "Saving…" : "Take it back"}<span className="sr-only">: {t.title}</span></button></div>}
      {s.err && <p className="error" role="alert">{s.err}</p>}
    </li>
  );
}
function Entry({ e, onChanged }: { e: OutreachVolunteer["entries"][number]; onChanged: Changed }) {
  const s = useSave(outreachStaffError);
  return (
    <li>
      <Recorded e={e} />
      {e.wants && (e.handledOn ? <p className="row-meta">WCF followed up on {fullDay(e.handledOn)}{e.handledBy && `, marked by ${e.handledBy}`}</p>
        : <div className="row-actions"><button type="button" className="btn-line" disabled={s.busy} onClick={() => void s.run(async () => onChanged(await outreachApi.handled(e.id), "Marked as followed up. The volunteer sees that WCF did."))}>{s.busy ? "Saving…" : "WCF followed up"}<span className="sr-only"> with {e.who}</span></button></div>)}
      {s.err && <p className="error" role="alert">{s.err}</p>}
    </li>
  );
}

function Again({ v, onChanged }: { v: OutreachVolunteer; onChanged: Changed }) {
  const s = useSave(outreachStaffError);
  return (
    <section className="notice-plain" aria-label="Not an outreach volunteer now">
      <p>{v.named ? "Their Outreach page is closed. What they recorded stays here." : "They don’t have an Outreach page yet."}</p>
      <div className="row-actions"><button type="button" className="btn-line" disabled={s.busy} onClick={() => void s.run(async () => onChanged(await outreachApi.add(v.personId), v.named ? "Their Outreach page is open again." : "They have an Outreach page now."))}>{s.busy ? "Saving…" : v.named ? "Open it again" : "Make them an outreach volunteer"}</button></div>
      {s.err && <p className="error" role="alert">{s.err}</p>}
    </section>
  );
}
function Stop({ v, onChanged }: { v: OutreachVolunteer; onChanged: Changed }) {
  const [sure, setSure] = useState(false);
  const s = useSave(outreachStaffError);
  return (
    <Section id="ov-stop" title="Stop their outreach" hint="Their Outreach page closes and staff get any inquiry back. Their app account and what they recorded stay.">
      {sure ? (
        <>
          <p>Close {v.name}&rsquo;s Outreach page now?</p>
          <div className="row-actions">
            <button type="button" className="btn-stop" disabled={s.busy} onClick={() => void s.run(async () => { onChanged(await outreachApi.end(v.personId), "Their Outreach page is closed."); setSure(false); })}>{s.busy ? "Closing…" : "Close their page"}</button>
            <button type="button" className="link-btn" disabled={s.busy} onClick={() => setSure(false)}>Cancel</button>
          </div>
        </>
      ) : <div className="row-actions"><button type="button" className="btn-line" onClick={() => setSure(true)}>Stop their outreach</button></div>}
      {s.err && <p className="error" role="alert">{s.err}</p>}
    </Section>
  );
}
