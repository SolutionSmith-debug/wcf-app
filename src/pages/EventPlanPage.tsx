import { useEffect, useId, useState } from "react";
import { EventTabs, Face } from "../components/events/EventTabs";
import { AddCost, AddIncome, CostRow, Counts, INCOME_HINT, IncomeRow, MoneyNotes, MoneySides, PICTURES_HINT, PickFile, Picture } from "../components/events/PlanParts";
import { AddGuest, isGuest } from "../components/events/Tables";
import { usePlan, type Tools } from "../components/events/usePlan";
import { Section } from "../components/Section";
import { bottomLine, costTotal, eventOver, moneyKinds, type PlanGuest, type PlanPerson } from "../lib/event-plan";
import { fullDays } from "../lib/format";
import { EVENT_KIND_WORDS } from "../lib/event-signups";
import { onLink, type EventView } from "../lib/router";

/**
 * One event: who is at the door, and what it cost beside what came in, with how it went. Every event has these. Tables and
 * the plan belong to a large event (LargeEventsPage).
 */
export function EventPlanPage({ id, view }: { id: string; view: EventView }) {
  const { t, err, status, clear } = usePlan(id, view === "door");
  useEffect(clear, [view]);
  const back = <p className="back"><a href="/event-signups" onClick={onLink}>All events</a></p>;
  if (!t) return <>{back}<h1>Event</h1>{err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>}</>;
  const { event } = t.p;
  return (
    <>
      {back}
      <div className="page-head">
        <h1 className="as-written">{event.name}</h1>
        <p className="fresh">{EVENT_KIND_WORDS[event.kind]} · {fullDays(event.start, event.end)}</p>
      </div>
      <EventTabs id={id} kind={event.kind} at={view} />
      {status}
      {view === "door" ? <DoorView t={t} /> : <CostsView t={t} />}
    </>
  );
}

// ── the door ─────────────────────────────────────────────────────────────────

