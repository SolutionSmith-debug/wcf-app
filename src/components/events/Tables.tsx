import { useId, useState, type FormEvent } from "react";
import { api, errorText } from "../../lib/api";
import { planErrorText } from "../../lib/event-plan-api";
import { PLAN_MAX as MAX, atTable, type PlanGuest, type PlanPerson, type PlanSave, type PlanTable } from "../../lib/event-plan";
import type { SearchData } from "../../lib/types";
import { OpForm, type Field } from "../OpForm";
import { Section } from "../Section";
import { Face } from "./EventTabs";
import { Adder, Remove } from "./PlanParts";
import type { Tools } from "./usePlan";

/** Tables, seats and guest cards for one event in a large event. */
const tableFields: Field[] = [
  { name: "name", label: "Name", kind: "text", max: MAX.table, required: true, hint: "Table 1, Head table." },
  { name: "seats", label: "Seats", kind: "number", min: 1, max: MAX.seats },
];

export function TablesView({ t }: { t: Tools }) {
  const { p } = t, loose = atTable(p, null), sharing = p.guests.filter((g) => g.sharing === "Share").length;
  const waiting = p.guests.filter((g) => g.personId && g.sharing === "Not answered" && g.state !== "canceled").length;
  return (
    <>
      <section className="panel" aria-labelledby="ep-shown">
        <div className="panel-head"><h2 id="ep-shown">What guests see</h2></div>
        <p>{p.shown ? "Guests with an app account see their table, their seat, and the people at their table who said yes to sharing." : "Guests can't see any of this yet. Turn it on when the seating is settled."}</p>
        <p className="hint">{sharing} said yes to showing their card, {waiting} {waiting === 1 ? "hasn't" : "haven't"} answered. Nobody else&rsquo;s name, words or photo shows to other guests.</p>
        <button type="button" className={p.shown ? "btn-line" : "btn-red"} disabled={t.busy || p.tables.length === 0} onClick={() => t.tap({ what: "shown", shown: !p.shown }, p.shown ? "Guests can't see their tables any more." : "Guests can see their own table now.")}>{p.shown ? "Hide tables from guests" : "Show guests their table"}</button>
      </section>
      {p.tables.length > 0 && <div className="ep-tables">{p.tables.map((x) => <TablePanel key={x.id} t={t} table={x} />)}</div>}
      <Adder label="Add a table">{(close) => <OpForm fields={tableFields} submit="Add table" text={planErrorText} onDone={close} run={(b) => t.save({ what: "table", ...b } as PlanSave).then(() => undefined)} />}</Adder>
      <Section id="ep-loose" title="No table yet" count={loose.length + p.people.length} hint="Everyone who signed up is here until they have a table.">
        {loose.length + p.people.length === 0 ? <p className="empty">Everyone has a table.</p> : (
          <ul className="rows">
            {loose.map((g) => <Guest key={g.id} t={t} g={g} />)}
            {p.people.map((x) => <Guest key={x.personId} t={t} g={x} />)}
          </ul>
        )}
      </Section>
      <AddGuest t={t} />
    </>
  );
}

function TablePanel({ t, table }: { t: Tools; table: PlanTable }) {
  const [edit, setEdit] = useState(false);
  const guests = atTable(t.p, table.id), h = `ep-t-${table.id}`;
  return (
    <section className="panel" aria-labelledby={h}>
      <div className="panel-head"><h2 id={h}>{table.name}<span className="head-count"> ({guests.length}{table.seats !== null && ` of ${table.seats}`})</span></h2></div>
      {guests.length === 0 ? <p className="empty">Nobody here yet.</p> : <ul className="rows">{guests.map((g) => <Guest key={g.id} t={t} g={g} />)}</ul>}
      <div className="ep-acts"><button type="button" className="link-btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>Change table<span className="sr-only"> {table.name}</span></button><Remove t={t} what="table" id={table.id} name={table.name} said={`${table.name} is gone. Its guests are under "No table yet".`} /></div>
      {edit && <div className="ep-edit"><OpForm fields={tableFields} initial={table} submit="Save" text={planErrorText} onDone={() => setEdit(false)} run={(b) => t.save({ what: "table", id: table.id, ...b } as PlanSave).then(() => undefined)} /></div>}
    </section>
  );
}

export const isGuest = (g: PlanGuest | PlanPerson): g is PlanGuest => "id" in g;
const keyOf = (g: PlanGuest | PlanPerson) => (isGuest(g) ? { id: g.id } : { personId: g.personId });

function cardState(g: PlanGuest): string {
  const how = g.answeredIn === "App" ? "in the app" : "told staff";
  if (g.sharing === "Share") return `Shares ${g.sharePhoto ? "their card and photo" : "their card, no photo"} (${how})`;
  if (g.sharing === "Keep private") return `Keeps their card private (${how})`;
  return g.headline || g.bio ? "Hasn't said if others may see this" : "";
}

