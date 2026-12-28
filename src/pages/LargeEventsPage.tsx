import { useEffect, useRef, useState } from "react";
import { FirstRows } from "../components/FirstRows";
import { AddCost, AddIncome, Adder, Call, CostRow, ForWhich, INCOME_HINT, IncomeRow, MoneyNotes, MoneySides, Notes, PICTURES_HINT, PickFile, Picture, RoleForm, RoleRow, type Holder } from "../components/events/PlanParts";
import { ChecklistTab, SummaryView } from "../components/events/Checklist";
import { TablesView } from "../components/events/Tables";
import { addFiles, addedText, usePlan, useRun } from "../components/events/usePlan";
import { OpForm, type Field } from "../components/OpForm";
import { Section } from "../components/Section";
import { largeApi, largeFileUrl, planApi, planErrorText, planFileUrl } from "../lib/event-plan-api";
import { PLAN_MAX as MAX, costTotal, largeBottom, largeSplit, moneyKinds, receivedAll, type LargeDetails, type LargeEvent, type LargeHead, type LargePart, type LargeSave, type RoleKind } from "../lib/event-plan";
import { EVENT_KIND_WORDS } from "../lib/event-signups";
import { signupsApi } from "../lib/event-signups-api";
import { fullDay, fullDays, longDay, money } from "../lib/format";
import { navigate, onLink, type LargeView } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import "../styles/events.css";
import "../styles/event-plan.css";

const DETAILS: Field[] = [
  { name: "name", label: "Name", kind: "text", max: MAX.title, required: true, hint: "Annual gala weekend." },
  { name: "start", label: "First day", kind: "date", required: true },
  { name: "end", label: "Last day", kind: "date", required: true },
  { name: "place", label: "Main place", kind: "text", max: MAX.place },
];
const events = (n: number) => `${n} ${n === 1 ? "event" : "events"}`;

// ── every large event ────────────────────────────────────────────────────────

/** Large events: weekends such as the gala, with several events planned together. */
export function LargeEventsPage() {
  const { data: d, err, retry } = useData(() => largeApi.list(), "large", { keep: true, text: planErrorText });
  const next = d?.items.filter((x) => x.end >= d.today).sort((a, b) => a.start.localeCompare(b.start)) ?? [], past = d?.items.filter((x) => x.end < d.today) ?? [];
  const rows = (l: (LargeHead & { events: number })[]) => (
    <FirstRows rows={l} what="large events">{(some) => (
      <ul className="rows">
        {some.map((x) => <li key={x.id}><a className="go" href={`/large-events/${x.id}`} onClick={onLink}>{x.name}</a><span className="row-meta">{[fullDays(x.start, x.end), x.place, events(x.events)].filter(Boolean).join(" · ")}</span></li>)}
      </ul>
    )}</FirstRows>
  );
  return (
    <>
      <div className="page-head">
        <h1>Large events</h1>
        <p className="fresh">For a gala weekend, or anything made of several events: one plan, the tables, and the costs for all of it.</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <Section id="le-next" title="Coming up" count={next.length}>
            {next.length ? rows(next) : <p className="empty">No large event is being planned.</p>}
            <Adder label="Set up a large event">{() => <OpForm fields={DETAILS} submit="Set it up" text={planErrorText} run={(b) => largeApi.add(b as unknown as LargeDetails)} onDone={(x) => navigate(`/large-events/${x.large.id}`)} />}</Adder>
          </Section>
          {past.length > 0 && <Section id="le-past" title="Past" count={past.length}>{rows(past)}</Section>}
          <p className="hint">A single event doesn&rsquo;t need this. Its sign-ups, check-in and costs are under Event sign-ups. <a className="link-btn" href="/event-signups" onClick={onLink}>Open Event sign-ups</a></p>
        </>
      )}
    </>
  );
}

// ── one large event ──────────────────────────────────────────────────────────

interface Big {
  d: LargeEvent; id: string; busy: boolean;
  /** Who a row or a new one belongs to: one of the events in it, or null for the whole event. */
  of: (eventId: string | null) => Holder;
  save: (s: LargeSave) => Promise<void>;
  tap: (s: LargeSave, said: string) => void;
  drop: () => void;
  /** Its name beside a row. */
  where: (eventId: string | null) => string;
}

