import "../styles/roadmap.css";
import { useId, useRef, useState } from "react";
import { FirstRows } from "../components/FirstRows";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { announce } from "../lib/announce";
import { plural } from "../lib/development-api";
import { shortDate, todayEt } from "../lib/format";
import { ROAD, ROAD_KEYS, itemHref, roadField, type BookDone, type BookRow, type RoadKind, type Values } from "../lib/roadmap";
import { roadApi, roadErrorText } from "../lib/roadmap-api";
import { BookError, compareBook, readRoadmap, readTabs, type Compared, type Comparison, type ReadBook } from "../lib/roadmap-workbook";
import { onLink } from "../lib/router";

const WHY: Record<BookError["code"], string> = {
  too_big: "That file is too big to read here.", old_format: "That is an older kind of Excel file. Open it in Excel or Google Sheets and save it as .xlsx.",
  bad_file: "That file can't be read as a workbook. From Google Sheets, choose File, Download, Microsoft Excel.", no_tabs: "None of this workbook's tabs look like the roadmap.",
};
const lineKey = (c: Compared): string => `${c.row.kind}:${c.row.code}`;
const fieldKey = (c: Compared, key: string): string => `${lineKey(c)}:${key}`;
const name = (c: { kind: RoadKind; code: string; values: Values }): string => `${ROAD[c.kind].prefix !== null ? `${c.code}: ` : ""}${c.values.title ?? c.code}`;
const show = (kind: RoadKind, key: string, v: string | null): string => (v === null ? "nothing" : roadField(kind, key)?.type === "date" ? shortDate(v) : v);

interface Found { file: string; read: ReadBook; c: Comparison; last: string | null }

