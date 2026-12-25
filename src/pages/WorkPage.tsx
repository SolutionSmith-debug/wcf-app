import "../styles/todo.css";
import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import { timeOfDay } from "../lib/format";
import { useMyTrack } from "../lib/my-track";
import { navigate, onLink } from "../lib/router";
import { TODO_AREAS, TODO_TRACKS, clearAreas, moreText, todoSections, type TodoTrack } from "../lib/todo";
import { TRACK_LABEL, workFilter } from "../lib/tracks";
import { useTodo } from "../lib/useTodo";
import { UNREACHED } from "../lib/trying";
import type { WorkData, WorkFilter } from "../lib/types";
import { TodoGroupView } from "../components/TodoList";
import { WorkList } from "../components/WorkList";
import { Filter } from "../components/Filter";

/** Everything waiting on this person by track (Home shows the short version), or (from Home's tiles) the follow-ups alone, everyone's included. */
export function WorkPage({ filter, track }: { filter: string | null; track: TodoTrack | null }) {
  return filter === null ? <TodoPage track={track} /> : <FollowUps filter={filter} />;
}

// ── everything, by track ─────────────────────────────────────────────────────

function TodoPage({ track }: { track: TodoTrack | null }) {
  const { data: d, shop, shopWait, err, reload } = useTodo();
  const show = track ?? "yours";
  const sections = d ? todoSections(d, shop, show).filter((s) => s.count > 0 || s.withOthers > 0) : [];
  const total = sections.reduce((n, s) => n + s.count, 0);
  const clear = d ? clearAreas(d, shop, show) : [];
  const failed = d ? [...d.failed.map((a) => TODO_AREAS[a].label), ...(shop && !shop.ok ? [TODO_AREAS.orders.label] : [])] : [];
  // A chip for each track with something in it, and always the one being looked at. With one track there is nothing to choose.
  const yours = d ? todoSections(d, shop, "yours").reduce((n, s) => n + s.count, 0) : 0;
  const chips = d ? TODO_TRACKS.map((t) => ({ ...t, count: todoSections(d, shop, t.key)[0].count })).filter((t) => t.count > 0 || t.key === track) : [];
  const name = TODO_TRACKS.find((t) => t.key === track)?.label;

  return (
    <>
      <div className="page-head">
        <h1>Everything waiting</h1>
        <p className="fresh">
          {d ? <>On you, by track. Updated {timeOfDay(d.asOf)}. </> : err ? null : "Loading… "}
          <button type="button" className="link-btn" onClick={reload}>Refresh</button>
        </p>
      </div>
      {d && (chips.length > 1 || track) && (
        <Filter label="Track">
          <button type="button" className="chip" aria-pressed={track === null} onClick={() => navigate("/work")}>
            {d.tracks.length > 0 ? "Yours" : "Everything"} ({yours})
          </button>
          {chips.map((t) => (
            <button key={t.key} type="button" className="chip" aria-pressed={t.key === track} onClick={() => navigate(`/work?track=${t.key}`)}>
              {t.label} ({t.count})
            </button>
          ))}
        </Filter>
      )}
      {err && <p className="error" role="alert">{err}</p>}
      {d?.listFailed && <p className="error" role="alert">Only follow-ups, dog records and app accounts could be checked just now. Refresh to try the rest again.</p>}
      {d && d.more > 0 && <p className="error" role="alert">{moreText(d.more)}</p>}
      {failed.length > 0 && <p className="error" role="alert">Couldn&rsquo;t check just now: {failed.join(", ")}. Everything else is up to date.</p>}
      {!d && !err && <section className="panel" aria-busy="true"><p className="empty">Loading…</p></section>}
      {sections.map((s) => (
        <section key={s.track} className="panel todo-track" aria-labelledby={`track-${s.track}`}>
          <div className="panel-head">
            <h2 id={`track-${s.track}`}>{s.label}<span className="head-count"> ({s.count})</span></h2>
            {s.late > 0 && <span className="tag-overdue">{s.late} late</span>}
          </div>
          {s.groups.map((g) => <TodoGroupView key={g.area} group={g} first={track ? 20 : 5} />)}
          {s.withOthers > 0 && (
            <p className="count">
              {s.withOthers} more follow-up{s.withOthers === 1 ? " is" : "s are"} with other staff. <a className="link-btn" href="/work?filter=all" onClick={onLink}>See all follow-ups</a>
            </p>
          )}
        </section>
      ))}
      {d && total === 0 && failed.length === 0 && !d.listFailed && !shopWait && (
        <section className="panel"><p className="empty">{name ? `Nothing is waiting in ${name}.` : "Nothing is waiting on you."}</p></section>
      )}
      {shopWait && <p className="fresh" role="status">Checking the website&rsquo;s shop orders…</p>}
      {clear.length > 0 && <p className="todo-clear"><strong>Nothing waiting in:</strong> {clear.map((a) => TODO_AREAS[a].label).join(", ")}.</p>}
      {d && !d.failed.includes("followups") && <p className="todo-clear"><a href="/work?filter=all" onClick={onLink}>All open follow-ups</a>, including the ones other staff are on.</p>}
    </>
  );
}