type Show = "all" | "waiting" | "here";
function DoorView({ t }: { t: Tools }) {
  const [find, setFind] = useState(""), [show, setShow] = useState<Show>("all"), id = useId();
  const { p } = t, tables = new Map(p.tables.map((x) => [x.id, x.name]));
  if (p.event.kind === "volunteer") return <p className="notice-plain">This is a volunteer event. <a href={`/check-in/${t.id}`} onClick={onLink}>Open its check-in list</a>, which keeps hours too.</p>;
  const day = (n: number) => { const d = new Date(`${n < 0 ? p.event.start : p.event.end ?? p.event.start}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const open = p.today >= day(-1) && p.today <= day(1);
  const all: (PlanGuest | PlanPerson)[] = [...p.guests, ...p.people].filter((g) => g.state !== "canceled" && g.state !== "invited").sort((a, b) => a.name.localeCompare(b.name));
  const want = find.trim().toLowerCase(), list = all.filter((g) => (show === "all" || (show === "here") === (g.state === "came")) && (!want || g.name.toLowerCase().includes(want)));
  const mark = (g: PlanGuest | PlanPerson, here: boolean) => t.tap({ what: "here", ...(isGuest(g) ? { id: g.id } : {}), ...(g.personId ? { personId: g.personId } : {}), here }, here ? `${g.name} is here.` : `${g.name} is marked as not here yet.`);
  return (
    <>
      <div className="ev-stats" role="group" aria-label="At the door">
        <div className="ev-stat"><span className="ev-n">{all.filter((g) => g.state === "came").length}</span><span className="ev-l">here</span></div>
        <div className="ev-stat"><span className="ev-n">{all.length}</span><span className="ev-l">expected</span></div>
      </div>
      {!open && <p className="notice-plain">The door list opens the day before the event and closes the day after.</p>}
      <Section id="ep-door" title="Guests" count={all.length}>
        <div className="search"><label htmlFor={id}>Find on this list</label><div className="search-row find-row"><input id={id} type="search" value={find} maxLength={60} autoComplete="off" onChange={(e) => setFind(e.target.value)} /></div></div>
        <div className="chips" role="group" aria-label="Show">
          {([["all", "Everyone"], ["waiting", "Not here yet"], ["here", "Here"]] as const).map(([k, l]) => <button key={k} type="button" className="chip" aria-pressed={show === k} onClick={() => setShow(k)}>{l}</button>)}
        </div>
        {list.length === 0 && <p className="empty">{all.length ? "Nobody on the list matches." : "Nobody has signed up yet."}</p>}
        <ul className="rows vol-list">
          {list.map((g) => {
            const seat = isGuest(g) && g.tableId ? [tables.get(g.tableId), g.seat !== null && `seat ${g.seat}`].filter(Boolean).join(", ") : tables.size ? "No table yet" : "", here = g.state === "came";
            return (
              <li key={isGuest(g) ? g.id : g.personId} className="vol-row with-face">
                <Face eventId={t.id} personId={g.personId} name={g.name} has={g.personId !== null && t.photos.has(g.personId)} />
                <div className="vol-who"><span className="vol-name">{g.name}</span><span className="row-meta">{[seat, here && "here"].filter(Boolean).join(" · ")}</span></div>
                <div className="vol-acts">{here ? <button type="button" className="link-btn" disabled={t.busy} onClick={() => mark(g, false)}>Undo<span className="sr-only"> for {g.name}</span></button>
                  : open && <button type="button" className="btn-red" disabled={t.busy} onClick={() => mark(g, true)}>Here<span className="sr-only">: {g.name}</span></button>}</div>
              </li>
            );
          })}
        </ul>
      </Section>
      <AddGuest t={t} />
    </>
  );
}

// ── costs, what came in, and how it went ─────────────────────────────────────

function CostsView({ t }: { t: Tools }) {
  const { p } = t, b = bottomLine(p), over = eventOver(p);
  return (
    <>
      <Section id="ep-money" title={b ? "What it cost and what came in" : "What it cost"}>
        <MoneySides costs={p.costs} cost={costTotal(p)} b={b} kinds={p.money && b ? moneyKinds(p.money.received, b.typed) : []} each={b?.byCame ? "each person who came" : "each person signed up"} />
        <MoneyNotes b={b} more={p.money?.more === true} />
      </Section>

      <Section id="ep-costs" title="Costs and receipts" count={p.costs.length}>
        {p.costs.length === 0 && <p className="empty">No costs yet.</p>}
        <ul className="rows">{p.costs.map((x) => <CostRow key={x.id} t={t} x={x} />)}</ul>
        <AddCost t={t} />
      </Section>

      {p.money && (
        <Section id="ep-in" title="Money added by staff" count={p.money.typed.length} hint={INCOME_HINT}>
          <ul className="rows">{p.money.typed.map((x) => <IncomeRow key={x.id} t={t} x={x} />)}</ul>
          <AddIncome t={t} />
        </Section>
      )}

      <Section id="ep-pics" title="Pictures" count={p.pictures.length} hint={PICTURES_HINT}>
        {p.pictures.length > 0 && <ul className="ep-pics">{p.pictures.map((f) => <Picture key={f.id} t={t} f={f} />)}</ul>}
        <PickFile label="Add pictures" accept="image/*" many busy={t.busy} onPick={(l) => void t.attach(l)} />
      </Section>

      <Section id="ep-results" title={over ? "How it went" : "So far"}>
        <div className="ev-stats" role="group" aria-label="People">
          {([[p.counts.signedUp, "signed up"], [p.counts.came, "came"], [p.counts.noShow, "didn't come"], [p.counts.canceled, "canceled"], ...(p.counts.hours > 0 ? [[p.counts.hours, "volunteer hours"] as const] : [])] as const)
            .map(([n, l]) => <div key={l} className="ev-stat"><span className="ev-n">{n.toLocaleString("en-US")}</span><span className="ev-l">{l}</span></div>)}
        </div>
        <div className="ep-two">
          <Counts title="How people heard about WCF" rows={p.heard} none="Nobody has answered yet. The app asks after someone signs up." />
          <Counts title="Where they live" rows={p.states} none="No states yet." blank="Not known" />
        </div>
      </Section>
    </>
  );
}
