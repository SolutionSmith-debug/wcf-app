import { useEffect, useId, useState } from "react";
import { eventErrorText, eventsApi } from "../../lib/events-api";
import type { VolunteerMatches, VolunteerOptions, VolunteerPerson } from "../../lib/events-types";
import { fullDay, shortDate, todayEt } from "../../lib/format";
import { onLink, type VolunteersView } from "../../lib/router";
import { LoadError } from "../LoadError";
import { useData } from "../../lib/useData";
import { useSettled } from "../../lib/useLiveSearch";
import { NOWHERE, NO_COUNTY, areaName, placeName, stateOf } from "../../lib/volunteer-areas";
import { hoursText } from "../../pages/CheckInPage";
import { Facts } from "../EventNotes";
import { FirstRows } from "../FirstRows";
import { Hit } from "../PersonFind";
import { PersonLink, Section } from "../Section";

const EMPTY: VolunteerOptions = { skills: [], groups: [], availability: [] };
/** Before the first answer: no choices, no counties and no names for them. */
const NOTHING: Pick<VolunteerMatches, "options" | "types" | "counties" | "names"> & { areas: VolunteerMatches["areas"] | null } = { options: EMPTY, types: [], areas: null, counties: [], names: {} };

/**
 * Who should I ask? Everyone who volunteers or signed up for an event, in one list: narrowed by name, skill, free time, place
 * and what staff noted to ask them first for. Starts from what was picked on the map. No contact details here.
 */