// ── follow-ups alone ─────────────────────────────────────────────────────────

const FILTERS: { key: WorkFilter; label: string }[] = [
  { key: "all", label: "All open" },
  { key: "mine", label: "Mine" },
  { key: "unassigned", label: "Unassigned" },
  { key: "overdue", label: "Late" },
  { key: "risk", label: "High-risk" },
  { key: "calls", label: "Asked for a call" },
  { key: "interest", label: "New interest" },
  { key: "unreached", label: "Couldn’t reach them" },
  { key: "k9", label: "Service dog" },
  { key: "community", label: "Community" },
];

function FollowUps({ filter }: { filter: string }) {
  const f = (FILTERS.find((x) => x.key === filter)?.key ?? "all") as WorkFilter;
  const mine = useMyTrack();
  const [data, setData] = useState<WorkData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setData(null);
    setErr(null);
    api.work(f).then((d) => live && setData(d)).catch((e) => live && setErr(errorText(e)));
    return () => { live = false; };
  }, [f]);

  // People staff couldn't reach have a list of their own below the rest, whichever list this is.
  const apart = data && f !== "unreached" ? data.items.filter((i) => i.trying !== null) : [];

  return (
    <>
      <div className="page-head">
        <h1>Follow-ups</h1>
        <p className="fresh">{mine.track ? `Open ${TRACK_LABEL[mine.track]} follow-ups` : "Open outreach across every track"}, yours and everyone else&rsquo;s, most urgent first.{data && <> Updated {timeOfDay(data.asOf)}.</>}</p>
      </div>
      <Filter label="Show">
        {FILTERS.filter((x) => x.key === f || workFilter(mine, x.key)).map((x) => (
          <button key={x.key} type="button" aria-pressed={x.key === f} className="chip" onClick={() => navigate(`/work?filter=${x.key}`)}>
            {x.label}
          </button>
        ))}
      </Filter>
      {err && <p className="error" role="alert">{err}</p>}
      {data && data.more > 0 && <p className="error" role="alert">{moreText(data.more)}</p>}
      <section className="panel" aria-busy={!data && !err}>
        {data ? <WorkList items={data.items.filter((i) => f === "unreached" || i.trying === null)} empty={f === "unreached" ? "Nobody is on this list." : "Nothing open in this view."} /> : !err && <p className="empty">Loading…</p>}
        {data && <p className="count">{data.items.length - apart.length} open item{data.items.length - apart.length === 1 ? "" : "s"}</p>}
      </section>
      {apart.length > 0 && (
        <section className="panel" aria-labelledby="unreached-h">
          <div className="panel-head"><h2 id="unreached-h">{UNREACHED} <span className="head-count">({apart.length})</span></h2></div>
          <WorkList items={apart} empty="" />
        </section>
      )}
    </>
  );
}
