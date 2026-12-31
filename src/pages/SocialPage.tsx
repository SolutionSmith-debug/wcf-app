import "../styles/social.css";
import { useState } from "react";
import { AsTable, Meters, Slab } from "../components/charts/parts";
import { StackedColumns } from "../components/charts/StackedColumns";
import { Adder } from "../components/events/PlanParts";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { LoadError } from "../components/LoadError";
import { OpForm, type Field } from "../components/OpForm";
import { PageTabs } from "../components/PageTabs";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { ApiError } from "../lib/api";
import { ago, dueDate, monthDay, shortDate, timeOfDay, todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import {
  SOCIAL_MAX as MAX, SOCIAL_PLATFORMS, SOCIAL_SHOWS, SOCIAL_TOPICS, messagesIn, outcomeLabel, platformLabel, socialHref, topicGoesTo, topicLabel,
  type SocialList, type SocialNumbers, type SocialPlatform, type SocialRow, type SocialShow, type SocialWeek,
} from "../lib/social";
import { socialApi, socialError, type SocialAdd } from "../lib/social-api";
import { useData } from "../lib/useData";

export type SocialTab = "list" | "numbers";
/** What they go by on the platform: anyone can call themselves anything there. */
export const nameThere = (r: Pick<SocialRow, "name" | "platform">): string => r.name ?? `Someone on ${platformLabel(r.platform)}`;

/**
 * Social messages (A.J.'s plan, approved; Seth, Dec 30 2026): what people write to WCF on Facebook, Instagram and LinkedIn, in one place.
 * Salesforce decides which ones someone gets: their track's topics, everything for leadership, and an urgent one for safety responders alone.
 */
export function SocialPage({ tab }: { tab: SocialTab }) {
  const [show, setShow] = useState<SocialShow>("waiting");
  const { data, err, reload, retry } = useData(() => socialApi.list(show), `social-${show}`, { text: socialError });
  const [leads, setLeads] = useState(tab === "numbers");
  if (data && data.leads !== leads) setLeads(data.leads);
  return (
    <>
      <div className="page-head">
        <h1>Social messages</h1>
        <p className="fresh">{tab === "numbers" ? "How many people write to WCF, and how fast they get an answer." : "What people write to WCF on Facebook, Instagram and LinkedIn."}</p>
      </div>
      {leads && <PageTabs label="Social messages" tabs={[{ href: "/social", label: "Messages", on: tab === "list" }, { href: "/social?tab=numbers", label: "Weekly numbers", on: tab === "numbers" }]} />}
      {tab === "numbers" ? <Numbers /> : (
        <>
          {data && <State d={data} />}
          <Messages show={show} setShow={setShow} d={data} err={err} retry={retry} />
          <Section id="add" title="Add a LinkedIn message" hint="LinkedIn doesn’t let messages come in by themselves. Add one here so it’s counted and nobody loses it.">
            <Add onAdded={reload} />
          </Section>
        </>
      )}
    </>
  );
}

/** What stops messages, or keeps some of them from this person. */
function State({ d }: { d: SocialList }) {
  return (
    <>
      {d.refusedSince && (
        <div className="error" role="alert">
          <p>Meta has refused the app&rsquo;s answers since {shortDate(d.refusedSince)}, {timeOfDay(d.refusedSince)}. Messages can still come in. Answer in Meta Business Suite until an admin fixes the connection.</p>
          {d.leads && <p><a className="go" href="/systems?tab=feeds" onClick={onLink}>What the app watches</a></p>}
        </div>
      )}
      {d.held > 0 && <p className="notice-plain">{d.held === 1 ? "1 message may be from someone who needs help now. It’s" : `${d.held} messages may be from people who need help now. They’re`} with the safety responders, and {d.held === 1 ? "isn’t" : "aren’t"} in this list.</p>}
      {!d.on && <p className="notice-plain">Facebook and Instagram aren&rsquo;t connected yet, so nothing comes in from them. LinkedIn messages can be added below.</p>}
    </>
  );
}

function Messages({ show, setShow, d, err, retry }: { show: SocialShow; setShow: (s: SocialShow) => void; d: SocialList | null; err: string | null; retry: (() => void) | null }) {
  const [from, setFrom] = useState<SocialPlatform | null>(null);
  const now = d?.items.filter((r) => r.urgent) ?? [];
  const rows = d?.items.filter((r) => !r.urgent && (!from || r.platform === from)) ?? [];
  return (
    <>
      {now.length > 0 && (
        <Section id="now" title="May need help now" count={now.length} hint="Their words match the watch list. The app answers them with the crisis lines by itself. Open each one now.">
          <ul className="soc-rows">{now.map((r) => <Row key={r.id} r={r} />)}</ul>
        </Section>
      )}
      <Filter label="Show">
        {SOCIAL_SHOWS.map((s) => <button key={s.key} type="button" className="chip" aria-pressed={show === s.key} onClick={() => setShow(s.key)}>{s.label}</button>)}
      </Filter>
      <Filter label="From">
        <button type="button" className="chip" aria-pressed={from === null} onClick={() => setFrom(null)}>All</button>
        {SOCIAL_PLATFORMS.map((p) => <button key={p.key} type="button" className="chip" aria-pressed={from === p.key} onClick={() => setFrom(p.key)}>{p.label}</button>)}
      </Filter>
      {err ? <LoadError err={err} retry={retry} /> : !d ? <p className="empty">Loading…</p> : (
        <Section id="messages" title={SOCIAL_SHOWS.find((s) => s.key === show)!.label} count={rows.length}
          hint={show === "waiting" ? "Longest wait first. An answer is due by the end of the next weekday." : show === "closed" ? "Closed in the last 90 days." : "Everything that isn’t closed, the newest first."}>
          {rows.length === 0 ? <p className="empty">{show === "waiting" ? "Nobody is waiting for an answer." : show === "open" ? "Nothing is open." : "Nothing here yet."}</p> : show === "waiting"
            ? <ul className="soc-rows">{rows.map((r) => <Row key={r.id} r={r} />)}</ul>
            : <FirstRows key={`${show}-${from}`} rows={rows} what="of them">{(shown) => <ul className="soc-rows">{shown.map((r) => <Row key={r.id} r={r} />)}</ul>}</FirstRows>}
          {d.more && <p className="hint">This list is too long to show whole. {show === "waiting" ? "More show here as these are answered." : "The oldest ones are left out."}</p>}
        </Section>
      )}
    </>
  );
}

/** "waiting 5 days", never "waiting since 5 days ago". */
const waited = (since: string): string => { const t = ago(since); return t.endsWith(" days ago") ? `waiting ${t.slice(0, -4)}` : `waiting since ${t}`; };

function Row({ r }: { r: SocialRow }) {
  const about = [topicLabel(r.topic), r.person && `in Salesforce as ${r.person}`, r.closedOn ? `${outcomeLabel(r.outcome)}, ${shortDate(r.closedOn)}` : r.since ? waited(r.since) : r.lastIn && `last wrote ${ago(r.lastIn)}`];
  return (
    <li className={r.urgent ? "soc-row risk" : "soc-row"}>
      <a className="link-btn work-name" href={socialHref(r.id)} onClick={onLink}>{nameThere(r)}</a>
      <span className="work-meta"><span className="soc-where">{platformLabel(r.platform)}</span> · {about.filter(Boolean).join(" · ")}</span>
      <span className="soc-when">
        {r.late && <span className="tag-overdue">Late</span>}
        {r.due && !r.closedOn && <span className="age">{r.urgent ? "Now" : `Due ${dueDate(r.due)}`}</span>}
      </span>
    </li>
  );
}

const ADD: Field[] = [
  { name: "name", label: "Their name on LinkedIn", kind: "text", max: MAX.name, required: true },
  { name: "topic", label: "What it’s about", kind: "select", options: SOCIAL_TOPICS.map((t) => ({ value: t.key, label: `${t.label} (goes to ${topicGoesTo(t.key)})` })), required: true },
  { name: "text", label: "What they wrote", kind: "area", max: MAX.body, required: true, hint: "Leave out health details, account numbers and anything else WCF doesn’t need to answer." },
  { name: "on", label: "Day they wrote", kind: "date", required: true },
];
function Add({ onAdded }: { onAdded: () => void }) {
  const [said, setSaid] = useState<string | null>(null);
  return (
    <>
      <Said text={said} />
      <Adder label="Add a LinkedIn message">
        {(close) => <OpForm fields={ADD} initial={{ on: todayEt() }} submit="Add it" red text={socialError} run={(b) => socialApi.add(b as unknown as SocialAdd)}
          onDone={(x) => { close(); setSaid(x.chat ? "Added. It’s waiting for an answer." : "Added. It went to the people who answer that topic."); onAdded(); }} />}
      </Adder>
    </>
  );
}

// ── weekly numbers ───────────────────────────────────────────────────────────

const PARTS = [{ key: "facebook", name: "Facebook", tone: 1 }, { key: "instagram", name: "Instagram", tone: 3 }, { key: "linkedin", name: "LinkedIn", tone: "open" }] as const;
const n = (x: number) => x.toLocaleString("en-US");
const pct = (a: number, b: number): string => (b > 0 ? `${Math.round((a / b) * 100)}%` : "None yet");
const add = (weeks: SocialWeek[], f: (w: SocialWeek) => number): number => weeks.reduce((s, w) => s + f(w), 0);

function Numbers() {
  const { data, err, retry } = useData(socialApi.numbers, "social-numbers", { text: (e) => (e instanceof ApiError && e.code === "forbidden" ? "The weekly numbers are for leadership." : socialError(e)) });
  if (!data) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  return <Weeks d={data} />;
}

function Weeks({ d }: { d: SocialNumbers }) {
  const w = d.weeks, all = add(w, messagesIn);
  const auto = add(w, (x) => x.auto), fast = add(w, (x) => x.fast), onTime = add(w, (x) => x.onTime), settled = onTime + add(w, (x) => x.late) + add(w, (x) => x.overdue);
  const waiting = add(w, (x) => x.waiting) + add(w, (x) => x.overdue), overdue = add(w, (x) => x.overdue), failed = add(w, (x) => x.failed);
  const topics = [...SOCIAL_TOPICS.map((t) => ({ key: t.key as string, name: t.label as string, n: d.topics[t.key] ?? 0 })), { key: "none", name: "Not sorted", n: d.topics.none ?? 0 }].filter((t) => t.n > 0).sort((a, b) => b.n - a.n);
  return (
    <>
      <Slab label="In short" figure={n(all)} text={`${all === 1 ? "message" : "messages"} in the last ${w.length} weeks`}
        facts={[{ figure: n(waiting), text: "waiting for an answer" }, { figure: n(overdue), text: "of those past due" }, { figure: n(failed), text: failed === 1 ? "answer didn’t go out" : "answers didn’t go out" }]} />
      <Section id="speed" title="How fast people get an answer" hint={`The last ${w.length} weeks together. WCF’s goals: the menu answers within 10 seconds, and a person by the end of the next weekday.`}>
        <Meters rows={[
          { key: "fast", name: "The menu answered within 10 seconds", share: auto ? fast / auto : 0, figure: pct(fast, auto), note: auto ? `${n(fast)} of ${n(auto)}` : undefined },
          { key: "person", name: "A person answered by the next weekday", share: settled ? onTime / settled : 0, figure: pct(onTime, settled), note: settled ? `${n(onTime)} of ${n(settled)}` : undefined },
        ]} />
      </Section>
      <Section id="weeks" title="Messages each week">
        {all === 0 ? <p className="empty">Nobody has written yet.</p> : (
          <StackedColumns legend whole places={w.map((x) => ({ key: x.week, long: `Week of ${monthDay(x.week)}`, short: monthDay(x.week), tiny: monthDay(x.week).replace(/^\D+/, "") }))} parts={[...PARTS]}
            value={(p, i) => w[i][p as SocialPlatform]} format={n} summary={`Messages each week from Facebook, Instagram and LinkedIn. ${n(all)} in all.`} />
        )}
        <AsTable caption="Messages and answers each week" head={["Week of", "Facebook", "Instagram", "LinkedIn", "Needed a person", "Answered in time", "Answered late", "Waiting", "Past due", "Didn’t go out"]}
          rows={w.map((x) => ({ key: x.week, cells: [monthDay(x.week), n(x.facebook), n(x.instagram), n(x.linkedin), n(x.needed), n(x.onTime), n(x.late), n(x.waiting), n(x.overdue), n(x.failed)] }))} />
      </Section>
      <Section id="topics" title="What they ask about" hint={`Everything that needed a person in the last ${w.length} weeks, by the topic they picked or staff sorted it to.`}>
        {topics.length === 0 ? <p className="empty">Nothing has needed a person yet.</p> : <Meters rows={topics.map((t) => ({ key: t.key, name: t.name, share: t.n / topics[0].n, figure: n(t.n) }))} />}
      </Section>
    </>
  );
}
