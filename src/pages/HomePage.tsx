import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import { timeOfDay, titleClass } from "../lib/format";
import { onLink } from "../lib/router";
import type { HomeData } from "../lib/types";
import { WorkList } from "../components/WorkList";
import { SinceLastVisit } from "../components/SinceLastVisit";
import { AlsoWaiting } from "../components/AlsoWaiting";

const URGENT = new Set(["risk", "overdue"]);

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export function HomePage({ name, org }: { name: string; org: string }) {
  const [data, setData] = useState<HomeData | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setErr(null);
    api.home().then(setData).catch((e) => setErr(errorText(e)));
  };
  useEffect(load, []);

  return (
    <>
      <div className="page-head">
        <h1 className={titleClass(name.split(" ")[0])}>{greeting()}, {name.split(" ")[0]}</h1>
        <p className="fresh">
          {data ? <>Live from Salesforce ({org}), updated {timeOfDay(data.asOf)}. </> : err ? "" : "Loading… "}
          <button type="button" className="link-btn" onClick={load}>Refresh</button>
        </p>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <section aria-labelledby="needs">
        <h2 id="needs" className="sr-only">What needs attention</h2>
        <div className="tiles lead">
          {(data?.tiles ?? Array.from({ length: 7 }, (_, k) => ({ key: `s${k}`, label: "", count: 0, hint: "", filter: "all" }))).map((t) => (
            <a
              key={t.key}
              href={`/work?filter=${t.filter}`}
              onClick={onLink}
              className={`tile${URGENT.has(t.key) && t.count > 0 ? " urgent" : ""}${data ? "" : " skeleton"}`}
              title={t.hint}
            >
              <span className="tile-count">{data ? t.count : "–"}</span>
              <span className="tile-label">{t.label}</span>
              <span className="tile-hint">{t.hint}</span>
            </a>
          ))}
        </div>
      </section>
      {data?.safety.flags && (
        <p className="safety-roles">
          <strong>Program safety:</strong>{" "}
          {data.safety.lead ? <>lead {data.safety.lead}</> : <>no lead set up yet</>}
          {" · "}
          {data.safety.deputy ? <>deputy {data.safety.deputy}</> : <>no deputy set up yet</>}.
          {" "}New high-risk follow-ups go to the lead (the deputy when there is no lead); any not contacted within 24 hours go to the deputy.
          {" "}These are operational roles. Clinical questions go to a qualified professional.
        </p>
      )}
      <SinceLastVisit />
      <AlsoWaiting />
      <section className="panel" aria-labelledby="mywork">
        <div className="panel-head">
          <h2 id="mywork">Most urgent follow-ups</h2>
          <a href="/work?filter=all" onClick={onLink} className="see-all">See all follow-ups</a>
        </div>
        {data && <WorkList items={data.work} empty="Nothing waiting. Every open item has been handled." />}
      </section>
    </>
  );
}
