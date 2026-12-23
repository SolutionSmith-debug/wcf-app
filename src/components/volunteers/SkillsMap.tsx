import "../../styles/volunteer-map.css";
import { useMemo, useRef, type ReactNode } from "react";
import { eventErrorText, eventsApi } from "../../lib/events-api";
import type { VolunteerArea, VolunteerMap } from "../../lib/events-types";
import { timeOfDay } from "../../lib/format";
import { onLink, restate, volunteersHref, type VolunteersView } from "../../lib/router";
import { useData } from "../../lib/useData";
import { ABROAD, FLORIDA_AREAS, FL_UNKNOWN, NOWHERE, areaCounties, areaName, areaShort, inArea, stateOf } from "../../lib/volunteer-areas";
import { Section } from "../Section";
import { HeatGrid, levelFor, type HeatCell } from "../charts/HeatGrid";
import { Meters, Slab } from "../charts/parts";
import { AreaMap } from "./AreaMap";

type Cuts = readonly [number, number, number, number];
/** Where the shades change, by how many volunteers there are in the busiest area. The same for every skill, so a darker area always means more people. */
const cutsFor = (max: number): Cuts => (max <= 12 ? [2, 3, 5, 8] : max <= 40 ? [3, 6, 12, 20] : max <= 120 ? [6, 16, 41, 81] : [11, 51, 151, 401]);
const people = (n: number) => `${n.toLocaleString()} ${n === 1 ? "person" : "people"}`;
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/**
 * Where volunteers are and what they can do (Seth, Dec 23 2026: "a heat map with skills"). One set of choices at the top
 * (Florida or the whole U.S., and a skill) and one area picked on the map or its list drive everything below. Counts only;
 * names are on the "Find by skill" tab, one tap away.
 */
export function SkillsMap(view: VolunteersView) {
  const { data, err } = useData<VolunteerMap>(() => eventsApi.map(), "volunteer-map", { keep: true, text: eventErrorText });
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!data) return <p className="empty">Loading the map…</p>;
  if (data.total === 0) return <p className="empty">No active volunteers yet.</p>;
  return <Display d={data} view={view} />;
}