export function PeopleList({ group, skill, area }: VolunteersView) {
  const [text, setText] = useState("");
  const { settled: q, now } = useSettled(text);
  const [type, setType] = useState<string | null>(null);
  const [groups, setGroups] = useState<string[]>(group && !skill ? [group] : []);
  const [skills, setSkills] = useState<string[]>(skill ? [skill] : []);
  const [avail, setAvail] = useState<string[]>([]);
  const [where, setWhere] = useState(area);
  const picks = JSON.stringify([type, groups, skills, avail, where]);
  const { data, err, retry } = useData<VolunteerMatches>(() => eventsApi.people({ q, type, skills, groups, availability: avail, area: where }), `${picks}|${q}`, { text: eventErrorText });
  // The last list stays while the next letter's loads, but never under other picks. The choices always stay.
  const [last, setLast] = useState<{ m: VolunteerMatches; q: string; picks: string } | null>(null);
  useEffect(() => { if (data) setLast({ m: data, q, picks }); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const kept = !err && last?.picks === picks ? last : null, m = data ?? kept?.m ?? null, named = data ? q : kept?.q ?? "";
  const { options, types, areas, counties, names } = data ?? last?.m ?? NOTHING;
  const id = useId();

  const toggle = (list: string[], set: (x: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const chips = (all: string[], on: string[], set: (x: string[]) => void) => all.map((v) => (
    <button key={v} type="button" className="chip" aria-pressed={on.includes(v)} onClick={() => toggle(on, set, v)}>{v}</button>
  ));
  const byGroup = options.groups.map((g) => ({ g, skills: options.skills.filter((s) => s.group === g).map((s) => s.skill) }))
    .concat([{ g: "", skills: options.skills.filter((s) => !s.group || !options.groups.includes(s.group)).map((s) => s.skill) }])
    .filter((x) => x.skills.length > 0);
  const asked = groups.length + skills.length > 0, folded = skills.length + avail.length + (where ? 1 : 0);
  const clear = () => { setText(""); setType(null); setGroups([]); setSkills([]); setAvail([]); setWhere(null); };
  const title = [type ? `Ask first for ${type}` : asked ? "Best matches" : "Everyone", where && placeName(where, names)].filter(Boolean).join(": ");

  return (
    <>
      <div className="panel vfilter">
        <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); now(); }}>
          <label htmlFor={`${id}-q`}>Name</label>
          <div className="search-row find-row">
            <input id={`${id}-q`} type="search" value={text} maxLength={60} autoComplete="off" spellCheck={false} onChange={(e) => setText(e.target.value)} />
          </div>
          <p className="sr-only" role="status">{m && named ? `${m.total} ${m.total === 1 ? "person" : "people"} for \u201c${named}\u201d` : ""}</p>
        </form>
        <fieldset>
          <legend>Can help with</legend>
          <div className="chips wrap">{chips(options.groups, groups, setGroups)}</div>
        </fieldset>
        {types.length > 0 && (
          <fieldset>
            <legend>Ask first for</legend>
            <div className="chips wrap">{types.map((t) => <button key={t} type="button" className="chip" aria-pressed={type === t} onClick={() => setType(type === t ? null : t)}>{t}</button>)}</div>
          </fieldset>
        )}
        <details>
          <summary>Exact skills, free times and place{folded > 0 && ` (${folded} picked)`}</summary>
          {byGroup.map(({ g, skills: list }) => (
            <fieldset key={g || "other"}>
              <legend>{g || "Other skills"}</legend>
              <div className="chips wrap">{chips(list, skills, setSkills)}</div>
            </fieldset>
          ))}
          <fieldset>
            <legend>Free</legend>
            <div className="chips wrap">{chips(options.availability, avail, setAvail)}</div>
          </fieldset>
          <div className="field vol-where">
            <label htmlFor="find-area">Where</label>
            <WhereSelect areas={areas} counties={counties} names={names} value={where} onChange={setWhere} />
          </div>
        </details>
        {(asked || folded > 0 || type || text) && <button type="button" className="link-btn" onClick={clear}>Clear all</button>}
      </div>

      {err && <LoadError err={err} retry={retry} />}
      <Section id="matches" title={title} count={m?.total}
        hint={type ? "People staff said to ask first, the ones with a great job noted at the top." : asked ? "Most matching skills first, then most hours. People who didn\u2019t say when they\u2019re free are included."
          : where === NO_COUNTY ? "Everyone who volunteers or signed up for an event in the last two years, without a ZIP code on their record that gives a county. Ask for one, and add it to their address in Salesforce."
          : "Everyone who volunteers or signed up for an event in the last two years. Most hours first."}>
        {!m && !err && <p className="empty">Looking&hellip;</p>}
        {m && m.people.length === 0 && <p className="empty">{nobody({ named, type, where, asked })}</p>}
        {m && m.people.length > 0 && (
          <FirstRows key={picks} rows={m.people} what="people">
            {(shown) => <ul className="rows">{shown.map((p) => <Row key={p.id} p={p} q={named} county={(p.county && names[p.county]) || null} />)}</ul>}
          </FirstRows>
        )}
        {m?.more && <p className="hint">Showing the first {m.shown}. Type a name or pick more to narrow the list.</p>}
      </Section>
    </>
  );
}

function nobody({ named, type, where, asked }: { named: string; type: string | null; where: string | null; asked: boolean }): string {
  if (named) return "Nobody by that name fits. Check the spelling, or clear the other picks.";
  if (type) return asked || where ? "No notes say to ask anyone like that first yet." : "No notes say to ask anyone first for these yet.";
  return where ? "Nobody there matches yet. Try Anywhere, or fewer skills." : "Nobody has those skills on file yet.";
}

/** One person: the name and what stands out, then what they can do, when, where, and what they have done. */
function Row({ p, q, county }: { p: VolunteerPerson; q: string; county: string | null }) {
  const place = p.area && p.area !== NOWHERE ? `${areaName(p.area)}${county && county !== areaName(p.area) ? `, ${county}` : ""}${p.areaBy === "phone" ? " (a guess, from their phone number)" : ""}` : null;
  const can = [p.skills.join(", "), p.availability.length > 0 && `Free: ${p.availability.join(", ")}`, place].filter(Boolean).join(" \u00b7 ");
  const did = [p.hours > 0 ? `${hoursText(p.hours)} given` : "No hours yet", p.lastDay && `last helped ${shortDate(p.lastDay)}`,
    p.events > 0 && `${p.events} ${p.events === 1 ? "event" : "events"}${p.came > 0 ? `, came to ${p.came}` : ""}`,
    p.lastEvent && `${(p.lastEventDay ?? "") > todayEt() ? "signed up for" : "latest:"} ${p.lastEvent}, ${fullDay(p.lastEventDay)}`].filter(Boolean).join(" \u00b7 ");
  return (
    <li className="vp">
      <div className="vp-top">
        <PersonLink id={p.own ? null : p.id} name={<Hit text={p.name} q={q} />} />
        {p.own && <span className="muted small">(you)</span>}
        {p.status === "New Sign Up" ? <span className="tag">New sign-up</span> : p.status && p.status !== "Active" && <span className="tag">{p.status}</span>}
        {p.skills.length === 0 && <span className="tag">No skills on file</span>}
        <Facts f={p} />
      </div>
      {can && <p>{can}</p>}
      <p className="muted">{did}{!p.own && <> &middot; <a className="link-btn" href={`/event-signups/person/${p.id}`} onClick={onLink}>Events and notes<span className="sr-only"> for {p.name}</span></a></>}</p>
    </li>
  );
}

/** Only places where someone is, with how many; Florida's areas first, then counties, for whoever has a ZIP code. */
function WhereSelect({ areas: found, counties, names, value, onChange }: { areas: { id: string; n: number }[] | null; counties: { id: string; n: number }[]; names: Record<string, string>; value: string | null; onChange: (area: string | null) => void }) {
  const areas = found ?? [];
  const [florida, elsewhere] = [areas.filter((a) => stateOf(a.id) === "FL"), areas.filter((a) => stateOf(a.id) !== "FL")];
  const inFlorida = florida.reduce((n, a) => n + a.n, 0);
  const option = (a: { id: string; n: number }) => <option key={a.id} value={a.id}>{placeName(a.id, names)} ({a.n})</option>;
  const placed = counties.filter((c) => stateOf(c.id)).sort((a, b) => placeName(a.id, names).localeCompare(placeName(b.id, names))), none = counties.find((c) => c.id === NO_COUNTY);
  return (
    <select id="find-area" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">Anywhere</option>
      {value && ![...areas, ...counties].some((a) => a.id === value) && !(value === "FL" && inFlorida > 0) && <option value={value}>{placeName(value, names)}{found && " (0)"}</option>}
      {florida.length > 0 && <optgroup label="Florida"><option value="FL">All of Florida ({inFlorida})</option>{florida.map(option)}</optgroup>}
      {elsewhere.length > 0 && <optgroup label="Elsewhere">{elsewhere.map(option)}</optgroup>}
      {(placed.length > 0 || none) && <optgroup label="County, from a ZIP code">{placed.map(option)}{none && option(none)}</optgroup>}
    </select>
  );
}
