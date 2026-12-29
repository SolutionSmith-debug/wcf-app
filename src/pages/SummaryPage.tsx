import { useState, type ReactNode } from "react";
import { api } from "../lib/api";
import { ago, shortDate, timeOfDay } from "../lib/format";
import { reasonWords } from "../lib/followups";
import { useMyTrack } from "../lib/my-track";
import { navigate, onLink } from "../lib/router";
import { TRACK_SUMMARY } from "../lib/tracks";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import type {
  Block, CommunitySummary, LastOutreach, ResiliencySummary, ServiceDogSummary, SumCohort, SumDogApp, SumDogCheckin, SummaryData,
  SummaryDays, SummaryProgram, SumOutreach, SumPerson,
} from "../lib/types";
import { ReachOut } from "../components/ReachOut";
import { OutreachForm, useRecordOutreach } from "../components/RecordOutreach";
import { FirstRows } from "../components/FirstRows";
import { LinkCaution } from "../components/LinkCaution";
import { JumpTo, PersonLink, Section } from "../components/Section";
import { Filter } from "../components/Filter";
import { PageTabs } from "../components/PageTabs";

const PROGRAMS: { key: SummaryProgram; label: string; page: string | null }[] = [
  { key: "resiliency", label: "Resiliency", page: "/resiliency" },
  { key: "service-dog", label: "Service Dog", page: "/service-dog" },
  { key: "community", label: "Community", page: null },
];
const url = (p: SummaryProgram, d: SummaryDays) => `/summary/${p}${d === 7 ? "?days=7" : ""}`;

/** The daily and weekly staff report emails as live pages: same lists, same order, with follow-up recorded in place. */
export function SummaryPage(props: { program: SummaryProgram; days: SummaryDays }) {
  const { days } = props;
  // Someone on a track has one summary: their own.
  const { track } = useMyTrack();
  const program = track ? TRACK_SUMMARY[track] : props.program;
  const { data, err, reload, retry } = useData(() => api.summary(program, days), `${program}-${days}`);
  const at = PROGRAMS.find((p) => p.key === program)!;
  // While a new choice loads, never show the old lists under the new heading.
  const d = data && data.program === program && data.days === days ? data : null;
  return (
    <>
      <div className="page-head">
        <h1>{at.label} summary</h1>
        <p className="fresh">
          {d ? <>Live from Salesforce, updated {timeOfDay(d.asOf)}. </> : err ? null : "Loading… "}
          <button type="button" className="link-btn" onClick={reload}>Refresh</button>
        </p>
      </div>
      {!track && <PageTabs label="Program" tabs={PROGRAMS.map((p) => ({ href: url(p.key, days), label: p.label, on: p.key === program }))} />}
      <Filter label="Period">
        <button type="button" className="chip" aria-pressed={days === 1} onClick={() => navigate(url(program, 1))}>Since yesterday</button>
        <button type="button" className="chip" aria-pressed={days === 7} onClick={() => navigate(url(program, 7))}>Last 7 days</button>
      </Filter>
      {err && <LoadError err={err} retry={retry} />}
      {d && <Body d={d} />}
      {d && at.page && <p className="hint"><a className="go" href={at.page} onClick={onLink}>See more on the {at.label} page</a></p>}
    </>
  );
}

function Body({ d }: { d: SummaryData }) {
  // The main lists of each summary. When Salesforce shares none of them, say so once.
  const main: Block<unknown>[] =
    d.program === "resiliency" ? [d.risk, d.notContacted, d.invited, d.current]
    : d.program === "service-dog" ? [d.newApps, d.waiting, d.open, d.dogWaiting]
    : [d.waiting, d.received, d.signups];
  if (main.every((b) => !b.available)) return <p className="empty">Your Salesforce access doesn&rsquo;t include this summary.</p>;
  if (d.program === "resiliency") return <Resiliency d={d} />;
  if (d.program === "service-dog") return <ServiceDog d={d} />;
  return <Community d={d} />;
}

const when = (d: { days: SummaryDays }) => (d.days === 1 ? "since yesterday" : "in the last 7 days");

// ── Resiliency ───────────────────────────────────────────────────────────────

