import { useId, useRef, useState, type ReactNode } from "react";
import { planErrorText } from "../../lib/event-plan-api";
import { PLAN_MAX as MAX, addedCost, type Bottom, type Counted, type PlanCost, type PlanFile, type PlanIncome, type PlanPart, type PlanRole, type PlanSave, type RoleKind } from "../../lib/event-plan";
import { fullDay, money, todayEt } from "../../lib/format";
import { MAX_DOC_BYTES } from "../../lib/handler";
import { OpForm, type Field } from "../OpForm";
import { Section } from "../Section";

// What one event's pages (EventPlanPage) and a large event's (LargeEventsPage) both show: who does what, notes, costs with
// their receipts, money typed by hand and pictures. A Holder says which of the two a row or a form belongs to.

export interface Holder {
  busy: boolean; categories: string[]; costs: PlanCost[]; fileUrl: (id: string) => string;
  /** For a form: saves, shows the new page, and lets the form word a refusal itself. Answers with this holder's costs. */
  save: (s: PlanSave) => Promise<PlanCost[]>;
  /** For a button: the same, with what happened said at the top. */
  tap: (s: PlanSave, said: string) => void;
  drop: (what: PlanPart, id: string, said: string) => void;
  /** Adds files one by one. True when they are all in. */
  attach: (files: File[], cost?: string) => Promise<boolean>;
}

/** A photo made smaller, which also leaves out where it was taken. A PDF goes as it is. */
export async function readyFile(f: File, picture: boolean): Promise<{ blob: Blob; name: string }> {
  const { shrinkPhoto } = await import("../../member/upload");
  const pdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name), small = pdf ? null : await shrinkPhoto(f, picture ? 1600 : 2000);
  return { blob: small?.blob ?? f, name: f.name.replace(/\.\w+$/, "") };
}

export const Remove = ({ t, what, id, name, said }: { t: Holder; what: PlanPart; id: string; name: string; said: string }) => {
  const [sure, setSure] = useState(false);
  return sure
    ? <><button type="button" className="btn-stop" disabled={t.busy} onClick={() => t.drop(what, id, said)}>Yes, remove<span className="sr-only"> {name}</span></button><button type="button" className="link-btn" onClick={() => setSure(false)}>Keep it</button></>
    : <button type="button" className="link-btn" disabled={t.busy} onClick={() => setSure(true)}>Remove<span className="sr-only"> {name}</span></button>;
};

