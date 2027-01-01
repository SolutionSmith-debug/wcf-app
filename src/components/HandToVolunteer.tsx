import { useState } from "react";
import { fullDay, todayEt } from "../lib/format";
import { outreachApi, outreachStaffError } from "../lib/outreach-api";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { LinkCaution } from "./LinkCaution";
import { TaskFields, dueWords, useSave } from "./volunteers/OutreachParts";

/**
 * Handing a website, partner or volunteer inquiry to an outreach volunteer, and taking it back (Seth, Dec 31 2026: "Also inquiries staff
 * hand to them"). Asked of Salesforce as it opens, so it always says who has it now. Handing it over never changes the follow-up.
 */
export function HandToVolunteer({ id, name, onDone }: { id: string; name: string; onDone: (said: string, holder: string | null) => void }) {
  const { data: d, err, retry } = useData(() => outreachApi.whoHas(id), id, { text: outreachStaffError });
  const [who, setWho] = useState("");
  const s = useSave(outreachStaffError);
  if (err) return <p className="error" role="alert">{err} {retry && <button type="button" className="link-btn" onClick={retry}>Try again</button>}</p>;
  if (!d) return <p className="empty" role="status">Loading…</p>;
  const h = d.holder;
  if (h) return (
    <div className="ov-hand">
      <p><strong>{h.name}</strong> has this one{h.since && ` since ${fullDay(h.since)}`}. {dueWords(h.due, todayEt()) && `${dueWords(h.due, todayEt())}. `}What they record shows on their page.</p>
      <div className="row-actions">
        <button type="button" className="btn-line" disabled={s.busy} onClick={() => void s.run(async () => { await outreachApi.takeBack(h.task); onDone(`${h.name} can’t see ${name}’s details any more. This one is with staff again.`, null); })}>{s.busy ? "Saving…" : "Take it back"}</button>
        <a className="link-btn" href={`/volunteers/outreach/${h.personId}`} onClick={onLink}>{h.name}</a>
      </div>
      {s.err && <p className="error" role="alert">{s.err}</p>}
    </div>
  );
  if (d.stays) return <p className="notice-plain">This one stays with staff.</p>;
  if (d.volunteers.length === 0) return (
    <div className="ov-hand">
      <p className="notice-plain">There are no outreach volunteers yet.</p>
      <div className="row-actions"><a className="go" href="/volunteers?tab=outreach" onClick={onLink}>Name one</a></div>
    </div>
  );
  const picked = d.volunteers.find((v) => v.personId === who);
  return (
    <div className="ov-hand">
      <div className="field">
        <label htmlFor={`hand-${id}`}>Who should answer {name}?</label>
        <select id={`hand-${id}`} value={who} disabled={s.busy} onChange={(e) => { setWho(e.target.value); s.setErr(null); }}>
          <option value="">Pick a volunteer</option>
          {d.volunteers.map((v) => <option key={v.personId} value={v.personId}>{v.name}</option>)}
        </select>
      </div>
      <p className="hint">They see {name}&rsquo;s name, phone, email and message until they finish or you take it back. Nobody is emailed. The follow-up stays open for staff.</p>
      {d.message && <div className="ov-inq">
        <p><strong>The volunteer will read this.</strong> If it holds something private, keep it with staff.</p>
        <blockquote className="details-text">{d.message}</blockquote>
        <LinkCaution staff text={d.message} />
      </div>}
      <TaskFields inquiry today={todayEt()} busy={s.busy} err={s.err} button="Hand it over"
        onSave={(t) => { if (!picked) return s.setErr("Pick a volunteer first."); void s.run(async () => { await outreachApi.hand(id, picked.personId, t.details, t.due); onDone(`${picked.name} has it now, on their Outreach page. This follow-up stays open until staff close it.`, picked.name); }); }} />
    </div>
  );
}