function Resiliency({ d }: { d: ResiliencySummary }) {
  const enrolled = d.current.rows.reduce((n, c) => n + c.enrolled, 0);
  return (
    <>
      <Glance items={[
        { to: "risk", label: "High-risk awaiting follow-up", n: d.risk, urgent: true },
        { to: "notcontacted", label: "New interest not contacted", n: d.notContacted },
        { to: "unreached", label: "Couldn’t reach them", n: d.unreached },
        { to: "invited", label: "Waiting on their intake", n: d.invited },
        { to: "awaiting", label: "Waiting for a cohort", n: d.awaiting },
        { to: "current", label: "In a current or next cohort", n: { available: d.current.available, count: enrolled } },
        { to: "checkins", label: "Check-ins outstanding", n: d.checkins },
      ]} />
      <FormProblems d={d} />
      <Section id="risk" title="High-risk follow-ups" count={d.risk.count} available={d.risk.available} hint="Open until the follow-up is recorded as complete. Anyone we couldn’t reach is in their own list below.">
        <OutreachRows rows={d.risk.rows} empty="No high-risk follow-ups are open." label={(o) => o.label ?? "Not in a cohort yet"} />
      </Section>
      <Section id="notcontacted" title="New interest, not contacted yet" count={d.notContacted.count} available={d.notContacted.available}>
        <OutreachRows rows={d.notContacted.rows} empty="Everyone with new interest has been contacted." label={(o) => o.label} />
      </Section>
      <Section id="newinterest" title={`Interest forms ${when(d)}`} count={d.newInterest.count} available={d.newInterest.available}>
        <PersonRows rows={d.newInterest.rows} empty={`No interest forms ${when(d)}.`} verb="Form received" />
      </Section>
      <Section id="newintake" title={`Intakes completed ${when(d)}`} count={d.newIntake.count} available={d.newIntake.available}>
        <PersonRows rows={d.newIntake.rows} empty={`No intakes completed ${when(d)}.`} verb="Intake done" outreach={false} />
      </Section>
      <Section id="invited" title="Waiting on their intake" count={d.invited.count} available={d.invited.available} hint="Invited, intake not done. Reminder emails stop after 10 days, so those people need a call.">
        <PersonRows rows={d.invited.rows} empty="Nobody is waiting on an intake." verb="Interest" />
      </Section>
      <Section id="awaiting" title="Intake done, waiting for a cohort" count={d.awaiting.count} available={d.awaiting.available}>
        <PersonRows rows={d.awaiting.rows} empty="Nobody is waiting for a cohort." verb="Interest" />
      </Section>
      <Section id="current" title="Current and next cohorts" count={d.current.count} available={d.current.available}>
        <CohortTable rows={d.current.rows} empty="No cohort is planned or running." />
      </Section>
      <Section
        id="checkins" title="Check-ins outstanding" count={d.checkins.count} available={d.checkins.available}
        hint={d.newlyLapsed ? `${d.newlyLapsed} lapsed ${when(d)}.` : undefined}
      >
        {d.checkins.rows.length === 0 ? <p className="empty">No check-ins are outstanding.</p> : (
          <FirstRows rows={lateFirst(d.checkins.rows)} what="check-ins">
            {(shown) => (
              <Table head={["Person", "Cohort", "Check-in", "Status", "Due"]}>
                {shown.map((k, i) => (
                  <tr key={i}>
                    <td data-label="Person"><PersonLink id={k.personId} name={k.name} /></td>
                    <td data-label="Cohort">{k.cohort}</td>
                    <td data-label="Check-in">{k.wave}</td>
                    <td data-label="Status">{k.status}{k.overdue && <> <span className="tag-overdue">Late</span></>}</td>
                    <td data-label="Due">{shortDate(k.due) || "Not set"}</td>
                  </tr>
                ))}
              </Table>
            )}
          </FirstRows>
        )}
      </Section>
      <Section id="past" title="Finished cohorts, most recent first" count={d.past.count} available={d.past.available}>
        <CohortTable rows={d.past.rows} empty="No finished cohorts." />
      </Section>
      <Section id="changes" title={`Removed or reinstated ${when(d)}`} count={d.changes.count} available={d.changes.available}>
        {d.changes.rows.length === 0 ? <p className="empty">No changes {when(d)}.</p> : (
          <ul className="rows">
            {d.changes.rows.map((c) => (
              <li key={c.id}><PersonLink id={c.personId} name={c.name} /><span className="tag">{c.change}</span><span className="row-meta">{join(shortDate(c.on), c.by && `by ${c.by}`)}</span></li>
            ))}
          </ul>
        )}
      </Section>
      <History d={d} />
    </>
  );
}