/** Bring in a newer copy of the workbook. It is read on this computer; only the lines someone ticks are saved. */
export function RoadmapWorkbookPage() {
  const id = useId(), input = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<Found | null>(null), [ticks, setTicks] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [done, setDone] = useState<BookDone[] | null>(null);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setFound(null);
    setDone(null);
    setErr(null);
    setBusy("Reading the workbook…");
    try {
      const read = readRoadmap(await readTabs(new Uint8Array(await f.arrayBuffer())), todayEt()), held = await roadApi.sheet(), c = compareBook(read.rows, held.lines);
      // Ticked to start with: everything new, and every change nobody made differently in the app.
      setTicks(new Set([...c.added.map(lineKey), ...c.changed.flatMap((x) => x.differs.filter((d) => !d.clash).map((d) => fieldKey(x, d.key)))]));
      setFound({ file: f.name, read, c, last: held.last });
      announce(`${plural(c.added.length, "new line")}, ${plural(c.changed.length, "line")} with changes.`);
    } catch (e) {
      setErr(e instanceof BookError ? WHY[e.code] : roadErrorText(e));
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  };
  const set = (keys: string[], on: boolean) => setTicks((x) => { const next = new Set(x); for (const k of keys) if (on) next.add(k); else next.delete(k); return next; });

  const bring = async () => {
    if (!found) return;
    const full = (v: Values): Values => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null));
    const rows: BookRow[] = [
      ...found.c.added.filter((c) => ticks.has(lineKey(c))).map((c) => ({ id: null, kind: c.row.kind, code: c.row.code, values: full(c.row.values), sheet: c.row.values, seen: null })),
      // A change left without a tick is noted too, so it isn't offered again until the workbook says something new.
      ...[...found.c.changed, ...found.c.quiet].map((c) => ({ id: c.held!.id, kind: c.row.kind, code: c.held!.code, values: Object.fromEntries(c.differs.filter((d) => ticks.has(fieldKey(c, d.key))).map((d) => [d.key, d.now])), sheet: c.row.values, seen: c.held!.seen })),
    ];
    let through = 0;
    setErr(null);
    setBusy(`Saving 0 of ${rows.length}…`);
    try {
      setDone(await roadApi.bringIn(rows, (n) => { through = n; setBusy(`Saving ${n} of ${rows.length}…`); }));
    } catch (e) {
      setErr(`${roadErrorText(e)} ${through ? `The first ${through} are saved. ` : ""}Choose the file again: only what is left will be offered.`);
    } finally {
      setFound(null);
      setBusy(null);
    }
  };

  const newLines = found?.c.added.filter((c) => ticks.has(lineKey(c))).length ?? 0, changes = found?.c.changed.filter((c) => c.differs.some((d) => ticks.has(fieldKey(c, d.key)))).length ?? 0;
  const count = (how: BookDone["how"]) => done?.filter((d) => d.how === how) ?? [];
  return (
    <>
      <div className="page-head"><h1>Bring in a newer workbook</h1><p className="fresh">For when the roadmap was changed in Excel or Google Sheets. You see every difference first, and only what you tick is saved.</p></div>
      <Said text={done && `${plural(count("added").length, "line")} added and ${count("changed").length} changed.`} />
      {done && (
        <>
          {count("stale").length > 0 && <p className="notice">Someone changed {plural(count("stale").length, "line")} in the app meanwhile, so {count("stale").length === 1 ? "it was" : "they were"} left alone: {count("stale").map((d) => d.code).join(", ")}. Choose the file again to look at {count("stale").length === 1 ? "it" : "them"}.</p>}
          <p><a className="go" href="/roadmap" onClick={onLink}>Open the roadmap</a></p>
        </>
      )}
      <Section id="file" title="Choose the workbook">
        <div className="field">
          <label htmlFor={`${id}-f`}>Roadmap workbook (.xlsx)</label>
          <input ref={input} id={`${id}-f`} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-describedby={`${id}-h`} disabled={busy !== null} onChange={(e) => void pick(e.target.files?.[0])} />
          <p id={`${id}-h`} className="hint">From Google Sheets: File, Download, Microsoft Excel. The file is read on this computer and is never sent.</p>
        </div>
        {busy && <p role="status">{busy}</p>}
        {err && <p className="error" role="alert">{err}</p>}
      </Section>
      {found && (
        <>
          <Section id="found" title="What is different" hint={`${found.file}. ${found.last ? `The last one was brought in on ${shortDate(found.last)}.` : "The first workbook brought in."}`}>
            <p>{plural(found.read.rows.length, "line")} in the workbook: {found.c.added.length} new, {found.c.changed.length} with changes, {found.c.same + found.c.quiet.length} the same as here{found.c.off > 0 && `, ${found.c.off} taken off here before (they stay off)`}.</p>
            {found.read.left.length > 0 && <p className="hint">Tabs that hold no lines of their own: {found.read.left.join(", ")}.</p>}
            {found.c.added.length + found.c.changed.length === 0 ? <p>There is nothing to bring in. The app has all of it.</p> : (
              <>
                <button type="button" className="btn-red" disabled={busy !== null || newLines + changes === 0} onClick={() => void bring()}>{newLines + changes === 0 ? "Tick something to bring in" : `Bring in ${[newLines && `${newLines} new`, changes && `${changes} changed`].filter(Boolean).join(" and ")}`}</button>
                <p className="hint">A change you leave without a tick isn&rsquo;t offered again until the workbook says something new there.</p>
              </>
            )}
          </Section>
          {found.c.changed.length > 0 && (
            <Section id="changed" title="Changed in the workbook" count={found.c.changed.length} hint="A box that starts empty is one somebody changed here too. Tick it to use the workbook's words instead.">
              <FirstRows rows={found.c.changed} what="lines with changes">{(some) => <ul className="road-diffs">{some.map((c) => <Changed key={lineKey(c)} c={c} ticks={ticks} set={set} off={busy !== null} />)}</ul>}</FirstRows>
            </Section>
          )}
          {ROAD_KEYS.map((k) => {
            const rows = found.c.added.filter((c) => c.row.kind === k), keys = rows.map(lineKey), on = keys.filter((x) => ticks.has(x)).length;
            return rows.length > 0 && (
              <Section key={k} id={`new-${k}`} title={`New ${ROAD[k].many}`} count={rows.length} fold={`${on} of ${rows.length} ticked.`}>
                <p className="row-actions"><button type="button" className="link-btn" onClick={() => set(keys, true)}>Tick all</button><button type="button" className="link-btn" onClick={() => set(keys, false)}>Untick all</button></p>
                <ul className="road-new">{rows.map((c) => <li key={lineKey(c)}><label className="check"><input type="checkbox" checked={ticks.has(lineKey(c))} disabled={busy !== null} onChange={(e) => set([lineKey(c)], e.target.checked)} /><span>{name(c.row)}</span></label></li>)}</ul>
              </Section>
            );
          })}
          {found.read.notes.length > 0 && <Section id="notes" title="What couldn't be read" count={found.read.notes.length} fold="Fix these in the workbook, or type them in on the line's page."><ul>{found.read.notes.map((n) => <li key={n}>{n}</li>)}</ul></Section>}
          {found.c.gone.length > 0 && (
            <Section id="gone" title="Not in this workbook any more" count={found.c.gone.length} fold="They came from an earlier workbook. They stay here until you take them off.">
              <ul className="road-list">{found.c.gone.map((h) => <li key={h.id}><a className="go" href={itemHref(h.id)} onClick={onLink}>{name(h)}</a></li>)}</ul>
            </Section>
          )}
        </>
      )}
    </>
  );
}

function Changed({ c, ticks, set, off }: { c: Compared; ticks: Set<string>; set: (keys: string[], on: boolean) => void; off: boolean }) {
  return (
    <li>
      <h3>{name(c.row)}</h3>
      {c.differs.map((d) => (
        <label key={d.key} className="check">
          <input type="checkbox" checked={ticks.has(fieldKey(c, d.key))} disabled={off} onChange={(e) => set([fieldKey(c, d.key)], e.target.checked)} />
          <span><strong>{roadField(c.row.kind, d.key)?.label}</strong>{d.clash && <span className="tag tag-miss">Changed here too</span>}<span className="road-was">Here: {show(c.row.kind, d.key, d.was)}</span><span className="road-is">Workbook: {show(c.row.kind, d.key, d.now)}</span></span>
        </label>
      ))}
    </li>
  );
}
