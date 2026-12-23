import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { EventTabs, Face, useEventPhotos } from "../components/events/EventTabs";
import { OpForm, type Field } from "../components/OpForm";
import { Section } from "../components/Section";
import { api, errorText } from "../lib/api";
import { signupsApi, signupsErrorText } from "../lib/event-signups-api";
import type { EventCounts } from "../lib/event-signups";
import { NEED_ROLE, planApi, planErrorText, planFileUrl } from "../lib/event-plan-api";
import { PLAN_MAX as MAX, atTable, bottomLine, costTotal, eventOver, type Counted, type EventPlan, type PlanCost, type PlanFile, type PlanGuest, type PlanPart, type PlanPerson, type PlanRole, type PlanSave, type PlanTable, type RoleKind } from "../lib/event-plan";
import { fullDay, fullDays, money, todayEt } from "../lib/format";
import { MAX_DOC_BYTES } from "../lib/handler";
import type { EventKind } from "../lib/member-events";
import { onLink, type EventView } from "../lib/router";
import type { SearchData } from "../lib/types";
import { useData } from "../lib/useData";

const KIND: Record<EventKind, string> = { volunteer: "Volunteer event", event: "Event", fundraiser: "Fundraiser" };

// ── every event ──────────────────────────────────────────────────────────────