function CohortTable({ rows, empty }: { rows: SumCohort[]; empty: string }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  return (
    <Table head={["Cohort", "Status", "Dates", "Seats", "High-risk open", "High-risk closed", "Check-ins outstanding"]}>
      {rows.map((c) => (
        <tr key={c.id}>
          <td data-label="Cohort"><a className="go" href={`/resiliency?cohort=${c.id}`} onClick={onLink}>{c.name}</a></td>
          <td data-label="Status">{join(c.status, c.type)}</td>
          <td data-label="Dates">{[shortDate(c.start), shortDate(c.end)].filter(Boolean).join(" to ") || "Not set"}</td>
          <td data-label="Seats">{c.capacity ? `${c.enrolled} of ${c.capacity}` : c.enrolled}</td>
          <td data-label="High-risk open">{c.openRisk}</td>
          <td data-label="High-risk closed">{c.closedRisk}</td>
          <td data-label="Check-ins outstanding">{c.checkins}{c.lapsed > 0 && ` (${c.lapsed} lapsed)`}</td>
        </tr>
      ))}
    </Table>
  );
}

// ── Service dog ──────────────────────────────────────────────────────────────

function ServiceDog({ d }: { d: ServiceDogSummary }) {
  const known = d.open.rows.some((a) => a.resiliencyDone !== null) || d.open.rows.length === 0;
  const notDone = d.open.rows.filter((a) => a.resiliencyDone === false);
  return (
    <>
      <Glance items={[
        { to: "newapps", label: `New applications ${when(d)}`, n: d.newApps },
        { to: "waiting", label: "Waiting for outreach", n: d.waiting, urgent: true },
        { to: "unreached", label: "Couldn’t reach them", n: d.unreached },
        { to: "open", label: "Open applications", n: d.open },
        { to: "resiliency", label: "Open, Resiliency not finished", n: { available: d.open.available && known, count: notDone.length } },
        { to: "dogoverdue", label: "Dog check-ins overdue", n: d.dogOverdue, urgent: true },
      ]} />
      <FormProblems d={d} />
      <Section id="newapps" title={`New applications ${when(d)}`} count={d.newApps.count} available={d.newApps.available}>
        <AppTable rows={d.newApps.rows} empty={`No new applications ${when(d)}.`} />
      </Section>
      <Section id="waiting" title="Waiting for outreach" count={d.waiting.count} available={d.waiting.available}>
        <OutreachRows rows={d.waiting.rows} empty="Every applicant has been contacted." label={() => null} />
      </Section>
      <Section id="open" title="Open applications" count={d.open.count} available={d.open.available} hint="Flags is a count only. The wording is on the application in Salesforce.">
        <AppTable rows={d.open.rows} empty="No open applications." />
      </Section>
      <Section id="resiliency" title="Open applicants who haven't finished Resiliency" count={notDone.length} available={d.open.available && known}>
        {notDone.length === 0 ? <p className="empty">Every open applicant has finished Resiliency.</p> : (
          <ul className="rows">
            {notDone.map((a) => (
              <li key={a.id}><PersonLink id={a.personId} name={a.name} /><span className="tag">{a.resiliency ?? "Not started"}</span><span className="row-meta">{join(a.cohort, a.stage)}</span></li>
            ))}
          </ul>
        )}
      </Section>
      {d.open.available && (
        <Section id="stages" title="Applications by stage">
          <ul className="stage-bar">
            {d.stages.map((s) => (
              <li key={s.stage} className={s.closed ? "closed" : ""}><span className="stage-count">{s.count}</span><span className="stage-name">{s.stage}</span></li>
            ))}
          </ul>
        </Section>
      )}
      <Section id="dogdone" title={`Dog check-ins completed ${when(d)}`} count={d.dogDone.count} available={d.dogDone.available} hint="Scores stay in Salesforce. Flagged means the answers need a look today.">
        <DogRows rows={d.dogDone.rows} empty={`No dog check-ins completed ${when(d)}.`} verb="Completed" />
      </Section>
      <Section id="dogwaiting" title="Dog check-ins waiting on the handler" count={d.dogWaiting.count} available={d.dogWaiting.available}>
        <DogRows rows={d.dogWaiting.rows} empty="No check-ins are waiting on a handler." verb="Invited" max={d.dogReminderMax} />
      </Section>
      <Section id="dogoverdue" title="Dog check-ins overdue" count={d.dogOverdue.count} available={d.dogOverdue.available} hint={`No answer after ${d.dogReminderMax} reminders. Call the handler.`}>
        <DogRows rows={d.dogOverdue.rows} empty="No check-ins are overdue." verb="Overdue since" />
      </Section>
      {d.dogNotSent.count > 0 && (
        <Section id="dognotsent" title="Dog check-ins that weren't sent" count={d.dogNotSent.count} hint="Due, but no invitation went out. Check the handler's email address in Salesforce.">
          <DogRows rows={d.dogNotSent.rows} empty="" verb="Was due" />
        </Section>
      )}
      <Section id="dogupcoming" title="Dog check-ins due in the next 7 days" count={d.dogUpcoming.count} available={d.dogUpcoming.available}>
        <DogRows rows={d.dogUpcoming.rows} empty="No check-ins are due." verb="Due" />
      </Section>
      <History d={d} />
    </>
  );
}

