import "../styles/events.css";
import "../styles/donor-pages.css";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { FundUse } from "../components/FundUse";
import { Section } from "../components/Section";
import { SponsorCard } from "../components/SponsorCard";
import { SponsorMedia } from "../components/SponsorMedia";
import {
  FUND_MAX, KINDS, LISTING_MAX, PARTS, PART_MEANS, PART_NAME, STOPPED, asDonorsSee, listingProblems, oneLine, percentOf, prose, readMoney, reportProblems, totalOf,
  type FundReport, type Kind, type ListingInput, type Part, type ReportInput, type StaffListing, type StaffReport, type StaffSponsors,
} from "../lib/donor-pages";
import {
  donorPagesError, getFunds, getSponsors, listingMedia, photoUrl, publishReport, removePhoto, removeReport, saveListing, savePhoto, saveReport, takeDownReport, turnListing,
} from "../lib/donor-pages-api";
import { etTime, money, shortDate, yesClass } from "../lib/format";
import { onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { PhotoPicker, type Picked } from "../member/PhotoPicker";
import { toJpeg } from "../member/photo-crop";
import { PageTabs } from "../components/PageTabs";

/**
 * Donor pages (staff): what donors read when they sign in. Seth, Dec 23 2026: "a display that shows where the funds go
 * and how we use them, and also allow donors to sponsor specific dogs or events or things". For super admins and the
 * Donor pages role. Nothing here reaches a donor until someone publishes figures, with who approved them, or opens a listing.
 */
export function DonorPagesPage({ tab }: { tab: "money" | "sponsor" }) {
  return (
    <>
      <div className="page-head">
        <h1>Donor pages</h1>
        <p className="fresh">What donors read when they sign in: where the money goes, and what they can sponsor. <a className="link-btn" href="/finance/use" onClick={onLink}>See it added up in Finances</a></p>
      </div>
      <PageTabs label="Donor pages" tabs={[
        { href: "/donor-pages", label: "Where the money goes", on: tab === "money" },
        { href: "/donor-pages?tab=sponsor", label: "Sponsorships", on: tab === "sponsor" },
      ]} />
      {tab === "money" ? <Funds /> : <Sponsors />}
    </>
  );
}

// ── shared by both tabs ──────────────────────────────────────────────────────

/** One change at a time. The result takes the focus, because the button that was pressed often goes away with it. */
function useChange(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** Gives back what went wrong, or null when it is done. */
  const run = async (work: () => Promise<unknown>, done: string): Promise<string | null> => {
    setBusy(true);
    setMsg(null);
    try {
      await work();
      setMsg({ ok: true, text: done });
      return null;
    } catch (e) {
      const text = donorPagesError(e);
      setMsg({ ok: false, text });
      return text;
    } finally {
      setBusy(false);
      reload();   // show how things stand now, whatever happened
    }
  };
  return { busy, msg, clear: () => setMsg(null), run, reload };
}
type Change = ReturnType<typeof useChange>;

function Said({ msg }: { msg: Change["msg"] }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (msg) ref.current?.focus(); }, [msg]);
  return msg && <p ref={ref} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>;
}

const NEW = "new";
/** Someone else saved the same record while this form was open. */
const Newer = () => <p className="notice-plain">Someone else changed this while you had it open. Saving puts your version in place of theirs. To see theirs, cancel and open it again.</p>;

/** What still needs fixing before a form can be saved. */
function Problems({ list }: { list: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (list.length) ref.current?.focus(); }, [list]);
  return list.length > 0 && (
    <div ref={ref} tabIndex={-1} className="error" role="alert">
      <p className="dp-tight">Fix {list.length === 1 ? "this" : "these"} and save again:</p>
      <ul className="plain-list">{list.map((p) => <li key={p}>{p}</li>)}</ul>
    </div>
  );
}

function Ask({ text, yes, busy, onYes, onNo, children }: { text: string; yes: string; busy: boolean; onYes: () => void; onNo: () => void; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="notice-plain" ref={ref} tabIndex={-1} role="group" aria-label={yes}>
      <p className="dp-tight">{text}</p>
      {children}
      <div className="row-actions">
        <button type="button" className={yesClass(yes)} disabled={busy} onClick={onYes}>{busy ? "Saving…" : yes}</button>
        <button type="button" className="link-btn" onClick={onNo}>Cancel</button>
      </div>
    </div>
  );
}

