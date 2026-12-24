import "../styles/home.css";
import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import { ago, timeOfDay, titleClass } from "../lib/format";
import { onLink } from "../lib/router";
import { TODO_AREAS, needsToday, peopleIn, restByTrack, type TodoData, type TodoShop } from "../lib/todo";
import type { HomeData, SafetyInfo, WorkItem } from "../lib/types";
import { useTodo } from "../lib/useTodo";
import { SinceLastVisit } from "../components/SinceLastVisit";

/** The four counts on Home, most urgent first. Salesforce sends each person only the ones that are theirs to see: no high-risk one without a response duty. */
const TILES = [
  { key: "risk", label: "High-risk", urgent: true },
  { key: "calls", label: "Asked for a call", urgent: false },
  { key: "overdue", label: "Late", urgent: true },
  { key: "mine", label: "Assigned to me", urgent: false },
] as const;

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** Home opens on who needs a call (Seth, Dec 23 2026). Everything else waiting is one line for each kind of work; /work has every row. */
export function HomePage({ name, org }: { name: string; org: string }) {
  const [data, setData] = useState<HomeData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const todo = useTodo();
  const d = todo.data;

  const load = () => {
    setErr(null);
    api.home().then(setData).catch((e) => setErr(errorText(e)));
  };
  useEffect(load, []);

  const tiles = data ? TILES.flatMap((t) => { const got = data.tiles.find((x) => x.key === t.key); return got ? [{ ...t, ...{ count: got.count, hint: got.hint, filter: got.filter } }] : []; }) : [];
  const missing = d?.failed.includes("followups") ?? false;
  const today = d ? needsToday(d) : [];
  const first = name.split(" ")[0];

  return (
    <>
      <div className="page-head home-head">
        <h1 className={titleClass(first)}>{greeting()}, {first}</h1>
        {d && !missing && <p className="home-count">{headline(today)}</p>}
        <p className="fresh">
          {data ? <>Live from Salesforce ({org}), updated {timeOfDay(data.asOf)}. </> : err ? "" : "Loading… "}
          <button type="button" className="link-btn" onClick={() => { load(); todo.reload(); }}>Refresh</button>
        </p>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {todo.err && todo.err !== err && <p className="error" role="alert">{todo.err}</p>}
      {(data || !err) && (
        <section aria-labelledby="counts-h">
          <h2 id="counts-h" className="sr-only">Follow-ups at a glance</h2>
          <div className="tiles lead">
            {data ? tiles.map((t) => (
              <a key={t.key} href={`/work?filter=${t.filter}`} onClick={onLink} className={`tile${t.urgent && t.count > 0 ? " urgent" : ""}`} title={t.hint}>
                <span className="tile-count">{t.count}</span>
                <span className="tile-label">{t.label}</span>
              </a>
            )) : TILES.map((t) => <div key={t.key} className="tile skeleton" aria-hidden="true"><span className="tile-count">–</span><span className="tile-label">&nbsp;</span></div>)}
          </div>
        </section>
      )}
      <Today d={d} missing={missing} items={today} waiting={!todo.err} safety={data?.safety ?? null} />
      {d && <Rest d={d} shop={todo.shop} shopWait={todo.shopWait} />}
      <SinceLastVisit />
    </>
  );
}

function headline(items: WorkItem[]): string {
  const n = peopleIn(items);
  if (n === 0) return "Nobody is waiting on you today";
  // An inquiry is answered however the person asked, so it isn't always a call.
  const what = items.every((i) => i.track !== "community") ? "a call" : "a call or a reply";
  return `${n} ${n === 1 ? "person needs" : "people need"} ${what} today`;
}

/** Everyone who can't wait, by name and all of them: this list is never shortened. */
function Today({ d, missing, items, waiting, safety }: { d: TodoData | null; missing: boolean; items: WorkItem[]; waiting: boolean; safety: SafetyInfo | null }) {
  const others = d ? Object.values(d.withOthers).reduce((n, x) => n + x, 0) : 0;
  return (
    <section className="panel" aria-labelledby="today-h" aria-busy={!d && waiting}>
      <div className="panel-head">
        <h2 id="today-h">Needs you today</h2>
        <a href="/work?filter=all" onClick={onLink} className="see-all">All open follow-ups</a>
      </div>
      {!d && waiting && <p className="empty">Loading…</p>}
      {missing && <p className="error" role="alert">Couldn&rsquo;t check follow-ups just now. Refresh to try again.</p>}
      {d && !missing && items.length === 0 && <p className="empty">Nobody is waiting on a call from you. High-risk results, people who ask for a call and anything late show here.</p>}
      {items.length > 0 && (
        <ul className="today" aria-label="People to reach today, most urgent first">
          {items.map((i) => <TodayRow key={i.id} i={i} />)}
        </ul>
      )}
      {others > 0 && <p className="count">{others} more follow-up{others === 1 ? " is" : "s are"} with other staff. <a href="/work?filter=all" onClick={onLink}>See who has them</a></p>}
      {safety?.flags && <SafetyRoles s={safety} />}
    </section>
  );
}