function AppTable({ rows, empty }: { rows: SumDogApp[]; empty: string }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  return (
    <Table head={["Applicant", "Stage", "Submitted", "Fee", "Flags", "Resiliency", "Outreach"]}>
      {rows.map((a) => (
        <tr key={a.id}>
          <td data-label="Applicant"><PersonLink id={a.personId} name={a.name} /> <span className="muted small">{a.ref}</span></td>
          <td data-label="Stage">{a.stage}</td>
          <td data-label="Submitted">{a.submittedOn ? `${shortDate(a.submittedOn)} (${dayCount(a.days)})` : "Not yet"}</td>
          <td data-label="Fee">{a.fee}</td>
          <td data-label="Flags">{a.flags === null ? "–" : a.flags > 0 ? <strong>{a.flags}</strong> : 0}</td>
          <td data-label="Resiliency">{a.resiliency ?? "–"}</td>
          <td data-label="Outreach">{lastOutreach(a) || "None yet"}</td>
        </tr>
      ))}
    </Table>
  );
}

function DogRows({ rows, empty, verb, max }: { rows: SumDogCheckin[]; empty: string; verb: string; max?: number }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  return (
    <ul className="rows">
      {rows.map((r) => (
        <li key={r.id}>
          <strong>{r.dog}</strong>
          <span className="row-meta">{r.checkIn}</span>
          {r.flagged && <span className="tag-overdue">Flagged</span>}
          <span>Handler: <PersonLink id={r.personId} name={r.name} /></span>
          <Reach phone={r.phone} email={r.email} />
          <span className="row-meta">{join(r.on && `${verb} ${shortDate(r.on)}`, max !== undefined && `${r.reminders} of ${max} reminders sent`)}</span>
        </li>
      ))}
    </ul>
  );
}

// ── Community relations ──────────────────────────────────────────────────────

function Community({ d }: { d: CommunitySummary }) {
  return (
    <>
      <Glance items={[
        { to: "waiting", label: "Waiting for follow-up", n: d.waiting, urgent: true },
        { to: "unreached", label: "Couldn’t reach them", n: d.unreached },
        { to: "received", label: `Received ${when(d)}`, n: d.received },
        { to: "updated", label: `Followed up ${when(d)}`, n: d.updated },
        { to: "signups", label: `Event sign-ups ${when(d)}`, n: d.signups },
        { to: "events", label: "Volunteer events", n: d.events },
      ]} />
      <FormProblems d={d} />
      <Section id="waiting" title="Waiting for follow-up" count={d.waiting.count} available={d.waiting.available}>
        <OutreachRows rows={d.waiting.rows} empty="Every inquiry has been answered." label={(o) => o.reason} />
      </Section>
      <Section id="received" title={`Received ${when(d)}`} count={d.received.count} available={d.received.available}>
        <LogRows rows={d.received.rows} empty={`Nothing received ${when(d)}.`} received />
      </Section>
      <Section id="signups" title={`Event sign-ups ${when(d)}`} count={d.signups.count} available={d.signups.available}>
        {d.signups.rows.length === 0 ? <p className="empty">No new event sign-ups.</p> : (
          <FirstRows rows={d.signups.rows} what="sign-ups">
            {(shown) => (
              <ul className="rows">
                {shown.map((s) => (
                  <li key={s.id}><PersonLink id={s.personId} name={s.name} /><span>{s.event}</span><span className="tag">{s.status}</span><Reach phone={s.phone} email={s.email} /><span className="row-meta">Signed up {shortDate(s.on)}</span></li>
                ))}
              </ul>
            )}
          </FirstRows>
        )}
      </Section>
      <Section id="events" title="Volunteer events" count={d.events.count} available={d.events.available}>
        {d.events.rows.length === 0 ? <p className="empty">No upcoming volunteer events in Salesforce. Each event on the website needs its own Volunteers Campaign so sign-ups are tracked.</p> : (
          <Table head={["Event", "Date", "Confirmed", "All sign-ups"]}>
            {d.events.rows.map((e) => (
              <tr key={e.id}>
                <td data-label="Event">{e.name}</td>
                <td data-label="Date">{shortDate(e.start) || "No date set"}{e.past && " (past)"}</td>
                <td data-label="Confirmed">{e.confirmed}</td>
                <td data-label="All sign-ups">{e.total}</td>
              </tr>
            ))}
          </Table>
        )}
      </Section>
      {d.skills && (
        <Section id="skills" title="Volunteers by skill" count={d.skills.total} available={d.skills.available} hint="A person can be in more than one group.">
          {d.skills.groups.length === 0 ? <p className="empty">No volunteers have skills on file yet.</p> : (
            <ul className="rows">
              {d.skills.groups.map((g) => (
                <li key={g.name}><strong>{g.name} ({g.people})</strong><span className="row-meta">{g.skills.map((k) => `${k.skill} ${k.count}`).join(", ")}</span></li>
              ))}
            </ul>
          )}
        </Section>
      )}
      <History d={d} />
    </>
  );
}

