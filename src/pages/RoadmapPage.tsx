import "../styles/roadmap.css";
import { useEffect, useMemo, useState } from "react";
import { Filter } from "../components/Filter";
import { LoadError } from "../components/LoadError";
import { OpForm } from "../components/OpForm";
import { PageTabs } from "../components/PageTabs";
import { RoadLists, Stands, roadFields, type RoadCtx } from "../components/RoadmapParts";
import { Section } from "../components/Section";
import { ApiError } from "../lib/api";
import { timeOfDay } from "../lib/format";
import {
  CODE, HEAT_WORDS, ROAD, SOON_DAYS, byCode, byDay, itemHref, milestoneState, needsLook, nextCode, relationHeat, sortRows,
  type HeatKey, type RoadItem, type RoadKind, type RoadList, type StateKey, type Values,
} from "../lib/roadmap";
import { roadApi, roadErrorText } from "../lib/roadmap-api";
import { navigate, onLink, type RoadTab } from "../lib/router";
import { useData } from "../lib/useData";

const KIND: Record<Exclude<RoadTab, "year">, RoadKind> = {
  milestones: "milestone", decisions: "decision", scorecard: "measure", projects: "project", reviews: "review", posts: "post", relationships: "relationship", signals: "signal", leads: "contact", rules: "guide",
};
const PLAN: RoadTab[] = ["milestones", "year", "decisions", "scorecard", "projects", "reviews", "posts"], CLOSED: RoadTab[] = ["relationships", "signals", "leads", "rules"];
const tabName = (t: RoadTab): string => (t === "year" ? "The year" : t === "posts" ? "Marketing" : ROAD[KIND[t]].tab);

const HINT: Record<RoadKind, string> = {
  milestone: "Dates are for planning, and leads are proposals until leadership confirms them.",
  decision: "What leadership has to settle, and the milestones that wait on it.",
  measure: "The numbers to reach. Leave one empty until someone has checked it.",
  project: "Who leads each project, where it stands and what comes next.",
  review: "Weekly, monthly and quarterly reviews: what changed and what leadership decided.",
  post: "What goes out on which day. Nothing is posted from here.",
  relationship: "Super admins only. 8 or more is worth pursuing, 5 to 7 worth keeping warm. A gate comes before any score, and nothing here means anyone should reach out.",
  signal: "Super admins only. Public news about a relationship, with its source.",
  contact: "Super admins only. People who wrote to leadership and may be worth an answer.",
  guide: "Super admins only. How leadership works with this roadmap, and the files behind it.",
};

/** WCF's roadmap for the year (Seth, Dec 30 2026). Leadership and the people they pick; the second row is for super admins alone. */
export function RoadmapPage({ tab: asked }: { tab: RoadTab }) {
  const { data, err, reload, retry } = useData(roadApi.list, "roadmap", { keep: true, text: roadErrorText });
  // Lines saved here since the list was read.
  const [fresh, setFresh] = useState<Record<string, RoadItem>>({});
  useEffect(() => setFresh({}), [data]);
  const d = useMemo<RoadList | null>(() => data && { ...data, items: data.items.map((x) => fresh[x.id] ?? x) }, [data, fresh]);
  const saved = (r: RoadItem) => setFresh((x) => ({ ...x, [r.id]: r }));
  const tab = CLOSED.includes(asked) && d && !d.leadership ? "milestones" : asked;
  const row = (tabs: RoadTab[]) => tabs.map((t) => {
    const n = t === "year" || !d ? 0 : d.items.filter((x) => x.kind === KIND[t] && !x.off && needsLook(x, d.today)).length;
    return { href: t === "milestones" ? "/roadmap" : `/roadmap?tab=${t}`, label: n ? <>{tabName(t)} ({n}<span className="sr-only"> to look at</span>)</> : tabName(t), on: t === tab };
  });
  return (
    <>
      <div className="page-head">
        <h1>Executive roadmap</h1>
        <p className="fresh">Never put a participant&rsquo;s record, a health detail or raw bank figures here. {d && <>Updated {timeOfDay(new Date().toISOString())}. </>}<button type="button" className="link-btn" onClick={reload}>Refresh</button></p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <div className="sys-tabs road-rows">
            <h2>Plan</h2>
            <PageTabs label="Plan" tabs={row(PLAN)} />
            {d.leadership && <><h2>Leadership only</h2><PageTabs label="Leadership only" tabs={row(CLOSED)} /></>}
          </div>
          {tab === "year" ? <Year d={d} /> : <Lines key={tab} kind={KIND[tab]} d={d} onSaved={saved} />}
          {d.leadership && <p className="road-book"><a className="go" href="/roadmap/workbook" onClick={onLink}>Bring in a newer workbook</a></p>}
        </>
      )}
    </>
  );
}

// ── one kind of line ─────────────────────────────────────────────────────────