// ── where the money goes ─────────────────────────────────────────────────────

function Funds() {
  const { data: d, err, reload, retry } = useData(getFunds, "donor-funds", { keep: true, text: donorPagesError });
  const [edit, setEdit] = useState<string | null>(null);
  const change = useChange(reload);
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  // The record as it stands now, so a second try after someone else's change goes through.
  const editing = d.reports.find((r) => r.id === edit) ?? null, form = edit === NEW || editing !== null;
  const live = d.reports.filter((r) => r.status === "Published"), drafts = d.reports.filter((r) => r.status === "Draft");
  const save = async (r: StaffReport | null, v: ReportInput) => {
    const bad = await change.run(() => saveReport(r, v), "Saved as a draft. Donors don't see it until you publish it.");
    if (!bad) setEdit(null);
    return bad;
  };
  const rows = (list: StaffReport[]) => <ul className="dp-list">{list.map((r) => <li key={r.id}><Report r={r} change={change} onEdit={() => { change.clear(); setEdit(r.id); }} /></li>)}</ul>;
  return (
    <>
      {err && <LoadError err={err} retry={retry} />}
      <Said msg={form ? null : change.msg} />
      {form
        ? <ReportForm key={edit} r={editing} onSave={save} onCancel={() => setEdit(null)} />
        : <button type="button" className="btn-red" onClick={() => { change.clear(); setEdit(NEW); }}>Add figures</button>}
      <Section id="dp-live" title="Donors see these" count={live.length} hint="Newest first. To change one, take it down, change it and publish it again.">
        {live.length === 0 ? <p className="empty">Nothing yet. The page tells donors the figures are being prepared and points them to WCF&rsquo;s public tax returns.</p> : rows(live)}
      </Section>
      <Section id="dp-draft" title="Drafts" count={drafts.length} hint="Donors can&rsquo;t see drafts.">
        {drafts.length === 0 ? <p className="empty">No drafts.</p> : rows(drafts)}
      </Section>
    </>
  );
}

function Report({ r, change, onEdit }: { r: StaffReport; change: Change; onEdit: () => void }) {
  const [ask, setAsk] = useState<"publish" | "takedown" | "remove" | null>(null);
  const [approval, setApproval] = useState("");
  const [short, setShort] = useState(false);
  const id = useId(), box = useRef<HTMLInputElement>(null);
  const live = r.status === "Published", name = <span className="sr-only"> {r.period}</span>;
  const go = async (work: () => Promise<unknown>, done: string) => { if (!(await change.run(work, done))) setAsk(null); };
  const publish = () => {
    const bad = oneLine(approval).length < FUND_MAX.approvalMin;
    setShort(bad);
    if (bad) box.current?.focus();
    else void go(() => publishReport(r, approval), `Donors can read the ${r.period} figures now.`);
  };
  return (
    <>
      <h3 className="dp-name">{r.period} <span className="dp-amount">{money(totalOf(r))} spent</span></h3>
      <p className="row-meta">
        {live ? <>Published{r.publishedBy && ` by ${r.publishedBy}`}{r.publishedAt && `, ${etTime(r.publishedAt)}`}. </> : r.publishedAt ? "Taken down. Donors read it before. " : "Never published. "}
        From: {r.source}
      </p>
      {live && r.approval && <p className="row-meta">Approval: {r.approval}</p>}
      <details className="dp-preview">
        <summary>See it as donors do<span className="sr-only">: {r.period}</span></summary>
        <div className="panel"><FundUse r={r} level={3} /></div>
      </details>
      {ask === "publish" ? (
        <Ask text={`Donors will read the ${r.period} figures from now on. Look at them above first.`} yes="Publish to donors" busy={change.busy} onNo={() => { setAsk(null); setShort(false); }} onYes={publish}>
          <div className="field">
            <label htmlFor={id}>Who approved these figures, and when</label>
            <input ref={box} id={id} value={approval} maxLength={FUND_MAX.approval} aria-invalid={short || undefined} aria-describedby={short ? `${id}-e ${id}-h` : `${id}-h`} onChange={(e) => setApproval(e.target.value)} />
            {short && <span className="error" id={`${id}-e`} role="alert">Say who approved the figures and when, like &ldquo;Board treasurer, December 1&rdquo;.</span>}
            <span className="hint" id={`${id}-h`}>Kept in Salesforce with the figures. Donors don&rsquo;t see it.</span>
          </div>
        </Ask>
      ) : ask === "takedown" ? (
        <Ask text={`Donors will stop seeing the ${r.period} figures. They stay here as a draft.`} yes="Take down" busy={change.busy} onNo={() => setAsk(null)}
          onYes={() => void go(() => takeDownReport(r), `The ${r.period} figures are off the donor page.`)} />
      ) : ask === "remove" ? (
        <Ask text={`Delete the ${r.period} draft? This can't be undone.`} yes="Delete draft" busy={change.busy} onNo={() => setAsk(null)}
          onYes={() => void go(() => removeReport(r), `The ${r.period} draft is deleted.`)} />
      ) : (
        <div className="row-actions">
          {live ? <button type="button" className="btn-line" onClick={() => setAsk("takedown")}>Take down{name}</button> : (
            <>
              <button type="button" className="btn-line" onClick={() => setAsk("publish")}>Publish{name}</button>
              <button type="button" className="btn-line" onClick={onEdit}>Edit{name}</button>
              {!r.publishedAt && <button type="button" className="btn-line" onClick={() => setAsk("remove")}>Delete{name}</button>}
            </>
          )}
        </div>
      )}
    </>
  );
}