// ── shared pieces ────────────────────────────────────────────────────────────

const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ");
const dayCount = (n: number | null) => (n === null ? "" : n <= 0 ? "today" : `${n} day${n === 1 ? "" : "s"}`);
/** Late ones first, so they aren't the ones behind "Show all". */
const lateFirst = <T extends { overdue: boolean }>(rows: T[]): T[] => [...rows].sort((a, b) => Number(b.overdue) - Number(a.overdue));
/** "Contacted by Pat, Dec 9, 2026". */
function lastOutreach(o: LastOutreach): string {
  if (!o.outreachStatus) return "";
  return `${o.outreachStatus}${o.outreachBy ? ` by ${o.outreachBy}` : ""}${o.outreachOn ? `, ${shortDate(o.outreachOn)}` : ""}`;
}

/** The numbers at the top. Each one jumps to its list below, without a step of its own: the Back button can still open the page above as it was left. */
function Glance({ items }: { items: { to: string; label: string; n: { available: boolean; count: number }; urgent?: boolean }[] }) {
  return (
    <section aria-labelledby="glance">
      <h2 id="glance" className="sr-only">At a glance</h2>
      <div className="tiles">
        {items.map((t) => (
          <JumpTo key={t.to} id={t.to} className={`tile cut compact${t.urgent && t.n.count > 0 ? " urgent" : ""}`}>
            <span className="tile-count">{t.n.available ? t.n.count : "–"}</span>
            <span className="tile-label">{t.label}</span>
          </JumpTo>
        ))}
      </div>
    </section>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <table className="dtable">
      <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{children}</tbody>
    </table>
  );
}

/** Phone and email as links, or a plain note when there is nothing on file. */
function Reach({ phone, email }: { phone: string | null; email: string | null }) {
  if (!phone && !email) return <span className="row-meta">No phone or email on file</span>;
  return (
    <>
      {phone && <a className="link-btn" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a>}
      {email && <a className="link-btn" href={`mailto:${email}`}>{email}</a>}
    </>
  );
}

function PersonRows({ rows, empty, verb, outreach = true }: { rows: SumPerson[]; empty: string; verb: string; outreach?: boolean }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  return (
    <FirstRows rows={rows} what="people">
      {(shown) => (
        <ul className="rows">
          {shown.map((r, i) => (
            <li key={`${r.personId}-${i}`}>
              <PersonLink id={r.personId} name={r.name} />
              {r.possibleDuplicate && <span className="tag">Possible duplicate</span>}
              {r.remindersDone && <span className="tag">Reminders finished</span>}
              <Reach phone={r.phone} email={r.email} />
              <span className="row-meta">{join(r.label, r.on && `${verb} ${shortDate(r.on)} (${dayCount(r.days)})`, outreach && (lastOutreach(r) || "No outreach yet"))}</span>
            </li>
          ))}
        </ul>
      )}
    </FirstRows>
  );
}

/** People waiting on us, longest first, with the outreach form in place. */
function OutreachRows({ rows, empty, label }: { rows: SumOutreach[]; empty: string; label: (o: SumOutreach) => string | null }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  return <ul className="rows">{rows.map((o) => <OutreachRow key={o.outreachId} o={o} label={label(o)} />)}</ul>;
}