function Display({ d, view }: { d: VolunteerMap; view: VolunteersView }) {
  const { where } = view;
  const detail = useRef<HTMLDivElement>(null);
  const skill = d.options.skills.find((s) => s.skill === view.skill) ?? null;
  const group = skill?.group ?? d.options.groups.find((g) => g === view.group) ?? null;
  const what = skill?.skill ?? group;
  const has = (a: VolunteerArea) => (skill ? a.skills[skill.skill] ?? 0 : group ? a.groups[group] ?? 0 : a.people);
  /** Adds up over an area: one of Florida's, a state, or "FL" for all of Florida. */
  const sum = (id: string | null, of: (a: VolunteerArea) => number) => d.areas.reduce((n, a) => (id === null || inArea(a.id, id) ? n + of(a) : n), 0);
  const count = (id: string) => sum(id, has);
  const cuts = useMemo(() => cutsFor(Math.max(...d.areas.filter((a) => a.id !== NOWHERE).map((a) => a.people), where === "us" ? sum("FL", (a) => a.people) : 0)), [d, where]); // eslint-disable-line react-hooks/exhaustive-deps

  // The rows beside the map: Florida's areas, or the states (Florida as one).
  const placed = d.areas.filter((a) => a.id !== NOWHERE).map((a) => a.id);
  const rows = (where === "fl" ? [...FLORIDA_AREAS.map((a) => a.id), ...(placed.includes(FL_UNKNOWN) ? [FL_UNKNOWN] : [])] : [...new Set(placed.map((id) => stateOf(id) ?? id))])
    .map((id) => ({ id, n: count(id) })).sort((a, b) => b.n - a.n || sum(b.id, (x) => x.people) - sum(a.id, (x) => x.people) || areaName(a.id).localeCompare(areaName(b.id)));
  const some = rows.filter((r) => r.n > 0), none = FLORIDA_AREAS.filter((a) => count(a.id) === 0);
  const fits = view.area && (where === "fl" ? view.area.startsWith("FL-") : view.area === ABROAD || stateOf(view.area) === view.area);
  const picked = (fits ? view.area : some[0]?.id) ?? null;
  const total = sum(null, has), florida = count("FL"), unknown = count(NOWHERE);

  const go = (next: Partial<VolunteersView>) => restate(volunteersHref({ tab: "map", where, group, skill: skill?.skill ?? null, area: view.area, ...next }));
  const find = (area: string | null) => volunteersHref({ tab: "find", group, skill: skill?.skill ?? null, area });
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
  const mapLabel = `Map of ${said} by ${where === "fl" ? "area of Florida" : "state"}. ${some.length ? `Most: ${some.slice(0, 3).map((r) => `${areaName(r.id)}, ${r.n}`).join("; ")}.` : "Nobody yet."} Every number is in the list beside the map.`;

  return (
    <>
      <p className="fresh">Counts of active volunteers{d.asOf && <>, updated {timeOfDay(d.asOf)}</>}. Areas are wide on purpose: this never shows where someone lives.</p>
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
            <button type="button" className="chip" aria-pressed={where === "fl"} onClick={() => go({ where: "fl", area: null })}>Florida by area</button>
            <button type="button" className="chip" aria-pressed={where === "us"} onClick={() => go({ where: "us", area: null })}>U.S. by state</button>
          </div>
        </div>
      </div>

      <Slab label="In short" figure={total.toLocaleString()} text={what ? <>of {people(d.total)} can help with {what}</> : <>active volunteers</>}
        facts={[
          where === "fl" ? { figure: florida.toLocaleString(), text: <>in Florida{unknown > 0 ? `, ${unknown} not placed` : ""}</> }
            : { figure: (total - florida - unknown).toLocaleString(), text: <>outside Florida{unknown > 0 ? `, ${unknown} not placed` : ""}</> },
          ...(some[0] ? [{ figure: areaShort(some[0].id), text: `has the most: ${people(some[0].n)}` }] : []),
          ...(!what && fewest ? [{ figure: people(fewest.n), text: `can help with ${fewest.name}, the fewest of any skill group` }] : []),
        ]} />
      {d.more && <p className="notice-plain" role="status">There are more volunteers than the app reads at once, so these counts are short.</p>}

      <Section id="vm-map" title={what ? `Who can help with ${what}` : "Where volunteers are"} hint="The stronger the shade, the more people. Pick an area on the map or in the list to see what they can do.">
        <div className="vm-split vm-scale">
          <div>
            <AreaMap where={where} count={count} level={(n) => levelFor(n, cuts)} picked={picked} onPick={pick} label={mapLabel} />
            <Key cuts={cuts} />
          </div>
          <div className="vm-list">
            {some.length === 0 && <p className="empty">Nobody {where === "fl" ? "in Florida" : "here"} has this skill on file yet.</p>}
            <ul>
              {some.map((r) => (
                <li key={r.id}>
                  <button type="button" className="vm-row" aria-pressed={r.id === picked} onClick={() => pick(r.id)}>
                    <span className="vm-row-name">{areaName(r.id)}</span><b>{r.n}<span className="sr-only"> {r.n === 1 ? "person" : "people"}</span></b>
                    <span className="meter-bar" aria-hidden="true"><i className={r.id === picked ? "peak" : undefined} style={{ width: `${(r.n / max) * 100}%` }} /></span>
                  </button>
                </li>
              ))}
            </ul>
            {where === "fl" && total - florida - unknown > 0 && <p className="vm-more"><b>{total - florida - unknown}</b> more outside Florida. <button type="button" className="link-btn" onClick={() => go({ where: "us", area: null })}>See the U.S. map</button></p>}
            {unknown > 0 && <p className="vm-more"><b>{unknown}</b> with no address or phone to go by. <a href={find(NOWHERE)} onClick={onLink}>See who</a></p>}
            {where === "fl" && none.length > 0 && <p className="vm-more muted">Nobody yet in {list(none.map((a) => a.short))}.</p>}
          </div>
        </div>
      </Section>

      <div ref={detail} className="vm-detail">
        {picked && <Picked key={picked} d={d} id={picked} n={count(picked)} what={what} group={group} sum={sum} href={find(picked)} />}
      </div>

      <Grid d={d} where={where} group={group} skill={skill?.skill ?? null} picked={picked} cuts={cuts} sum={sum} go={go} pick={pick} />

      <div className="vm-two">
        <Gaps skills={skillTotals} go={(s) => go({ skill: s, area: null })} />
        <Sure d={d} unknownHref={volunteersHref({ tab: "find", area: NOWHERE })} />
      </div>
    </>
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
function Picked({ d, id, n, what, group, sum, href }: { d: VolunteerMap; id: string; n: number; what: string | null; group: string | null; sum: Sum; href: string }) {
  const all = sum(id, (a) => a.people), byAddress = sum(id, (a) => a.byAddress), byPhone = all - byAddress;
  const groups = d.options.groups.map((g) => ({ name: g, n: sum(id, (a) => a.groups[g] ?? 0) }));
  const skills = d.options.skills.filter((s) => !group || s.group === group).map((s) => ({ name: s.skill, n: sum(id, (a) => a.skills[s.skill] ?? 0) })).filter((s) => s.n > 0).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const how = [byAddress > 0 && `${byAddress} placed by address`, byPhone > 0 && `${byPhone} by a phone number’s area code`].filter(Boolean).join(", ");
  return (
    <Section id="vm-area" title={areaName(id)} hint={areaCounties(id) ?? undefined}>
      <div className="vm-area">
        <div className="vm-read" aria-live="polite">
          <p className="vm-big"><b>{n}</b> {what ? <>of {people(all)} here can help with {what}</> : all === 1 ? "volunteer" : "volunteers"}</p>
          {all > 0 && <p className="muted">{how}.</p>}
          {n > 0 && <p><a className="btn-line" href={href} onClick={onLink}>See {n === 1 ? "who it is" : `these ${n} people`}</a></p>}
        </div>
        <div>
          {all === 0 ? <p className="empty">No volunteers here yet.</p> : (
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
function Grid({ d, where, group, skill, picked, cuts, sum, go, pick }: {
  d: VolunteerMap; where: "fl" | "us"; group: string | null; skill: string | null; picked: string | null; cuts: Cuts; sum: Sum; go: (next: Partial<VolunteersView>) => void; pick: (id: string) => void;
}) {
  const here = (id: string) => sum(id, (a) => a.people) > 0;
  const everyone = (id: string) => sum(id, (a) => a.people);
  const usual = (where === "fl" ? [...FLORIDA_AREAS.map((a) => a.id), FL_UNKNOWN].filter(here) : [...new Set(d.areas.filter((a) => a.id !== NOWHERE && a.id !== ABROAD).map((a) => stateOf(a.id)!))])
    .sort((a, b) => everyone(b) - everyone(a) || areaName(a).localeCompare(areaName(b)));
  type Col = { key: string; name: string; of: (f: (a: VolunteerArea) => number) => number; area?: string };
  const cols: Col[] = [
    { key: "all", name: "Everywhere", of: (f) => sum(null, f) },
    ...usual.map((id): Col => ({ key: id, name: areaShort(id), of: (f) => sum(id, f), area: id })),
    ...(where === "fl" ? [{ key: "out", name: "Outside Florida", of: (f: (a: VolunteerArea) => number) => sum(null, f) - sum("FL", f) - sum(NOWHERE, f) }] : here(ABROAD) ? [{ key: ABROAD, name: areaShort(ABROAD), of: (f: (a: VolunteerArea) => number) => sum(ABROAD, f), area: ABROAD }] : []),
    ...(here(NOWHERE) ? [{ key: NOWHERE, name: "Not placed", of: (f: (a: VolunteerArea) => number) => sum(NOWHERE, f) }] : []),
  ];
  type Row = { key: string; name: string; note?: ReactNode; f: (a: VolunteerArea) => number; picked: boolean; onPick: () => void };
  const rows: Row[] = group
    ? [{ key: "g", name: group, note: "Any of these skills", f: (a) => a.groups[group] ?? 0, picked: !skill, onPick: () => go({ skill: null }) },
      ...d.options.skills.filter((s) => s.group === group).map((s): Row => ({ key: s.skill, name: s.skill, f: (a) => a.skills[s.skill] ?? 0, picked: s.skill === skill, onPick: () => go({ skill: s.skill }) }))]
    : d.options.groups.map((g): Row => ({ key: g, name: g, f: (a) => a.groups[g] ?? 0, picked: false, onPick: () => go({ group: g }) }));
  const square = (n: number, row: string, col: string): HeatCell => ({ level: n ? levelFor(n, cuts) : "none", text: n ? String(n) : "0", title: `${row}, ${col}: ${n ? people(n) : "nobody yet"}` });
  return (
    <Section id="vm-grid" title={group ? `${group} by area` : "Skills by area"} hint={group ? "Pick a skill or an area to show it on the map." : "How many people in each area can help with what. Pick a skill group to see its exact skills. Someone with several skills is counted in each."}>
      <div className="vm-scale"><HeatGrid caption={`Volunteers by ${group ? "skill" : "skill group"} and ${where === "fl" ? "area of Florida" : "state"}`} head={group ? "Skill" : "Skill group"} ends={["Fewer people", "More people"]}
        cols={cols.map((c) => ({ key: c.key, name: c.name, picked: c.area !== undefined && c.area === picked, onPick: c.area ? () => pick(c.area!) : undefined }))}
        rows={rows.map((r) => ({ key: r.key, name: r.name, note: r.note, picked: r.picked, onPick: r.onPick, cells: cols.map((c) => square(c.of(r.f), r.name, c.name)) }))}>
        {group && <button type="button" className="link-btn" onClick={() => go({ group: null, skill: null })}>Back to all skill groups</button>}
      </HeatGrid></div>
    </Section>
  );
}

/** The skills nobody, or only one person, has: who to look for next. */
function Gaps({ skills, go }: { skills: { name: string; n: number }[]; go: (skill: string) => void }) {
  const none = skills.filter((s) => s.n === 0 && s.name !== "Other"), one = skills.filter((s) => s.n === 1 && s.name !== "Other");
  return (
    <Section id="vm-gaps" title="Skills to look for" hint="WCF has nobody, or only one person, to ask for these.">
      {none.length + one.length === 0 ? <p>At least two people have every skill on the list.</p> : (
        <>
          <h3 className="vm-h3">Nobody yet</h3>
          {none.length ? <ul className="vm-tags">{none.map((s) => <li key={s.name}>{s.name}</li>)}</ul> : <p className="muted">Every skill has at least one person.</p>}
          <h3 className="vm-h3">Only one person</h3>
          {one.length ? <ul className="vm-tags">{one.map((s) => <li key={s.name}><button type="button" className="link-btn" onClick={() => go(s.name)}>{s.name}</button></li>)}</ul> : <p className="muted">None: the rest have two or more.</p>}
        </>
      )}
    </Section>
  );
}

/** How people were placed, so nobody reads a guess as a fact. */
function Sure({ d, unknownHref }: { d: VolunteerMap; unknownHref: string }) {
  const by = d.areas.reduce((n, a) => n + a.byAddress, 0), none = d.areas.find((a) => a.id === NOWHERE)?.people ?? 0;
  const row = (key: string, name: string, n: number, note?: ReactNode) => ({ key, name, share: n / d.total, figure: n, note });
  return (
    <Section id="vm-sure" title="How sure this is">
      <Meters rows={[row("a", "By address", by), row("p", "By phone area code", d.total - by - none), row("n", "Not placed", none)]} />
      <p className="hint">A phone&rsquo;s area code is a good guess, not a fact: people keep their number when they move. A ZIP code on the person&rsquo;s Salesforce record always wins.{none > 0 && <> <a href={unknownHref} onClick={onLink}>See who isn&rsquo;t placed</a></>}</p>
    </Section>
  );
}
