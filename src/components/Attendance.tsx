import { useEffect, useRef, useState } from "react";
import { ApiError, api, errorText } from "../lib/api";
import type { AttendanceCell, AttendanceData, AttendancePerson, AttendanceSession, Makeup, RecordingState } from "../lib/attendance-types";
import { dueDate } from "../lib/format";
import { LoadError } from "./LoadError";
import { useData } from "../lib/useData";
import { PersonLink, Section } from "./Section";

/**
 * Attendance and make-ups for one cohort (Resiliency page). From Zoom through Salesforce: who was there each night,
 * who joined only part, who missed it, and where each make-up stands. Never worksheet answers or make-up links.
 */
export function Attendance({ cohortId }: { cohortId: string }) {
  const { data: d, err, reload, retry } = useData<AttendanceData>(() => api.attendance(cohortId), `attendance:${cohortId}`, { keep: true });
  const title = "Attendance and make-ups";
  if (err) return <Section id="attendance" title={title}><LoadError err={err} retry={retry} /></Section>;
  if (!d) return <Section id="attendance" title={title}><p className="empty">Loading…</p></Section>;

  const hint = `Present means in the class on Zoom for at least ${d.thresholdMinutes} minutes. A make-up is the recording of the night plus `
    + "that week's worksheet; it counts once 90% is watched and the worksheet is handed in, before the next class starts.";
  return (
    <Section id="attendance" title={title} available={d.attendance.available} hint={hint}>
      <FeedNotice d={d} />
      <Approvals key={cohortId} d={d} reload={reload} />
      <Sessions d={d} />
      <h3 className="att-sub">Each person</h3>
      {!d.people.available ? <p className="empty">Your Salesforce access doesn&rsquo;t include this list.</p>
        : d.people.rows.length === 0 ? <p className="empty">No one enrolled yet.</p>
        : <People rows={d.people.rows} sessions={d.sessions} />}
      {d.offSchedule.length > 0 && (
        <p className="hint after">
          Zoom also recorded attendance on {d.offSchedule.length === 1 ? "a night" : "nights"} not on the schedule:{" "}
          {d.offSchedule.map((o) => `${dueDate(o.date)} (${o.present} present)`).join(", ")}. Check the class dates in Salesforce.
        </p>
      )}
    </Section>
  );
}

const weekDate = (s: AttendanceSession) => `Week ${s.week}${s.date ? ` (${dueDate(s.date)})` : ""}`;
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** A night that has passed with nothing from Zoom is "no data", never "missed": say so plainly, and when Zoom last sent anything. */
function FeedNotice({ d }: { d: AttendanceData }) {
  const silent = d.sessions.filter((s) => s.when === "past" && !s.recorded);
  const waiting = d.sessions.filter((s) => s.recording === "waiting" && (s.partial > 0 || s.absent > 0));
  const last = d.attendance.lastZoomOn ? `Attendance last arrived from Zoom for ${dueDate(d.attendance.lastZoomOn)}.` : "No attendance has arrived from Zoom for this class.";
  return (
    <>
      {silent.length > 0 && (
        <p className="notice" role="status">
          Zoom sent no attendance for {andList(silent.map(weekDate))}. Nobody is marked missed for {silent.length === 1 ? "that night" : "those nights"}, and
          no make-ups went out. {last}
        </p>
      )}
      {silent.length === 0 && d.sessions.some((s) => s.when !== "upcoming" && s.when !== "unscheduled") && <p className="hint">{last}</p>}
      {waiting.length > 0 && (
        <p className="notice-plain">
          The {andList(waiting.map((s) => `Week ${s.week}`))} make-up recording{waiting.length === 1 ? " is" : "s are"} waiting for approval.{" "}
          {d.recordings.canApprove ? "Watch it, then approve it below: the make-up links go out within the hour."
            : "An admin or the Resiliency track approves them. Make-up links go out within the hour after that."}
        </p>
      )}
    </>
  );
}

const REFUSED: Record<string, string> = {
  links_sent: "The make-up links for this recording have already gone out, so this can't change now.",
  no_recording: "There is no recording on this week yet, so it can't be approved.",
  forbidden: "Your Salesforce access doesn't include approving recordings. An admin or the Resiliency track can.",
};