interface View { key: string; label: string; has: (r: RoadItem, today: string) => boolean }
const state = (key: string, label: string, ...of: StateKey[]): View => ({ key, label, has: (r, t) => of.includes(milestoneState(r.values, t)) });
const heat = (key: HeatKey): View => ({ key, label: HEAT_WORDS[key], has: (r, t) => relationHeat(r.values, t) === key });
const status = (r: RoadItem, ...of: string[]) => of.includes(r.values.status ?? "");
const ALL: View = { key: "all", label: "Everything", has: () => true };
/** Milestones: the numbers at the top, which are also the filter. */
const TILES: View[] = [state("late", "Overdue", "late"), state("blocked", "Blocked or waiting for a yes", "blocked", "decision"), state("proof", "Needs proof", "proof"), state("soon", `Due in ${SOON_DAYS} days`, "soon"), state("done", "Complete, with proof", "done"), { ...ALL, label: "All milestones" }];
const VIEWS: Partial<Record<RoadKind, View[]>> = {
  post: [{ key: "next", label: "Coming up", has: (r) => !status(r, "Published", "Hold", "Cancelled") }, { key: "posted", label: "Posted", has: (r) => status(r, "Published") }, { key: "held", label: "On hold or cancelled", has: (r) => status(r, "Hold", "Cancelled") }, ALL],
  relationship: [ALL, heat("pursue"), heat("now"), heat("expired"), heat("approval"), heat("nurture"), heat("park")],
  decision: [ALL, { key: "open", label: "Open", has: (r) => status(r, "Open", "Deferred") }, { key: "settled", label: "Settled", has: (r) => status(r, "Decided", "Closed") }],
};
/** Every word typed has to start a word on the line. */
const finds = (r: RoadItem, t: string): boolean => {
  const all = ` ${[r.code, ...Object.values(r.values)].join(" ").toLowerCase().replace(/[^a-z0-9]+/g, " ")}`;
  return t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).every((w) => all.includes(` ${w}`));
};
const choices = (rows: RoadItem[], key: string): string[] => [...new Set(rows.flatMap((r) => r.values[key] ?? []))].sort((a, b) => a.localeCompare(b));

function Lines({ kind, d, onSaved }: { kind: RoadKind; d: RoadList; onSaved: (r: RoadItem) => void }) {
  const info = ROAD[kind], views = kind === "milestone" ? TILES : VIEWS[kind] ?? [];
  const [view, setView] = useState(kind === "milestone" ? "all" : views[0]?.key ?? "all"), [text, setText] = useState(""), [lane, setLane] = useState(""), [lead, setLead] = useState("");
  const rows = d.items.filter((x) => x.kind === kind && !x.off), gone = d.items.filter((x) => x.kind === kind && x.off), ctx: RoadCtx = { today: d.today, all: d.items };
  const inView = (key: string) => rows.filter((r) => (views.find((v) => v.key === key) ?? ALL).has(r, d.today));
  const shown = sortRows(inView(view).filter((r) => (!lane || r.values.lane === lane) && (!lead || r.values.lead === lead) && (!text.trim() || finds(r, text))), d.today);
  const now = shown.filter((r) => needsLook(r, d.today)), rest = shown.filter((r) => !needsLook(r, d.today));
  const lanes = choices(rows, "lane"), leads = choices(rows, "lead"), narrowed = !!(lane || lead || text.trim());
  return (
    <>
      {kind === "milestone" && rows.length > 0 && (
        <div className="tiles road-tiles" role="group" aria-label="Show">
          {TILES.map((v) => {
            const n = inView(v.key).length;
            return <button key={v.key} type="button" className={v.key === "late" && n ? "tile cut urgent" : "tile cut"} aria-pressed={view === v.key} onClick={() => setView(v.key)}><span className="tile-count">{n}</span><span className="tile-label">{v.label}</span></button>;
          })}
        </div>
      )}
      <Section id="lines" title={info.tab} count={shown.length} hint={HINT[kind]}>
        {kind !== "milestone" && views.length > 0 && rows.length > 0 && (
          <Filter label="Show" wrap>
            {views.filter((v) => v.key === "all" || v.key === view || inView(v.key).length > 0).map((v) => <button key={v.key} type="button" className="chip" aria-pressed={v.key === view} onClick={() => setView(v.key)}>{v.label} ({inView(v.key).length})</button>)}
          </Filter>
        )}
        {rows.length > 8 && (
          <div className="road-find">
            <div className="field"><label htmlFor="road-find">Find</label><input id="road-find" type="search" autoComplete="off" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} /></div>
            {lanes.length > 1 && <Pick id="road-lane" label={kind === "post" ? "Who it is for" : "Workstream"} from={lanes} value={lane} onPick={setLane} />}
            {leads.length > 1 && <Pick id="road-lead" label={kind === "post" ? "Who makes it" : "Lead"} from={leads} value={lead} onPick={setLead} />}
          </div>
        )}
        {shown.length === 0 && <p className="empty">{!rows.length ? "Nothing is here yet." : narrowed ? "Nothing matches that." : "Nothing here right now."}</p>}
        <RoadLists key={`${view}-${lane}-${lead}-${text}`} now={now} rest={rest} ctx={ctx} onSaved={onSaved} what={info.many} />
      </Section>
      <Add kind={kind} d={d} />
      {gone.length > 0 && (
        <Section id="off" title="Taken off the roadmap" count={gone.length} fold="Nothing is deleted. Open one to put it back.">
          <ul className="road-list">{[...gone].sort(byCode).map((r) => <li key={r.id}><a className="go" href={itemHref(r.id)} onClick={onLink}>{info.prefix !== null && `${r.code}: `}{r.values.title}</a></li>)}</ul>
        </Section>
      )}
    </>
  );
}
const Pick = ({ id, label, from, value, onPick }: { id: string; label: string; from: string[]; value: string; onPick: (v: string) => void }) => (
  <div className="field"><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={(e) => onPick(e.target.value)}><option value="">All</option>{from.map((x) => <option key={x} value={x}>{x}</option>)}</select></div>
);

