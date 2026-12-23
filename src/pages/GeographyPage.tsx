import "../styles/development.css";
import { useMemo } from "react";
import { Section } from "../components/Section";
import { UsMap, useMapShapes } from "../components/UsMap";
import { count, devApi, money, plural, useDev } from "../lib/development-api";
import { COUNTY_MIN, STATES, type GeoLevel, type GeoMonths, type GeoRow, type GeoShow, type GeographyData } from "../lib/development";
import { navigate, onLink } from "../lib/router";
import { classes } from "../lib/topo";

const BY_FIPS = new Map(Object.entries(STATES).filter(([, s]) => s.fips).map(([code, s]) => [s.fips, code]));

/** Where donors (or shop buyers) live, shaded by state or county. Counts only: no pins, no addresses, no ZIP codes. */
export function GeographyPage({ show, level, months }: { show: GeoShow; level: GeoLevel; months: GeoMonths }) {
  const { data: d, err } = useDev(() => devApi.geography(show, level, months), `${show}-${level}-${months}`);
  const go = (p: Partial<{ show: GeoShow; level: GeoLevel; months: GeoMonths }>) => {
    const q = { show, level, months, ...p };
    navigate(`/donor-geography?show=${q.show}&level=${q.level}&months=${q.months}`);
  };
  return (
    <>
      <div className="page-head">
        <h1>Donor Geography</h1>
        <p className="fresh">
          Where WCF&rsquo;s donors and shop buyers live, by state or county. Part of <a href="/development" onClick={onLink}>Development</a>.
        </p>
      </div>
      <div className="geo-controls">
        <div className="chips" role="group" aria-label="Who">
          <button type="button" className="chip" aria-pressed={show === "donors"} onClick={() => go({ show: "donors" })}>Donors</button>
          <button type="button" className="chip" aria-pressed={show === "shop"} onClick={() => go({ show: "shop" })}>Shop orders</button>
        </div>
        <div className="chips" role="group" aria-label="Shade by">
          <button type="button" className="chip" aria-pressed={level === "state"} onClick={() => go({ level: "state" })}>By state</button>
          <button type="button" className="chip" aria-pressed={level === "county"} onClick={() => go({ level: "county" })}>By county</button>
        </div>
        <div className="chips" role="group" aria-label="How far back">
          <button type="button" className="chip" aria-pressed={months === 12} onClick={() => go({ months: 12 })}>Last 12 months</button>
          <button type="button" className="chip" aria-pressed={months === 24} onClick={() => go({ months: 24 })}>Last 24 months</button>
        </div>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && !d.configured && <p className="empty">The shop isn&rsquo;t connected yet. A website administrator makes its key in WooCommerce, under WCF App Link.</p>}
      {d && d.configured && !d.available && (
        <p className="empty">{show === "shop" ? "The shop didn't answer. Try again later." : "Your Salesforce access doesn't include gifts."}</p>
      )}
      {d && d.available && <Geography d={d} />}
    </>
  );
}

