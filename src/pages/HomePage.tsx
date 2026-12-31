import "../styles/home.css";
import { useEffect, useState } from "react";
import { api, errorText } from "../lib/api";
import { reasonWords, statusWords } from "../lib/followups";
import { ago, timeOfDay, titleClass } from "../lib/format";
import { onLink } from "../lib/router";
import { TODO_AREAS, firstRows, foldedWith, moreText, needsNow, needsToday, peopleIn, restByTrack, staysFolded, stillTrying, todaySaid, type TodoData, type TodoItem, type TodoShop } from "../lib/todo";
import type { HomeData, SafetyInfo, WorkItem } from "../lib/types";
import { UNREACHED } from "../lib/trying";
import { useTodo } from "../lib/useTodo";
import { ReachOut } from "../components/ReachOut";
import { useTried } from "../lib/useReach";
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
  const today = d ? needsToday(d) : [], now = d ? needsNow(d) : [];
  const first = name.split(" ")[0];

  return (
    <>
      <div className="page-head home-head">
        <h1 className={titleClass(first)}>{greeting()}, {first}</h1>
        {d && !missing && <p className="home-count">{headline(today, now.length)}</p>}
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
              <a key={t.key} href={`/work?filter=${t.filter}`} onClick={onLink} className={`tile cut${t.urgent && t.count > 0 ? " urgent" : ""}`} title={t.hint}>
                <span className="tile-count">{t.count}</span>
                <span className="tile-label">{t.label}</span>
              </a>
            )) : TILES.map((t) => <div key={t.key} className="tile cut skeleton" aria-hidden="true"><span className="tile-count">–</span><span className="tile-label">&nbsp;</span></div>)}
          </div>
        </section>
      )}
      {now.length > 0 && <Now items={now} />}
      <Today d={d} missing={missing} items={today} waiting={!todo.err} safety={data?.safety ?? null} />
      {d && <StillTrying items={stillTrying(d)} today={peopleIn(today.filter((w) => w.trying !== null))} />}
      {d && <Rest d={d} shop={todo.shop} shopWait={todo.shopWait} />}
      <SinceLastVisit />
    </>
  );
}

function headline(items: WorkItem[], now: number): string {
  const n = peopleIn(items);
  if (n === 0 && now > 0) return `${now} ${now === 1 ? "message needs" : "messages need"} you now`;
  if (n === 0) return "Nobody is waiting on you today";
  // An inquiry is answered however the person asked, so it isn't always a call.
  const what = items.every((i) => i.track !== "community") ? "a call" : "a call or a reply";
  return `${n} ${n === 1 ? "person needs" : "people need"} ${what} today`;
}

