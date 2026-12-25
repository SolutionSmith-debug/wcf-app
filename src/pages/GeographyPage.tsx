import "../styles/charts.css";
import "../styles/development.css";
import { useMemo, type ReactNode } from "react";
import { Section } from "../components/Section";
import { UsMap, useMapShapes } from "../components/UsMap";
import { count, devApi, money, plural, useDev } from "../lib/development-api";
import { COUNTY_MIN, STATES, type GeoLevel, type GeoMonths, type GeoRow, type GeoShow, type GeographyData } from "../lib/development";
import { frameOn, mapHref, onMap, placeOf, share, stateView, withState, type MapPlace } from "../lib/donor-map";
import { navigate, onLink, restate } from "../lib/router";
import { classes, type Shape } from "../lib/topo";
import { Filter } from "../components/Filter";
import { DevelopmentTabs } from "./DevelopmentPage";

const BY_FIPS = new Map(Object.entries(STATES).filter(([, s]) => s.fips).map(([code, s]) => [s.fips, code]));
const stateOf = (fips: string): string | null => { const code = BY_FIPS.get(fips.slice(0, 2)) ?? null; return onMap(code) ? code : null; };
/** An opened state's address ends at its map, so the page opens there. */
const open = (p: MapPlace) => `${mapHref(p)}#geo-map`;

const nounsOf = (show: GeoShow) => (show === "donors" ? { one: "donor", many: "donors", head: "Donors" } : { one: "order", many: "orders", head: "Shop orders" });
const said = (r: GeoRow | null | undefined, show: GeoShow): string => {
  const n = nounsOf(show);
  return !r ? `no ${n.many}` : r.count === null ? `fewer than ${COUNTY_MIN} ${n.many}` : plural(r.count, n.one);
};

/**
 * Where donors (or shop buyers) live, shaded by state or county. Press a state to open its counties, and a county to see
 * what WCF knows about it. Counts only: no pins, no addresses, no ZIP codes.
 */
export function GeographyPage(props: { show: GeoShow; level: GeoLevel; months: GeoMonths; state: string | null; county: string | null }) {
  const { show, level, months } = props;
  const state = onMap(props.state) ? props.state : null;
  const place: MapPlace = { show, level, months, state, county: state && props.county?.startsWith(STATES[state].fips) ? props.county : null };
  // A state's page needs both answers: its own line, and its counties.
  const { data, err } = useDev(
    () => (state ? Promise.all([devApi.geography(show, "state", months), devApi.geography(show, "county", months)]) : devApi.geography(show, level, months).then((d) => [d])),
    `${show}-${state ? "both" : level}-${months}`,
  );
  const go = (p: Partial<MapPlace>) => restate(mapHref({ ...place, ...p }));
  // The answer for the last choice can still be here for a moment after the address changes.
  const ready = data && (state ? data.length === 2 : data.length === 1 && data[0].level === level) ? data : null;
  const d = ready?.[0];
  return (
    <>
      <div className="page-head">
        <h1>Donor Geography</h1>
        <p className="fresh">
          Where WCF&rsquo;s donors and shop buyers live, by state or county.
        </p>
      </div>
      <DevelopmentTabs view="map" />
      <div className="geo-controls">
        <Filter label="Who">
          <button type="button" className="chip" aria-pressed={show === "donors"} onClick={() => go({ show: "donors" })}>Donors</button>
          <button type="button" className="chip" aria-pressed={show === "shop"} onClick={() => go({ show: "shop" })}>Shop orders</button>
        </Filter>
        {!state && (
          <Filter label="Shade by">
            <button type="button" className="chip" aria-pressed={level === "state"} onClick={() => go({ level: "state" })}>By state</button>
            <button type="button" className="chip" aria-pressed={level === "county"} onClick={() => go({ level: "county" })}>By county</button>
          </Filter>
        )}
        <Filter label="Period">
          <button type="button" className="chip" aria-pressed={months === 12} onClick={() => go({ months: 12 })}>Last 12 months</button>
          <button type="button" className="chip" aria-pressed={months === 24} onClick={() => go({ months: 24 })}>Last 24 months</button>
        </Filter>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && !d.configured && <p className="empty">The shop isn&rsquo;t connected yet. A website administrator makes its key in WooCommerce, under WCF App Link.</p>}
      {ready && d && d.configured && !ready.every((x) => x.available) && (
        <p className="empty">{show === "shop" ? "The shop didn't answer. Try again later." : "Your Salesforce access doesn't include gifts."}</p>
      )}
      {ready && ready.every((x) => x.available) && (state
        ? <OneState key={state} states={ready[0]} counties={ready[1]} place={{ ...place, state }} />
        : <Country d={ready[0]} place={place} />)}
    </>
  );
}