function Guest({ t, g }: { t: Tools; g: PlanGuest | PlanPerson }) {
  const [open, setOpen] = useState<"seat" | "card" | null>(null);
  const card = isGuest(g) ? g : null, toggle = (k: "seat" | "card") => setOpen(open === k ? null : k);
  return (
    <li className="ep-guest">
      <Face eventId={t.id} personId={g.personId} name={g.name} has={g.personId !== null && t.photos.has(g.personId)} />
      <div>
        <p><strong>{g.name}</strong>{card?.seat != null && <span className="ep-seat"> · seat {card.seat}</span>}{g.personId === null && <span className="ep-seat"> · name only</span>}</p>
        {card?.headline && <p>{card.headline}</p>}
        {card && cardState(card) && <p className="ep-seat">{cardState(card)}</p>}
        <div className="ep-acts">
          <button type="button" className="link-btn" aria-expanded={open === "seat"} onClick={() => toggle("seat")}>{card?.tableId ? "Move" : "Give a table"}<span className="sr-only">: {g.name}</span></button>
          {g.personId && <button type="button" className="link-btn" aria-expanded={open === "card"} onClick={() => toggle("card")}>Their card<span className="sr-only">: {g.name}</span></button>}
          {card && !card.personId && <Remove t={t} what="guest" id={card.id} name={g.name} said={`${g.name} is off the plan.`} />}
        </div>
      </div>
      {open === "seat" && (
        <div className="ep-edit">
          <OpForm submit="Save" text={planErrorText} onDone={() => setOpen(null)} initial={{ tableId: card?.tableId ?? "", seat: card?.seat ?? null }}
            fields={[{ name: "tableId", label: "Table", kind: "select", options: t.p.tables.map((x) => ({ value: x.id, label: x.name })), hint: t.p.tables.length ? undefined : "Add a table first." }, { name: "seat", label: "Seat number", kind: "number", min: 1, max: MAX.seats }]}
            run={(b) => t.save({ what: "seat", ...keyOf(g), tableId: b.tableId, seat: b.tableId ? b.seat : null } as PlanSave).then(() => undefined)} />
        </div>
      )}
      {open === "card" && (
        <div className="ep-edit">
          {card?.sharing === "Keep private" && card.answeredIn === "App" && <p className="notice-plain">They chose to keep this private in the app. Only they can change that.</p>}
          <OpForm submit="Save card" text={planErrorText} onDone={() => setOpen(null)} initial={{ headline: card?.headline, bio: card?.bio, told: card?.sharing === "Share" && card.answeredIn === "Told staff", photo: card?.sharePhoto }}
            fields={[
              { name: "headline", label: "Who they are, in a line", kind: "text", max: MAX.headline, hint: "Owner, Sample Outdoor Gear." },
              { name: "bio", label: "A few words about them", kind: "area", max: MAX.bio, rows: 4, hint: "What they do and what to talk about. Nothing about health, service history they didn't share, or being in a program." },
              { name: "told", label: "They told us the others at their table may see this", kind: "check", hint: "Without this it stays with staff. New words need a new yes. They can also answer in the app." },
              { name: "photo", label: "And their profile photo", kind: "check" },
            ]}
            run={(b) => t.save({ what: "card", ...keyOf(g), headline: b.headline, bio: b.bio, told: b.told, photo: b.told === true && b.photo === true } as PlanSave).then(() => undefined)} />
        </div>
      )}
    </li>
  );
}

/** Someone who didn't sign up: found in Salesforce first, so nobody gets a second record, or only a name. */
export function AddGuest({ t }: { t: Tools }) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ q: string; data: SearchData | null; err: string | null } | null>(null);
  const id = useId(), here = new Set([...t.p.guests.map((g) => g.personId), ...t.p.people.map((x) => x.personId)]);
  const search = (e: FormEvent) => {
    e.preventDefault();
    const q = text.trim();
    if (q.length < 2) return setFound({ q, data: null, err: "Type at least 2 letters to search." });
    api.people(q).then((data) => setFound({ q, data, err: null })).catch((x) => setFound({ q, data: null, err: errorText(x) }));
  };
  return (
    <Section id="ep-add" title="Add someone" hint="Someone added from Salesforce joins the event's sign-up list too.">
      <form className="search" role="search" onSubmit={search}>
        <label htmlFor={id}>Find a person</label>
        <div className="search-row"><input id={id} type="search" value={text} maxLength={80} autoComplete="off" placeholder="Name, email or phone" onChange={(e) => setText(e.target.value)} /><button type="submit" className="btn-line">Search</button></div>
      </form>
      {found?.err && <p className="error" role="alert">{found.err}</p>}
      {found?.data?.people.length === 0 && <p className="empty">No one found for &ldquo;{found.q}&rdquo;. Add just their name below.</p>}
      {found?.data && found.data.people.length > 0 && (
        <ul className="rows">
          {found.data.people.slice(0, 25).map((x) => (
            <li key={x.id} className="ep-row">
              <div><strong>{x.name}</strong><span className="row-meta">{x.place}</span></div>
              {here.has(x.id) ? <span className="row-meta">Already on this event</span> : <button type="button" className="btn-line" disabled={t.busy} onClick={() => t.tap({ what: "seat", personId: x.id, tableId: null, seat: null }, `${x.name} is on the event.${t.p.large ? " Give them a table under \"No table yet\"." : ""}`)}>Add<span className="sr-only"> {x.name}</span></button>}
            </li>
          ))}
        </ul>
      )}
      <Adder label="Add only a name">{(close) => <OpForm fields={[{ name: "name", label: "Guest's name", kind: "text", max: MAX.name, required: true, hint: "A plus-one, for example. Nothing about them shows to other guests." }]} submit="Add guest" text={planErrorText} onDone={close} run={(b) => t.save({ what: "seat", ...b, tableId: null, seat: null } as PlanSave).then(() => undefined)} />}</Adder>
    </Section>
  );
}