function OutreachRow({ o, label }: { o: SumOutreach; label: string | null }) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  // The row stays in place after saving, so the result is seen; Refresh re-reads the lists.
  const { busy, save, result, saved } = useRecordOutreach(o.outreachId, () => setOpen(false));
  return (
    <li>
      <Who o={o} />
      {label && <span className="tag">{label}</span>}
      {o.overdue && !saved && <span className="tag-overdue">Overdue</span>}
      {!(o.open && !saved) && <Reach phone={o.phone} email={o.email} />}
      <span className="row-meta">
        {join(o.days !== null && (o.days <= 0 ? "Opened today" : `Waiting ${dayCount(o.days)}`), o.outreachOn && lastOutreach(o), o.owner ? `Owner: ${o.owner}` : "Unassigned")}
      </span>
      {o.details && <p className="row-note details-text">{o.details}</p>}
      <LinkCaution text={o.details} staff />
      {o.open && !saved && <ReachOut to={{ id: o.outreachId, reason: o.reason, name: o.name, phone: o.phone, email: o.email, trying: o.trying }} onReached={() => { setStart("Contacted"); setOpen(true); }} />}
      {o.open && !saved && (
        <button type="button" className="btn-line rec" aria-expanded={open} onClick={() => { setStart(""); setOpen((x) => !x); }}>
          {open ? "Close" : "Record what happened"}<span className="sr-only"> for {o.name}</span>
        </button>
      )}
      {(open || result) && (
        <div className="row-form">
          {open && <OutreachForm id={o.outreachId} reason={o.reason} busy={busy} onSave={save} start={start} key={start} />}
          {result}
        </div>
      )}
    </li>
  );
}

function Who({ o }: { o: SumOutreach }) {
  if (o.personId || !o.leadUrl) return <PersonLink id={o.personId} name={o.name} />;
  return <a className="link-btn plink" href={o.leadUrl} target="_blank" rel="noopener noreferrer">{o.name}<span className="sr-only"> (opens in Salesforce)</span></a>;
}

/** Read-only outreach lines: who, status, by whom and when. Notes are on the person page. */
function LogRows({ rows, empty, received = false }: { rows: SumOutreach[]; empty: string; received?: boolean }) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  return (
    <FirstRows rows={rows} what="entries">
      {(shown) => (
        <ul className="rows">
          {shown.map((o) => (
            <li key={o.outreachId}>
              <Who o={o} />
              <span className="tag">{o.reason}</span>
              <span className="row-meta">{join(received && `Received ${ago(o.on && `${o.on}T12:00:00`) || "recently"}`, lastOutreach(o))}</span>
            </li>
          ))}
        </ul>
      )}
    </FirstRows>
  );
}

function History({ d }: { d: SummaryData }) {
  return (
    <>
      <Section id="unreached" title="Couldn’t reach them" count={d.unreached.count} available={d.unreached.available} hint="Staff tried and couldn’t reach them, whenever that was. They stay here until someone does, or marks it done.">
        <OutreachRows rows={d.unreached.rows} empty="Nobody is on this list." label={(o) => reasonWords(o.reason)} />
      </Section>
      <Section id="updated" title={`Outreach recorded ${when(d)}`} count={d.updated.count} available={d.updated.available}>
        <LogRows rows={d.updated.rows} empty={`No outreach recorded ${when(d)}.`} />
      </Section>
      <Section id="earlier" title="Earlier outreach, last 30 days" count={d.earlier.count} available={d.earlier.available} hint="Notes are on each person's page.">
        <LogRows rows={d.earlier.rows} empty="No other outreach in the last 30 days." />
      </Section>
    </>
  );
}

/** Shown only when a form failed or a file was saved without a person. */
function FormProblems({ d }: { d: SummaryData }) {
  const files = d.orphanFiles ?? 0;
  if (d.formErrors.count === 0 && files === 0) return null;
  return (
    <Section id="forms" title={`Form problems ${when(d)}`} count={d.formErrors.count + files}>
      <ul className="rows">
        {d.formErrors.rows.map((f) => (
          <li key={f.id}><strong>{f.form ?? "FormAssembly"}</strong><span className="row-meta">{join(f.receivedOn && ago(f.receivedOn), f.status, f.ref)}</span></li>
        ))}
        {files > 0 && <li><strong>{files} file{files === 1 ? "" : "s"} saved without a person</strong></li>}
      </ul>
      <p className="hint"><a className="go" href="/systems" onClick={onLink}>See details in Systems &amp; Governance</a></p>
    </Section>
  );
}
