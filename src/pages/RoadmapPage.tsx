import "../styles/roadmap.css";
import { useEffect, useMemo, useState } from "react";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { LoadError } from "../components/LoadError";
import { OpForm } from "../components/OpForm";
import { PageTabs } from "../components/PageTabs";
import { COMPLETED, RoadLists, RoadSheet, RoadTable, roadFields, type RoadCtx } from "../components/RoadmapParts";
import { RoadTimeline } from "../components/RoadTimeline";
import { Section } from "../components/Section";
import { ApiError } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import {
  CODE, HEAT_WORDS, ROAD, SOON_DAYS, byCode, itemHref, milestoneState, needsLook, nextCode, relationHeat, sortRows, waitsOn,
  type HeatKey, type RoadItem, type RoadKind, type RoadList, type StateKey, type Values,
} from "../lib/roadmap";
import { roadApi, roadErrorText } from "../lib/roadmap-api";
import { navigate, onLink, type RoadTab } from "../lib/router";
import { useData } from "../lib/useData";

const KIND: Record<Exclude<RoadTab, "timeline" | "dashboard">, RoadKind> = {
  milestones: "milestone", completed: "milestone", decisions: "decision", scorecard: "measure", projects: "project", reviews: "review", posts: "post", relationships: "relationship", signals: "signal", leads: "contact",
};
const PLAN: RoadTab[] = ["timeline", "dashboard", "milestones", "completed", "decisions", "scorecard", "reviews", "projects", "posts"], CLOSED: RoadTab[] = ["relationships", "signals", "leads"];
const tabName = (t: RoadTab): string => (t === "timeline" ? "Timeline" : t === "dashboard" ? "Dashboard" : t === "completed" ? "Completed" : ROAD[KIND[t]].tab);
const tabHref = (t: RoadTab, show?: string): string => (t === "timeline" ? "/roadmap" : `/roadmap?tab=${t}${show ? `&show=${show}` : ""}`);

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
  guide: "Super admins only. How leadership works with this roadmap, and the files behind it, as on the workbook's first sheet.",
};

/** WCF's roadmap for the year (Seth, Dec 30 2026). Leadership and the people they pick; the second row is for super admins alone. */
export function RoadmapPage({ tab: asked }: { tab: RoadTab }) {
  const { data, err, reload, retry } = useData(roadApi.list, "roadmap", { keep: true, text: roadErrorText });
  // Lines saved here since the list was read.
  const [fresh, setFresh] = useState<Record<string, RoadItem>>({});
  useEffect(() => setFresh({}), [data]);
  const d = useMemo<RoadList | null>(() => data && { ...data, items: data.items.map((x) => fresh[x.id] ?? x) }, [data, fresh]);
  const saved = (r: RoadItem) => setFresh((x) => ({ ...x, [r.id]: r }));
  const tab = CLOSED.includes(asked) && d && !d.leadership ? "timeline" : asked;
  const row = (tabs: RoadTab[]) => tabs.map((t) => {
    const n = t === "timeline" || t === "dashboard" || t === "completed" || !d ? 0 : d.items.filter((x) => x.kind === KIND[t] && !x.off && needsLook(x, d.today)).length;
    return { href: tabHref(t), label: n ? <>{tabName(t)} ({n}<span className="sr-only"> to look at</span>)</> : tabName(t), on: t === tab };
  });
  return (
    <>
      <div className="page-head road-page">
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
          {tab === "timeline" ? <RoadTimeline d={d} onSaved={saved} /> : tab === "dashboard" ? <Dashboard d={d} onSaved={saved} /> : tab === "completed" ? <Completed d={d} onSaved={saved} />
            : <Lines key={tab} kind={KIND[tab]} d={d} onSaved={saved} />}
          {d.leadership && <p className="road-book"><a className="go" href="/roadmap/workbook" onClick={onLink}>Bring in a newer workbook</a></p>}
        </>
      )}
    </>
  );
}

// ── one kind of line ─────────────────────────────────────────────────────────