export function LargeEventPage({ id, view, event }: { id: string; view: LargeView; event: string | null }) {
  const { data, err, reload, retry } = useData(() => largeApi.one(id), id, { keep: true, text: planErrorText });
  const [d, setD] = useState<LargeEvent | null>(null), { busy, run, status, clear } = useRun(), first = useRef(true);
  useEffect(() => { setD(data); }, [data]);
  // Tables change on their own tab, so the counts on the others are read again.
  useEffect(() => { clear(); if (!first.current) reload(); first.current = false; }, [view]);
  if (!d) return <><h1>Large event</h1>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;

  const fresh = async () => { const now = await largeApi.one(id); setD(now); return now; };
  const of = (e: string | null): Holder => {
    const mine = (x: LargeEvent) => x.costs.filter((c) => c.eventId === e);
    const save: Holder["save"] = async (s) => {
      clear();
      if (e) await planApi.save(e, s);
      const now = e ? await fresh() : await largeApi.save(id, s as LargeSave);
      setD(now);
      return mine(now);
    };
    return {
      busy, categories: d.categories, costs: mine(d), fileUrl: (f) => (e ? planFileUrl(e, f) : largeFileUrl(id, f)), save,
      tap: (s, text) => void run(() => save(s), text),
      drop: (what, row, text) => void run(async () => { if (e) { await planApi.remove(e, what, row); await fresh(); } else setD(await largeApi.remove(id, what as "role", row)); }, text),
      attach: (files, cost) => run(async () => {
        await addFiles(files, cost, async (f) => { if (e) await planApi.addFile(e, f.blob, f.name, cost); else setD(await largeApi.addFile(id, f.blob, f.name, cost)); });
        if (e) await fresh();
      }, addedText(files, cost)),
    };
  };
  const b: Big = {
    d, id, busy, of, where: (e) => d.events.find((x) => x.event.id === e)?.event.name ?? "The whole event",
    save: async (s) => { clear(); setD(await largeApi.save(id, s)); }, tap: (s, text) => void run(async () => setD(await largeApi.save(id, s)), text),
    drop: () => void run(async () => { await largeApi.drop(id); navigate("/large-events", true); }, "Deleted."),
  };
  const tabs: [LargeView, string, string][] = [["plan", "Plan", ""], ["checklist", "Checklist", "/checklist"], ["tables", "Tables", "/tables"], ["costs", "Costs and results", "/costs"]];
  if (view === "summary") return <><div className="page-head"><h1>Event summary</h1></div><SummaryView d={d} /></>;
  return (
    <>
      <div className="page-head">
        <h1 className="as-written">{d.large.name}</h1>
        <p className="fresh">{[fullDays(d.large.start, d.large.end), d.large.place, events(d.events.length)].filter(Boolean).join(" · ")}</p>
      </div>
      <nav className="vtabs" aria-label="This large event">
        {tabs.map(([k, label, path]) => <a key={k} href={`/large-events/${id}${path}`} onClick={onLink} aria-current={k === view ? "page" : undefined}>{label}</a>)}
      </nav>
      {status}
      {view === "plan" ? <PlanTab b={b} /> : view === "checklist" ? <ChecklistTab d={d} /> : view === "tables" ? <TablesTab b={b} event={event} /> : <CostsTab b={b} />}
    </>
  );
}

// ── the plan ─────────────────────────────────────────────────────────────────

function PlanTab({ b }: { b: Big }) {
  const { d } = b, days = [...new Set(d.events.map((x) => x.event.start))].sort(), roles = (k: RoleKind) => d.roles.filter((r) => r.kind === k);
  return (
    <>
      <Section id="le-events" title="The events in it" count={d.events.length}>
        {d.events.length === 0 && <p className="empty">No events yet. Add the reception, the dinner and anything else that belongs to it.</p>}
        {days.map((day) => (
          <div key={day} className="le-day">
            <h3 className="sub-h">{longDay(day)}</h3>
            <ul className="rows">{d.events.filter((x) => x.event.start === day).map((x) => <Part key={x.event.id} b={b} x={x} />)}</ul>
          </div>
        ))}
        <Adder label="Add an event">{(close) => <AddEvent b={b} close={close} />}</Adder>
      </Section>
      <Section id="le-emergency" title="In an emergency">
        <ul className="ep-call">
          <li><p><strong>Fire, police or medical</strong></p><p><a className="link-btn ep-tel" href="tel:911">Call 911</a></p></li>
          {roles("Emergency").map((r) => <Call key={r.id} t={b.of(r.eventId)} r={r} where={r.eventId ? b.where(r.eventId) : undefined} />)}
        </ul>
        <AddRole b={b} kind="Emergency" label="Add an emergency contact" />
      </Section>
      <Section id="le-charge" title="Who's in charge of what" count={roles("In charge").length}>
        {roles("In charge").length === 0 && <p className="empty">Nobody is down for anything yet.</p>}
        <ul className="rows">{roles("In charge").map((r) => <RoleRow key={r.id} t={b.of(r.eventId)} r={r} where={r.eventId ? b.where(r.eventId) : undefined} />)}</ul>
        <AddRole b={b} kind="In charge" label="Add a job" />
      </Section>
      <Section id="le-contacts" title="People to call" count={roles("Contact").length} hint="The venue, the caterer, whoever else you may need on the day.">
        <ul className="rows">{roles("Contact").map((r) => <RoleRow key={r.id} t={b.of(r.eventId)} r={r} where={r.eventId ? b.where(r.eventId) : undefined} />)}</ul>
        <AddRole b={b} kind="Contact" label="Add a contact" />
      </Section>
      <Notes t={b.of(null)} notes={d.notes} />
      <Section id="le-about" title="Name, days and place">
        <Adder label="Change these">{(close) => <OpForm fields={DETAILS} initial={d.large} submit="Save" text={planErrorText} onDone={close} run={(v) => b.save({ what: "large", ...v } as LargeSave)} />}</Adder>
        {d.events.length + d.costs.length + d.pictures.length === 0 && <Sure busy={b.busy} label="Delete this large event" yes="Yes, delete it" onYes={b.drop} />}
      </Section>
      <p className="hint">Only staff with the event role see this plan. Guests never do. Leave health details and anything private about a participant out.</p>
    </>
  );
}