/** Event planning: every event, the next one first. Opening one shows its plan. */
export function EventsListPage() {
  const { data: d, err } = useData(() => signupsApi.events(), "events", { keep: true, text: signupsErrorText });
  const next = d?.events.filter((e) => (e.end ?? e.start) >= d.today).sort((a, b) => a.start.localeCompare(b.start)) ?? [], past = d?.events.filter((e) => (e.end ?? e.start) < d.today) ?? [];
  const rows = (l: EventCounts[]) => (
    <ul className="rows">
      {l.map((e) => (
        <li key={e.id}>
          <a className="plink" href={`/events/${e.id}`} onClick={onLink}>{e.name}</a>
          <span className="row-meta">{fullDays(e.start, e.end)} · {KIND[e.kind]} · {e.signedUp} signed up{e.came > 0 && ` · ${e.came} came`}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <div className="page-head">
        <h1>Event planning</h1>
        <p className="fresh">Who does what, who sits where, what it cost and how it went. One page for each event.</p>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && !d.canSee && <p className="notice-plain">{NEED_ROLE}</p>}
      {d?.canSee && (
        <>
          <Section id="ep-next" title="Coming up" count={next.length}>{next.length ? rows(next) : <p className="empty">No upcoming events in Salesforce.</p>}</Section>
          <Section id="ep-past" title="The last 12 months" count={past.length} hint="Costs, receipts and pictures can still be added.">{past.length ? rows(past) : <p className="empty">No events in the last 12 months.</p>}</Section>
          <p className="hint">Planning a dinner, or something else that isn&rsquo;t here? <a href="/app-events" onClick={onLink}>Add it under App events</a> first, and pick &ldquo;Not yet&rdquo; if it shouldn&rsquo;t show in the app. Leave a participant&rsquo;s name out of the event&rsquo;s name.</p>
        </>
      )}
    </>
  );
}

// ── one event ────────────────────────────────────────────────────────────────

interface Tools {
  p: EventPlan; id: string; photos: Set<string>; busy: boolean;
  /** For a form: saves, shows the new plan, and lets the form word a refusal itself. */
  save: (s: PlanSave) => Promise<void>;
  /** For a button: the same, with what happened said at the top. */
  tap: (s: PlanSave, said: string) => void;
  drop: (what: PlanPart, id: string, said: string) => void;
  /** Adds files one by one. True when they are all in. */
  attach: (files: File[], cost?: string) => Promise<boolean>;
  refresh: (p: EventPlan) => void;
}

export function EventPlanPage({ id, view }: { id: string; view: EventView }) {
  const { data, err } = useData(() => planApi.plan(id), id, { text: planErrorText });
  const [p, setP] = useState<EventPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const photos = useEventPhotos(id), said = useRef<HTMLParagraphElement>(null);
  useEffect(() => { setP(data); }, [data]);
  useEffect(() => { setMsg(null); }, [view]);
  // The door list keeps its place: a line of names is waiting.
  useEffect(() => { if (msg && view !== "door") said.current?.focus(); }, [msg]);

  const run = async (work: () => Promise<EventPlan>, text: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setMsg(null);
    try {
      setP(await work());
      setMsg({ ok: true, text });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: planErrorText(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const back = <p className="back"><a href="/events" onClick={onLink}>All events</a></p>;
  if (!p) return <>{back}<h1>Event planning</h1>{err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>}</>;
  const t: Tools = {
    p, id, photos, busy, refresh: setP,
    save: async (s) => { setMsg(null); setP(await planApi.save(id, s)); },
    tap: (s, text) => void run(() => planApi.save(id, s), text),
    drop: (what, row, text) => void run(() => planApi.remove(id, what, row), text),
    attach: (files, cost) => run(async () => {
      let last = p;
      for (const f of files) {
        const ready = await readyFile(f, cost === undefined);
        last = await planApi.addFile(id, ready.blob, ready.name, cost);
        setP(last);
      }
      return last;
    }, cost ? "Receipt added." : files.length === 1 ? "Picture added." : `${files.length} pictures added.`),
  };
  return (
    <>
      {back}
      <div className="page-head">
        <h1 className="as-written">{p.event.name}</h1>
        <p className="fresh">{KIND[p.event.kind]} · {fullDays(p.event.start, p.event.end)}</p>
      </div>
      <EventTabs id={id} kind={p.event.kind} at={view} />
      <div role="status" aria-live="polite">{msg?.ok && <p ref={said} tabIndex={-1} className="notice-ok">{msg.text}</p>}</div>
      {msg && !msg.ok && <p ref={said} tabIndex={-1} className="error" role="alert">{msg.text}</p>}
      {view === "plan" && <PlanView t={t} />}
      {view === "tables" && <TablesView t={t} />}
      {view === "door" && <DoorView t={t} />}
      {view === "costs" && <CostsView t={t} />}
    </>
  );
}

/** A photo made smaller, which also leaves out where it was taken. A PDF goes as it is. */
async function readyFile(f: File, picture: boolean): Promise<{ blob: Blob; name: string }> {
  const { shrinkPhoto } = await import("../member/upload");
  const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name), small = pdf ? null : await shrinkPhoto(f, picture ? 1600 : 2000);
  return { blob: small?.blob ?? f, name: f.name.replace(/\.\w+$/, "") };
}

const Remove = ({ t, what, id, name, said }: { t: Tools; what: PlanPart; id: string; name: string; said: string }) => {
  const [sure, setSure] = useState(false);
  return sure
    ? <><button type="button" className="link-btn" disabled={t.busy} onClick={() => t.drop(what, id, said)}>Yes, remove<span className="sr-only"> {name}</span></button><button type="button" className="link-btn" onClick={() => setSure(false)}>Keep it</button></>
    : <button type="button" className="link-btn" disabled={t.busy} onClick={() => setSure(true)}>Remove<span className="sr-only"> {name}</span></button>;
};

/** A button that opens a form under it, and closes it once saved. */
function Adder({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return open ? <div className="ep-edit">{children(() => setOpen(false))}<button type="button" className="link-btn" onClick={() => setOpen(false)}>Cancel</button></div>
    : <p><button type="button" className="btn-line" onClick={() => setOpen(true)}>{label}</button></p>;
}

// ── the plan: who does what, who to call, notes ──────────────────────────────

const roleFields = (kind: RoleKind): Field[] => [
  { name: "job", label: kind === "In charge" ? "What they're in charge of" : "Who this is", kind: "text", max: MAX.job, required: true, hint: kind === "In charge" ? "Check-in, food, photos, setting up." : kind === "Contact" ? "Venue manager, caterer, band." : "Nearest hospital, building security, medic on site." },
  { name: "name", label: "Name", kind: "text", max: MAX.name },
  { name: "phone", label: "Phone", kind: "text", max: MAX.phone, required: kind !== "In charge" },
  { name: "note", label: "Note", kind: "text", max: MAX.note },
];
const tel = (phone: string): string => `tel:${phone.replace(/x.*$/i, "").replace(/[^0-9+]/g, "")}`;

function RoleForm({ t, kind, row, close }: { t: Tools; kind: RoleKind; row?: PlanRole; close: () => void }) {
  return <OpForm fields={roleFields(kind)} initial={row} submit={row ? "Save" : "Add"} text={planErrorText} onDone={close}
    run={(b) => t.save({ what: "role", ...(row ? { id: row.id } : {}), kind, ...b } as PlanSave)} />;
}

function PlanView({ t }: { t: Tools }) {
  const of = (k: RoleKind) => t.p.roles.filter((r) => r.kind === k);
  return (
    <>
      <Section id="ep-emergency" title="In an emergency">
        <ul className="ep-call">
          <li><p><strong>Fire, police or medical</strong></p><p><a className="ep-tel" href="tel:911">Call 911</a></p></li>
          {of("Emergency").map((r) => <Call key={r.id} t={t} r={r} />)}
        </ul>
        <Adder label="Add an emergency contact">{(close) => <RoleForm t={t} kind="Emergency" close={close} />}</Adder>
      </Section>
      <Section id="ep-charge" title="Who's in charge of what" count={of("In charge").length}>
        {of("In charge").length === 0 && <p className="empty">Nobody is down for anything yet.</p>}
        <ul className="rows">{of("In charge").map((r) => <RoleRow key={r.id} t={t} r={r} />)}</ul>
        <Adder label="Add a job">{(close) => <RoleForm t={t} kind="In charge" close={close} />}</Adder>
      </Section>
      <Section id="ep-contacts" title="People to call" count={of("Contact").length} hint="The venue, the caterer, whoever else you may need on the day.">
        <ul className="rows">{of("Contact").map((r) => <RoleRow key={r.id} t={t} r={r} />)}</ul>
        <Adder label="Add a contact">{(close) => <RoleForm t={t} kind="Contact" close={close} />}</Adder>
      </Section>
      <Notes t={t} />
      <p className="hint">Only staff with the event role see this plan. Guests never do. Leave health details and anything private about a participant out.</p>
    </>
  );
}

function Call({ t, r }: { t: Tools; r: PlanRole }) {
  const [edit, setEdit] = useState(false);
  return (
    <li>
      <p><strong>{r.job}</strong>{r.name && <> · {r.name}</>}</p>
      {r.phone && <p><a className="ep-tel" href={tel(r.phone)}>{r.phone}</a></p>}
      {r.note && <p className="row-meta">{r.note}</p>}
      <div className="ep-acts"><button type="button" className="link-btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>Change<span className="sr-only"> {r.job}</span></button><Remove t={t} what="role" id={r.id} name={r.job} said={`${r.job} is off the list.`} /></div>
      {edit && <div className="ep-edit"><RoleForm t={t} kind={r.kind} row={r} close={() => setEdit(false)} /></div>}
    </li>
  );
}

function RoleRow({ t, r }: { t: Tools; r: PlanRole }) {
  const [edit, setEdit] = useState(false);
  return (
    <li className="ep-row">
      <div>
        <strong>{r.job}</strong>{r.name && <>: {r.name}</>}
        <span className="row-meta">{r.phone && <a href={tel(r.phone)}>{r.phone}</a>}{r.phone && r.note && " · "}{r.note}</span>
      </div>
      <div className="ep-acts"><button type="button" className="link-btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>Change<span className="sr-only"> {r.job}</span></button><Remove t={t} what="role" id={r.id} name={r.job} said={`${r.job} is off the list.`} /></div>
      {edit && <div className="ep-edit"><RoleForm t={t} kind={r.kind} row={r} close={() => setEdit(false)} /></div>}
    </li>
  );
}

function Notes({ t }: { t: Tools }) {
  const [edit, setEdit] = useState(false);
  return (
    <Section id="ep-notes" title="Timeline and notes">
      {!edit && (t.p.notes ? <p className="ep-notes">{t.p.notes}</p> : <p className="empty">Nothing here yet. Times, set-up, parking, what to bring.</p>)}
      {edit ? <div className="ep-edit"><OpForm fields={[{ name: "notes", label: "Timeline and notes", kind: "area", max: MAX.notes, rows: 8 }]} initial={t.p} submit="Save" text={planErrorText} run={(b) => t.save({ what: "notes", ...b } as PlanSave)} onDone={() => setEdit(false)} /><button type="button" className="link-btn" onClick={() => setEdit(false)}>Cancel</button></div>
        : <p><button type="button" className="btn-line" onClick={() => setEdit(true)}>{t.p.notes ? "Change the notes" : "Write notes"}</button></p>}
    </Section>
  );
}

// ── tables and guests ────────────────────────────────────────────────────────

const tableFields: Field[] = [
  { name: "name", label: "Name", kind: "text", max: MAX.table, required: true, hint: "Table 1, Head table." },
  { name: "seats", label: "Seats", kind: "number", min: 1, max: MAX.seats },
];

function TablesView({ t }: { t: Tools }) {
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
      <Adder label="Add a table">{(close) => <OpForm fields={tableFields} submit="Add table" text={planErrorText} onDone={close} run={(b) => t.save({ what: "table", ...b } as PlanSave)} />}</Adder>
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
      {edit && <div className="ep-edit"><OpForm fields={tableFields} initial={table} submit="Save" text={planErrorText} onDone={() => setEdit(false)} run={(b) => t.save({ what: "table", id: table.id, ...b } as PlanSave)} /></div>}
    </section>
  );
}

const isGuest = (g: PlanGuest | PlanPerson): g is PlanGuest => "id" in g;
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
            run={(b) => t.save({ what: "seat", ...keyOf(g), tableId: b.tableId, seat: b.tableId ? b.seat : null } as PlanSave)} />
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
            run={(b) => t.save({ what: "card", ...keyOf(g), headline: b.headline, bio: b.bio, told: b.told, photo: b.told === true && b.photo === true } as PlanSave)} />
        </div>
      )}
    </li>
  );
}