const START: Partial<Record<RoadKind, Values>> = { milestone: { status: "Planned" }, decision: { status: "Open" }, post: { status: "Planned" }, signal: { status: "Watch" } };
function Add({ kind, d }: { kind: RoadKind; d: RoadList }) {
  const info = ROAD[kind], ids = info.prefix !== null;
  const add = async ({ code, ...raw }: Record<string, unknown>) => {
    const values = Object.fromEntries(Object.entries(raw as Values).filter(([, v]) => v !== null)), own = typeof code === "string" ? code : null;
    if (own && !CODE.test(own)) throw new ApiError(400, "road_code");
    const save = (all: RoadItem[]) => roadApi.save({ id: null, kind, code: own ?? nextCode(kind, values, all, d.today), values, note: null, seen: null });
    try {
      return await save(d.items);
    } catch (e) {
      // Somebody else took the next ID since this page was opened. Theirs stays, and this one gets the one after it.
      if (own || !(e instanceof ApiError) || e.code !== "road_exists") throw e;
      return save((await roadApi.list()).items);
    }
  };
  return (
    <Section id="add" title={`Add a ${info.one}`} fold="Only the boxes without “optional” are needed. The rest can wait.">
      <OpForm fields={[...roadFields(kind, d.items, (f) => !info.later?.includes(f.key)), ...(ids ? [{ name: "code", label: "ID", kind: "text", max: 80, hint: `Leave it empty and it gets the next one, such as ${nextCode(kind, {}, d.items, d.today)}. It can't be changed later.` } as const] : [])]}
        initial={START[kind]} submit="Add it" red text={(e) => roadErrorText(e, kind)} run={add} onDone={(x) => navigate(itemHref(x.item.id))} />
    </Section>
  );
}

// ── the year ─────────────────────────────────────────────────────────────────

const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];
/** Every milestone by workstream and quarter. */
function Year({ d }: { d: RoadList }) {
  const rows = d.items.filter((x) => x.kind === "milestone" && !x.off).sort(byCode), lanes = [...new Set(rows.map((r) => r.values.lane ?? ""))];
  const columns = rows.some((r) => !r.values.quarter) ? [...QUARTERS, ""] : QUARTERS;
  return (
    <Section id="year" title="The year" count={rows.length} hint="Every milestone by workstream and quarter. Anything that needs a look says so.">
      {rows.length === 0 ? <p className="empty">Nothing is here yet.</p> : (
        <table className="dtable road-year">
          <caption className="sr-only">Milestones by workstream and quarter</caption>
          <thead><tr><th scope="col">Workstream</th>{columns.map((q) => <th key={q} scope="col">{q || "No quarter"}</th>)}</tr></thead>
          <tbody>
            {lanes.map((lane) => (
              <tr key={lane}>
                <th scope="row">{lane || "No workstream"}</th>
                {columns.map((q) => {
                  const here = rows.filter((r) => (r.values.lane ?? "") === lane && (r.values.quarter ?? "") === q).sort(byDay);
                  return <td key={q} data-label={here.length ? q || "No quarter" : undefined}>{here.length > 0 && <ul>{here.map((r) => <Mile key={r.id} r={r} today={d.today} />)}</ul>}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Section>
  );
}
function Mile({ r, today }: { r: RoadItem; today: string }) {
  const s = milestoneState(r.values, today);
  return <li><a className="link-btn road-id" href={itemHref(r.id)} onClick={onLink}>{r.code}</a> <span>{r.values.title}</span>{s !== "watch" && <Stands r={r} today={today} />}</li>;
}
