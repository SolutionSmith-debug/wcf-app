import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { GivingYearView } from "../components/GivingYearView";
import { FirstRows } from "../components/FirstRows";
import { DevelopmentHead } from "./DevelopmentPage";
import { PersonLink, Section } from "../components/Section";
import { money, plural } from "../lib/development-api";
import { fullDay, shortDate, timeOfDay, typedAmount } from "../lib/format";
import {
  CANT_EMAIL_TEXT, RULE_MAX, SKIP_REASONS, THANKS_KINDS, THANKS_KIND_TEXT, THANKS_SUBJECT, THANKS_WHENS, TOKEN_ITEM, exact, givingYear, givingYears, historyFile, ruleWhen, yearOf,
  type DonorData, type DonorsData, type FoundDonor, type GiftAnswer, type GiftRecord, type RuleInput, type RulesData, type SkipReason, type ThanksData, type ThanksKind,
  type ThanksRule, type ThanksSettled, type ThanksToDo, type ThanksWhen,
} from "../lib/giving";
import { donorPdf, givingApi, givingErrorText } from "../lib/giving-api";
import { onLink, restate } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { LiveFind, whyFound } from "../components/PersonFind";
import { SavedThankYous, StartFrom, ThanksEmail, WriteTo } from "../components/ThanksWords";
import { useData } from "../lib/useData";
import { useKeepPlace } from "../lib/useKeepPlace";

const FIRST_YEAR = 2024;
type Msg = { ok: boolean; text: string; undo?: () => void } | null;

/** The result of a step. It takes the focus, because the row that was pressed often moves away. */
function Result({ msg, busy }: { msg: Msg; busy?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (msg) ref.current?.focus(); }, [msg]);
  if (!msg) return null;
  return (
    <div ref={ref} tabIndex={-1} role={msg.ok ? "status" : "alert"} className={`${msg.ok ? "notice-ok" : "error"} giving-msg`}>
      <span>{msg.text}</span>
      {msg.undo && <button type="button" className="link-btn" disabled={busy} onClick={msg.undo}>Undo</button>}
    </div>
  );
}

/** Under a list that is cut short: how many are left out, and when they show. */
const Missing = ({ n, these, kind, then }: { n: number; these: string; kind: string; then?: string }) =>
  n > 0 ? <p className="hint">{these} {n.toLocaleString("en-US")} {kind} {n === 1 ? "one isn\u2019t" : "ones aren\u2019t"} listed{then ? `: ${n === 1 ? "it shows" : "they show"} here ${then}` : ""}.</p> : null;

const Sf = ({ href, children }: { href: string | null; children: ReactNode }) =>
  href ? <a className="link-btn" href={href} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> (opens Salesforce)</span></a> : <>{children}</>;
const DonorLink = ({ id, name }: { id: string | null; name: string }) =>
  id ? <a className="link-btn plink" href={`/development/giving/${id}`} onClick={onLink}>{name}</a> : <>{name}</>;

// ── giving histories: every donor of a year ──────────────────────────────────