/** Someone who didn't sign up: found in Salesforce first, so nobody gets a second record, or only a name. */
function AddGuest({ t }: { t: Tools }) {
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
              {here.has(x.id) ? <span className="row-meta">Already on this event</span> : <button type="button" className="btn-line" disabled={t.busy} onClick={() => t.tap({ what: "seat", personId: x.id, tableId: null, seat: null }, `${x.name} is on the event. Give them a table under "No table yet".`)}>Add<span className="sr-only"> {x.name}</span></button>}
            </li>
          ))}
        </ul>
      )}
      <Adder label="Add only a name">{(close) => <OpForm fields={[{ name: "name", label: "Guest's name", kind: "text", max: MAX.name, required: true, hint: "A plus-one, for example. Nothing about them shows to other guests." }]} submit="Add guest" text={planErrorText} onDone={close} run={(b) => t.save({ what: "seat", ...b, tableId: null, seat: null } as PlanSave)} />}</Adder>
    </Section>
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
            const seat = isGuest(g) && g.tableId ? [tables.get(g.tableId), g.seat !== null && `seat ${g.seat}`].filter(Boolean).join(", ") : "No table yet", here = g.state === "came";
            return (
              <li key={isGuest(g) ? g.id : g.personId} className="vol-row with-face">
                <Face eventId={t.id} personId={g.personId} name={g.name} has={g.personId !== null && t.photos.has(g.personId)} />
                <div className="vol-who"><span className="vol-name">{g.name}</span><span className="row-meta">{seat}{here && " · here"}</span></div>
                <div className="vol-acts">{here ? <button type="button" className="link-btn" disabled={t.busy} onClick={() => mark(g, false)}>Undo<span className="sr-only"> for {g.name}</span></button>
                  : open && <button type="button" className="btn-red" disabled={t.busy} onClick={() => mark(g, true)}>Here<span className="sr-only">: {g.name}</span></button>}</div>
              </li>
            );
          })}
        </ul>
        <p className="hint">Someone who isn&rsquo;t on the list? <a href={`/events/${t.id}/tables#ep-add`} onClick={onLink}>Add them under Tables</a>.</p>
      </Section>
    </>
  );
}