/** Shading: by rank among areas that have a number; "fewer than 5" counties are the lightest shade. */
function shading(rows: GeoRow[], level: GeoLevel) {
  const ranges = classes(rows.flatMap((r) => (r.count === null ? [] : [r.count])), level === "county" ? 4 : 5);
  const stepOf = (r: GeoRow | undefined): number => {
    if (!r) return 0;
    if (r.count === null) return 1;
    const i = ranges.findIndex(([lo, hi]) => r.count! >= lo && r.count! <= hi);
    return i < 0 ? 0 : 5 - (ranges.length - 1 - i);
  };
  return { ranges, stepOf };
}

function Legend({ ranges, level }: { ranges: [number, number][]; level: GeoLevel }) {
  return (
    <ul className="geo-legend" aria-label="Shading">
      <li><span className="swatch geo-0" aria-hidden="true" />None</li>
      {level === "county" && <li><span className="swatch geo-1" aria-hidden="true" />Fewer than {COUNTY_MIN}</li>}
      {ranges.map(([lo, hi], i) => (
        <li key={i}><span className={`swatch geo-${5 - (ranges.length - 1 - i)}`} aria-hidden="true" />{lo === hi ? count(lo) : `${count(lo)} to ${count(hi)}`}</li>
      ))}
    </ul>
  );
}

const counted = (show: GeoShow) => (show === "donors"
  ? "Each donor counted once, where their newest gift's household or organization address is (else their own mailing address)."
  : "Each paid order counted once, at its shipping address (else billing).");
const SOURCE = <p className="fine">Boundaries: U.S. Census Bureau cartographic boundary files (2017), via the us-atlas project. ZIP code areas: U.S. Census Bureau.</p>;
const Short = () => <p className="notice-plain" role="status">There is more than the app reads at once, so these counts are short.</p>;

