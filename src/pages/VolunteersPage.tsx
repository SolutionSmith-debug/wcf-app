import { useCallback, useEffect, useState } from "react";
import { eventErrorText, eventsApi } from "../lib/events-api";
import type { HoursLog, VolunteerMatches, VolunteerOptions } from "../lib/events-types";
import { dueDate, shortDate, timeOfDay } from "../lib/format";
import { onLink, volunteersHref, type VolunteersView } from "../lib/router";
import { NOWHERE, areaName, stateOf } from "../lib/volunteer-areas";
import { FirstRows } from "../components/FirstRows";
import { PersonLink, Section } from "../components/Section";
import { OneVolunteer } from "../components/volunteers/OneVolunteer";
import { SkillsMap } from "../components/volunteers/SkillsMap";
import { ToApprove, useWaiting, type Waiting } from "../components/volunteers/ToApprove";
import { hoursText } from "./CheckInPage";
import "../styles/events.css";

/** Volunteers: hours given (and what staff do for one volunteer), hours to approve, where people and their skills are, and finding volunteers by skill. */
export function VolunteersPage(view: VolunteersView) {
  const { tab } = view;
  const waiting = useWaiting();
  return (
    <>
      <div className="page-head">
        <h1>Volunteers</h1>
        <p className="fresh">Hours given, and who can help with what. From Salesforce volunteer records.</p>
      </div>
      <nav className="vtabs" aria-label="Volunteers">
        <a href="/volunteers" onClick={onLink} aria-current={tab === "hours" ? "page" : undefined}>Hours</a>
        {(waiting.d || waiting.err || tab === "approve") && (
          <a href="/volunteers?tab=approve" onClick={onLink} aria-current={tab === "approve" ? "page" : undefined}>To approve{waiting.d && ` (${waiting.d.waiting.length}${waiting.d.more ? "+" : ""})`}</a>
        )}
        <a href="/volunteers?tab=map" onClick={onLink} aria-current={tab === "map" ? "page" : undefined}>Skills map</a>
        <a href="/volunteers?tab=find" onClick={onLink} aria-current={tab === "find" ? "page" : undefined}>Find by skill</a>
      </nav>
      {tab === "hours" && <Hours waiting={waiting} />}
      {tab === "approve" && <ToApprove w={waiting} />}
      {tab === "map" && <SkillsMap {...view} />}
      {tab === "find" && <Find key={volunteersHref(view)} {...view} />}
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
        {t.hoursToFill > 0 && <div className="ev-stat"><span className="ev-n">{t.hoursToFill}</span><span className="ev-l">check-ins without hours</span></div>}
      </div>

      {(w.d || w.closed || w.err) && <OneVolunteer log={log} approves={w.d !== null} onLog={setLog} onChanged={(x) => { w.set(x); reload(); }} />}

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
                      {r.eventId && <> · <a href={`/check-in/${r.eventId}`} onClick={onLink}>{r.event ?? "Event"}</a></>}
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

const num = (n: number) => (Math.round(n * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 });
const howText = (m: string | null) => (m === "Scan" ? "pass scanned" : m === "Tap" ? "checked in" : m === "Walk-in" ? "walk-in" : m === "Entered" ? "added afterwards" : m === "Logged" ? "logged by the volunteer" : null);

const EMPTY: VolunteerOptions = { skills: [], groups: [], availability: [] };

/** Find volunteers with the skills (or skill groups) asked for, starting from what was picked on the map. Best match first; no contact details here. */
function Find({ group, skill, area }: VolunteersView) {
  const [groups, setGroups] = useState<string[]>(group && !skill ? [group] : []);
  const [skills, setSkills] = useState<string[]>(skill ? [skill] : []);
  const [avail, setAvail] = useState<string[]>([]);
  const [where, setWhere] = useState(area);
  const [areas, setAreas] = useState<VolunteerMatches["areas"] | null>(null);
  const [m, setM] = useState<VolunteerMatches | null>(null);
  const [options, setOptions] = useState<VolunteerOptions>(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const key = [groups.join(";"), skills.join(";"), avail.join(";"), where].join("|");

  useEffect(() => {
    let live = true;
    setErr(null);
    setM(null);
    eventsApi.find(skills, groups, avail, where).then((x) => {
      if (!live) return;
      setM(x);
      setOptions(x.options);
      setAreas(x.areas);
    }).catch((e) => live && setErr(eventErrorText(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const toggle = (list: string[], set: (x: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const chips = (all: string[], on: string[], set: (x: string[]) => void) => all.map((v) => (
    <button key={v} type="button" className="chip" aria-pressed={on.includes(v)} onClick={() => toggle(on, set, v)}>{v}</button>
  ));
  const byGroup = options.groups.map((g) => ({ g, skills: options.skills.filter((s) => s.group === g).map((s) => s.skill) }))
    .concat([{ g: "", skills: options.skills.filter((s) => !s.group || !options.groups.includes(s.group)).map((s) => s.skill) }])
    .filter((x) => x.skills.length > 0);
  const asked = groups.length + skills.length > 0;

  return (
    <>
      <div className="panel vfilter">
        <fieldset>
          <legend>Skill groups</legend>
          <div className="chips wrap">{chips(options.groups, groups, setGroups)}</div>
        </fieldset>
        <details>
          <summary>Pick exact skills{skills.length > 0 && ` (${skills.length} picked)`}</summary>
          {byGroup.map(({ g, skills: list }) => (
            <fieldset key={g || "other"}>
              <legend>{g || "Other skills"}</legend>
              <div className="chips wrap">{chips(list, skills, setSkills)}</div>
            </fieldset>
          ))}
        </details>
        <fieldset>
          <legend>Available</legend>
          <div className="chips wrap">{chips(options.availability, avail, setAvail)}</div>
        </fieldset>
        <div className="field vol-where">
          <label htmlFor="find-area">Where</label>
          <WhereSelect areas={areas} value={where} onChange={setWhere} />
        </div>
        {(asked || avail.length > 0 || where) && <button type="button" className="link-btn" onClick={() => { setGroups([]); setSkills([]); setAvail([]); setWhere(null); }}>Clear all</button>}
      </div>

      {err && <p className="error" role="alert">{err}</p>}
      <Section id="matches" title={where ? `${asked ? "Best matches" : "Volunteers"}: ${areaName(where)}` : asked ? "Best matches" : "All volunteers"} count={m?.shown}
        hint={asked ? "Most matching skills first, then most hours. People who didn't say when they're free are included." : "Pick a skill group or skills above to narrow this down. Most hours first."}>
        {!m && !err && <p className="empty">Looking…</p>}
        {m && m.people.length === 0 && <p className="empty">{where ? "Nobody there matches yet. Try Anywhere, or fewer skills." : "Nobody has those skills on file yet."}</p>}
        {m && m.people.length > 0 && (
          <FirstRows rows={m.people} what="volunteers">
            {(shown) => (
              <ul className="rows">
                {shown.map((p) => (
                  <li key={p.id} className="match">
                    <PersonLink id={p.id} name={p.name} />
                    <span className="row-meta">
                      {[p.skills.length ? p.skills.join(", ") : "No skills on file", p.availability.length ? `Free: ${p.availability.join(", ")}` : null,
                        p.hours > 0 ? hoursText(p.hours) : "no hours yet", p.lastDay ? `last helped ${shortDate(p.lastDay)}` : null, p.area && p.area !== NOWHERE ? `${areaName(p.area)}${p.areaBy === "phone" ? " (from phone number)" : ""}` : null,
                        p.status && p.status !== "Active" ? p.status : null]
                        .filter(Boolean).join(" · ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </FirstRows>
        )}
        {m?.more && <p className="hint">Showing the best {m.shown}. Pick more skills to narrow the list.</p>}
      </Section>
    </>
  );
}

/** Only places where someone is, with how many; Florida's areas first. */
function WhereSelect({ areas: found, value, onChange }: { areas: { id: string; n: number }[] | null; value: string | null; onChange: (area: string | null) => void }) {
  const areas = found ?? [];
  const [florida, elsewhere] = [areas.filter((a) => stateOf(a.id) === "FL"), areas.filter((a) => stateOf(a.id) !== "FL")];
  const inFlorida = florida.reduce((n, a) => n + a.n, 0);
  const option = (a: { id: string; n: number }) => <option key={a.id} value={a.id}>{areaName(a.id)} ({a.n})</option>;
  return (
    <select id="find-area" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Anywhere</option>
      {value && !areas.some((a) => a.id === value) && !(value === "FL" && inFlorida > 0) && <option value={value}>{areaName(value)}{found && " (0)"}</option>}
      {florida.length > 0 && <optgroup label="Florida"><option value="FL">All of Florida ({inFlorida})</option>{florida.map(option)}</optgroup>}
      {elsewhere.length > 0 && <optgroup label="Elsewhere">{elsewhere.map(option)}</optgroup>}
    </select>
  );
}