export function GivingListPage({ year }: { year: number | null }) {
  const now = new Date().getFullYear();
  const y = year ?? now;
  const { data, err, reload, retry } = useData(() => givingApi.donors(y), String(y), { keep: true, text: givingErrorText });
  // Another year: what is on screen stays until the new list arrives, so the year box isn't pulled away from under the person.
  const last = useRef<DonorsData | null>(null);
  if (data) last.current = data;
  const d = data ?? last.current;
  // Once someone has answered one, the list stays on the page when the last one is done, to say so.
  const [answered, setAnswered] = useState(false);
  const [find, setFind] = useState("");
  const id = useId();
  const shown = d?.donors.filter((x) => x.name.toLowerCase().includes(find.trim().toLowerCase())) ?? [];
  return (
    <>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d?.truncated && <p className="notice-plain" role="status">There are more gifts than Salesforce sends at once, so these lists are short.</p>}
      {d && (d.toCheck.length > 0 || answered) && (
        <Section id="giving-check" title="Payments to sort" count={d.toCheck.length + d.missing.toCheck}
          hint="Gift or not? Salesforce saves event tickets as donations too. Donors don’t see these and nobody is thanked until you say. Every year is here, oldest first.">
          <GiftList rows={d.toCheck} who onSaved={() => { setAnswered(true); reload(); }} />
          <Missing n={d.missing.toCheck} these={`These are the oldest ${d.toCheck.length}.`} kind="newer" then="as you sort these" />
        </Section>
      )}
      {d && (
        <Section id="giving-donors" title={`Donors in ${d.year}`} count={d.donors.length + d.missing.donors} hint="Money received, less anything given back and the value of anything the donor got in return.">
          <div className="inline-form giving-pick">
            <label htmlFor={`${id}-y`}>Year</label>
            <select id={`${id}-y`} value={y} onChange={(e) => restate(`/development/giving?year=${e.target.value}`)}>
              {Array.from({ length: Math.max(1, now - FIRST_YEAR + 1) }, (_, k) => now - k).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            {d.donors.length > 0 && (
              <>
                <label htmlFor={`${id}-f`}>Find a donor</label>
                <input id={`${id}-f`} type="search" value={find} autoComplete="off" onChange={(e) => setFind(e.target.value)} />
              </>
            )}
          </div>
          {d.donors.length === 0 ? <p className="empty">No gifts on record for {d.year}.</p> : (
            <>
              <p className="sr-only" role="status">{find.trim() ? `${plural(shown.length, "donor")} found` : ""}</p>
              {shown.length === 0 ? <p className="empty">No donor by that name {d.missing.donors > 0 ? `among the ${d.donors.length} listed for ${d.year}` : `in ${d.year}`}.</p> : (
                <FirstRows rows={shown} what="donors">
                  {(some) => (
                    <table className="dtable giving-table">
                      <thead><tr><th scope="col">Donor</th><th scope="col">Gifts</th><th scope="col" className="fig">Given</th><th scope="col">Giving history</th></tr></thead>
                      <tbody>
                        {some.map((x) => (
                          <tr key={x.id}>
                            <th scope="row" data-label="Donor"><DonorLink id={x.id} name={x.name} />{x.org && <span className="muted small"> · organization</span>}</th>
                            <td data-label="Gifts">{x.gifts}{x.waiting > 0 && <span className="muted small"> · {x.waiting} to sort</span>}</td>
                            <td data-label="Given" className="fig">{money(x.total)}</td>
                            <td data-label="Giving history">{x.gifts > 0
                              ? <a className="link-btn" href={donorPdf(x.id, d.year)} download={historyFile(d.year)}>Download<span className="sr-only"> {d.year} for {x.name} (PDF)</span></a>
                              : <span className="muted">Nothing yet</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </FirstRows>
              )}
              <Missing n={d.missing.donors} these={`These are the ${d.donors.length} who gave the most.`} kind="other" />
            </>
          )}
        </Section>
      )}
    </>
  );
}

const PROBLEM: Record<NonNullable<GiftRecord["problem"]>, string> = {
  no_amount: "No amount in Salesforce. Add it there, and it counts from the next time this page loads.",
  not_paid: "Not paid, so it doesn’t count.", refunded: "Given back, so it doesn’t count.", disputed: "Disputed with the card company, so it doesn’t count.",
  unconfirmed: "The donation form saved it as paid, but Stripe hasn’t confirmed it, so it doesn’t count yet.",
};
const SAID: Record<GiftAnswer, string> = { Gift: "Gift", "Part gift": "Part gift", "Not a gift": "Not a gift" };

/**
 * Payments with what the app takes them to be, and the three answers. who: name the donor on each.
 * Payments to answer one after another: the answer is said here, and the next payment (or the same one, changed) takes the focus.
 */
function GiftList({ rows, who, onSaved }: { rows: GiftRecord[]; who?: boolean; onSaved: () => void }) {
  const [said, setSaid] = useState("");
  const { list, used } = useKeepPlace<HTMLUListElement>(rows);
  return (
    <>
      <div role="status">{said && <p className="ok">{said}</p>}</div>
      {rows.length === 0 ? <p className="empty">Nothing left to answer.</p> : (
        <FirstRows rows={rows} what="payments">
          {(shown) => <ul ref={list} className="gift-list">{shown.map((r, i) => <GiftRow key={`${r.id}-${i}`} r={r} who={who} onSaved={(text) => { setSaid(text); used(i); onSaved(); }} />)}</ul>}
        </FirstRows>
      )}
    </>
  );
}

function GiftRow({ r, who, onSaved }: { r: GiftRecord; who?: boolean; onSaved: (text: string) => void }) {
  const [part, setPart] = useState(false);
  const [value, setValue] = useState(r.value > 0 ? String(r.value) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const change = changing || r.asks;
  const id = useId();
  // The answer is in and the payment came back as it stands now: it can be changed again.
  useEffect(() => {
    if (!busy) return;
    setBusy(false);
    setPart(false);
    setChanging(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);
  const label = `${r.record}, ${r.amount > 0 ? exact(r.amount) : "no amount"}, ${fullDay(r.on)}`;
  const say = async (what: GiftAnswer | "", worth?: number) => {
    setBusy(true);
    setErr(null);
    try {
      await givingApi.answer(r.id, what, worth);
      onSaved(what === "" ? `${r.record}: answer taken back.` : `${r.record}: ${what.toLowerCase()}.`);
    } catch (e) {
      setErr(givingErrorText(e));
      setBusy(false);
    }
  };
  const savePart = (e: FormEvent) => {
    e.preventDefault();
    const n = typedAmount(value);
    if (!Number.isFinite(n) || n <= 0) return setErr("Type what the donor got in return was worth, more than $0.");
    void say("Part gift", n);
  };
  const answers = r.problem === "no_amount" ? (["Not a gift"] as const) : r.goods ? (["Gift", "Not a gift"] as const) : (["Gift", "Part gift", "Not a gift"] as const);
  return (
    <li>
      <h3>
        {who && <DonorLink id={r.donorId} name={r.donor} />}
        <span>{r.goods ? "Donated goods" : r.amount > 0 ? exact(r.amount) : "No amount"}</span>
        {!r.asks && <span className="tag">{r.what ? SAID[r.what] : "Not decided"}{r.answered ? "" : " (auto)"}</span>}
      </h3>
      <p className="row-meta"><Sf href={r.url}>{r.record}</Sf> · {fullDay(r.on)}{r.kind !== "Gift" && <> · {r.kind}</>}{r.campaign && <> · {r.campaign}</>}</p>
      {r.description && <p className="row-meta">{r.description}</p>}
      {r.refunded > 0 && r.problem !== "refunded" && <p className="row-meta">After {exact(r.refunded)} was returned.</p>}
      {r.what === "Part gift" && r.value > 0 && <p className="row-meta">They got {exact(r.value)} worth in return, so {exact(r.amount - r.value)} counts as given.</p>}
      {r.problem && <p className="row-meta">{PROBLEM[r.problem]}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {!change && <button type="button" className="link-btn" onClick={() => setChanging(true)}>Change<span className="sr-only"> what this was: {label}</span></button>}
      {change && !part && (
        <div className="row-actions" role="group" aria-label={`What was this? ${label}`}>
          {answers.map((a) => <button key={a} type="button" className="btn-line" disabled={busy} onClick={() => (a === "Part gift" ? setPart(true) : void say(a))}>{a}</button>)}
          {r.answered && <button type="button" className="link-btn" disabled={busy} onClick={() => void say("")}>Take the answer back</button>}
        </div>
      )}
      {change && part && (
        <form className="inline-form" onSubmit={savePart}>
          <label htmlFor={`${id}-v`}>Value of what they got in return ($)</label>
          <input id={`${id}-v`} className="money" inputMode="decimal" autoComplete="off" autoFocus required value={value} onChange={(e) => setValue(e.target.value)} aria-describedby={`${id}-h`} />
          <button type="submit" className="btn-line" disabled={busy}>Save<span className="sr-only"> part gift: {label}</span></button>
          <button type="button" className="link-btn" onClick={() => { setPart(false); setErr(null); }}>Cancel</button>
          <p className="hint" id={`${id}-h`}>A fair price for the dinner, golf or items. The donor sees this figure, and it comes off their gift.</p>
        </form>
      )}
    </li>
  );
}

// ── one donor ────────────────────────────────────────────────────────────────

export function GivingDonorPage({ id }: { id: string }) {
  const { data: d, err, reload, retry } = useData(() => givingApi.donor(id), id, { keep: true, text: givingErrorText });
  const [msg, setMsg] = useState<Msg>(null);
  /** Each email sent starts a fresh form. */
  const [writes, setWrites] = useState(0);
  const saved = (text: string) => { setMsg({ ok: true, text }); reload(); };
  return (
    <>
      <DevelopmentHead view="giving" title={d ? d.name || "Unknown donor" : "Giving history"} />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <section className="panel" aria-label="Who they are">
            <p className="row-meta">{d.org ? "Organization" : <PersonLink id={d.id} name="Their page in the app" />}{d.url && <> · <Sf href={d.url}>Open in Salesforce</Sf></>}</p>
            {d.address.length > 0 ? <address className="addr">{d.address.map((l, i) => <span key={i}>{l}<br /></span>)}</address> : <p className="hint">No mailing address in Salesforce.</p>}
          </section>
          <Result msg={msg} />
          <DonorYears d={d} />
          <Section id="donor-records" title="Every payment on record" count={d.records.length + d.missing} hint="Newest first. The donor sees gifts and part gifts only. &ldquo;Auto&rdquo; means the app worked it out from the record: change it if that&rsquo;s wrong.">
            {d.records.length === 0 ? <p className="empty">Nothing on record.</p> : <GiftList rows={d.records} onSaved={reload} />}
            <Missing n={d.missing} these={`These are the newest ${d.records.length}.`} kind="older" />
          </Section>
          <Section id="donor-write" title="Write a thank-you email">
            {d.cantEmail ? <p className="empty">{CANT_EMAIL_TEXT[d.cantEmail]}</p>
              : <ThanksEmail key={writes} donor={d.id} name={d.name} firstName={d.firstName} gifts={d.thankable} onChanged={reload} onSent={() => { setWrites((n) => n + 1); saved(`Your email to ${d.name} is on its way.`); }} />}
          </Section>
          <AddThanks donor={d.id} name={d.name} onAdded={saved} />
        </>
      )}
    </>
  );
}

function DonorYears({ d }: { d: DonorData }) {
  const years = givingYears(d.gifts);
  if (years.length === 0) return <p className="notice-plain">Nothing here counts as a gift yet, so there is no giving history to download.</p>;
  return (
    <>
      {years.map((n) => {
        const y = givingYear(d.gifts, n);
        return (
          <section key={n} className="panel" aria-labelledby={`y-${n}`}>
            <div className="panel-head"><h2 id={`y-${n}`}>{n}{n === yearOf(d.today) ? " so far" : ""}: {exact(y.total)}</h2></div>
            <GivingYearView y={y} you={false} />
            <p className="row-actions"><a className="btn-line" href={donorPdf(d.id, n)} download={historyFile(n)}>Download {n}<span className="sr-only"> giving history for {d.name} (PDF)</span></a></p>
          </section>
        );
      })}
    </>
  );
}

function AddThanks({ donor, name, onAdded }: { donor: string; name: string; onAdded: (text: string) => void }) {
  const [kind, setKind] = useState<"Gift to mail" | "Personal thank-you">("Personal thank-you");
  const [item, setItem] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  const add = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await givingApi.add(donor, kind, item);
      setItem("");
      onAdded(`Added to the thank-you list for ${name}.`);
    } catch (x) {
      setErr(givingErrorText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id="donor-thank" title="Add a thank-you" >
      <p className="hint">Adds them to Thank-yous for someone to do. <a className="link-btn" href="/development/thank-yous" onClick={onLink}>Open Thank-yous</a></p>
      <form className="stack rule-form" onSubmit={(e) => void add(e)}>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="field">
          <label htmlFor={`${id}-k`}>What</label>
          <select id={`${id}-k`} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="Personal thank-you">Personal thank-you (a call or a note)</option>
            <option value="Gift to mail">{THANKS_KIND_TEXT["Gift to mail"]}</option>
          </select>
        </div>
        {kind === "Gift to mail" && (
          <div className="field">
            <label htmlFor={`${id}-i`}>Item</label>
            <input id={`${id}-i`} required maxLength={RULE_MAX.item} autoComplete="off" value={item} onChange={(e) => setItem(e.target.value)} />
          </div>
        )}
        <button type="submit" className="btn-line" disabled={busy}>Add to the list</button>
      </form>
    </Section>
  );
}

// ── the thank-you list ───────────────────────────────────────────────────────

export function ThankYousPage() {
  const { data, err, reload, retry } = useData(() => givingApi.thanks(), "thanks", { keep: true, text: givingErrorText });
  const [fresh, setFresh] = useState<ThanksData | null>(null);
  useEffect(() => setFresh(null), [data]);
  const d = fresh ?? data;
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  const step = async (work: () => Promise<ThanksData>, text: string, undo?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      setFresh(await work());
      setMsg({ ok: true, text, undo: undo ? () => void step(() => givingApi.undo(undo), "Put back on the list.") : undefined });
    } catch (e) {
      setMsg({ ok: false, text: givingErrorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const sent: Sent = (now, text) => { setFresh(now); setMsg({ ok: true, text }); };
  const mail = d?.toDo.filter((t) => t.kind === "Gift to mail") ?? [], own = d?.toDo.filter((t) => t.kind !== "Gift to mail") ?? [];
  const pack = new Map<string, number>(), held = mail.filter(toFix).length;
  for (const t of mail) if (t.item && !toFix(t)) pack.set(t.item, (pack.get(t.item) ?? 0) + 1);
  return (
    <>
      <p className="fresh">
        {d && <>Updated {timeOfDay(d.asOf)}. </>}New ones are added each morning from the rules below.{" "}
        <button type="button" className="link-btn" onClick={() => { setMsg(null); reload(); }}>Refresh</button>
      </p>
      <Result msg={msg} busy={busy} />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <ThankDonor toDo={d.toDo} sent={sent} />
          <Section id="thanks-mail" title="Thank-you items to mail" count={mail.length + d.missing.mail}>
            {mail.length === 0 ? <Nobody missing={d.missing.mail} text="Nothing to mail." /> : (
              <>
                <p>
                  {pack.size > 0 && <>To pack: {[...pack].map(([item, n]) => `${n} × ${item}`).join(", ")}. </>}
                  {held > 0 && <>{pack.size > 0 ? `${held} more ${held === 1 ? "needs" : "need"}` : held === 1 ? "This one needs" : "These need"} a look before mailing.</>}
                </p>
                <ul className="gift-list">{mail.map((t) => <ToDo key={t.id} t={t} busy={busy} step={step} sent={sent} />)}</ul>
                <Missing n={d.missing.mail} these={`These are the ${mail.length} that have waited longest.`} kind="newer" then="as these are done" />
              </>
            )}
          </Section>
          <Section id="thanks-own" title="Personal thank-yous" count={own.length + d.missing.own} hint="A call, a handwritten note, or an email you write here. Automatic emails that couldn’t go by themselves land here too.">
            {own.length === 0 ? <Nobody missing={d.missing.own} text="Nobody waiting." /> : (
              <>
                <ul className="gift-list">{own.map((t) => <ToDo key={t.id} t={t} busy={busy} step={step} sent={sent} />)}</ul>
                <Missing n={d.missing.own} these={`These are the ${own.length} that have waited longest.`} kind="newer" then="as these are done" />
              </>
            )}
          </Section>
          <Section id="thanks-settled" title={`Last ${d.settledDays} days`} count={d.settled.length + d.missing.settled}>
            {d.settled.length === 0 ? <p className="empty">Nothing sent or skipped lately.</p> : <Settled rows={d.settled} busy={busy} step={step} />}
            <Missing n={d.missing.settled} these={`These are the latest ${d.settled.length}.`} kind="older" />
          </Section>
        </>
      )}
      {!err && <SavedThankYous />}
      {!err && <Rules />}
    </>
  );
}

/** Find anyone who gave and write to them. The gift they are thanked for, its amount and its date come from their record. */
function ThankDonor({ toDo, sent }: { toDo: ThanksToDo[]; sent: Sent }) {
  const [who, setWho] = useState<FoundDonor | null>(null);
  /** Each email sent starts a fresh search. */
  const [done, setDone] = useState(0);
  const id = useId();
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (who) head.current?.focus(); }, [who]);
  const back = () => { setWho(null); setTimeout(() => document.getElementById(`${id}-q`)?.focus()); };
  return (
    <Section id="thanks-find" title="Thank a donor" hint="Find someone who gave and write to them. The gift, its amount and its date are filled in from their record.">
      {who && (
        <>
          <h3 ref={head} tabIndex={-1} className="note-look">Write to {who.name}</h3>
          <WriteTo key={who.id} donor={who.id} name={who.name} onCancel={back} onSent={(now) => { setWho(null); setDone((n) => n + 1); sent(now, `Your email to ${who.name} is on its way.`); }} />
        </>
      )}
      {/* What was found stays while someone writes, for when they cancel. */}
      <div hidden={who !== null}>
        <LiveFind key={done} id={`${id}-q`} label="Find a donor" named="Find a donor to thank" none="Only people and organizations with a payment in Salesforce are here." rowClass="donor-found"
          ask={givingApi.find} who={["donor", "donors"]}>
          {(p, name) => (
            <>
              <div>
                <p className="donor-name"><a className="link-btn plink" href={`/development/giving/${p.id}`} onClick={onLink}>{name}</a>{p.org && <span className="muted small">organization</span>}</p>
                <p className="row-meta">{[lastGift(p), whyFound(p), p.place].filter(Boolean).join(" · ")}</p>
                {p.cantEmail && p.cantEmail !== "no_gift" && <p className="row-meta">{p.org ? "Organizations aren\u2019t emailed from here. Open it to add a personal thank-you." : CANT_EMAIL_TEXT[p.cantEmail]}</p>}
                {toDo.some((t) => t.donorId === p.id) && <p className="row-meta">Waiting to be thanked, in the lists below.</p>}
              </div>
              {!p.cantEmail && <button type="button" className="btn-line" onClick={() => setWho(p)}>Write a thank-you<span className="sr-only"> to {p.name}</span></button>}
            </>
          )}
        </LiveFind>
      </div>
    </Section>
  );
}

/** "Last gift $250.00, January 1, 2026", or why there is none to name. */
const lastGift = (p: FoundDonor): string => (p.last ? `Last gift: ${p.last.goods ? "donated goods" : exact(p.last.amount)}, ${fullDay(p.last.on)}`
  : p.waiting > 0 ? `No gift yet: ${plural(p.waiting, "payment")} to sort first` : "No gift to name in an email");

/** An empty list. Both lists share one answer, so older thank-yous in the other can leave no room for these. */
const Nobody = ({ missing: n, text }: { missing: number; text: string }) => (
  <p className="empty">{n === 0 ? text : `${n.toLocaleString("en-US")} waiting, behind older thank-yous in the other list. ${n === 1 ? "It shows" : "They show"} here as those are done.`}</p>
);

type Step = (work: () => Promise<ThanksData>, text: string, undo?: string) => Promise<void>;

type Sent = (now: ThanksData, text: string) => void;

/** Something to put right before this one is done: the gift may not count any more, or there is nowhere to mail it. */
const toFix = (t: ThanksToDo): boolean => t.warning || (t.kind === "Gift to mail" && t.address.length === 0);

function ToDo({ t, busy, step, sent }: { t: ThanksToDo; busy: boolean; step: Step; sent: Sent }) {
  const [skipping, setSkipping] = useState(false);
  const [writing, setWriting] = useState(false);
  const [reason, setReason] = useState<SkipReason>("Already thanked");
  const [tracking, setTracking] = useState("");
  const id = useId();
  const mail = t.kind === "Gift to mail", noAddress = mail && t.address.length === 0;
  // The fix leads until it is done, or someone says to go ahead without it.
  const [anyway, setAnyway] = useState(false);
  const fix = toFix(t) && !anyway;
  return (
    <li>
      <h3><DonorLink id={t.donorId} name={t.donor} />{mail && t.item && <span>{t.item}</span>}</h3>
      {t.warning && <p className="field-error">Check first: this gift was given back, or no longer counts as a gift.</p>}
      {noAddress && <p className="field-error">No mailing address in Salesforce. Add it there, then refresh this page.</p>}
      <p className="row-meta">
        {[t.reason, t.giftOn && `received ${fullDay(t.giftOn)}`, `on the list since ${shortDate(t.on)}`].filter(Boolean).join(" · ")}
      </p>
      {t.problem && <p className="row-meta">{t.failed ? "The email didn’t go: " : ""}{t.problem}</p>}
      {mail && !noAddress && (
        <address className="addr">{t.org && t.attention && <>{t.attention}<br /></>}{t.donor}<br />{t.address.map((l, i) => <span key={i}>{l}<br /></span>)}</address>
      )}
      {!mail && t.attention && <p className="row-meta">Contact: {t.attention}</p>}
      {/* The keys matter: without them React turns this Skip button into the other form's Skip while it is being clicked, and skips without asking why. */}
      {!skipping && fix && (
        <div className="row-actions">
          {t.donorId && <a className="btn-line" href={`/development/giving/${t.donorId}`} onClick={onLink}>{t.warning ? "Check the gift" : "Open the donor"}<span className="sr-only">: {t.donor}</span></a>}
          <button type="button" className="link-btn" disabled={busy} onClick={() => setSkipping(true)}>Skip<span className="sr-only"> {t.donor}</span></button>
          <button type="button" className="link-btn" disabled={busy} onClick={() => setAnyway(true)}>{mail ? "Mail it anyway" : "Thank them anyway"}<span className="sr-only">: {t.donor}</span></button>
        </div>
      )}
      {!mail && t.cantEmail && !t.problem && <p className="row-meta">{CANT_EMAIL_TEXT[t.cantEmail]}</p>}
      {writing && t.donorId && (
        <WriteTo donor={t.donorId} thanks={t.id} name={t.org && t.attention ? t.attention : t.donor} known={t} onCancel={() => setWriting(false)}
          first={(gifts) => (t.giftId ? Math.max(gifts.findIndex((g) => g.id === t.giftId && g.on === t.giftOn), gifts.findIndex((g) => g.id === t.giftId)) : t.byHand ? 0 : -1)}
          onSent={(now) => sent(now, `Your email to ${t.org && t.attention ? t.attention : t.donor} is on its way.`)} />
      )}
      {!skipping && !writing && !fix && (
        <form key="do" className="inline-form" onSubmit={(e) => { e.preventDefault(); void step(() => givingApi.done(t.id, mail ? tracking : ""), mail ? `Marked mailed to ${t.donor}.` : `${t.donor} marked thanked.`, t.id); }}>
          {mail && (
            <>
              <label htmlFor={`${id}-t`}>Tracking <span className="muted">(if any)</span></label>
              <input id={`${id}-t`} maxLength={60} autoComplete="off" value={tracking} onChange={(e) => setTracking(e.target.value)} />
            </>
          )}
          {!mail && !t.cantEmail && t.donorId && <button type="button" className="btn-line" disabled={busy} onClick={() => setWriting(true)}>Write an email<span className="sr-only"> to {t.donor}</span></button>}
          <button type="submit" className="btn-line" disabled={busy}>{mail ? "Mark mailed" : "Mark thanked"}<span className="sr-only">: {t.donor}</span></button>
          <button type="button" className="link-btn" disabled={busy} onClick={() => setSkipping(true)}>Skip<span className="sr-only"> {t.donor}</span></button>
        </form>
      )}
      {skipping && (
        <form key="skip" className="inline-form" onSubmit={(e) => { e.preventDefault(); void step(() => givingApi.skip(t.id, reason), `Skipped ${t.donor}.`, t.id); }}>
          <label htmlFor={`${id}-r`}>Why skip it?</label>
          <select id={`${id}-r`} autoFocus value={reason} onChange={(e) => setReason(e.target.value as SkipReason)}>{SKIP_REASONS.map((r) => <option key={r}>{r}</option>)}</select>
          <button type="submit" className="btn-line" disabled={busy}>Skip<span className="sr-only"> {t.donor}</span></button>
          <button type="button" className="link-btn" onClick={() => setSkipping(false)}>Cancel</button>
        </form>
      )}
    </li>
  );
}

function Settled({ rows, busy, step }: { rows: ThanksSettled[]; busy: boolean; step: Step }) {
  return (
    <table className="dtable">
      <thead><tr><th scope="col">Donor</th><th scope="col">What</th><th scope="col">For</th><th scope="col">How it ended</th></tr></thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id}>
            <th scope="row" data-label="Donor"><DonorLink id={t.donorId} name={t.donor} /></th>
            <td data-label="What">{t.item ?? THANKS_KIND_TEXT[t.kind]}{t.subject && <span className="muted small"> · {t.subject}</span>}</td>
            <td data-label="For">{t.reason}</td>
            <td data-label="How it ended">
              {t.skipped ? "Skipped" : t.kind === "Email" ? "Emailed" : t.kind === "Gift to mail" ? "Mailed" : "Thanked"}
              {t.doneOn && ` ${shortDate(t.doneOn)}`}{t.doneBy && ` by ${t.doneBy}`}{t.skipped && `: ${(t.skipReason ?? "Other").toLowerCase()}`}{t.tracking && ` · ${t.tracking}`}
              {(t.skipped || t.kind !== "Email") && <button type="button" className="link-btn" disabled={busy} onClick={() => void step(() => givingApi.undo(t.id), `${t.donor} is back on the list.`)}>Undo<span className="sr-only">: {t.donor}</span></button>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ── the rules ────────────────────────────────────────────────────────────────

const BLANK: RuleInput = { name: "", kind: "Gift to mail", when: "One gift", minimum: 0, item: "", itemCost: null, subject: "", message: "", active: false };
const KIND_TEXT: Record<ThanksKind, string> = { "Gift to mail": "Mail them something", Email: "Send an email by itself", "Personal thank-you": "Put a call or note on the list" };
const WHEN_TEXT: Record<ThanksWhen, string> = { "First gift": "Their first gift", "One gift": "One gift of at least", "Year total": "Their gifts in a calendar year add up to" };
/** The daily job marks each rule it looked at. More than this many hours without it means the job isn't running. */
const JOB_LATE_HOURS = 30;

function late(r: ThanksRule): boolean {
  const last = r.checkedAt ?? r.since;
  return r.active && last !== null && Date.now() - Date.parse(last) > JOB_LATE_HOURS * 3_600_000;
}

/** The rules in one line, for the folded panel. */
function rulesState(rules: ThanksRule[]): string {
  const on = rules.filter((r) => r.active).length;
  if (rules.some(late)) return "The daily check hasn\u2019t run since yesterday. Open this to see what to do.";
  return on === 0 ? "No rule is on, so nothing goes out by itself." : `${plural(on, "rule")} on, ${rules.length - on} off.`;
}

function Rules() {
  const { data, err, retry } = useData(() => givingApi.rules(), "rules", { text: givingErrorText });
  const [fresh, setFresh] = useState<RulesData | null>(null);
  const d = fresh ?? data;
  const [edit, setEdit] = useState<RuleInput | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const saved = (x: RulesData, text: string) => { setFresh(x); setEdit(null); setMsg({ ok: true, text }); };
  return (
    <Section id="thanks-rules" title="Automatic thank-yous" fold={d ? rulesState(d.rules) : err ? "Couldn\u2019t be read just now." : "Loading…"}
      hint="Each rule looks at new gifts once a day. A payment made by card on the website already gets a receipt that says thank you, so it never gets a second email for the same gift.">
      <Result msg={msg} />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d?.rules.some(late) && <p className="field-error">The daily check hasn&rsquo;t run since yesterday, so new gifts aren&rsquo;t being thanked. Ask a Salesforce admin to look at the scheduled job &ldquo;WCF Donor Thank-Yous&rdquo;.</p>}
      {d && d.rules.length === 0 && <p className="empty">No rules yet, so nothing goes out by itself.</p>}
      {d && d.rules.length > 0 && (
        <ul className="gift-list">
          {d.rules.map((r) => (
            <li key={r.id}>
              <h3>{r.name}<span className="tag">{r.active ? "On" : "Off"}</span></h3>
              <p className="row-meta">
                {ruleWhen(r)} · {r.kind === "Gift to mail" ? `mail: ${r.item}${r.itemCost !== null ? ` (costs WCF ${exact(r.itemCost)})` : ""}` : r.kind === "Email" ? `email: ${r.subject ?? THANKS_SUBJECT}` : "a call or note"}
                {r.active && r.since && <> · for gifts since {shortDate(r.since)}</>}
              </p>
              {d.canChange && edit?.id !== r.id && <button type="button" className="link-btn" onClick={() => { setMsg(null); setEdit({ ...r, item: r.item ?? "", subject: r.subject ?? "", message: r.message ?? "" }); }}>Change<span className="sr-only"> {r.name}</span></button>}
              {edit?.id === r.id && <RuleForm start={edit} year={yearOf(d.today)} onSaved={saved} onCancel={() => setEdit(null)} />}
            </li>
          ))}
        </ul>
      )}
      {d?.canChange && !edit && <button type="button" className="btn-line" onClick={() => { setMsg(null); setEdit(BLANK); }}>Add a rule</button>}
      {d?.canChange && edit && !edit.id && <RuleForm start={edit} year={yearOf(d.today)} onSaved={saved} onCancel={() => setEdit(null)} />}
      {d && !d.canChange && <p className="hint">Only a super admin can change these.</p>}
    </Section>
  );
}

const dollars = (s: string): number | null => (s.trim() === "" ? null : typedAmount(s));

function RuleForm({ start, year, onSaved, onCancel }: { start: RuleInput; year: number; onSaved: (d: RulesData, text: string) => void; onCancel: () => void }) {
  const [r, setR] = useState({ ...start, item: start.item ?? "", subject: start.subject ?? "", message: start.message ?? "", minimum: start.minimum ? String(start.minimum) : "", itemCost: start.itemCost === null ? "" : String(start.itemCost) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const id = useId();
  const set = <K extends keyof typeof r>(k: K, v: (typeof r)[K]) => setR((x) => ({ ...x, [k]: v }));
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await work();
    } catch (e) {
      setMsg({ ok: false, text: givingErrorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const minimum = dollars(r.minimum) ?? 0, itemCost = dollars(r.itemCost);
    if (!Number.isFinite(minimum) || (itemCost !== null && !Number.isFinite(itemCost))) return setMsg({ ok: false, text: "Type amounts as numbers, like 250." });
    void run(async () => {
      const x: RuleInput = { ...(start.id ? { id: start.id } : {}), name: r.name, kind: r.kind, when: r.when, minimum, item: r.item, itemCost, subject: r.subject, message: r.message, active: r.active };
      onSaved(await givingApi.saveRule(x), `${r.name}: saved, and it is ${r.active ? "on" : "off"}.`);
    });
  };
  const token = TOKEN_ITEM[year];
  return (
    <form className="stack rule-form" onSubmit={save} aria-label={start.id ? `Change ${start.name}` : "Add a rule"}>
      <Result msg={msg} />
      <div className="field">
        <label htmlFor={`${id}-n`}>Name of this rule</label>
        <input id={`${id}-n`} required maxLength={RULE_MAX.name} autoComplete="off" value={r.name} onChange={(e) => set("name", e.target.value)} />
        <p className="hint">Only staff see it.</p>
      </div>
      <div className="field">
        <label htmlFor={`${id}-w`}>When</label>
        <select id={`${id}-w`} value={r.when} onChange={(e) => set("when", e.target.value as ThanksWhen)}>{THANKS_WHENS.map((w) => <option key={w} value={w}>{WHEN_TEXT[w]}</option>)}</select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-m`}>{r.when === "First gift" ? "Smallest first gift that counts ($)" : "Amount ($)"}{r.when !== "Year total" && <span className="muted"> (blank for any)</span>}</label>
        <input id={`${id}-m`} className="short" inputMode="decimal" autoComplete="off" required={r.when === "Year total"} value={r.minimum} onChange={(e) => set("minimum", e.target.value)} />
        <p className="hint">If a gift reaches more than one rule of the same kind, only the highest one is used.</p>
      </div>
      <div className="field">
        <label htmlFor={`${id}-k`}>What happens</label>
        <select id={`${id}-k`} value={r.kind} onChange={(e) => set("kind", e.target.value as ThanksKind)}>{THANKS_KINDS.map((k) => <option key={k} value={k}>{KIND_TEXT[k]}</option>)}</select>
      </div>
      {r.kind === "Gift to mail" && (
        <>
          <div className="field">
            <label htmlFor={`${id}-i`}>What to mail</label>
            <input id={`${id}-i`} required maxLength={RULE_MAX.item} autoComplete="off" value={r.item} onChange={(e) => set("item", e.target.value)} />
            <p className="hint">Keep it a surprise. If WCF promises an item for giving, its value comes off what the donor can deduct, and the receipts that say nothing was given in return would be wrong.</p>
          </div>
          <div className="field">
            <label htmlFor={`${id}-c`}>What it costs WCF ($) <span className="muted">(if you know)</span></label>
            <input id={`${id}-c`} className="short" inputMode="decimal" autoComplete="off" value={r.itemCost} onChange={(e) => set("itemCost", e.target.value)} />
            {token && <p className="hint">For {year}, the IRS treats an item with WCF&rsquo;s name or logo that costs {exact(token.cost)} or less as too small to matter, for gifts of {exact(token.gift)} or more.</p>}
          </div>
        </>
      )}
      {r.kind === "Email" && (
        <>
          <StartFrom words={r} onPick={(w) => setR((x) => ({ ...x, ...w }))} hint="Copies its words here. Changing the saved one later doesn’t change this rule." />
          <div className="field">
            <label htmlFor={`${id}-s`}>Subject <span className="muted">(blank for the usual one)</span></label>
            <input id={`${id}-s`} maxLength={RULE_MAX.subject} autoComplete="off" placeholder={THANKS_SUBJECT} value={r.subject} onChange={(e) => set("subject", e.target.value)} />
          </div>
        </>
      )}
      {r.kind === "Email" && (
        <div className="field">
          <label htmlFor={`${id}-t`}>Message</label>
          <textarea id={`${id}-t`} rows={6} required maxLength={RULE_MAX.message} value={r.message} onChange={(e) => set("message", e.target.value)} />
          <p className="hint">
            Starts &ldquo;Dear&rdquo; and their first name, and is signed Warriors Choice Foundation. {r.when === "Year total" ? "It thanks them for the year and lists no amounts." : "The gift’s date and amount and the tax wording are added under your message."}
          </p>
          <button type="button" className="btn-line" disabled={busy || !r.message.trim()} onClick={() => void run(async () => { await givingApi.sample(r.when, r.subject, r.message); setMsg({ ok: true, text: "A sample is on its way to your own email address." }); })}>Send me a sample</button>
        </div>
      )}
      <div className="field">
        <label className="check"><input type="checkbox" checked={r.active} onChange={(e) => set("active", e.target.checked)} /> {start.active ? "On" : "On, for gifts from today forward"}</label>
        {start.active && r.active && <p className="hint">If you change when it applies, the amount or what happens, it starts again with gifts from today forward.</p>}
      </div>
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>Save rule</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