/** The table under a map: every area with at least one, its name opening the same thing as pressing it on the map. */
function Areas(props: { rows: GeoRow[]; level: GeoLevel; show: GeoShow; whole: number; name: (r: GeoRow) => ReactNode; picked?: string | null }) {
  const { rows, level, show, whole } = props;
  const first = level === "state" ? "State" : "County", many = show === "donors" ? "Donors" : "Orders", what = show === "donors" ? "Given" : "Sales";
  return (
    <table className="dtable brief">
      <thead>
        <tr>
          <th scope="col">{first}</th>
          <th scope="col">{many}</th>
          {level === "state" && <th scope="col">{what}</th>}
          <th scope="col">Share</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.code} className={r.code === props.picked ? "geo-row-on" : undefined}>
            <th scope="row" data-label={first}>{props.name(r)}</th>
            <td data-label={many}>{r.count === null ? `Fewer than ${COUNTY_MIN}` : count(r.count)}</td>
            {level === "state" && <td data-label={what} className="amt">{r.amount === null ? "–" : money(r.amount)}</td>}
            <td data-label="Share">{(r.count !== null && share(r.count, whole)) || "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Country({ d, place }: { d: GeographyData; place: MapPlace }) {
  const map = useMapShapes(d.level);
  const n = nounsOf(d.show);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    if (map && map !== "error" && d.level === "county")
      for (const a of map.areas) m.set(a.id, `${a.name}, ${BY_FIPS.get(a.id.slice(0, 2)) ?? ""}`);
    return m;
  }, [map, d.level]);
  const nameOf = (r: GeoRow) => (d.level === "state" ? STATES[r.code]?.name ?? r.code : names.get(r.code) ?? `County ${r.code}`);
  const { ranges, stepOf } = shading(d.rows, d.level);
  const byMapId = new Map(d.rows.map((r) => [d.level === "state" ? STATES[r.code]?.fips ?? "" : r.code, r]));
  const most = d.rows.find((r) => r.count !== null);
  const label = `Map of ${n.many} by ${d.level} for the last ${d.months} months. ${most ? `Most: ${nameOf(most)}, ${said(most, d.show)}.` : `No ${n.many} to show.`} Every number is in the table below the map.`;
  /** The address one area opens: a state, or a county inside its state. */
  const hrefOf = (code: string): string | null => {
    const state = d.level === "state" ? (onMap(code) ? code : null) : stateOf(code);
    return state && open({ ...place, state, county: d.level === "county" ? code : null });
  };

  return (
    <>
      <dl className="facts dev-facts">
        <div><dt>{d.show === "donors" ? "Donors" : "Paid orders"}, last {d.months} months</dt><dd>{count(d.total)}</dd></div>
        <div><dt>{d.level === "state" ? "States and territories" : "Counties"}</dt><dd>{count(d.rows.length)}</dd></div>
        {d.abroad > 0 && <div><dt>Outside the U.S.</dt><dd>{count(d.abroad)}</dd></div>}
        <div><dt>No usable address</dt><dd>{count(d.unknown)}</dd></div>
        {d.level === "county" && <div><dt>No ZIP code that places them</dt><dd>{count(d.unplaced)}</dd></div>}
      </dl>
      {d.truncated && <Short />}

      <Section id="geo-map" title={`${n.head} by ${d.level}`}>
        <p className="hint">Press a {d.level} to open {d.level === "state" ? "its counties" : "it"}.</p>
        {map === null && <p className="empty">Loading the map…</p>}
        {map === "error" && <p className="empty">The map didn&rsquo;t load. The table below has every number.</p>}
        {map && map !== "error" && (
          <>
            <UsMap areas={map.areas} borders={map.borders} label={label}
              step={(id) => stepOf(byMapId.get(id))}
              tip={(a) => ({ name: d.level === "state" ? a.name : names.get(a.id) ?? a.name, said: said(byMapId.get(a.id), d.show) })}
              onPick={(id) => { const to = hrefOf(d.level === "state" ? BY_FIPS.get(id) ?? "" : id); if (to) navigate(to); }} />
            <Legend ranges={ranges} level={d.level} />
          </>
        )}
        <p className="hint">
          {counted(d.show)}{" "}
          No street address or ZIP code reaches this page{d.level === "county" ? `, and a county with fewer than ${COUNTY_MIN} shows only as "fewer than ${COUNTY_MIN}"` : ""}.
          Alaska and Hawaii are drawn below the other states; territories and military mail are in the table only.
        </p>
      </Section>

      <Section id="geo-table" title={`Every ${d.level}`} count={d.rows.length}>
        {d.rows.length === 0 ? <p className="empty">No {n.many} to show.</p> : (
          <Areas rows={d.rows} level={d.level} show={d.show} whole={withState(d)} name={(r) => {
            const to = hrefOf(r.code);
            return to ? <a className="plink link-btn" href={to} onClick={onLink}>{nameOf(r)}</a> : nameOf(r);
          }} />
        )}
        {SOURCE}
      </Section>
    </>
  );
}