interface View { key: string; label: string; has: (r: RoadItem, today: string, all: RoadItem[]) => boolean }
const state = (key: string, label: string, ...of: StateKey[]): View => ({ key, label, has: (r, t) => of.includes(milestoneState(r.values, t)) });
const heat = (key: HeatKey): View => ({ key, label: HEAT_WORDS[key], has: (r, t) => relationHeat(r.values, t) === key });
const status = (r: RoadItem, ...of: string[]) => of.includes(r.values.status ?? "");
const ALL: View = { key: "all", label: "Everything", has: () => true };
/** The workbook's "Waiting on prerequisites": something it depends on isn't finished. */
const waits = (r: RoadItem, today: string, all: RoadItem[]): boolean => { const w = waitsOn(r.values, all, today); return !["done", "closed"].includes(milestoneState(r.values, today)) && w.open.length + w.unknown.length > 0; };
/** Milestones: the numbers at the top, which are also the filter. */
const TILES: View[] = [state("late", "Overdue", "late"), state("blocked", "Blocked or awaiting approval", "blocked", "decision"), state("proof", "Needs proof", "proof"), state("soon", `Due in ${SOON_DAYS} days`, "soon"), { key: "waits", label: "Waiting on prerequisites", has: waits }, { ...ALL, label: "All milestones" }];
const desk = (r: RoadItem): boolean => /^desk-/i.test(r.code);
const VIEWS: Partial<Record<RoadKind, View[]>> = {
  post: [{ key: "next", label: "Coming up", has: (r) => !status(r, "Published", "Hold", "Cancelled") }, { key: "posted", label: "Posted", has: (r) => status(r, "Published") }, { key: "held", label: "On hold or cancelled", has: (r) => status(r, "Hold", "Cancelled") }, ALL],
  relationship: [ALL, heat("pursue"), heat("now"), heat("expired"), heat("approval"), heat("nurture"), heat("park")],
  // The workbook keeps the desk's own list on a sheet apart.
  project: [ALL, { key: "owned", label: "Project ownership", has: (r) => !desk(r) }, { key: "desk", label: "Desk project list", has: desk }],
  decision: [ALL, { key: "open", label: "Open", has: (r) => status(r, "Open", "Deferred") }, { key: "settled", label: "Settled", has: (r) => status(r, "Decided", "Closed") }],
};
/** Every word typed has to start a word on the line. */
const finds = (r: RoadItem, t: string): boolean => {
  const all = ` ${[r.code, ...Object.values(r.values)].join(" ").toLowerCase().replace(/[^a-z0-9]+/g, " ")}`;
  return t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).every((w) => all.includes(` ${w}`));
};
const choices = (rows: RoadItem[], key: string): string[] => [...new Set(rows.flatMap((r) => r.values[key] ?? []))].sort((a, b) => a.localeCompare(b));

/** Every column, or the main ones. The choice stays while the app is open. Every column needs room, so a phone starts on the main ones. */
let columns: "every" | "main" | null = null;

function Lines({ kind, d, onSaved }: { kind: RoadKind; d: RoadList; onSaved: (r: RoadItem) => void }) {
  const info = ROAD[kind], views = kind === "milestone" ? TILES : VIEWS[kind] ?? [];
  const [view, setView] = useState(() => { const asks = new URLSearchParams(location.search).get("show"); return views.find((v) => v.key === asks)?.key ?? (kind === "milestone" ? "all" : views[0]?.key ?? "all"); });
  const [every, setEvery] = useState(() => (columns ?? (window.innerWidth >= 1000 ? "every" : "main")) === "every"), sheet = every && kind !== "guide";
  const show = (all: boolean) => { columns = all ? "every" : "main"; setEvery(all); };
  const [text, setText] = useState(""), [lane, setLane] = useState(""), [lead, setLead] = useState("");
  const rows = d.items.filter((x) => x.kind === kind && !x.off), gone = d.items.filter((x) => x.kind === kind && x.off), ctx: RoadCtx = { today: d.today, all: d.items };
  const inView = (key: string) => rows.filter((r) => (views.find((v) => v.key === key) ?? ALL).has(r, d.today, d.items));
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
        {rows.length > 8 && (
          <div className="road-find">
            <div className="field"><label htmlFor="road-find">Find</label><input id="road-find" type="search" autoComplete="off" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} /></div>
            {lanes.length > 1 && <Pick id="road-lane" label={kind === "post" ? "Who it is for" : "Workstream"} from={lanes} value={lane} onPick={setLane} />}
            {leads.length > 1 && <Pick id="road-lead" label={kind === "post" ? "Who makes it" : "Lead"} from={leads} value={lead} onPick={setLead} />}
          </div>
        )}
        <div className="rt-pick">
          {kind !== "milestone" && views.length > 0 && rows.length > 0 && (
            <Filter label="Show" wrap>
              {views.filter((v) => v.key === "all" || v.key === view || inView(v.key).length > 0).map((v) => <button key={v.key} type="button" className="chip" aria-pressed={v.key === view} onClick={() => setView(v.key)}>{v.label} ({inView(v.key).length})</button>)}
            </Filter>
          )}
          {rows.length > 0 && kind !== "guide" && (
            <Filter label="Columns" wrap>
              <button type="button" className="chip" aria-pressed={sheet} onClick={() => show(true)}>Every column</button>
              <button type="button" className="chip" aria-pressed={!sheet} onClick={() => show(false)}>The main ones</button>
            </Filter>
          )}
        </div>
        {shown.length === 0 && <p className="empty">{!rows.length ? "Nothing is here yet." : narrowed ? "Nothing matches that." : "Nothing here right now."}</p>}
        {sheet ? <RoadSheet rows={[...now, ...rest]} ctx={ctx} onSaved={onSaved} caption={info.tab} /> : <RoadLists key={`${view}-${lane}-${lead}-${text}`} now={now} rest={rest} ctx={ctx} onSaved={onSaved} what={info.many} />}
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

