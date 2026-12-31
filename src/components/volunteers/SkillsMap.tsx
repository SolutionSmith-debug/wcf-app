import "../../styles/volunteer-map.css";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { STATES } from "../../lib/development";
import { onMap } from "../../lib/donor-map";
import { eventErrorText, eventsApi } from "../../lib/events-api";
import type { VolunteerArea, VolunteerMap, VolunteerOptions } from "../../lib/events-types";
import { timeOfDay } from "../../lib/format";
import { onLink, restate, volunteersHref, type VolunteersView } from "../../lib/router";
import { FirstRows } from "../FirstRows";
import { LoadError } from "../LoadError";
import { useData } from "../../lib/useData";
import { ABROAD, FLORIDA_AREAS, FL_UNKNOWN, NOWHERE, NO_COUNTY, areaCounties, areaShort, countyId, countyTitle, fipsOf, inArea, placeName, stateOf } from "../../lib/volunteer-areas";
import { Section } from "../Section";
import { HeatGrid, levelFor, type HeatCell } from "../charts/HeatGrid";
import { Meters, Slab } from "../charts/parts";
import { useMapShapes } from "../UsMap";
import { AreaMap } from "./AreaMap";
import { CountyMap } from "./CountyMap";

type Cuts = readonly [number, number, number, number];
/** Where the shades change, by how many volunteers there are in the busiest area. The same for every skill, so a darker area always means more people. */
const cutsFor = (max: number): Cuts => (max <= 12 ? [2, 3, 5, 8] : max <= 40 ? [3, 6, 12, 20] : max <= 120 ? [6, 16, 41, 81] : [11, 51, 151, 401]);
const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * Where volunteers are and what they can do (Seth, Dec 23 2026: "a heat map with skills"). One set of choices at the top
 * (Florida, the whole U.S. or counties, and a skill) and one area picked on the map or its list drive everything below.
 * Counts only; names are on the People tab, one tap away. Counties (Seth, Dec 31 2026) go by ZIP codes alone, so that view
 * opens on how many people have none.
 */
export function SkillsMap(view: VolunteersView) {
  const { data, err, retry } = useData<VolunteerMap>(() => eventsApi.map(), "volunteer-map", { keep: true, text: eventErrorText });
  if (err) return <LoadError err={err} retry={retry} />;
  if (!data) return <p className="empty">Loading the map…</p>;
  if (data.total === 0) return <p className="empty">No active volunteers yet.</p>;
  return <Display d={data} view={view} />;
}