// ── costs, what came in, and how it went ─────────────────────────────────────

const costFields = (categories: string[]): Field[] => [
  { name: "category", label: "Kind of cost", kind: "select", options: categories, required: true },
  { name: "item", label: "What it was", kind: "text", max: MAX.item, required: true },
  { name: "vendor", label: "Paid to", kind: "text", max: MAX.vendor },
  { name: "amount", label: "Amount in dollars", kind: "number", min: 0.01, max: MAX.amount, step: 0.01, required: true },
  { name: "on", label: "Day it was paid", kind: "date", required: true },
];

function CostsView({ t }: { t: Tools }) {
  const { p } = t, b = bottomLine(p), over = eventOver(p), each = b?.byCame ? "each person who came" : "each person signed up";
  return (
    <>
      <Section id="ep-money" title={b ? "What it cost and what came in" : "What it cost"}>
        <div className="ep-sides">
          <div className="ep-side">
            <p>What it cost WCF</p><p className="ep-big">{money(costTotal(p))}</p>
            <dl className="ep-parts">
              {byCategory(p.costs).map(([k, n]) => <div key={k}><dt>{k}</dt><dd>{money(n)}</dd></div>)}
              {b?.costEach != null && b.cost > 0 && <div><dt>For {each}</dt><dd>{money(b.costEach)}</dd></div>}
            </dl>
          </div>
          {b && p.money && (
            <div className="ep-side">
              <p>What people paid</p><p className="ep-big">{money(b.came)}</p>
              <dl className="ep-parts">
                {([["Tickets and entry", p.money.received.event], ["Gifts", p.money.received.gift], ["Gift part of a ticket", p.money.received.part], ["Grants", p.money.received.grant], ["Added by staff", b.typed]] as const).filter(([, n]) => n > 0).map(([k, n]) => <div key={k}><dt>{k}</dt><dd>{money(n)}</dd></div>)}
                {b.paidEach != null && b.came > 0 && <div><dt>From {each}</dt><dd>{money(b.paidEach)}</dd></div>}
              </dl>
            </div>
          )}
          {b && <div className="ep-side"><p>{b.left < 0 ? "Cost more than it brought in" : "Left over"}</p><p className="ep-big">{money(Math.abs(b.left))}</p></div>}
        </div>
        {b && b.unsorted > 0 && <p className="notice-plain">{money(b.unsorted)} more came in that nobody has sorted yet, so it isn&rsquo;t counted here.</p>}
        {b ? <p className="hint">Payments count here only when they&rsquo;re saved against this event in Salesforce, and few are today. Add the rest below. Nothing on this page goes to QuickBooks.</p>
          : <p className="hint">What came in shows to staff with the Development or Spending role. Nothing on this page goes to QuickBooks.</p>}
        {p.money?.more && <p className="notice-plain">This event has more payments than the page can add up, so the total is too low.</p>}
      </Section>

      <Section id="ep-costs" title="Costs and receipts" count={p.costs.length}>
        {p.costs.length === 0 && <p className="empty">No costs yet.</p>}
        <ul className="rows">{p.costs.map((x) => <CostRow key={x.id} t={t} x={x} />)}</ul>
        <AddCost t={t} />
      </Section>

      {p.money && (
        <Section id="ep-in" title="Money added by staff" count={p.money.typed.length} hint="Cash at the door, a raffle, ticket sales kept somewhere else. Totals only, no names. Leave out anything already counted above.">
          <ul className="rows">
            {p.money.typed.map((x) => <li key={x.id} className="ep-row"><div><strong>{money(x.amount)}</strong> · {x.what}<span className="row-meta">{fullDay(x.on)}</span></div><div className="ep-acts"><Remove t={t} what="income" id={x.id} name={x.what} said={`${x.what} is off the page.`} /></div></li>)}
          </ul>
          <Adder label="Add money that came in">{(close) => <OpForm submit="Add" text={planErrorText} onDone={close} initial={{ on: todayEt() }} run={(v) => t.save({ what: "income", ...v } as PlanSave)}
            fields={[{ name: "item", label: "What it was", kind: "text", max: MAX.item, required: true, hint: "Raffle, cash at the door." }, { name: "amount", label: "Amount in dollars", kind: "number", min: 0.01, max: MAX.amount, step: 0.01, required: true }, { name: "on", label: "Day it came in", kind: "date", required: true }]} />}</Adder>
        </Section>
      )}

      <Section id="ep-pics" title="Pictures" count={p.pictures.length} hint="For WCF's own records of the event. They don't show to guests or on the website. Where a photo was taken is left out.">
        {p.pictures.length > 0 && (
          <ul className="ep-pics">
            {p.pictures.map((f) => (
              <li key={f.id}><a href={planFileUrl(t.id, f.id)} target="_blank" rel="noopener"><img src={planFileUrl(t.id, f.id)} alt={f.name} loading="lazy" /><span className="sr-only"> (opens in a new tab)</span></a><p>{f.name}</p><Remove t={t} what="file" id={f.id} name={f.name} said={`${f.name} is deleted.`} /></li>
            ))}
          </ul>
        )}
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

const byCategory = (costs: PlanCost[]): [string, number][] => {
  const m = new Map<string, number>();
  for (const c of costs) m.set(c.category, Math.round(((m.get(c.category) ?? 0) + c.amount) * 100) / 100);
  return [...m].sort((a, b) => b[1] - a[1]);
};

function Counts({ title, rows, none, blank = "" }: { title: string; rows: Counted[]; none: string; blank?: string }) {
  const top = Math.max(1, ...rows.map((r) => r.people));
  return (
    <div>
      <h3 className="sub-h">{title}</h3>
      {rows.length === 0 ? <p className="empty">{none}</p> : (
        <dl>{rows.map((r) => <div key={r.name} className="ep-count"><dt>{r.name || blank}</dt><dd>{r.people}</dd><div className="ep-bar" aria-hidden="true"><span style={{ width: `${(100 * r.people) / top}%` }} /></div></div>)}</dl>
      )}
    </div>
  );
}

function PickFile({ label, what, accept, many, busy, onPick }: { label: string; what?: string; accept: string; many?: boolean; busy: boolean; onPick: (l: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={what ? "link-btn" : "btn-line"} disabled={busy} onClick={() => input.current?.click()}>{label}{what && <span className="sr-only"> for {what}</span>}</button>
      <input ref={input} type="file" accept={accept} multiple={many} hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (l.length) onPick(l); }} />
    </>
  );
}
const RECEIPT = "image/jpeg,image/png,image/heic,image/heif,application/pdf,.pdf,.heic";

function CostRow({ t, x }: { t: Tools; x: PlanCost }) {
  const [edit, setEdit] = useState(false);
  const file = (f: PlanFile) => (
    <span key={f.id} className="ep-acts"><a href={planFileUrl(t.id, f.id)} target="_blank" rel="noopener">{f.name}<span className="sr-only"> (opens in a new tab)</span></a><Remove t={t} what="file" id={f.id} name={f.name} said={`${f.name} is deleted.`} /></span>
  );
  return (
    <li className="ep-row">
      <div>
        <strong>{money(x.amount)}</strong> · {x.what}
        <span className="row-meta">{[x.category, x.vendor, fullDay(x.on), x.by && `added by ${x.by}`].filter(Boolean).join(" · ")}</span>
        {x.files.length > 0 ? x.files.map(file) : <span className="row-meta">No receipt yet</span>}
      </div>
      <div className="ep-acts">
        <PickFile label="Add a receipt" what={x.what} accept={RECEIPT} busy={t.busy} onPick={(l) => void t.attach(l, x.id)} />
        <button type="button" className="link-btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>Change<span className="sr-only"> {x.what}</span></button>
        <Remove t={t} what="cost" id={x.id} name={x.what} said={`${x.what} is off the page. Salesforce keeps a record of it.`} />
      </div>
      {edit && <div className="ep-edit"><OpForm fields={costFields(t.p.categories)} initial={{ ...x, item: x.what }} submit="Save" text={planErrorText} onDone={() => setEdit(false)} run={(b) => t.save({ what: "cost", id: x.id, ...b } as PlanSave)} /></div>}
    </li>
  );
}

/** Pick the receipt and the app reads it here on this device to fill the form in; or type it all. */
function AddCost({ t }: { t: Tools }) {
  const [open, setOpen] = useState(false), [file, setFile] = useState<File | null>(null), [note, setNote] = useState("");
  const [guess, setGuess] = useState<{ amount?: number; vendor?: string; on?: string }>({}), [n, setN] = useState(0);
  const start = (f: File | null) => { setFile(f); setGuess({}); setNote(""); setOpen(true); setN((x) => x + 1); };
  const read = async (f: File) => {
    start(f);
    if (f.size > MAX_DOC_BYTES && !f.type.startsWith("image/")) { setFile(null); return setNote("That file is over 4.5 MB, so it can't be added. Fill in the cost and add a smaller receipt later."); }
    setNote("Reading your receipt…");
    try {
      const { readReceipt } = await import("../member/receipt-reader");
      const pdf = f.type === "application/pdf", small = pdf ? null : await (await import("../member/upload")).shrinkPhoto(f, 2000);
      const g = pdf ? await readReceipt({ pdf: f }, setNote) : small ? await readReceipt({ picture: small.canvas }, setNote) : {};
      setGuess({ amount: g.amount, vendor: g.vendor, on: g.date });
      setN((x) => x + 1);
      setNote(g.amount !== undefined || g.vendor || g.date ? "Filled in from your receipt. Check each part and fix anything that's wrong." : "We couldn't read this receipt. Please type the details.");
    } catch {
      setNote("We couldn't read this receipt. Please type the details.");
    }
  };
  // The new cost is the one that wasn't there before: its receipt goes on it.
  const save = async (b: Record<string, unknown>) => {
    const had = new Set(t.p.costs.map((c) => c.id)), f = file, p = await planApi.save(t.id, { what: "cost", ...b } as PlanSave);
    const added = p.costs.find((c) => !had.has(c.id));
    setOpen(false);
    t.refresh(p);
    if (f && added) await t.attach([f], added.id);
  };
  if (!open) return <p className="ep-acts"><PickFile label="Add a receipt" accept={RECEIPT} busy={t.busy} onPick={(l) => void read(l[0])} /><button type="button" className="link-btn" onClick={() => start(null)}>Add a cost without a receipt</button></p>;
  return (
    <div className="ep-edit">
      {file && <p><strong>{file.name}</strong></p>}
      <p role="status">{note}</p>
      <OpForm key={n} fields={costFields(t.p.categories)} initial={{ amount: guess.amount, vendor: guess.vendor, on: guess.on ?? todayEt() }} submit={file ? "Add cost and receipt" : "Add cost"} text={planErrorText} run={save} />
      <button type="button" className="link-btn" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  );
}