const STATUS_WORDS: Record<string, string> = { "Pending Outreach": "not contacted yet", Contacted: "contacted, not finished" };
const REASON_WORDS: Record<string, string> = { "High-Risk Result": "High-risk result", "Call Request": "Asked for a call", "New Interest": "New interest form", "Service Dog Application": "Service dog application", "Website Inquiry": "Website inquiry", "Partnership Inquiry": "Partner inquiry", "Volunteer Application": "Volunteer application", "Check-in Follow-up": "Check-in follow-up" };

function TodayRow({ i }: { i: WorkItem }) {
  // Website and partner inquiries can have no person page: they are worked on the community summary.
  const href = i.personId ? `/person/${i.personId}#follow-up-${i.id}` : i.track === "community" ? "/summary/community" : "/work?filter=all";
  const about = [REASON_WORDS[i.reason] ?? i.reason, STATUS_WORDS[i.status] ?? i.status.toLowerCase(), `opened ${ago(i.openedOn)}`, i.mine ? "yours" : "unassigned"];
  return (
    <li className={i.priority === 1 ? "today-row risk" : "today-row"}>
      <a className="work-name" href={href} onClick={onLink}>{i.personName}</a>
      <span className="work-meta">{about.join(" · ")}</span>
      {i.overdue && <span className="tag-overdue">Late</span>}
    </li>
  );
}

/** Who has the high-risk follow-ups: one line, with the full rule a press away. */
function SafetyRoles({ s }: { s: SafetyInfo }) {
  return (
    <details className="safety-line">
      <summary><strong>Program safety:</strong> {s.lead ? `lead ${s.lead}` : "no lead set up yet"} · {s.deputy ? `deputy ${s.deputy}` : "no deputy set up yet"}</summary>
      <p>
        New high-risk follow-ups go to the lead (the deputy when there is no lead); any not contacted within 24 hours go to the deputy.
        {" "}These are operational roles. Clinical questions go to a qualified professional.
      </p>
    </details>
  );
}

/** Everything that can wait a little, by track: what it is and how many, each a link to where it is done. */
function Rest({ d, shop, shopWait }: { d: TodoData; shop: TodoShop | null; shopWait: boolean }) {
  const rows = restByTrack(d, shop);
  // Follow-ups that couldn't be read are already said above.
  const failed = [...d.failed.filter((a) => a !== "followups").map((a) => TODO_AREAS[a].label), ...(shop && !shop.ok ? [TODO_AREAS.orders.label] : [])];
  return (
    <section className="panel" aria-labelledby="rest-h">
      <div className="panel-head">
        <h2 id="rest-h">Everything else waiting</h2>
        <a href="/work" onClick={onLink} className="see-all">See each one</a>
      </div>
      {d.listFailed && <p className="error" role="alert">Only follow-ups, dog records and app accounts could be checked just now. Refresh to try the rest again.</p>}
      {failed.length > 0 && <p className="error" role="alert">Couldn&rsquo;t check just now: {failed.join(", ")}. Everything else is up to date.</p>}
      {rows.length === 0 && failed.length === 0 && !d.listFailed && !shopWait && <p className="empty">Nothing else is waiting on you.</p>}
      {rows.length > 0 && (
        <dl className="rest">
          {rows.map((r) => (
            <div key={r.track}>
              <dt>{r.label}</dt>
              <dd>
                <ul>
                  {r.lines.map((l) => (
                    <li key={l.text}>
                      <a href={l.href} onClick={onLink}>{l.text}</a>
                      {l.late > 0 && <span className="tag-overdue">{l.late === l.count ? "Late" : `${l.late} late`}</span>}
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {shopWait && <p className="fresh" role="status">Checking the website&rsquo;s shop orders…</p>}
    </section>
  );
}