function Display({ d, view }: { d: VolunteerMap; view: VolunteersView }) {
  const { where } = view, county = where === "county";
  /** The same people cut two ways: by wide area, or by county. `gap` is whoever that cut can't place. */
  const at = county ? d.counties : d.areas, gap = county ? NO_COUNTY : NOWHERE;
  const detail = useRef<HTMLDivElement>(null);
  const skill = d.options.skills.find((s) => s.skill === view.skill) ?? null;
  const group = skill?.group ?? d.options.groups.find((g) => g === view.group) ?? null;
  const what = skill?.skill ?? group;
  const has = (a: VolunteerArea) => (skill ? a.skills[skill.skill] ?? 0 : group ? a.groups[group] ?? 0 : a.people);
  /** Adds up over an area: one of Florida's, a state, or "FL" for all of Florida. */
  const sum = (id: string | null, of: (a: VolunteerArea) => number) => at.reduce((n, a) => (id === null || inArea(a.id, id) ? n + of(a) : n), 0);
  const count = (id: string) => sum(id, has);
  const cuts = useMemo(() => cutsFor(Math.max(...at.filter((a) => a.id !== gap).map((a) => a.people), where === "us" ? sum("FL", (a) => a.people) : 0)), [d, where]); // eslint-disable-line react-hooks/exhaustive-deps

  // The state whose counties are open: the one picked, else Florida once someone there has a ZIP code, else the whole country.
  const placed = at.filter((a) => a.id !== gap).map((a) => a.id);
  const state = !county || view.state === "all" ? null : onMap(view.state) ? view.state : placed.some((id) => stateOf(id) === "FL") ? "FL" : null;
  const shapes = useMapShapes(county ? "county" : null);
  const names = useMemo(() => ({ ...(shapes && shapes !== "error" ? Object.fromEntries(shapes.areas.map((s) => [countyId(s.id), countyTitle(s.id, s.name)])) : {}), ...d.names }), [shapes, d]);
  /** A county inside its open state needs no state after it. */
  const nameOf = (id: string) => (state && names[id]) || placeName(id, names);

  // The rows beside the map: counties, Florida's areas, or the states (Florida as one).
  const rows = (county ? placed.filter((id) => !state || stateOf(id) === state) : where === "fl" ? [...FLORIDA_AREAS.map((a) => a.id), ...(placed.includes(FL_UNKNOWN) ? [FL_UNKNOWN] : [])] : [...new Set(placed.map((id) => stateOf(id) ?? id))])
    .map((id) => ({ id, n: count(id) })).sort((a, b) => b.n - a.n || sum(b.id, (x) => x.people) - sum(a.id, (x) => x.people) || nameOf(a.id).localeCompare(nameOf(b.id)));
  const some = rows.filter((r) => r.n > 0), none = FLORIDA_AREAS.filter((a) => count(a.id) === 0);
  const fits = view.area && (county ? view.area === ABROAD ? !state : fipsOf(view.area) !== null && (!state || stateOf(view.area) === state) : where === "fl" ? view.area.startsWith("FL-") : view.area === ABROAD || stateOf(view.area) === view.area);
  const picked = (fits ? view.area : some[0]?.id) ?? null;
  const total = sum(null, has), florida = count("FL"), unknown = count(gap);
  /** On the county map: with a county, wherever it is. */
  const known = total - unknown - count(ABROAD);
  /** Placed, but not on this map: outside the state that is open. */
  const beyond = county ? total - unknown - rows.reduce((n, r) => n + r.n, 0) : total - florida - unknown;

  const go = (next: Partial<VolunteersView>) => restate(volunteersHref({ tab: "map", where, state: view.state, group, skill: skill?.skill ?? null, area: view.area, ...next }));
  const find = (area: string | null) => volunteersHref({ tab: "people", group, skill: skill?.skill ?? null, area });
  /** On a phone what the area has is below the list, so bring it up. */
  const pick = (id: string) => {
    go({ area: id });
    const el = detail.current;
    if (el && el.getBoundingClientRect().top > window.innerHeight * 0.85)
      el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };

  const totals = (names: string[], of: "groups" | "skills") => names.map((name) => ({ name, n: sum(null, (a) => a[of][name] ?? 0) }));
  const groupTotals = totals(d.options.groups, "groups"), skillTotals = totals(d.options.skills.map((s) => s.skill), "skills");
  const fewest = groupTotals.filter((g) => g.name !== "Other").reduce<{ name: string; n: number } | null>((a, b) => (!a || b.n < a.n ? b : a), null);
  const max = Math.max(1, ...some.map((r) => r.n));
  const said = what ? `volunteers with ${what}` : "volunteers";
  const by = county ? "county" : where === "fl" ? "area of Florida" : "state";
  const mapLabel = `Map of ${said}${state ? ` in ${STATES[state].name}` : ""} by ${by}. ${some.length ? `Most: ${some.slice(0, 3).map((r) => `${nameOf(r.id)}, ${r.n}`).join("; ")}.` : "Nobody yet."} Every number is in the list beside the map.`;

  return (
    <>
      <p className="fresh">Counts of active volunteers{d.asOf && <>, updated {timeOfDay(d.asOf)}</>}. {county ? "Counties come from ZIP codes. No ZIP code or address is ever shown here." : "Areas are wide on purpose: this never shows where someone lives."}</p>
      <div className="vm-pick">
        <div role="group" aria-labelledby="vm-skill">
          <span className="vm-label" id="vm-skill">Skill</span>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={!group && !skill} onClick={() => go({ group: null, skill: null })}>Everyone</button>
            {d.options.groups.map((g) => <button key={g} type="button" className="chip" aria-pressed={group === g} onClick={() => go({ group: g, skill: null })}>{g}</button>)}
          </div>
        </div>
        <div className="field vm-exact">
          <label className="vm-label" htmlFor="vm-exact">Exact skill</label>
          <select id="vm-exact" value={skill?.skill ?? ""} onChange={(e) => go(e.target.value ? { skill: e.target.value } : { skill: null, group })}>
            <option value="">{group ? `Any in ${group}` : "Any skill"}</option>
            {d.options.groups.filter((g) => !group || g === group).map((g) => (
              <optgroup key={g} label={g}>{d.options.skills.filter((s) => s.group === g).map((s) => <option key={s.skill} value={s.skill}>{s.skill} ({sum(null, (a) => a.skills[s.skill] ?? 0)})</option>)}</optgroup>
            ))}
          </select>
        </div>
        <div role="group" aria-labelledby="vm-where">
          <span className="vm-label" id="vm-where">Where</span>
          <div className="chips">
            <button type="button" className="chip" aria-pressed={where === "fl"} onClick={() => go({ where: "fl", state: null, area: null })}>Florida by area</button>
            <button type="button" className="chip" aria-pressed={where === "us"} onClick={() => go({ where: "us", state: null, area: null })}>U.S. by state</button>
            <button type="button" className="chip" aria-pressed={county} onClick={() => go({ where: "county", state: null, area: null })}>By county</button>
          </div>
        </div>
        {county && <StateSelect placed={at.filter((a) => a.id !== gap)} has={has} value={state} onChange={(code) => go({ state: code ?? "all", area: null })} />}
      </div>

      <Slab label="In short" figure={total.toLocaleString()} text={what ? <>of {people(d.total)} can help with {what}</> : <>active volunteers</>}
        facts={[
          county ? { figure: known.toLocaleString(), text: <>{known === 1 ? "has" : "have"} a ZIP code to go by, {unknown.toLocaleString()} {unknown === 1 ? "doesn\u2019t" : "don\u2019t"}</> }
            : where === "fl" ? { figure: florida.toLocaleString(), text: <>in Florida{unknown > 0 ? `, ${unknown} not placed` : ""}</> }
            : { figure: (total - florida - unknown).toLocaleString(), text: <>outside Florida{unknown > 0 ? `, ${unknown} not placed` : ""}</> },
          ...(some[0] ? [{ figure: county ? nameOf(some[0].id) : areaShort(some[0].id), text: `has the most: ${people(some[0].n)}` }] : []),
          ...(!what && fewest ? [{ figure: people(fewest.n), text: `can help with ${fewest.name}, the fewest of any skill group` }] : []),
        ]} />
      {d.more && <p className="notice-plain" role="status">There are more volunteers than the app reads at once, so these counts are short.</p>}
      {county && unknown > 0 && (
        <p className="notice-plain vm-nozip">
          <span><b>{unknown.toLocaleString()} of {total.toLocaleString()}</b> {what ? `with ${what} ` : ""}{unknown === 1 ? "has" : "have"} no ZIP code to go by, so {unknown === 1 ? "that person is" : "they are"} in no county here.
            {d.oddZip > 0 && !what && ` ${d.oddZip} of them ${d.oddZip === 1 ? "has a ZIP code" : "have ZIP codes"} the county map doesn\u2019t have: PO boxes only, or a U.S. territory.`}</span>
          <a className="link-btn" href={find(NO_COUNTY)} onClick={onLink}>See who has no ZIP code</a>
        </p>
      )}

      <Section id="vm-map" title={what ? `Who can help with ${what}` : "Where volunteers are"} hint={`The stronger the shade, the more people. Pick ${county ? "a county" : "an area"} on the map or in the list to see what they can do.`}>
        <div className="vm-split vm-scale">
          <div>
            {county ? <CountyMap shapes={shapes} state={state} count={count} level={(n) => levelFor(n, cuts)} picked={picked} name={nameOf} onPick={pick} onState={(code) => go({ state: code, area: null })} label={mapLabel} />
              : <AreaMap where={where} count={count} level={(n) => levelFor(n, cuts)} picked={picked} onPick={pick} label={mapLabel} />}
            <Key cuts={cuts} />
          </div>
          <div className="vm-list">
            {some.length === 0 && <p className="empty">{county ? `Nobody ${state ? `in ${STATES[state].name} ` : ""}has ${what ? "this skill and " : ""}a ZIP code on file yet.` : `Nobody ${where === "fl" ? "in Florida" : "here"} has this skill on file yet.`}</p>}
            <FirstRows key={`${where} ${state}`} rows={some} what={county ? "counties" : "places"}>
              {(shown) => (
                <ul>
                  {shown.map((r) => (
                    <li key={r.id}>
                      <button type="button" className="vm-row cut" aria-pressed={r.id === picked} onClick={() => pick(r.id)}>
                        <span className="vm-row-name">{nameOf(r.id)}</span><b>{r.n}<span className="sr-only"> {r.n === 1 ? "person" : "people"}</span></b>
                        <span className="meter-bar" aria-hidden="true"><i className={r.id === picked ? "peak" : undefined} style={{ width: `${(r.n / max) * 100}%` }} /></span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </FirstRows>
            {state && beyond > 0 && <p className="vm-more"><b>{beyond}</b> more outside {STATES[state].name}. <button type="button" className="link-btn" onClick={() => go({ state: "all", area: null })}>See the whole country</button></p>}
            {where === "fl" && beyond > 0 && <p className="vm-more"><b>{beyond}</b> more outside Florida. <button type="button" className="link-btn" onClick={() => go({ where: "us", area: null })}>See the U.S. map</button></p>}
            {!county && unknown > 0 && <p className="vm-more"><b>{unknown}</b> with no address or phone to go by. <a className="link-btn" href={find(NOWHERE)} onClick={onLink}>See who</a></p>}
            {where === "fl" && none.length > 0 && <p className="vm-more muted">Nobody yet in {list(none.map((a) => a.short))}.</p>}
          </div>
        </div>
        {county ? <p className="hint">Each ZIP code counts for the county that holds its middle, so someone near a county line can be one county over. A phone number never places anyone here.</p> : <HowSure d={d} />}
      </Section>

      <div ref={detail} className="vm-detail">
        {picked && <Picked key={picked} d={d} id={picked} name={placeName(picked, names)} county={county} n={count(picked)} what={what} group={group} sum={sum} href={find(picked)} />}
      </div>

      <Gaps skills={skillTotals} />

      <Grid at={at} options={d.options} where={where} state={state} name={nameOf} group={group} skill={skill?.skill ?? null} picked={picked} cuts={cuts} sum={sum} go={go} pick={pick} />
    </>
  );
}

/** The states with someone placed by a ZIP code, how many, and Florida always. */
function StateSelect({ placed, has, value, onChange }: { placed: VolunteerArea[]; has: (a: VolunteerArea) => number; value: string | null; onChange: (code: string | null) => void }) {
  const n = new Map<string, number>([["FL", 0], ...(value ? [[value, 0] as const] : [])]);
  for (const a of placed) { const code = stateOf(a.id); if (code) n.set(code, (n.get(code) ?? 0) + has(a)); }
  return (
    <div className="field vm-exact">
      <label className="vm-label" htmlFor="vm-state">State</label>
      <select id="vm-state" value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">Whole country</option>
        {[...n].sort(([a], [b]) => STATES[a].name.localeCompare(STATES[b].name)).map(([code, count]) => <option key={code} value={code}>{STATES[code].name} ({count})</option>)}
      </select>
    </div>
  );
}

/** What each shade means, in people. */
function Key({ cuts }: { cuts: Cuts }) {
  const from = [1, ...cuts];
  return (
    <ul className="geo-legend vm-key" aria-label="Shading">
      <li><span className="swatch am-swatch-0" aria-hidden="true" />Nobody yet</li>
      {from.map((lo, i) => <li key={lo}><span className={`swatch l-${i + 1}`} aria-hidden="true" />{i === 4 ? `${lo} or more` : from[i + 1] - 1 === lo ? lo : `${lo} to ${from[i + 1] - 1}`}</li>)}
      <li><span className="swatch am-swatch-picked" aria-hidden="true" />Picked</li>
    </ul>
  );
}

type Sum = (id: string | null, of: (a: VolunteerArea) => number) => number;

/** The picked area: how many, how we know, and what they can do. */
function Picked({ d, id, name, county, n, what, group, sum, href }: { d: VolunteerMap; id: string; name: string; county: boolean; n: number; what: string | null; group: string | null; sum: Sum; href: string }) {
  const all = sum(id, (a) => a.people), byAddress = sum(id, (a) => a.byAddress), byPhone = all - byAddress;
  const groups = d.options.groups.map((g) => ({ name: g, n: sum(id, (a) => a.groups[g] ?? 0) }));
  const skills = d.options.skills.filter((s) => !group || s.group === group).map((s) => ({ name: s.skill, n: sum(id, (a) => a.skills[s.skill] ?? 0) })).filter((s) => s.n > 0).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const how = county && id !== ABROAD ? "Placed by the ZIP code on their record" : [byAddress > 0 && `${byAddress} placed by address`, byPhone > 0 && `${byPhone} a guess from a phone number’s area code`].filter(Boolean).join(", ");
  return (
    <Section id="vm-area" title={name} hint={areaCounties(id) ?? undefined}>
      <div className="vm-area">
        <div className="vm-read" aria-live="polite">
          <p className="vm-big"><b>{n}</b> {what ? <>of {people(all)} here can help with {what}</> : all === 1 ? "volunteer" : "volunteers"}</p>
          {all > 0 && <p className="muted">{how}.</p>}
          {n > 0 && <p><a className="btn-line" href={href} onClick={onLink}>See {!what ? "who is here" : n === 1 ? "who it is" : `these ${n} people`}</a></p>}
        </div>
        <div>
          {all === 0 ? <p className="empty">{county ? "No volunteers with a ZIP code here yet." : "No volunteers here yet."}</p> : (
            <>
              <h3 className="vm-h3">Skill groups here</h3>
              <Meters rows={groups.map((g) => ({ key: g.name, name: g.name, share: g.n / all, figure: g.n > 0 ? g.n : "None", note: g.n > 0 ? `of ${all}` : "yet", peak: g.name === group }))} />
              <p className="vm-skills"><b>{group ? `${group}: exact skills` : "Exact skills"}:</b> {skills.length ? skills.map((s) => `${s.name} (${s.n})`).join(", ") : "none on file"}.</p>
            </>
          )}
        </div>
      </div>
    </Section>
  );
}

/** Skill groups by area, or the picked group's exact skills by area. */
function Grid({ at, options, where, state, name, group, skill, picked, cuts, sum, go, pick }: {
  at: VolunteerArea[]; options: VolunteerOptions; where: VolunteersView["where"]; state: string | null; name: (id: string) => string; group: string | null; skill: string | null; picked: string | null; cuts: Cuts; sum: Sum; go: (next: Partial<VolunteersView>) => void; pick: (id: string) => void;
}) {
  const [open, setOpen] = useState(group !== null);
  const here = (id: string) => sum(id, (a) => a.people) > 0;
  const everyone = (id: string) => sum(id, (a) => a.people);
  const county = where === "county", gap = county ? NO_COUNTY : NOWHERE;
  const usual = (county ? at.map((a) => a.id).filter((id) => fipsOf(id) && (!state || stateOf(id) === state)) : where === "fl" ? [...FLORIDA_AREAS.map((a) => a.id), FL_UNKNOWN].filter(here) : [...new Set(at.filter((a) => a.id !== NOWHERE && a.id !== ABROAD).map((a) => stateOf(a.id)!))])
    .sort((a, b) => everyone(b) - everyone(a) || name(a).localeCompare(name(b)));
  type Col = { key: string; name: string; of: (f: (a: VolunteerArea) => number) => number; area?: string };
  const cols: Col[] = [
    { key: "all", name: "Everywhere", of: (f) => sum(null, f) },
    ...usual.map((id): Col => ({ key: id, name: county ? name(id) : areaShort(id), of: (f) => sum(id, f), area: id })),
    ...(state ? [{ key: "out", name: `Outside ${STATES[state].name}`, of: (f: (a: VolunteerArea) => number) => sum(null, f) - usual.reduce((n, id) => n + sum(id, f), 0) - sum(gap, f) }]
      : where === "fl" ? [{ key: "out", name: "Outside Florida", of: (f: (a: VolunteerArea) => number) => sum(null, f) - sum("FL", f) - sum(gap, f) }] : here(ABROAD) ? [{ key: ABROAD, name: areaShort(ABROAD), of: (f: (a: VolunteerArea) => number) => sum(ABROAD, f), area: ABROAD }] : []),
    ...(here(gap) ? [{ key: gap, name: county ? areaShort(gap) : "Not placed", of: (f: (a: VolunteerArea) => number) => sum(gap, f) }] : []),
  ];
  type Row = { key: string; name: string; note?: ReactNode; f: (a: VolunteerArea) => number; picked: boolean; onPick: () => void };
  const rows: Row[] = group
    ? [{ key: "g", name: group, note: "Any of these skills", f: (a) => a.groups[group] ?? 0, picked: !skill, onPick: () => go({ skill: null }) },
      ...options.skills.filter((s) => s.group === group).map((s): Row => ({ key: s.skill, name: s.skill, f: (a) => a.skills[s.skill] ?? 0, picked: s.skill === skill, onPick: () => go({ skill: s.skill }) }))]
    : options.groups.map((g): Row => ({ key: g, name: g, f: (a) => a.groups[g] ?? 0, picked: false, onPick: () => go({ group: g }) }));
  const square = (n: number, row: string, col: string): HeatCell => ({ level: n ? levelFor(n, cuts) : "none", text: n ? String(n) : "", title: `${row}, ${col}: ${n ? people(n) : "nobody yet"}` });
  return (
    <details className="panel vm-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary><h2 id="vm-grid">{group ?? "Skills"} by {county ? "county" : "area"}</h2></summary>
      <p className="hint">{group ? `Pick a skill or ${county ? "a county" : "an area"} to show it on the map.` : `How many people in each ${county ? "county" : "area"} can help with what. Pick a skill group to see its exact skills. Someone with several skills is counted in each, and a blank square means nobody yet.`}</p>
      <div className="vm-scale"><HeatGrid caption={`Volunteers by ${group ? "skill" : "skill group"} and ${county ? "county" : where === "fl" ? "area of Florida" : "state"}`} head={group ? "Skill" : "Skill group"} ends={["Fewer people", "More people"]}
        cols={cols.map((c) => ({ key: c.key, name: c.name, picked: c.area !== undefined && c.area === picked, onPick: c.area ? () => pick(c.area!) : undefined }))}
        rows={rows.map((r) => ({ key: r.key, name: r.name, note: r.note, picked: r.picked, onPick: r.onPick, cells: cols.map((c) => square(c.of(r.f), r.name, c.name)) }))}>
        {group && <button type="button" className="link-btn" onClick={() => go({ group: null, skill: null })}>Back to all skill groups</button>}
      </HeatGrid></div>
    </details>
  );
}

/** The skills nobody, or only one person, has: who to look for next. */
function Gaps({ skills }: { skills: { name: string; n: number }[] }) {
  const none = skills.filter((s) => s.n === 0 && s.name !== "Other"), one = skills.filter((s) => s.n === 1 && s.name !== "Other");
  return (
    <Section id="vm-gaps" title="Skills to look for" hint="WCF has nobody, or only one person, to ask for these.">
      {none.length + one.length === 0 ? <p>At least two people have every skill on the list.</p> : (
        <>
          <h3 className="vm-h3">Nobody yet</h3>
          {none.length ? <ul className="vm-tags">{none.map((s) => <li key={s.name}>{s.name}</li>)}</ul> : <p className="muted">Every skill has at least one person.</p>}
          <h3 className="vm-h3">Only one person</h3>
          {one.length ? <ul className="vm-tags">{one.map((s) => <li key={s.name}><a className="link-btn" href={volunteersHref({ tab: "people", skill: s.name })} onClick={onLink}>{s.name}</a></li>)}</ul> : <p className="muted">None: the rest have two or more.</p>}
        </>
      )}
    </Section>
  );
}

/** How people were placed, so nobody reads a guess as a fact. */
function HowSure({ d }: { d: VolunteerMap }) {
  const placed = d.areas.filter((a) => a.id !== NOWHERE), all = placed.reduce((n, a) => n + a.people, 0), guess = all - placed.reduce((n, a) => n + a.byAddress, 0);
  if (guess === 0) return null;
  return <p className="hint">{guess.toLocaleString()} of {all.toLocaleString()} places {guess === 1 ? "is" : "are"} a guess from a phone&rsquo;s area code. A ZIP code on the record always wins.</p>;
}
