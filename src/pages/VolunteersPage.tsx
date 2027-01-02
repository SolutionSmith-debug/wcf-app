import { useCallback, useEffect, useState } from "react";
import { eventErrorText, eventsApi } from "../lib/events-api";
import type { HoursLog } from "../lib/events-types";
import { dueDate, timeOfDay } from "../lib/format";
import { useMyTrack } from "../lib/my-track";
import { onLink, volunteersHref, type VolunteersView } from "../lib/router";
import { addsPeople, namesOutreach } from "../lib/tracks";
import { FirstRows } from "../components/FirstRows";
import { PersonLink, Section } from "../components/Section";
import { AddPerson } from "../components/volunteers/AddPerson";
import { OneVolunteer } from "../components/volunteers/OneVolunteer";
import { OutreachTab } from "../components/volunteers/OutreachTab";
import { PeopleList } from "../components/volunteers/PeopleList";
import { SkillsMap } from "../components/volunteers/SkillsMap";
import { ToApprove, useWaiting, type Waiting } from "../components/volunteers/ToApprove";
import { hoursText } from "./CheckInPage";
import "../styles/events.css";
import { PageTabs } from "../components/PageTabs";

/** Volunteers: who to ask, hours given (and what staff do for one volunteer), hours to approve, outreach volunteers, and where people and their skills are. */
export function VolunteersPage(view: VolunteersView) {
  const { tab } = view;
  const waiting = useWaiting(), me = useMyTrack(), outreach = namesOutreach(me);
  return (
    <>
      <div className="page-head">
        <h1>Volunteers</h1>
        <p className="fresh">Who can help with what, and the hours they have given. From Salesforce.</p>
      </div>
      <PageTabs label="Volunteers" tabs={[
        { href: "/volunteers", label: "People", on: tab === "people" },
        { href: "/volunteers?tab=hours", label: "Hours", on: tab === "hours" },
        ...(waiting.d || waiting.err || tab === "approve" ? [{ href: "/volunteers?tab=approve", label: `To approve${waiting.d ? ` (${waiting.d.waiting.length}${waiting.d.more ? "+" : ""})` : ""}`, on: tab === "approve" }] : []),
        ...(outreach || tab === "outreach" ? [{ href: "/volunteers?tab=outreach", label: "Outreach", on: tab === "outreach" }] : []),
        { href: "/volunteers?tab=map", label: "Map", on: tab === "map" },
        ...(addsPeople(me) ? [{ href: "/volunteers?tab=add", label: "Add someone", on: tab === "add" }] : []),
      ]} />
      {tab === "people" && <PeopleList key={volunteersHref(view)} {...view} />}
      {tab === "hours" && <Hours waiting={waiting} />}
      {tab === "approve" && <ToApprove w={waiting} />}
      {tab === "outreach" && <OutreachTab />}
      {tab === "add" && <AddPerson />}
      {tab === "map" && <SkillsMap {...view} />}
    </>
  );
}

function Hours({ waiting: w }: { waiting: Waiting }) {
  const [log, setLog] = useState<HoursLog | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    eventsApi.hoursLog().then((x) => live && setLog(x)).catch((e) => live && setErr(eventErrorText(e)));
    return () => { live = false; };
  }, []);
  // Work added below counts here. If it can't reload, the figures stay as they were.
  const reload = useCallback(() => { eventsApi.hoursLog().then(setLog).catch(() => undefined); }, []);

  if (err) return <p className="error" role="alert">{err}</p>;
  if (!log) return <p className="empty">Loading hours…</p>;
  const t = log.totals;
  return (
    <>
      <p className="fresh">Updated {log.asOf ? timeOfDay(log.asOf) : ""}.</p>
      <div className="ev-stats" role="group" aria-label="Volunteer hours">
        <div className="ev-stat"><span className="ev-n">{num(t.hoursYear)}</span><span className="ev-l">hours in the last 12 months</span></div>
        <div className="ev-stat"><span className="ev-n">{num(t.hoursMonth)}</span><span className="ev-l">hours in the last 30 days</span></div>
        <div className="ev-stat"><span className="ev-n">{t.volunteersYear}</span><span className="ev-l">volunteers in 12 months</span></div>
        {t.hoursToFill > 0 && <div className="ev-stat"><span className="ev-n">{t.hoursToFill}</span><span className="ev-l"><a className="link-btn" href={toFill(log)} onClick={onLink}>{t.hoursToFill === 1 ? "check-in" : "check-ins"} without hours</a></span></div>}
      </div>

      {w.d || w.closed || w.err ? <OneVolunteer log={log} approves={w.d !== null} sign={w.sign} onLog={setLog} onChanged={(x) => { w.set(x); reload(); }} />
        : <section className="panel one-vol-wait"><p className="empty">Loading&hellip;</p></section>}

      <Section id="top" title="Most hours in the last 12 months" count={log.top.length}>
        {log.top.length === 0 ? <p className="empty">No hours recorded yet.</p> : (
          <ol className="rows top-list">
            {log.top.map((p) => (
              <li key={p.personId}><PersonLink id={p.personId} name={p.name ?? "Name not shared"} /><span className="row-meta">{hoursText(p.hours)}</span></li>
            ))}
          </ol>
        )}
      </Section>

      <Section id="recent-hours" title="Hours in the last 90 days" count={log.rows.length} hint="Newest first. Change an event's hours on its check-in list.">
        {log.rows.length === 0 ? <p className="empty">No hours in the last 90 days.</p> : (
          <FirstRows rows={log.rows} what="entries">
            {(shown) => (
              <ul className="rows">
                {shown.map((r) => (
                  <li key={r.id}>
                    <PersonLink id={r.personId} name={r.name ?? "Name not shared"} />
                    <span className="row-meta">
                      {[dueDate(r.day), r.eventId ? null : r.event, r.hours === null ? "no hours yet" : hoursText(r.hours), howText(r.method)].filter(Boolean).join(" · ")}
                      {r.eventId && <> · <a className="link-btn" href={`/check-in/${r.eventId}`} onClick={onLink}>{r.event ?? "Event"}</a></>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </FirstRows>
        )}
      </Section>
    </>
  );
}

/** Where the missing hours are filled in: that event's list when only one needs them, else the list of events. */
function toFill(log: HoursLog): string {
  const missing = log.rows.filter((r) => r.hours === null), events = new Set(missing.map((r) => r.eventId));
  const [only] = events;
  return events.size === 1 && only && missing.length === log.totals.hoursToFill ? `/check-in/${only}` : "/check-in";
}

const num = (n: number) => (Math.round(n * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
const howText = (m: string | null) => (m === "Scan" ? "pass scanned" : m === "Tap" ? "checked in" : m === "Walk-in" ? "walk-in" : m === "Entered" ? "added afterwards" : m === "Logged" ? "logged by the volunteer" : null);