/** What can't wait for the rest of the page: a message on Facebook or Instagram from someone who may need help. Safety responders only. */
function Now({ items }: { items: TodoItem[] }) {
  return (
    <section className="panel" aria-labelledby="now-h">
      <h2 id="now-h">May need help now</h2>
      <ul className="today" aria-label="Messages to open now">
        {items.map((i) => (
          <li key={i.id} className="today-row risk">
            <a className="go now-go" href={i.href} onClick={onLink}>{i.title}</a>
            {i.detail && <span className="work-meta">{i.detail}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * What the list held when this person folded it (Seth, Dec 29 2026: "we should be able to collapse the needs view today"). Kept while the page is
 * open and nowhere else, so it lasts from page to page and a fresh start opens the list again.
 */
let folded: ReadonlySet<string> | null = null;

/** Everyone who can't wait, by name and all of them: this list is never shortened. It can be folded, and opens by itself for anyone new. */
function Today({ d, missing, items, waiting, safety }: { d: TodoData | null; missing: boolean; items: WorkItem[]; waiting: boolean; safety: SafetyInfo | null }) {
  const [seen, setSeen] = useState(folded);
  const others = d ? Object.values(d.withOthers).reduce((n, x) => n + x, 0) : 0;
  const fold = (open: boolean) => { folded = open ? null : foldedWith(items); setSeen(folded); };
  const all = <a href="/work?filter=all" onClick={onLink} className="go see-all">All open follow-ups</a>;
  const after = (
    <>
      {others > 0 && <p className="count">{others} more follow-up{others === 1 ? " is" : "s are"} with other staff. <a className="link-btn" href="/work?filter=all" onClick={onLink}>See who has them</a></p>}
      {safety?.flags && <SafetyRoles s={safety} />}
    </>
  );
  // What couldn't be read is said above the fold, never inside it.
  if (d && !missing && items.length > 0) {
    return (
      <>
        {d.more > 0 && <p className="error" role="alert">{moreText(d.more)}</p>}
        <details className="panel fold" open={!staysFolded(seen, items)} onToggle={(e) => { if (e.target === e.currentTarget) fold(e.currentTarget.open); }}>
          <summary><span className="fold-head"><h2 id="today-h">Needs you today</h2><span className="fold-said">{todaySaid(items)}</span></span></summary>
          <div className="fold-body">
            <ul className="today" aria-label="People to reach today, most urgent first">
              {items.map((i) => <TodayRow key={i.id} i={i} />)}
            </ul>
            <p className="list-more">{all}</p>
            {after}
          </div>
        </details>
      </>
    );
  }
  return (
    <section className="panel" aria-labelledby="today-h" aria-busy={!d && waiting}>
      <div className="panel-head">
        <h2 id="today-h">Needs you today</h2>
        {all}
      </div>
      {!d && waiting && <p className="empty">Loading…</p>}
      {(missing || (!d && !waiting)) && <p className="error" role="alert">Couldn&rsquo;t check follow-ups just now. Refresh to try again.</p>}
      {d && d.more > 0 && <p className="error" role="alert">{moreText(d.more)}</p>}
      {d && !missing && items.length === 0 && <p className="empty">Nobody is waiting on a call from you. High-risk results, people who ask for a call and anything late show here.</p>}
      {after}
    </section>
  );
}

function TodayRow({ i: item }: { i: WorkItem }) {
  const [i, tried] = useTried(item);
  // Website and partner inquiries can have no person page: they are worked on the community summary.
  const href = i.personId ? `/person/${i.personId}#follow-up-${i.id}` : i.track === "community" ? "/summary/community" : "/work?filter=all";
  const about = [reasonWords(i.reason), statusWords(i.status, true, i.lastUpdateBy !== null), `opened ${ago(i.openedOn)}`, i.mine ? "yours" : "unassigned"];
  return (
    <li className={i.priority === 1 ? "today-row risk" : "today-row"}>
      <a className="link-btn work-name" href={href} onClick={onLink}>{i.personName}</a>
      <span className="work-meta">{about.join(" · ")}</span>
      {i.overdue && <span className="tag-overdue">Late</span>}
      <ReachOut to={{ id: i.id, reason: i.reason, name: i.personName, phone: i.phone, email: i.email, trying: i.trying, withVolunteer: i.withVolunteer }} onTried={tried} />
    </li>
  );
}

/**
 * People staff couldn't reach: their own list, high-risk first (Seth, Dec 24 2026). Every high-risk one always shows; a long list folds the rest.
 */
function StillTrying({ items, today }: { items: WorkItem[]; today: number }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const few = firstRows({ work: items, items: [] }, 10).work, shown = all ? items : few, n = peopleIn(items);
  return (
    <section className="panel" aria-labelledby="trying-h">
      <div className="panel-head">
        <h2 id="trying-h">{UNREACHED} <span className="head-count">({n})</span></h2>
        <a href="/work?filter=unreached" onClick={onLink} className="see-all go">Everyone we couldn&rsquo;t reach</a>
      </div>
      <p className="hint">They stay here until someone reaches them or marks it done.{today > 0 && ` ${today} more ${today === 1 ? "is" : "are"} under Needs you today.`}</p>
      <ul className="today" aria-label="People staff couldn't reach, most urgent first">
        {shown.map((i) => <TodayRow key={i.id} i={i} />)}
      </ul>
      {few.length < items.length && (
        <p className="list-more"><button type="button" className="btn-line" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${items.length}`}</button></p>
      )}
    </section>
  );
}

/** Who has the high-risk follow-ups: one line, with the full rule a press away. */
function SafetyRoles({ s }: { s: SafetyInfo }) {
  return (
    <details className="safety-line">
      <summary><span><strong>Program safety:</strong> {s.lead ? `lead ${s.lead}` : "no lead set up yet"} · {s.deputy ? `deputy ${s.deputy}` : "no deputy set up yet"}</span></summary>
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
        <a href="/work" onClick={onLink} className="go see-all">See each one</a>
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
                      <a className="go" href={l.href} onClick={onLink}>{l.text}</a>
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