function Geography({ d }: { d: GeographyData }) {
  const map = useMapShapes(d.level);
  const noun = d.show === "donors" ? "donor" : "order";
  const nouns = d.show === "donors" ? "donors" : "orders";
  const names = useMemo(() => {
    const m = new Map<string, string>();
    if (map && map !== "error" && d.level === "county")
      for (const a of map.areas) m.set(a.id, `${a.name}, ${BY_FIPS.get(a.id.slice(0, 2)) ?? ""}`);
    return m;
  }, [map, d.level]);
  const nameOf = (r: GeoRow) => (d.level === "state" ? STATES[r.code]?.name ?? r.code : names.get(r.code) ?? `County ${r.code}`);

  // Shading: by rank among areas that have a number; "fewer than 5" counties are the lightest shade.
  const top = d.level === "county" ? 4 : 5;
  const ranges = classes(d.rows.flatMap((r) => (r.count === null ? [] : [r.count])), top);
  const stepOf = (r: GeoRow | undefined): number => {
    if (!r) return 0;
    if (r.count === null) return 1;
    const i = ranges.findIndex(([lo, hi]) => r.count! >= lo && r.count! <= hi);
    return i < 0 ? 0 : 5 - (ranges.length - 1 - i);
  };
  const byMapId = new Map(d.rows.map((r) => [d.level === "state" ? STATES[r.code]?.fips ?? "" : r.code, r]));
  const say = (r: GeoRow | undefined) => (!r ? `no ${nouns}` : r.count === null ? `fewer than ${COUNTY_MIN} ${nouns}` : plural(r.count, noun));
  const onMap = d.rows.reduce((s, r) => s + (r.count ?? 0), 0);
  const most = d.rows.find((r) => r.count !== null);
  const label = `Map of ${nouns} by ${d.level} for the last ${d.months} months. ${most ? `Most: ${nameOf(most)}, ${say(most)}.` : `No ${nouns} to show.`} Every number is in the table below the map.`;
  const what = d.show === "donors" ? "Given" : "Sales";

  return (
    <>
      <dl className="facts dev-facts">
        <div><dt>{d.show === "donors" ? "Donors" : "Paid orders"}, last {d.months} months</dt><dd>{count(d.total)}</dd></div>
        <div><dt>{d.level === "state" ? "States and territories" : "Counties"}</dt><dd>{count(d.rows.length)}</dd></div>
        {d.abroad > 0 && <div><dt>Outside the U.S.</dt><dd>{count(d.abroad)}</dd></div>}
        <div><dt>No usable address</dt><dd>{count(d.unknown)}</dd></div>
        {d.level === "county" && <div><dt>No ZIP code that places them</dt><dd>{count(d.unplaced)}</dd></div>}
      </dl>
      {d.truncated && <p className="notice-plain" role="status">There is more than the app reads at once, so these counts are short.</p>}

      <Section id="geo-map" title={`${d.show === "donors" ? "Donors" : "Shop orders"} by ${d.level}`}>
        {map === null && <p className="empty">Loading the map…</p>}
        {map === "error" && <p className="empty">The map didn&rsquo;t load. The table below has every number.</p>}
        {map && map !== "error" && (
          <>
            <UsMap areas={map.areas} borders={map.borders} label={label}
              step={(id) => stepOf(byMapId.get(id))}
              tip={(a) => `${d.level === "state" ? a.name : names.get(a.id) ?? a.name}: ${say(byMapId.get(a.id))}`} />
            <ul className="geo-legend" aria-label="Shading">
              <li><span className="swatch geo-0" aria-hidden="true" />None</li>
              {d.level === "county" && <li><span className="swatch geo-1" aria-hidden="true" />Fewer than {COUNTY_MIN}</li>}
              {ranges.map(([lo, hi], i) => (
                <li key={i}><span className={`swatch geo-${5 - (ranges.length - 1 - i)}`} aria-hidden="true" />{lo === hi ? count(lo) : `${count(lo)} to ${count(hi)}`}</li>
              ))}
            </ul>
          </>
        )}
        <p className="hint">
          {d.show === "donors"
            ? "Each donor counted once, where their newest gift's household or organization address is (else their own mailing address)."
            : "Each paid order counted once, at its shipping address (else billing)."}{" "}
          No street address or ZIP code reaches this page{d.level === "county" ? `, and a county with fewer than ${COUNTY_MIN} shows only as "fewer than ${COUNTY_MIN}"` : ""}.
          Alaska and Hawaii are drawn below the other states; territories and military mail are in the table only.
        </p>
      </Section>

      <Section id="geo-table" title={`Every ${d.level}`} count={d.rows.length}>
        {d.rows.length === 0 ? <p className="empty">No {nouns} to show.</p> : (
          <table className="dtable brief">
            <thead>
              <tr>
                <th scope="col">{d.level === "state" ? "State" : "County"}</th>
                <th scope="col">{d.show === "donors" ? "Donors" : "Orders"}</th>
                {d.level === "state" && <th scope="col">{what}</th>}
                <th scope="col">Share</th>
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.code}>
                  <th scope="row" data-label={d.level === "state" ? "State" : "County"}>{nameOf(r)}</th>
                  <td data-label={d.show === "donors" ? "Donors" : "Orders"}>{r.count === null ? `Fewer than ${COUNTY_MIN}` : count(r.count)}</td>
                  {d.level === "state" && <td data-label={what} className="amt">{r.amount === null ? "–" : money(r.amount)}</td>}
                  <td data-label="Share">{r.count === null || onMap === 0 ? "–" : `${Math.round((r.count / onMap) * 100)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="fine">Boundaries: U.S. Census Bureau cartographic boundary files (2017), via the us-atlas project. ZIP code areas: U.S. Census Bureau.</p>
      </Section>
    </>
  );
}