function Sure({ label, what, yes, busy, onYes }: { label: string; what?: string; yes: string; busy: boolean; onYes: () => void }) {
  const [sure, setSure] = useState(false), name = what && <span className="sr-only">: {what}</span>;
  return sure
    ? <><button type="button" className="btn-stop" disabled={busy} onClick={onYes}>{yes}{name}</button><button type="button" className="link-btn" onClick={() => setSure(false)}>Keep it</button></>
    : <button type="button" className="link-btn" disabled={busy} onClick={() => setSure(true)}>{label}{name}</button>;
}

function Part({ b, x }: { b: Big; x: LargePart }) {
  const { event } = x, past = (event.end ?? event.start) < b.d.today;
  return (
    <li className="ep-row">
      <div>
        <a className="go" href={`/event-signups/${event.id}`} onClick={onLink}>{event.name}</a>
        <span className="row-meta">{[x.time, x.place, event.end && event.end !== event.start && `until ${fullDay(event.end)}`, EVENT_KIND_WORDS[event.kind]].filter(Boolean).join(" · ")}</span>
        <span className="row-meta">{[`${x.signedUp} signed up`, (past || x.came > 0) && `${x.came} came`, x.tables > 0 && `${x.tables} ${x.tables === 1 ? "table" : "tables"}, ${x.seated} seated`].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="ep-acts">
        <a className="link-btn" href={`/large-events/${b.id}/tables?event=${event.id}`} onClick={onLink}>Tables<span className="sr-only"> for {event.name}</span></a>
        <Sure busy={b.busy} label="Take out" yes="Yes, take it out" what={event.name} onYes={() => b.tap({ what: "event", eventId: event.id, add: false }, `${event.name} is on its own now. Its sign-ups and costs stay with it, and guests can't see its tables.`)} />
      </div>
    </li>
  );
}

/** An event that is already on the list, the ones nearest its days first. New ones are made under App events. */
function AddEvent({ b, close }: { b: Big; close: () => void }) {
  const { data, err, retry } = useData(async () => {
    const [all, large] = await Promise.all([signupsApi.events(), largeApi.list()]), taken = new Set(large.inOne.map((x) => x.eventId));
    return all.events.filter((e) => !taken.has(e.id));
  }, b.id, { text: planErrorText });
  if (err) return <LoadError err={err} retry={retry} />;
  if (!data) return <p className="empty">Loading…</p>;
  const far = (day: string) => Math.abs(Date.parse(day) - Date.parse(b.d.large.start)), l = [...data].sort((x, y) => far(x.start) - far(y.start));
  return (
    <>
      {l.length > 0 ? <OpForm submit="Add it" text={planErrorText} onDone={close} fields={[{ name: "eventId", label: "Event", kind: "select", required: true, options: l.map((e) => ({ value: e.id, label: `${e.name}, ${fullDay(e.start)}` })) }]} run={(v) => b.save({ what: "event", eventId: String(v.eventId), add: true })} />
        : <p className="empty">Every event is already part of a large one.</p>}
      <p className="hint">Not on the list yet? Make it under App events first, and pick &ldquo;Not yet&rdquo; if it shouldn&rsquo;t show in the app. <a className="link-btn" href="/app-events" onClick={onLink}>Open App events</a></p>
    </>
  );
}

const choices = (d: LargeEvent) => d.events.map((x) => ({ id: x.event.id, name: x.event.name }));
function AddRole({ b, kind, label }: { b: Big; kind: RoleKind; label: string }) {
  const [who, setWho] = useState("");
  return <Adder label={label}>{(close) => <><ForWhich events={choices(b.d)} value={who} onChange={setWho} /><RoleForm t={b.of(who || null)} kind={kind} close={close} /></>}</Adder>;
}

// ── tables: one of its events at a time ──────────────────────────────────────

function TablesTab({ b, event }: { b: Big; event: string | null }) {
  const { events: all } = b.d, at = all.find((x) => x.event.id === event) ?? all.find((x) => x.tables > 0) ?? all.find((x) => x.event.kind !== "volunteer") ?? all[0];
  if (!at) return <p className="empty">Add the events on the Plan tab first. Each one has its own tables. <a className="go" href={`/large-events/${b.id}`} onClick={onLink}>Open the plan</a></p>;
  return (
    <>
      <nav className="chips wrap le-pick" aria-label="Which event's tables">
        {all.map((x) => <a key={x.event.id} className="chip" href={`/large-events/${b.id}/tables?event=${x.event.id}`} onClick={onLink} aria-current={x === at ? "page" : undefined}>{x.event.name}</a>)}
      </nav>
      <EventTables key={at.event.id} part={at} />
    </>
  );
}
function EventTables({ part }: { part: LargePart }) {
  const { t, err, retry, status } = usePlan(part.event.id);
  return (
    <>
      <p className="hint">{[part.event.name, longDay(part.event.start), part.time, part.place].filter(Boolean).join(" · ")}</p>
      {status}
      {t ? <TablesView t={t} /> : err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}
    </>
  );
}

// ── costs, what came in, pictures ────────────────────────────────────────────

function CostsTab({ b }: { b: Big }) {
  const { d } = b, sums = largeBottom(d), split = largeSplit(d), [costFor, setCostFor] = useState(""), [inFor, setInFor] = useState("");
  return (
    <>
      <Section id="le-money" title={sums ? "What it cost and what came in" : "What it cost"} hint="The whole event and everything in it.">
        <MoneySides costs={d.costs} cost={costTotal(d)} b={sums} kinds={sums ? moneyKinds(receivedAll(d), sums.typed) : []} />
        <MoneyNotes b={sums} more={d.money?.more === true} />
      </Section>
      <Section id="le-split" title="By event">
        <table className="dtable">
          <thead><tr><th scope="col">Event</th><th scope="col">Signed up</th><th scope="col">Came</th><th scope="col">Cost</th>{sums && <><th scope="col">Came in</th><th scope="col">Left over</th></>}</tr></thead>
          <tbody>
            {split.map((x) => {
              const e = d.events.find((p) => p.event.id === x.eventId);
              return (
                <tr key={x.eventId ?? "all"}>
                  <th scope="row" data-label="Event">{x.eventId ? <a className="go" href={`/events/${x.eventId}/costs`} onClick={onLink}>{x.name}</a> : x.name}</th>
                  <td data-label="Signed up">{e?.signedUp ?? "–"}</td><td data-label="Came">{e?.came ?? "–"}</td><td data-label="Cost">{money(x.cost)}</td>
                  {x.came !== null && <><td data-label="Came in">{money(x.came)}</td><td data-label="Left over">{money(Math.round((x.came - x.cost) * 100) / 100)}</td></>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
      <Section id="le-costs" title="Costs and receipts" count={d.costs.length}>
        {d.costs.length === 0 && <p className="empty">No costs yet.</p>}
        <FirstRows rows={d.costs} what="costs">{(some) => <ul className="rows">{some.map((x) => <CostRow key={x.id} t={b.of(x.eventId)} x={x} where={b.where(x.eventId)} />)}</ul>}</FirstRows>
        <AddCost t={b.of(costFor || null)} pick={<ForWhich events={choices(d)} value={costFor} onChange={setCostFor} />} />
      </Section>
      {d.money && (
        <Section id="le-in" title="Money added by staff" count={d.money.typed.length} hint={INCOME_HINT}>
          <ul className="rows">{d.money.typed.map((x) => <IncomeRow key={x.id} t={b.of(x.eventId)} x={x} where={b.where(x.eventId)} />)}</ul>
          <AddIncome t={b.of(inFor || null)} pick={<ForWhich events={choices(d)} value={inFor} onChange={setInFor} />} />
        </Section>
      )}
      <Section id="le-pics" title="Pictures" count={d.pictures.length} hint={PICTURES_HINT}>
        {d.pictures.length > 0 && <ul className="ep-pics">{d.pictures.map((f) => <Picture key={f.id} t={b.of(f.eventId)} f={f} where={b.where(f.eventId)} />)}</ul>}
        <PickFile label="Add pictures" accept="image/*" many busy={b.busy} onPick={(l) => void b.of(null).attach(l)} />
      </Section>
    </>
  );
}