// ── the workbook's first sheet ───────────────────────────────────────────────

/** The numbers leadership opens the workbook for, each a way into its list, and for super admins the rules and files under them. */
function Dashboard({ d, onSaved }: { d: RoadList; onSaved: (r: RoadItem) => void }) {
  const of = (kind: RoadKind) => d.items.filter((x) => x.kind === kind && !x.off), miles = of("milestone"), in_ = (...s: StateKey[]) => miles.filter((r) => s.includes(milestoneState(r.values, d.today))).length;
  const checked = of("signal").map((r) => r.values.checked ?? "").sort().at(-1);
  const tiles: { n: number; label: string; href: string; urgent?: boolean }[] = [
    { n: miles.length, label: "Total milestones", href: tabHref("milestones") }, { n: in_("done"), label: "Verified complete", href: tabHref("completed") }, { n: in_("late"), label: "Overdue", href: tabHref("milestones", "late"), urgent: true },
    { n: in_("blocked", "decision"), label: "Blocked or awaiting approval", href: tabHref("milestones", "blocked") }, { n: in_("soon"), label: `Due in ${SOON_DAYS} days`, href: tabHref("milestones", "soon") }, { n: in_("proof"), label: "Completion needs proof", href: tabHref("milestones", "proof") },
    { n: miles.filter((r) => waits(r, d.today, d.items)).length, label: "Waiting on prerequisites", href: tabHref("milestones", "waits") }, { n: of("decision").filter((r) => status(r, "Open")).length, label: "Open leadership decisions", href: tabHref("decisions", "open") },
    ...(d.leadership ? [{ n: of("relationship").filter((r) => ["pursue", "now"].includes(relationHeat(r.values, d.today))).length, label: "Relationships to pursue or decide on now", href: tabHref("relationships", "pursue") }] : []),
  ];
  return (
    <>
      <Section id="dashboard" title="Dashboard" hint="Worked out from the milestones, decisions and relationships each time this opens. Press a number to see its list.">
        <div className="tiles road-tiles">{tiles.map((t) => <a key={t.label} className={t.urgent && t.n ? "tile cut urgent" : "tile cut"} href={t.href} onClick={onLink}><span className="tile-count">{t.n}</span><span className="tile-label">{t.label}</span></a>)}</div>
        {d.leadership && checked && <p>Last digital signal checked: <strong>{shortDate(checked)}</strong></p>}
      </Section>
      {d.leadership && <Lines kind="guide" d={d} onSaved={onSaved} />}
    </>
  );
}

/** What is done and proven. Everything else marked Complete waits under Workflow until its proof is in. */
function Completed({ d, onSaved }: { d: RoadList; onSaved: (r: RoadItem) => void }) {
  const rows = d.items.filter((x) => x.kind === "milestone" && !x.off && milestoneState(x.values, d.today) === "done").sort((a, b) => (b.values.done ?? "").localeCompare(a.values.done ?? "") || byCode(a, b));
  return (
    <Section id="completed" title="Completed" count={rows.length} hint="A milestone comes here by itself once it is marked Complete with the day, a link to the proof, and the day someone checked it.">
      {rows.length === 0 && <p className="empty">No roadmap completions verified yet.</p>}
      <FirstRows rows={rows} what="milestones">{(some) => <RoadTable rows={some} ctx={{ today: d.today, all: d.items }} caption="Completed milestones" cols={COMPLETED} onSaved={onSaved} />}</FirstRows>
    </Section>
  );
}
