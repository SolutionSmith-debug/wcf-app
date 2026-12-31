import { useState } from "react";
import { fullDay, shortDate } from "../../lib/format";
import { outreachApi, outreachStaffError } from "../../lib/outreach-api";
import { navigate, onLink } from "../../lib/router";
import { useData } from "../../lib/useData";
import type { OutreachAsk, OutreachPerson, OutreachStaffList } from "../../lib/volunteer-outreach";
import { FirstRows } from "../FirstRows";
import { LoadError } from "../LoadError";
import { Section } from "../Section";
import { Recorded, Totals, useSave } from "./OutreachParts";
import { PersonPicker, type Picked } from "./PersonPicker";

export const volunteerHref = (id: string): string => `/volunteers/outreach/${id}`;

/**
 * Outreach volunteers (Seth, Dec 31 2026: "high-level volunteers with their own account where they can record outreach and task completion
 * without Salesforce"): what they asked WCF to follow up on first, then each of them, then naming someone new. Super admins and community relations.
 */
export function OutreachTab() {
  const { data: d, err, reload, retry } = useData(outreachApi.all, "outreach-volunteers", { keep: true, text: outreachStaffError });
  if (err && !d) return <LoadError err={err} retry={retry} />;
  if (!d) return <p className="empty">Loading outreach volunteers…</p>;
  const now = d.people.filter((p) => p.active), before = d.people.filter((p) => !p.active);
  return (
    <>
      <p className="fresh">Volunteers with their own page in the app, where they record outreach and check off tasks. They have no Salesforce sign-in and see nothing about anyone in a program.</p>
      {(d.asks.length > 0 || now.length > 0) && <Asks d={d} onChanged={reload} />}
      <Section id="ov-people" title="Outreach volunteers" count={now.length}>
        {(d.totals.year.records > 0 || now.length > 0) && <Totals t={d.totals} />}
        {now.length === 0 ? <p className="empty">Nobody yet. Name the first one below.</p> : <People rows={now} />}
        {before.length > 0 && (
          <details className="ov-done">
            <summary>Not any more ({before.length})</summary>
            <People rows={before} />
          </details>
        )}
      </Section>
      <NameOne />
    </>
  );
}

function People({ rows }: { rows: OutreachPerson[] }) {
  return (
    <FirstRows rows={rows} what="outreach volunteers">
      {(shown) => (
        <ul className="rows">
          {shown.map((p) => (
            <li key={p.personId}>
              <span className="row-main">
                {p.own ? <strong>{p.name}</strong> : <a className="link-btn" href={volunteerHref(p.personId)} onClick={onLink}>{p.name}</a>}
                <span className="row-meta ov-facts">{facts(p)}</span>
              </span>
              {p.active && !p.account && <span className="tag">No account yet</span>}
              {p.late > 0 && <span className="tag-overdue">{p.late} late</span>}
            </li>
          ))}
        </ul>
      )}
    </FirstRows>
  );
}
const facts = (p: OutreachPerson): string => [
  p.own && "your own record",
  p.active ? (p.open ? `${p.open} open ${p.open === 1 ? "task" : "tasks"}${p.inquiries ? `, ${p.inquiries} ${p.inquiries === 1 ? "is an inquiry" : "are inquiries"}` : ""}` : "no open tasks") : p.endedOn && `stopped ${shortDate(p.endedOn)}`,
  p.records ? `reached out ${p.records} ${p.records === 1 ? "time" : "times"} in 30 days` : p.active && "nothing recorded in 30 days",
  p.last && `last on ${shortDate(p.last)}`,
].filter(Boolean).join(" · ");

function Asks({ d, onChanged }: { d: OutreachStaffList; onChanged: () => void }) {
  return (
    <Section id="ov-asks" title="Volunteers asked WCF to follow up" count={d.asks.length + d.moreAsks}>
      {d.asks.length === 0 ? <p className="empty">Nothing is waiting.</p> : (
        <FirstRows rows={d.asks} what="waiting">{(shown) => <ul className="ov-entries">{shown.map((a) => <Ask key={a.id} a={a} onChanged={onChanged} />)}</ul>}</FirstRows>
      )}
      {d.moreAsks > 0 && <p className="hint">These are the {d.asks.length} that waited longest. {d.moreAsks.toLocaleString("en-US")} more {d.moreAsks === 1 ? "isn’t" : "aren’t"} listed.</p>}
    </Section>
  );
}
function Ask({ a, onChanged }: { a: OutreachAsk; onChanged: () => void }) {
  const s = useSave(outreachStaffError);
  return (
    <li>
      <Recorded e={a} />
      <p className="row-meta">Recorded by {a.name}{a.since && `, ${fullDay(a.since)}`}</p>
      {a.own ? <p className="hint">You recorded this one, so another staff member marks it.</p> : (
        <div className="row-actions">
          <button type="button" className="btn-line" disabled={s.busy} onClick={() => void s.run(async () => { await outreachApi.handled(a.id); onChanged(); })}>{s.busy ? "Saving…" : "WCF followed up"}<span className="sr-only"> with {a.who}</span></button>
          <a className="link-btn" href={volunteerHref(a.personId)} onClick={onLink}>{a.name}</a>
        </div>
      )}
      {s.err && <p className="error" role="alert">{s.err}</p>}
    </li>
  );
}

function NameOne() {
  const [who, setWho] = useState<Picked | null>(null);
  const s = useSave(outreachStaffError);
  return (
    <Section id="ov-name" title="Name an outreach volunteer" hint="For volunteers WCF trusts to speak for it. It opens the Outreach page in their app account, and nothing else.">
      <PersonPicker who={who} forWhat="to name them for outreach" onPick={(p) => { s.setErr(null); setWho(p); }} />
      {who && (
        <div className="row-actions">
          <button type="button" className="btn-red" disabled={s.busy} onClick={() => void s.run(async () => { await outreachApi.add(who.id); navigate(volunteerHref(who.id)); })}>{s.busy ? "Saving…" : "Make them an outreach volunteer"}</button>
        </div>
      )}
      {s.err && <p className="error" role="alert">{s.err}</p>}
      <p className="hint">You can invite them to the app on the next page.</p>
    </Section>
  );
}