/** A button that opens a form under it, and closes it once saved. */
export function Adder({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return open ? <div className="ep-edit">{children(() => setOpen(false))}<button type="button" className="link-btn" onClick={() => setOpen(false)}>Cancel</button></div>
    : <p><button type="button" className="btn-line" onClick={() => setOpen(true)}>{label}</button></p>;
}

// ── who does what, who to call, notes ────────────────────────────────────────

const roleFields = (kind: RoleKind): Field[] => [
  { name: "job", label: kind === "In charge" ? "What they're in charge of" : "Who this is", kind: "text", max: MAX.job, required: true, hint: kind === "In charge" ? "Check-in, food, photos, setting up." : kind === "Contact" ? "Venue manager, caterer, band." : "Nearest hospital, building security, medic on site." },
  { name: "name", label: "Name", kind: "text", max: MAX.name },
  { name: "phone", label: "Phone", kind: "text", max: MAX.phone, required: kind !== "In charge" },
  { name: "note", label: "Note", kind: "text", max: MAX.note },
];
const tel = (phone: string): string => `tel:${phone.replace(/x.*$/i, "").replace(/[^0-9+]/g, "")}`;

export function RoleForm({ t, kind, row, close }: { t: Holder; kind: RoleKind; row?: PlanRole; close: () => void }) {
  return <OpForm fields={roleFields(kind)} initial={row} submit={row ? "Save" : "Add"} text={planErrorText} onDone={close}
    run={(b) => t.save({ what: "role", ...(row ? { id: row.id } : {}), kind, ...b } as PlanSave).then(() => undefined)} />;
}

export function Call({ t, r, where }: { t: Holder; r: PlanRole; where?: string }) {
  const [edit, setEdit] = useState(false);
  return (
    <li>
      <p><strong>{r.job}</strong>{r.name && <> · {r.name}</>}</p>
      {r.phone && <p><a className="link-btn ep-tel" href={tel(r.phone)}>{r.phone}</a></p>}
      {(where || r.note) && <p className="row-meta">{[where, r.note].filter(Boolean).join(" · ")}</p>}
      <div className="ep-acts"><button type="button" className="link-btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>Change<span className="sr-only"> {r.job}</span></button><Remove t={t} what="role" id={r.id} name={r.job} said={`${r.job} is off the list.`} /></div>
      {edit && <div className="ep-edit"><RoleForm t={t} kind={r.kind} row={r} close={() => setEdit(false)} /></div>}
    </li>
  );
}

export function RoleRow({ t, r, where }: { t: Holder; r: PlanRole; where?: string }) {
  const [edit, setEdit] = useState(false);
  return (
    <li className="ep-row">
      <div>
        <strong>{r.job}</strong>{r.name && <>: {r.name}</>}
        <span className="row-meta">{r.phone && <a className="link-btn" href={tel(r.phone)}>{r.phone}</a>}{r.phone && (where || r.note) && " · "}{[where, r.note].filter(Boolean).join(" · ")}</span>
      </div>
      <div className="ep-acts"><button type="button" className="link-btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>Change<span className="sr-only"> {r.job}</span></button><Remove t={t} what="role" id={r.id} name={r.job} said={`${r.job} is off the list.`} /></div>
      {edit && <div className="ep-edit"><RoleForm t={t} kind={r.kind} row={r} close={() => setEdit(false)} /></div>}
    </li>
  );
}

export function Notes({ t, notes }: { t: Holder; notes: string | null }) {
  const [edit, setEdit] = useState(false);
  return (
    <Section id="ep-notes" title="Timeline and notes">
      {!edit && (notes ? <p className="ep-notes">{notes}</p> : <p className="empty">Nothing here yet. Times, set-up, parking, what to bring.</p>)}
      {edit ? <div className="ep-edit"><OpForm fields={[{ name: "notes", label: "Timeline and notes", kind: "area", max: MAX.notes, rows: 8 }]} initial={{ notes }} submit="Save" text={planErrorText} run={(b) => t.save({ what: "notes", ...b } as PlanSave).then(() => undefined)} onDone={() => setEdit(false)} /><button type="button" className="link-btn" onClick={() => setEdit(false)}>Cancel</button></div>
        : <p><button type="button" className="btn-line" onClick={() => setEdit(true)}>{notes ? "Change the notes" : "Write notes"}</button></p>}
    </Section>
  );
}

// ── costs and receipts ───────────────────────────────────────────────────────

export const costFields = (categories: string[]): Field[] => [
  { name: "category", label: "Kind of cost", kind: "select", options: categories, required: true },
  { name: "item", label: "What it was", kind: "text", max: MAX.item, required: true },
  { name: "vendor", label: "Paid to", kind: "text", max: MAX.vendor },
  { name: "amount", label: "Amount in dollars", kind: "number", min: 0.01, max: MAX.amount, step: 0.01, required: true },
  { name: "on", label: "Day it was paid", kind: "date", required: true },
];

const byCategory = (costs: PlanCost[]): [string, number][] => {
  const m = new Map<string, number>();
  for (const c of costs) m.set(c.category, Math.round(((m.get(c.category) ?? 0) + c.amount) * 100) / 100);
  return [...m].sort((a, b) => b[1] - a[1]);
};

export function Counts({ title, rows, none, blank = "" }: { title: string; rows: Counted[]; none: string; blank?: string }) {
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

export function PickFile({ label, what, accept, many, busy, onPick }: { label: string; what?: string; accept: string; many?: boolean; busy: boolean; onPick: (l: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={what ? "link-btn" : "btn-line"} disabled={busy} onClick={() => input.current?.click()}>{label}{what && <span className="sr-only"> for {what}</span>}</button>
      <input ref={input} type="file" accept={accept} multiple={many} hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; if (l.length) onPick(l); }} />
    </>
  );
}
const RECEIPT = "image/jpeg,image/png,image/heic,image/heif,application/pdf,.pdf,.heic";

export function CostRow({ t, x, where }: { t: Holder; x: PlanCost; where?: string }) {
  const [edit, setEdit] = useState(false);
  const file = (f: PlanFile) => (
    <span key={f.id} className="ep-acts"><a className="link-btn" href={t.fileUrl(f.id)} target="_blank" rel="noopener">{f.name}<span className="sr-only"> (opens in a new tab)</span></a><Remove t={t} what="file" id={f.id} name={f.name} said={`${f.name} is deleted.`} /></span>
  );
  return (
    <li className="ep-row">
      <div>
        <strong>{money(x.amount)}</strong> · {x.what}
        <span className="row-meta">{[where, x.category, x.vendor, fullDay(x.on), x.by && `added by ${x.by}`].filter(Boolean).join(" · ")}</span>
        {x.files.length > 0 ? x.files.map(file) : <span className="row-meta">No receipt yet</span>}
      </div>
      <div className="ep-acts">
        <PickFile label="Add a receipt" what={x.what} accept={RECEIPT} busy={t.busy} onPick={(l) => void t.attach(l, x.id)} />
        <button type="button" className="link-btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>Change<span className="sr-only"> {x.what}</span></button>
        <Remove t={t} what="cost" id={x.id} name={x.what} said={`${x.what} is off the page. Salesforce keeps a record of it.`} />
      </div>
      {edit && <div className="ep-edit"><OpForm fields={costFields(t.categories)} initial={{ ...x, item: x.what }} submit="Save" text={planErrorText} onDone={() => setEdit(false)} run={(b) => t.save({ what: "cost", id: x.id, ...b } as PlanSave).then(() => undefined)} /></div>}
    </li>
  );
}

/** Pick the receipt and the app reads it here on this device to fill the form in; or type it all. */
export function AddCost({ t, pick }: { t: Holder; pick?: ReactNode }) {
  const [open, setOpen] = useState(false), [file, setFile] = useState<File | null>(null), [note, setNote] = useState("");
  const [guess, setGuess] = useState<{ amount?: number; vendor?: string; on?: string }>({}), [n, setN] = useState(0);
  const start = (f: File | null) => { setFile(f); setGuess({}); setNote(""); setOpen(true); setN((x) => x + 1); };
  const read = async (f: File) => {
    start(f);
    if (f.size > MAX_DOC_BYTES && !f.type.startsWith("image/")) { setFile(null); return setNote("That file is over 4.5 MB, so it can't be added. Fill in the cost and add a smaller receipt later."); }
    setNote("Reading your receipt…");
    try {
      const { readReceipt } = await import("../../member/receipt-reader");
      const pdf = f.type === "application/pdf", small = pdf ? null : await (await import("../../member/upload")).shrinkPhoto(f, 2000);
      const g = pdf ? await readReceipt({ pdf: f }, setNote) : small ? await readReceipt({ picture: small.canvas }, setNote) : {};
      setGuess({ amount: g.amount, vendor: g.vendor, on: g.date });
      setN((x) => x + 1);
      setNote(g.amount !== undefined || g.vendor || g.date ? "Filled in from your receipt. Check each part and fix anything that's wrong." : "We couldn't read this receipt. Please type the details.");
    } catch {
      setNote("We couldn't read this receipt. Please type the details.");
    }
  };
  // The receipt goes on the cost this form just added: the new one that says what was typed, because someone else may have added a cost meanwhile.
  const save = async (b: Record<string, unknown>) => {
    const had = t.costs, f = file, now = await t.save({ what: "cost", ...b } as PlanSave);
    const added = addedCost(had, now, b);
    setOpen(false);
    if (f && added) await t.attach([f], added.id);
  };
  if (!open) return <p className="ep-acts"><PickFile label="Add a receipt" accept={RECEIPT} busy={t.busy} onPick={(l) => void read(l[0])} /><button type="button" className="link-btn" onClick={() => start(null)}>Add a cost without a receipt</button></p>;
  return (
    <div className="ep-edit">
      {file && <p><strong>{file.name}</strong></p>}
      <p role="status">{note}</p>
      {pick}
      <OpForm key={n} fields={costFields(t.categories)} initial={{ amount: guess.amount, vendor: guess.vendor, on: guess.on ?? todayEt() }} submit={file ? "Add cost and receipt" : "Add cost"} text={planErrorText} run={save} />
      <button type="button" className="link-btn" onClick={() => setOpen(false)}>Cancel</button>
    </div>
  );
}

// ── what it cost beside what came in ─────────────────────────────────────────

/** The three figures. b = null for staff who don't see what came in. each = who a figure per person is about. */
export function MoneySides({ costs, cost, b, kinds, each }: { costs: PlanCost[]; cost: number; b: Bottom | null; kinds: readonly (readonly [string, number])[]; each?: string }) {
  return (
    <div className="ep-sides">
      <div className="ep-side">
        <p>What it cost WCF</p><p className="ep-big">{money(cost)}</p>
        <dl className="ep-parts">{byCategory(costs).map(([k, n]) => <div key={k}><dt>{k}</dt><dd>{money(n)}</dd></div>)}</dl>
        {each && b?.costEach != null && b.cost > 0 && <p className="ep-each">{money(b.costEach)} for {each}</p>}
      </div>
      {b && (
        <div className="ep-side">
          <p>What people paid</p><p className="ep-big">{money(b.came)}</p>
          <dl className="ep-parts">{kinds.filter(([, n]) => n > 0).map(([k, n]) => <div key={k}><dt>{k}</dt><dd>{money(n)}</dd></div>)}</dl>
          {each && b.paidEach != null && b.came > 0 && <p className="ep-each">{money(b.paidEach)} from {each}</p>}
        </div>
      )}
      {b && <div className="ep-side"><p>{b.left < 0 ? "Cost more than it brought in" : "Left over"}</p><p className="ep-big">{money(Math.abs(b.left))}</p></div>}
    </div>
  );
}
export const MoneyNotes = ({ b, more }: { b: Bottom | null; more: boolean }) => (
  <>
    {b && b.unsorted > 0 && <p className="notice-plain">{money(b.unsorted)} more came in that nobody has sorted yet, so it isn&rsquo;t counted here.</p>}
    {b ? <p className="hint">Payments count here only when they&rsquo;re saved against the event in Salesforce, and few are today. Add the rest below. Nothing on this page goes to QuickBooks.</p>
      : <p className="hint">What came in shows to staff with the Development or Spending role. Nothing on this page goes to QuickBooks.</p>}
    {more && <p className="notice-plain">There are more payments than the page can add up, so the total is too low.</p>}
  </>
);

export const IncomeRow = ({ t, x, where }: { t: Holder; x: PlanIncome; where?: string }) => (
  <li className="ep-row"><div><strong>{money(x.amount)}</strong> · {x.what}<span className="row-meta">{[where, fullDay(x.on)].filter(Boolean).join(" · ")}</span></div><div className="ep-acts"><Remove t={t} what="income" id={x.id} name={x.what} said={`${x.what} is off the page.`} /></div></li>
);
export const AddIncome = ({ t, pick }: { t: Holder; pick?: ReactNode }) => (
  <Adder label="Add money that came in">{(close) => <>{pick}<OpForm submit="Add" text={planErrorText} onDone={close} initial={{ on: todayEt() }} run={(v) => t.save({ what: "income", ...v } as PlanSave).then(() => undefined)}
    fields={[{ name: "item", label: "What it was", kind: "text", max: MAX.item, required: true, hint: "Raffle, cash at the door." }, { name: "amount", label: "Amount in dollars", kind: "number", min: 0.01, max: MAX.amount, step: 0.01, required: true }, { name: "on", label: "Day it came in", kind: "date", required: true }]} /></>}</Adder>
);
export const INCOME_HINT = "Cash at the door, a raffle, ticket sales kept somewhere else. Totals only, no names. Leave out anything already counted above.";

export const Picture = ({ t, f, where }: { t: Holder; f: PlanFile; where?: string }) => (
  <li><a href={t.fileUrl(f.id)} target="_blank" rel="noopener"><img src={t.fileUrl(f.id)} alt={f.name} loading="lazy" /><span className="sr-only"> (opens in a new tab)</span></a><p>{f.name}</p>{where && <p className="ep-seat">{where}</p>}<Remove t={t} what="file" id={f.id} name={f.name} said={`${f.name} is deleted.`} /></li>
);
export const PICTURES_HINT = "For WCF's own records of the event. They don't show to guests or on the website. Where a photo was taken is left out.";

/** Which event of a large one this is for. "" = all of it. */
export function ForWhich({ events, value, onChange }: { events: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  const id = useId();
  return (
    <div className="field"><label htmlFor={id}>What it&rsquo;s for</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}><option value="">The whole event</option>{events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
    </div>
  );
}