/** Recordings waiting for a yes, and ones approved in the last hour that can still be taken back. Only for whoever may approve. */
function Approvals({ d, reload }: { d: AttendanceData; reload: () => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const said = useRef<HTMLParagraphElement>(null);
  // The button that was pressed changes or goes, so focus moves to what happened.
  useEffect(() => { if (msg) said.current?.focus(); }, [msg]);
  const open = d.recordings.canApprove ? d.sessions.filter((s) => s.video !== null) : [];
  if (open.length === 0 && !msg) return null;

  async function set(s: AttendanceSession, approved: boolean) {
    if (!s.video) return;
    setBusy(s.week);
    setMsg(null);
    try {
      await api.approveRecording(s.video.id, approved);
      setMsg({ ok: true, text: approved ? `Week ${s.week} recording approved. Make-up links go out within the hour.` : `Week ${s.week} approval taken back. No links go out until it is approved again.` });
    } catch (e) {
      setMsg({ ok: false, text: (e instanceof ApiError && REFUSED[e.code]) || errorText(e) });
    } finally {
      setBusy(null);
      reload();
    }
  }
  return (
    <div className="att-approve">
      {open.length > 0 && <h3 className="att-sub">Make-up recordings to approve</h3>}
      {msg && <p ref={said} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {open.length > 0 && (
        <ul className="rows">
          {open.map((s) => (
            <li key={s.week}>
              <strong>{weekDate(s)}</strong>
              <span className="row-meta">{s.recording === "approved" ? "Approved. Links go out within the hour." : "Waiting for approval"}</span>
              <span className="row-actions">
                {s.video?.url && <a className="btn-line" href={s.video.url} target="_blank" rel="noopener noreferrer">Watch it<span className="sr-only">: Week {s.week} recording, opens in a new tab</span></a>}
                {s.recording === "approved"
                  ? <button type="button" className="btn-line" disabled={busy !== null} onClick={() => void set(s, false)}>Take it back<span className="sr-only">: Week {s.week} approval</span></button>
                  : <button type="button" className="btn-red" disabled={busy !== null} onClick={() => void set(s, true)}>{busy === s.week ? "Saving…" : "Approve"}<span className="sr-only"> the Week {s.week} recording</span></button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const RECORDING: Record<RecordingState, string> = {
  none: "Not uploaded",
  waiting: "Waiting for approval",
  approved: "Approved, links going out",
  sent: "Links sent",
};

function Sessions({ d }: { d: AttendanceData }) {
  return (
    <table className="dtable att-nights">
      <caption className="sr-only">Each class night</caption>
      <thead><tr><th scope="col">Night</th><th scope="col">Present</th><th scope="col">Part</th><th scope="col">Missed</th><th scope="col">Make-up recording</th></tr></thead>
      <tbody>
        {d.sessions.map((s) => {
          const counts = s.when === "upcoming" || s.when === "unscheduled" || (s.when === "past" && !s.recorded);
          const blank = s.when === "upcoming" ? "Not yet" : s.when === "unscheduled" ? "No date set" : "No data from Zoom";
          return (
            <tr key={s.week}>
              <th scope="row" data-label="Night">{weekDate(s)}{s.when === "today" && " · tonight"}</th>
              {counts ? <td data-label="Present" colSpan={3}>{blank}</td> : (
                <>
                  <td data-label="Present">{s.present}</td>
                  <td data-label="Part">{s.partial}</td>
                  <td data-label="Missed">{s.when === "today" ? "–" : s.absent}</td>
                </>
              )}
              <td data-label="Make-up recording">{s.recording === null ? (s.week === 7 ? "No make-up for Week 7" : "–") : RECORDING[s.recording]}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function People({ rows, sessions }: { rows: AttendancePerson[]; sessions: AttendanceSession[] }) {
  const active = rows.filter((r) => r.status !== "Withdrawn");
  const left = rows.filter((r) => r.status === "Withdrawn");
  return (
    <table className="dtable att-people">
      <caption className="sr-only">Attendance and make-ups for each person, week by week</caption>
      <thead>
        <tr>
          <th scope="col">Name</th>
          {sessions.map((s) => <th scope="col" key={s.week}>Wk {s.week}<span className="sr-only">{s.date ? `, ${dueDate(s.date)}` : ""}</span></th>)}
          <th scope="col">So far</th>
        </tr>
      </thead>
      <tbody>
        {[...active, ...left].map((p) => (
          <tr key={p.personId}>
            <th scope="row" data-label="Name">
              <PersonLink id={p.personId} name={p.name} />
            </th>
            {p.cells.map((c) => <td key={c.week} data-label={`Week ${c.week}`}><Cell c={c} /></td>)}
            <td data-label="So far">{summary(p)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function summary(p: AttendancePerson): string {
  if (p.status === "Withdrawn") return `Left the class after attending ${p.attended}`;
  const parts = [`${p.attended} attended`];
  if (p.madeUp) parts.push(`${p.madeUp} made up`);
  if (p.missed) parts.push(`${p.missed} still to make up`);
  if (p.unknown) parts.push(`${p.unknown} no data`);
  return parts.join(" · ");
}

function Cell({ c }: { c: AttendanceCell }) {
  let main;
  switch (c.state) {
    case "present": main = <span className="att-present">Present</span>; break;
    case "partial": main = <span>Part{c.minutes !== null ? `, ${c.minutes} min` : ""}</span>; break;
    case "absent": main = <span className="tag tag-miss">Missed</span>; break;
    case "today": main = <span>Tonight</span>; break;
    case "no_data": main = <span className="muted">No data</span>; break;
    case "unscheduled": main = <span className="muted">No date</span>; break;
    default: main = <><span aria-hidden="true" className="muted">–</span><span className="sr-only">Not yet</span></>;
  }
  return <>{main}{c.makeup && <span className="att-makeup">{makeupText(c.makeup)}</span>}</>;
}

const when = (iso: string | null) => {
  if (!iso) return "";
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleString(undefined, { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
};

export function makeupText(m: Makeup): string {
  const req = m.required ? " (needed to keep their place)" : "";
  switch (m.state) {
    case "done": return `Made up${m.completedOn ? ` ${dueDate(m.completedOn)}` : ""}`;
    case "open": return `Make-up ${m.watched ?? 0}% watched, due ${when(m.due)}${req}`;
    case "waiting": return `Make-up waits for the recording${req}`;
    case "overdue": return `Make-up past due${m.linkSent ? `, ${m.watched ?? 0}% watched` : ", link never sent"}${req}`;
    case "moved": return "Make-up not done: moved to the next class";
    case "dropped": return "Make-up not done: enrollment closed (second missed class)";
    case "kept": return "Make-up not done: kept in the class by staff";
    case "excused": return "Not held against them: the link went out late";
    default: return "Make-up closed";
  }
}
