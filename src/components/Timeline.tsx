import { useId, useState } from "react";
import { api } from "../lib/api";
import { dueDate } from "../lib/format";
import { onLink } from "../lib/router";
import type { TimelineData, TimelineEvent, TimelineKind } from "../lib/tools-types";
import { useData } from "../lib/useData";

const KIND_LABEL: Record<TimelineKind, string> = {
  form: "Forms and records", checkin: "Check-ins", class: "Class", dog: "Service dog", outreach: "Follow-ups", email: "Emails sent",
  volunteer: "Events and volunteering", gift: "Gifts", account: "App account",
};
const FIRST_SHOWN = 15;
const HIDDEN_LABEL: Record<string, string> = {
  interest: "the interest form", checkins: "check-ins handed in", due: "check-ins due", class: "classes", certificate: "certificates and binders",
  dog: "service dog applications", placements: "dog matches", removals: "program removals", outreach: "follow-ups", emails: "emails and stage moves",
  events: "event sign-ups", hours: "volunteer hours", gifts: "gifts",
};

/** "3:04 PM" from "2026-12-21T15:04" (already Eastern time). */
function clock(at: string): string {
  const m = /T(\d{2}):(\d{2})$/.exec(at);
  if (!m) return "";
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"} ET`;
}

/**
 * One timeline per person: forms, check-ins handed in and due, class, service dog, follow-up log lines, emails
 * sent, events, volunteer hours, gifts (Development role only) and their app account, newest first, with what is still to come at the top. From Salesforce as the signed-in
 * staff member (their own access applies). Never scores, answers or removal reasons.
 */
export function Timeline({ personId }: { personId: string }) {
  const { data, err, reload } = useData<TimelineData>(() => api.timeline(personId), personId);
  const [kind, setKind] = useState<TimelineKind | "all">("all");
  const [all, setAll] = useState(false);
  const id = useId();

  const kinds = data ? (Object.keys(KIND_LABEL) as TimelineKind[]).filter((k) => data.events.some((e) => e.kind === k)) : [];
  const shown = data ? data.events.filter((e) => kind === "all" || e.kind === kind) : [];
  const upcoming = shown.filter((e) => e.upcoming).reverse();   // soonest first
  const past = shown.filter((e) => !e.upcoming);
  const list = all ? past : past.slice(0, FIRST_SHOWN);

  return (
    <section className="panel timeline" aria-labelledby={`${id}-h`}>
      <div className="panel-head">
        <h2 id={`${id}-h`}>Timeline</h2>
        <button type="button" className="link-btn see-all" onClick={reload}>Refresh</button>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!data && !err && <p className="empty">Loading…</p>}
      {data && (
        <>
          {data.current.length > 0 && (
            <p className="tl-now">{data.current.map((c) => <span key={c.label + c.value}><strong>{c.label}:</strong> {c.value}</span>)}</p>
          )}
          {kinds.length > 1 && (
            <div className="chips" role="group" aria-label="Show">
              <button type="button" className="chip" aria-pressed={kind === "all"} onClick={() => setKind("all")}>Everything</button>
              {kinds.map((k) => (
                <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND_LABEL[k]}</button>
              ))}
            </div>
          )}
          {upcoming.length > 0 && (
            <>
              <h3 className="tl-sub">Coming up</h3>
              <ol className="tl">{upcoming.map((e, k) => <Row key={`u${k}`} e={e} />)}</ol>
            </>
          )}
          <h3 className="tl-sub">{upcoming.length > 0 ? "So far" : "Newest first"}</h3>
          {past.length === 0 ? <p className="empty">Nothing on file yet.</p> : <ol className="tl">{list.map((e, k) => <Row key={`p${k}`} e={e} />)}</ol>}
          {past.length > FIRST_SHOWN && (
            <button type="button" className="btn-line" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? "Show fewer" : `Show all ${past.length}`}
            </button>
          )}
          {data.hidden.length > 0 && (
            <p className="hint">Not shown, because your Salesforce access doesn&rsquo;t include them: {data.hidden.map((h) => HIDDEN_LABEL[h] ?? h).join(", ")}.</p>
          )}
        </>
      )}
    </section>
  );
}

function Row({ e }: { e: TimelineEvent }) {
  const day = e.at.slice(0, 10);
  const time = clock(e.at);
  return (
    <li className={`tl-row tl-${e.kind}`}>
      <span className="tl-when">{dueDate(day)}{time && <span className="tl-time"> {time}</span>}</span>
      <span className="tl-what">
        <span className="tl-kind">{KIND_LABEL[e.kind]}</span>
        <span className="tl-title">
          {e.cohortId ? <a href={`/resiliency?cohort=${encodeURIComponent(e.cohortId)}`} onClick={onLink}>{e.title}</a> : e.title}
        </span>
        {(e.detail || e.by) && <span className="tl-detail">{[e.detail, e.by && `by ${e.by}`].filter(Boolean).join(" · ")}</span>}
      </span>
    </li>
  );
}