type TypedLine = { key: number; label: string; amount: string };
type TypedPart = { amount: string; text: string; lines: TypedLine[] };
const typed = (n: number | null | undefined) => (n === null || n === undefined ? "" : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));

function ReportForm({ r, onSave, onCancel }: { r: StaffReport | null; onSave: (r: StaffReport | null, v: ReportInput) => Promise<string | null>; onCancel: () => void }) {
  const uid = useId();
  const f = (n: string) => `${uid}-${n}`;
  const [v, setV] = useState({ period: r?.period ?? "", starts: r?.starts ?? "", ends: r?.ends ?? "", source: r?.source ?? "", link: r?.link ?? "" });
  const nextKey = useRef(1);
  const [parts, setParts] = useState<Record<Part, TypedPart>>(() => Object.fromEntries(PARTS.map((part) => {
    const p = r?.parts.find((x) => x.part === part);
    return [part, { amount: typed(p?.amount), text: p?.text ?? "", lines: (p?.lines ?? []).map((l) => ({ key: nextKey.current++, label: l.label, amount: typed(l.amount) })) }];
  })) as Record<Part, TypedPart>);
  const set = (k: keyof typeof v, x: string) => setV((o) => ({ ...o, [k]: x }));
  const setPart = (part: Part, x: Partial<TypedPart>) => setParts((o) => ({ ...o, [part]: { ...o[part], ...x } }));
  const [opened] = useState(r?.version);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => top.current?.focus(), []);

  // An amount that can't be read becomes NaN, which the check below words for the right group.
  const amount = (s: string) => readMoney(s) ?? NaN;
  const read = (): FundReport => ({
    period: oneLine(v.period), starts: v.starts || null, ends: v.ends || null, source: oneLine(v.source), link: v.link.trim() || null,
    parts: PARTS.map((part) => ({
      part, amount: amount(parts[part].amount), text: prose(parts[part].text) || null,
      lines: parts[part].lines.filter((l) => l.label.trim() || l.amount.trim()).map((l) => ({ label: oneLine(l.label), amount: amount(l.amount) })),
    })),
  });
  const sums = PARTS.map((part) => readMoney(parts[part].amount) ?? 0), total = sums.reduce((a, b) => a + b, 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next = read(), bad = reportProblems(next);
    setProblems(bad);
    if (bad.length) return;
    setBusy(true);
    const why = await onSave(r, next);
    setBusy(false);
    if (why) setProblems([why]);
  };
  return (
    <form className="panel ev-form dp-form" noValidate onSubmit={(e) => void submit(e)} aria-labelledby={f("h")}>
      <div className="panel-head"><h2 id={f("h")} ref={top} tabIndex={-1}>{r ? `Change ${r.period}` : "Add figures"}</h2></div>
      <p className="hint">
        Use figures that are already final, such as WCF&rsquo;s filed Form 990 or its financial statements, and get them approved before you publish. QuickBooks doesn&rsquo;t split spending by program yet, so
        don&rsquo;t give an amount for one program unless the accountant worked it out.
      </p>
      <Problems list={problems} />
      {r && opened !== r.version && <Newer />}
      <div className="dp-fields">
        <div className="field">
          <label htmlFor={f("period")}>Period</label>
          <input id={f("period")} value={v.period} maxLength={FUND_MAX.period} placeholder="2025" onChange={(e) => set("period", e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("starts")}>First day</label>
          <input id={f("starts")} type="date" value={v.starts} onChange={(e) => set("starts", e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("ends")}>Last day</label>
          <input id={f("ends")} type="date" value={v.ends} min={v.starts || undefined} onChange={(e) => set("ends", e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("source")}>Where the figures come from</label>
          <input id={f("source")} value={v.source} maxLength={FUND_MAX.source} placeholder="WCF's 2025 Form 990" onChange={(e) => set("source", e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("link")}>Link to it <span className="hint-inline">(optional)</span></label>
          <input id={f("link")} type="url" inputMode="url" value={v.link} maxLength={FUND_MAX.link} placeholder="https://" onChange={(e) => set("link", e.target.value)} />
        </div>
      </div>
      {PARTS.map((part, i) => (
        <fieldset key={part}>
          <legend>{PART_NAME[part]}</legend>
          <div className="field dp-money">
            <label htmlFor={f(`${part}-a`)}>Spent, in dollars</label>
            <input id={f(`${part}-a`)} inputMode="decimal" value={parts[part].amount} onChange={(e) => setPart(part, { amount: e.target.value })} aria-describedby={f(`${part}-s`)} />
            <span className="hint" id={f(`${part}-s`)}>{total > 0 ? `${percentOf(sums[i], total)} of everything spent` : "Use 0 if there was none."}</span>
          </div>
          <div className="field">
            <label htmlFor={f(`${part}-t`)}>In a sentence or two, what it paid for <span className="hint-inline">(optional)</span></label>
            <textarea id={f(`${part}-t`)} rows={2} value={parts[part].text} maxLength={FUND_MAX.text} placeholder={PART_MEANS[part]} onChange={(e) => setPart(part, { text: e.target.value })} />
          </div>
          <Lines part={part} p={parts[part]} id={f(part)} onChange={(lines) => setPart(part, { lines })} newKey={() => nextKey.current++} />
        </fieldset>
      ))}
      <p><strong>Total: {money(Math.round(total * 100) / 100)}</strong></p>
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save draft"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function Lines({ part, p, id, onChange, newKey }: { part: Part; p: TypedPart; id: string; onChange: (l: TypedLine[]) => void; newKey: () => number }) {
  const add = useRef<HTMLButtonElement>(null);
  const [fresh, setFresh] = useState(0);
  const put = (key: number, x: Partial<TypedLine>) => onChange(p.lines.map((l) => (l.key === key ? { ...l, ...x } : l)));
  return (
    <div role="group" aria-labelledby={`${id}-l`}>
      <p className="dp-tight" id={`${id}-l`}><strong>The biggest things inside it</strong> <span className="hint-inline">(optional)</span></p>
      <p className="hint">Whatever you leave out shows as &ldquo;Everything else&rdquo;.</p>
      {p.lines.length > 0 && (
        <ul className="dp-lines">
          {p.lines.map((l, i) => (
            <li key={l.key}>
              <input aria-label={`${PART_NAME[part]}, line ${i + 1}: what it paid for`} placeholder="Dog food and vet care" value={l.label} maxLength={FUND_MAX.label} autoFocus={l.key === fresh} onChange={(e) => put(l.key, { label: e.target.value })} />
              <input aria-label={`${PART_NAME[part]}, line ${i + 1}: amount in dollars`} placeholder="Amount" inputMode="decimal" value={l.amount} onChange={(e) => put(l.key, { amount: e.target.value })} />
              <button type="button" className="btn-line" onClick={() => { onChange(p.lines.filter((x) => x.key !== l.key)); add.current?.focus(); }}>Remove<span className="sr-only"> line {i + 1}</span></button>
            </li>
          ))}
        </ul>
      )}
      {p.lines.length < FUND_MAX.lines && (
        <button ref={add} type="button" className="btn-line" onClick={() => { const key = newKey(); setFresh(key); onChange([...p.lines, { key, label: "", amount: "" }]); }}>Add a line<span className="sr-only"> to {PART_NAME[part]}</span></button>
      )}
    </div>
  );
}

// ── sponsorships ─────────────────────────────────────────────────────────────

const KIND: Record<Kind, string> = { Dog: "A dog", Program: "A program", Event: "An event", Item: "Something WCF needs" };
const TAG: Record<Kind, string> = { Dog: "Dog", Program: "Program", Event: "Event", Item: "Item" };

function Sponsors() {
  const { data: d, err, reload, retry } = useData(getSponsors, "donor-sponsors", { keep: true, text: donorPagesError });
  const [edit, setEdit] = useState<string | null>(null);
  const change = useChange(reload);
  if (!d) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const editing = d.listings.find((l) => l.id === edit) ?? null, form = edit === NEW || editing !== null;
  const by = (s: StaffListing["status"]) => d.listings.filter((l) => l.status === s);
  const save = async (l: StaffListing | null, v: ListingInput) => {
    const bad = await change.run(() => saveListing(l, v), l?.status === "Open" ? "Saved. Donors see the change now." : "Saved. Donors don't see it until you open it.");
    if (!bad) setEdit(null);
    return bad;
  };
  const rows = (list: StaffListing[]) => <ul className="dp-list">{list.map((l) => <li key={l.id}><Listing l={l} change={change} onEdit={() => { change.clear(); setEdit(l.id); }} /></li>)}</ul>;
  const off = !d.forms.dog && !d.forms.other ? "a sponsorship" : !d.forms.dog ? "a sponsorship for a dog" : !d.forms.other ? "a sponsorship for a program, an event or an item" : null;
  return (
    <>
      {err && <LoadError err={err} retry={retry} />}
      <Said msg={form ? null : change.msg} />
      {off && <p className="notice-plain">WCF&rsquo;s donation form can&rsquo;t take {off} yet. Until it can, donors get a button that emails WCF instead.</p>}
      {form
        ? <ListingForm key={edit} l={editing} d={d} onSave={save} onCancel={() => setEdit(null)} />
        : <button type="button" className="btn-red" onClick={() => { change.clear(); setEdit(NEW); }}>Add something to sponsor</button>}
      <Section id="dp-open" title="Open to donors" count={by("Open").length} hint="Newest first.">
        {by("Open").length === 0 ? <p className="empty">Nothing is open. The page tells donors that new ones will show there.</p> : rows(by("Open"))}
      </Section>
      <Section id="dp-sdraft" title="Drafts" count={by("Draft").length} hint="Donors can&rsquo;t see drafts.">
        {by("Draft").length === 0 ? <p className="empty">No drafts.</p> : rows(by("Draft"))}
      </Section>
      <Section id="dp-closed" title="Closed" count={by("Closed").length} hint="Only the people who gave still see these, with any news you add.">
        {by("Closed").length === 0 ? <p className="empty">None.</p> : rows(by("Closed"))}
      </Section>
    </>
  );
}

function Listing({ l, change, onEdit }: { l: StaffListing; change: Change; onEdit: () => void }) {
  const [ask, setAsk] = useState<"open" | "close" | "photo" | "media" | null>(null);
  // Goes in the picture's address, so a new picture isn't mistaken for the last one.
  const [v, setV] = useState(() => Date.now());
  const name = <span className="sr-only"> {l.title}</span>;
  const go = async (work: () => Promise<unknown>, done: string) => { if (!(await change.run(work, done))) { setAsk(null); setV(Date.now()); } };
  const what = l.dogName && l.dogName !== l.title ? `Dog: ${l.dogName}. ` : l.eventName && l.eventName !== l.title ? `Event: ${l.eventName}. ` : "";
  const seen = asDonorsSee(l);
  return (
    <>
      <h3 className="dp-name">{l.title} <span className="tag">{TAG[l.kind]}</span> <span className="dp-amount">{money(l.raised)}{l.goal !== null && ` of ${money(l.goal)}`}</span></h3>
      <p className="row-meta">{what}Code {l.code}.{l.status === "Open" && l.openedAt && ` Opened ${shortDate(l.openedAt)}${l.openedBy ? ` by ${l.openedBy}` : ""}.`}{l.other ? ` Includes ${money(l.other)} in checks and cash.` : ""}</p>
      {l.status === "Open" && l.stopped && <p className="notice-plain">{STOPPED[l.stopped]}</p>}
      <details className="dp-preview">
        <summary>See it as donors do<span className="sr-only">: {l.title}</span></summary>
        <div className="panel"><SponsorCard l={seen.l} photo={l.photo ? photoUrl(l, v) : null} media={listingMedia(l)} closed={seen.closed} /></div>
      </details>
      {ask === "open" ? (
        <Ask text={`Donors will see ${l.title} and can sponsor it. Once someone gives, what a gift pays for and what happens if plans change can't be changed.`} yes="Open to donors" busy={change.busy} onNo={() => setAsk(null)}
          onYes={() => void go(() => turnListing(l, "open"), `${l.title} is open to donors.`)} />
      ) : ask === "close" ? (
        <Ask text={`Donors will stop seeing ${l.title}, except the people who gave to it. You can open it again later.`} yes="Close it" busy={change.busy} onNo={() => setAsk(null)}
          onYes={() => void go(() => turnListing(l, "close"), `${l.title} is closed.`)} />
      ) : ask === "photo" ? (
        <Photo l={l} busy={change.busy} onCancel={() => setAsk(null)} onSave={(jpeg) => go(() => savePhoto(l, jpeg), `The photo of ${l.title} is saved.`)} onRemove={() => go(() => removePhoto(l), `The photo of ${l.title} is gone.`)} />
      ) : ask === "media" ? (
        <SponsorMedia l={l} onDone={() => setAsk(null)} onChanged={change.reload} />
      ) : (
        <div className="row-actions">
          <button type="button" className="btn-line" onClick={onEdit}>Edit{name}</button>
          <button type="button" className="btn-line" onClick={() => { change.clear(); setAsk("photo"); }}>{l.photo ? "Change main photo" : "Add a main photo"}{name}</button>
          <button type="button" className="btn-line" onClick={() => { change.clear(); setAsk("media"); }}>{l.media.length > 0 ? `Photos and videos (${l.media.length})` : "Add photos and videos"}{name}</button>
          {l.status === "Open" ? <button type="button" className="btn-line" onClick={() => setAsk("close")}>Close{name}</button>
            : <button type="button" className="btn-line" onClick={() => setAsk("open")}>{l.status === "Closed" ? "Open again" : "Open to donors"}{name}</button>}
        </div>
      )}
    </>
  );
}

const PHOTO_TIPS = ["Only the dog, the place or the thing. No people, no uniforms with names, no house numbers or license plates.", "Never a photo with the person a dog may go to, or with a child."];

function Photo({ l, busy, onSave, onRemove, onCancel }: { l: StaffListing; busy: boolean; onSave: (jpeg: Blob) => Promise<void>; onRemove: () => Promise<void>; onCancel: () => void }) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const save = async () => {
    if (!picked) return;
    const made = await toJpeg(picked.bmp, picked.frame, 960);
    if (!made) return setProblem("That picture couldn't be used. Choose another photo.");
    setProblem(null);
    await onSave(made.blob);
  };
  return (
    <div className="notice-plain" role="group" aria-label={`Photo of ${l.title}`}>
      <PhotoPicker label={`Photo of ${l.title}`} picked={picked} onPick={setPicked} disabled={busy} tips={PHOTO_TIPS} />
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="row-actions">
        <button type="button" className="btn-red" disabled={busy || !picked} onClick={() => void save()}>{busy ? "Saving…" : "Save photo"}</button>
        {l.photo && <button type="button" className="btn-line" disabled={busy} onClick={() => void onRemove()}>Remove photo</button>}
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

const FALLBACK: Record<Kind, string> = {
  Dog: "WCF uses the gift for the other dogs in the program.",
  Program: "If the program changes, or raises more than it needs, WCF uses the gift for its other programs for veterans and first responders.",
  Event: "If the event can't go ahead, or raises more than it needs, WCF uses the gift for its other events for veterans and first responders.",
  Item: "If WCF can't buy it, or raises more than it needs, WCF uses the gift for its programs.",
};

function ListingForm({ l, d, onSave, onCancel }: { l: StaffListing | null; d: StaffSponsors; onSave: (l: StaffListing | null, v: ListingInput) => Promise<string | null>; onCancel: () => void }) {
  const uid = useId();
  const f = (n: string) => `${uid}-${n}`;
  const locked = l?.locked === true;
  const [v, setV] = useState({
    kind: l?.kind ?? ("Dog" as Kind), title: l?.title ?? "", story: l?.story ?? "", purpose: l?.purpose ?? "", fallback: l ? l.fallback ?? "" : FALLBACK.Dog,
    goal: typed(l?.goal), other: typed(l?.other), ends: l?.ends ?? "", news: l?.news ?? "", dog: l?.dogId ?? "", event: l?.eventId ?? "",
  });
  const set = <K extends keyof typeof v>(k: K, x: (typeof v)[K]) => setV((o) => ({ ...o, [k]: x }));
  const setKind = (kind: Kind) => setV((o) => ({ ...o, kind, fallback: !o.fallback || o.fallback === FALLBACK[o.kind] ? FALLBACK[kind] : o.fallback }));
  const [opened] = useState(l?.version);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => top.current?.focus(), []);
  // The dog or event it already has may have left the list since.
  const dogs = l?.dogId && !d.dogs.some((x) => x.id === l.dogId) ? [{ id: l.dogId, name: l.dogName ?? "This dog" }, ...d.dogs] : d.dogs;
  const events = l?.eventId && !d.events.some((x) => x.id === l.eventId) ? [{ id: l.eventId, name: l.eventName ?? "This event", start: null }, ...d.events] : d.events;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const dollars = (s: string) => (s.trim() ? readMoney(s) ?? NaN : null);
    const next: ListingInput = {
      kind: v.kind, title: oneLine(v.title), story: prose(v.story) || null, purpose: oneLine(v.purpose) || null, fallback: oneLine(v.fallback) || null, goal: dollars(v.goal), other: dollars(v.other),
      ends: v.ends || null, news: prose(v.news) || null, dog: v.kind === "Dog" ? v.dog || null : null, event: v.kind === "Event" ? v.event || null : null,
    };
    const bad = listingProblems(next, l?.status === "Open");
    setProblems(bad);
    if (bad.length) return;
    setBusy(true);
    const why = await onSave(l, next);
    setBusy(false);
    if (why) setProblems([why]);
  };
  return (
    <form className="panel ev-form dp-form" noValidate onSubmit={(e) => void submit(e)} aria-labelledby={f("h")}>
      <div className="panel-head"><h2 id={f("h")} ref={top} tabIndex={-1}>{l ? `Change ${l.title}` : "Add something to sponsor"}</h2></div>
      <Problems list={problems} />
      {l && opened !== l.version && <Newer />}
      {locked && <p className="notice-plain">Someone has given to this, so what it is, what a gift pays for and what happens if plans change stay as donors read them.</p>}
      <div className="dp-fields">
        <div className="field">
          <label htmlFor={f("kind")}>What it is</label>
          <select id={f("kind")} value={v.kind} disabled={locked} onChange={(e) => setKind(e.target.value as Kind)}>{KINDS.map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</select>
        </div>
        {v.kind === "Dog" && (
          <div className="field">
            <label htmlFor={f("dog")}>Dog</label>
            <select id={f("dog")} value={v.dog} disabled={locked} aria-describedby={f("dog-h")} onChange={(e) => { const x = dogs.find((y) => y.id === e.target.value); setV((o) => ({ ...o, dog: e.target.value, title: o.title || !x ? o.title : x.name })); }}>
              <option value="">Choose a dog</option>
              {dogs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <span className="hint" id={f("dog-h")}>Dogs in WCF&rsquo;s care that nobody is matched with. A dog comes off the donor page by itself once someone is.</span>
          </div>
        )}
        {v.kind === "Event" && (
          <div className="field">
            <label htmlFor={f("event")}>Event <span className="hint-inline">(optional)</span></label>
            <select id={f("event")} value={v.event} disabled={locked} aria-describedby={f("event-h")} onChange={(e) => set("event", e.target.value)}>
              <option value="">Not one event in particular</option>
              {events.map((x) => <option key={x.id} value={x.id}>{x.name}{x.start && `, ${shortDate(x.start)}`}</option>)}
            </select>
            <span className="hint" id={f("event-h")}>Upcoming events the app shows. <a className="link-btn" href="/app-events" onClick={onLink}>Change those</a></span>
          </div>
        )}
        <div className="field">
          <label htmlFor={f("title")}>Name donors see</label>
          <input id={f("title")} value={v.title} maxLength={LISTING_MAX.title} onChange={(e) => set("title", e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("goal")}>Goal, in dollars <span className="hint-inline">(optional)</span></label>
          <input id={f("goal")} inputMode="decimal" value={v.goal} aria-describedby={f("goal-h")} onChange={(e) => set("goal", e.target.value)} />
          <span className="hint" id={f("goal-h")}>What it costs. Once gifts reach it, the button goes away.</span>
        </div>
        <div className="field">
          <label htmlFor={f("ends")}>Last day to give <span className="hint-inline">(optional)</span></label>
          <input id={f("ends")} type="date" value={v.ends} onChange={(e) => set("ends", e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor={f("story")}>What it&rsquo;s about</label>
        <textarea id={f("story")} rows={4} value={v.story} maxLength={LISTING_MAX.story} aria-describedby={f("story-h")} onChange={(e) => set("story", e.target.value)} />
        <span className="hint" id={f("story-h")}>Every donor can read this. Never say who a dog may go to, or anything about a person WCF serves.</span>
      </div>
      <div className="field">
        <label htmlFor={f("purpose")}>What a gift pays for</label>
        <input id={f("purpose")} value={v.purpose} maxLength={LISTING_MAX.purpose} disabled={locked} placeholder={v.kind === "Dog" ? "Food, vet care, equipment and training" : v.kind === "Program" ? "Instructors, workbooks and class materials" : ""} onChange={(e) => set("purpose", e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={f("fallback")}>What happens if plans change</label>
        <textarea id={f("fallback")} rows={2} value={v.fallback} maxLength={LISTING_MAX.fallback} disabled={locked} aria-describedby={f("fallback-h")} onChange={(e) => set("fallback", e.target.value)} />
        <span className="hint" id={f("fallback-h")}>Donors read this before they give. WCF has to do what it says here.</span>
      </div>
      <div className="field">
        <label htmlFor={f("news")}>News for donors <span className="hint-inline">(optional)</span></label>
        <textarea id={f("news")} rows={3} value={v.news} maxLength={LISTING_MAX.news} aria-describedby={f("news-h")} onChange={(e) => set("news", e.target.value)} />
        <span className="hint" id={f("news-h")}>Shows with the date you save it. The people who gave keep seeing it after this closes. Once a dog is matched, don&rsquo;t say so.</span>
      </div>
      <div className="field dp-money">
        <label htmlFor={f("other")}>Checks and cash, in dollars <span className="hint-inline">(optional)</span></label>
        <input id={f("other")} inputMode="decimal" value={v.other} aria-describedby={f("other-h")} onChange={(e) => set("other", e.target.value)} />
        <span className="hint" id={f("other-h")}>Gifts for this that didn&rsquo;t come through the website. Website gifts are added by themselves.</span>
      </div>
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : l?.status === "Open" ? "Save changes" : "Save draft"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
