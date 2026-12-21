import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import { timeOfDay } from "../lib/format";
import { navigate } from "../lib/router";
import type { WorkData, WorkFilter } from "../lib/types";
import { WorkList } from "../components/WorkList";

const FILTERS: { key: WorkFilter; label: string }[] = [
  { key: "all", label: "All open" },
  { key: "mine", label: "Mine" },
  { key: "unassigned", label: "Unassigned" },
  { key: "overdue", label: "Overdue" },
  { key: "risk", label: "High-risk" },
  { key: "calls", label: "Asked for a call" },
  { key: "interest", label: "New interest" },
  { key: "k9", label: "Service dog" },
  { key: "community", label: "Community" },
];

export function WorkPage({ filter }: { filter: string }) {
  const f = (FILTERS.find((x) => x.key === filter)?.key ?? "all") as WorkFilter;
  const [data, setData] = useState<WorkData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setErr(null);
    api.work(f).then(setData).catch((e) => setErr(errorText(e)));
  }, [f]);

  return (
    <>
      <div className="page-head">
        <h1>My work</h1>
        <p className="fresh">Open outreach across every track, most urgent first.{data && <> Updated {timeOfDay(data.asOf)}.</>}</p>
      </div>
      <div className="chips" role="group" aria-label="Filter work">
        {FILTERS.map((x) => (
          <button
            key={x.key}
            type="button"
            aria-pressed={x.key === f}
            className="chip"
            onClick={() => navigate(x.key === "all" ? "/work" : `/work?filter=${x.key}`)}
          >
            {x.label}
          </button>
        ))}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <section className="panel" aria-busy={!data && !err}>
        {data ? <WorkList items={data.items} empty="Nothing open in this view." /> : !err && <p className="empty">Loading…</p>}
        {data && <p className="count">{data.items.length} open item{data.items.length === 1 ? "" : "s"}</p>}
      </section>
    </>
  );
}