/** One state, opened: its counties on the map, and what is known about the one pressed. */
function OneState({ states, counties, place }: { states: GeographyData; counties: GeographyData; place: MapPlace & { state: string } }) {
  const { show, months, state } = place;
  const map = useMapShapes("county");
  const n = nounsOf(show), stateName = STATES[state].name, fips = STATES[state].fips;
  const v = stateView(states, counties, state);
  const total = v.row?.count ?? 0;
  const shapes = useMemo(() => {
    if (!map || map === "error") return null;
    const own = map.areas.filter((a) => a.id.startsWith(fips)), whole = map.borders.find((b) => b.id === fips);
    return whole ? { own, near: map.borders.filter((b) => b.id !== fips), whole: [whole], frame: frameOn(whole.box), names: new Map(own.map((a) => [a.id, a.name])) } : null;
  }, [map, fips]);
  const nameOf = (code: string) => shapes?.names.get(code) ?? `County ${code}`;
  const { ranges, stepOf } = shading(v.counties, "county");
  const byCode = new Map(v.counties.map((r) => [r.code, r]));
  const most = v.counties.find((r) => r.count !== null);
  const label = `Map of ${n.many} in ${stateName} by county for the last ${months} months. ${most ? `Most: ${nameOf(most.code)}, ${said(most, show)}.` : `No county has ${COUNTY_MIN} or more.`} Every county with ${n.many} is in the table below the map.`;
  const pick = (id: string) => {
    if (id.length === 5) restate(mapHref({ ...place, county: id }));
    else { const next = stateOf(id); if (next) restate(mapHref({ ...place, state: next, county: null })); }
  };
  const tip = (a: Shape) => (a.id.length === 5
    ? { name: a.name, said: said(byCode.get(a.id), show) }
    : { name: a.name, said: said(states.rows.find((r) => r.code === BY_FIPS.get(a.id)), show) });

  return (
    <>
      <dl className="facts dev-facts">
        <div><dt>{show === "donors" ? "Donors" : "Paid orders"} in {stateName}, last {months} months</dt><dd>{count(total)}</dd></div>
        <div><dt>{show === "donors" ? "Given" : "Sales"}</dt><dd>{money(v.row?.amount ?? 0)}</dd></div>
        <div><dt>Share of all U.S. {n.many}</dt><dd>{share(total, withState(states)) ?? "–"}</dd></div>
        <div><dt>Counties with {n.many}</dt><dd>{count(v.counties.length)}</dd></div>
      </dl>
      {(states.truncated || counties.truncated) && <Short />}

      <Section id="geo-map" title={`${stateName} by county`}>
        <div className="geo-top">
          <p className="hint">Press a county to see it, or a state beside {stateName} to open that one.</p>
          <a className="link-btn" href={mapHref({ ...place, state: null, county: null })} onClick={(e) => onLink(e)}>Whole country</a>
        </div>
        <div className="geo-split">
          <div>
            {map === null && <p className="empty">Loading the map…</p>}
            {(map === "error" || (map && !shapes)) && <p className="empty">The map didn&rsquo;t load. The table below has every number.</p>}
            {shapes && (
              <>
                <UsMap areas={shapes.own} near={shapes.near} borders={shapes.whole} frame={shapes.frame} picked={place.county} label={label}
                  step={(id) => stepOf(byCode.get(id))} tip={tip} onPick={pick} />
                <Legend ranges={ranges} level="county" />
              </>
            )}
          </div>
          <div className="geo-card" role="status">
            {place.county
              ? <County name={nameOf(place.county)} row={byCode.get(place.county) ?? null} counties={v.counties} total={total} all={withState(states)} place={place} />
              : <><h3>Pick a county</h3><p>Its numbers show here.</p></>}
          </div>
        </div>
        {v.rest > 0 && (
          <p className="hint">
            {plural(v.rest, n.one)} in {stateName} {v.rest === 1 ? "isn’t" : "aren’t"} in a county&rsquo;s number: {v.hidden
              ? `their county has fewer than ${COUNTY_MIN}, or there is no ZIP code that places them.`
              : "there is no ZIP code that places them."}
          </p>
        )}
        <p className="hint">{counted(show)} The county comes from the ZIP code in that address. No street address or ZIP code reaches this page.</p>
      </Section>

      <Section id="geo-table" title={`Counties in ${stateName}`} count={v.counties.length}>
        {v.counties.length === 0 ? <p className="empty">No {n.many} placed in a county here in the last {months} months.</p> : (
          <Areas rows={v.counties} level="county" show={show} whole={total} picked={place.county} name={(r) => (
            <a className="link-btn" href={open({ ...place, county: r.code })} aria-current={r.code === place.county || undefined} onClick={(e) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              pick(r.code);
              document.getElementById("geo-map")?.scrollIntoView({ block: "start" });
            }}>{nameOf(r.code)}</a>
          )} />
        )}
        {SOURCE}
      </Section>
    </>
  );
}

function County(props: { name: string; row: GeoRow | null; counties: GeoRow[]; total: number; all: number; place: MapPlace & { state: string } }) {
  const { name, row, counties, total, all, place } = props;
  const n = nounsOf(place.show), stateName = STATES[place.state].name;
  return (
    <>
      <h3>{name}</h3>
      {!row && <p>No {n.many} placed here in the last {place.months} months.</p>}
      {row && row.count === null && <p>Fewer than {COUNTY_MIN} {n.many} in the last {place.months} months. A number that small isn&rsquo;t shown, so it can&rsquo;t point to one person.</p>}
      {row && row.count !== null && (
        <dl>
          <div><dt>{n.head}, last {place.months} months</dt><dd>{count(row.count)}</dd></div>
          <div><dt>Share of {stateName}&rsquo;s {n.many}</dt><dd>{share(row.count, total) ?? "–"}</dd></div>
          <div><dt>Share of all U.S. {n.many}</dt><dd>{share(row.count, all) ?? "–"}</dd></div>
          <div><dt>Place in {stateName}</dt><dd>{count(placeOf(counties, row.count))} of {count(counties.length)}</dd></div>
        </dl>
      )}
    </>
  );
}
