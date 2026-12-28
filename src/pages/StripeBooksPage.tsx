import { useState } from "react";
import { plural } from "../lib/development-api";
import { fullDay, timeOfDay } from "../lib/format";
import type { LastRun, LeftOver, StripeBooks, Trouble } from "../lib/stripe-books";
import { stripeBooksApi, stripeBooksErrorText } from "../lib/stripe-books-api";
import { LoadError } from "../components/LoadError";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { useKeepPlace } from "../lib/useKeepPlace";
import { Connect, Connection, cameBack } from "../components/BooksConnection";
import { FirstRows } from "../components/FirstRows";
import { Section } from "../components/Section";

type On = Extract<StripeBooks, { state: "on" }>;

const TROUBLE: Record<Trouble, string> = {
  lapsed: "QuickBooks no longer accepts this app's connection, so the run didn't finish. It has to be connected again.",
  quickbooks: "QuickBooks didn't answer, so the run didn't finish. The next one picks up where this one left off.",
  stripe: "Stripe didn't answer properly, so the run didn't finish. The next one picks up where this one left off.",
  setup: "The accounts to use in QuickBooks aren't set up right for this app, so nothing can be added. Someone has to correct the app's settings.",
};

/** Finances, Stripe to QuickBooks: how far the books are and what nobody could place. Super admins for spending only. */
export function StripeBooksView() {
  const [said, setSaid] = useState(() => cameBack("the practice company"));
  const { data: first, err, retry } = useData<StripeBooks>(stripeBooksApi.read, "stripe-books", { text: stripeBooksErrorText });
  const [newer, setNewer] = useState<StripeBooks | null>(null);
  const d = newer ?? first;
  const change = (x: StripeBooks) => { setSaid(undefined); setNewer(x); };
  return (
    <>
      {said && <p className={said.ok ? "notice-plain" : "error"} role="status">{said.text}</p>}
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d?.state === "off" && (
        <Section id="sb-off" title="Card payments">
          <p>This isn&rsquo;t switched on yet. Once it is, the app reads WCF&rsquo;s Stripe payments each day and adds them to QuickBooks, sorted into gifts, puppy program gifts, service dog application fees, store sales and events.</p>
        </Section>
      )}
      {d?.state === "connect" && d.real && (
        <Section id="sb-connect" title="Card payments">
          <p>{d.lapsed ? "QuickBooks no longer accepts this app’s connection to WCF’s books, so nothing is being added." : "WCF’s QuickBooks isn’t connected, so nothing is being added."} It is connected on the Spending page. The days missed are added once it is back.</p>
          <div className="row-actions"><a className="go" href="/finance/spending" onClick={onLink}>Open Spending</a></div>
        </Section>
      )}
      {d?.state === "connect" && !d.real && (
        <Section id="sb-connect" title="Card payments">
          <p>{d.lapsed ? "QuickBooks no longer accepts this connection, so nothing is being added." : "The practice company isn’t connected yet, so nothing is being added."} Connecting opens Intuit&rsquo;s own page. Sign in there and pick a practice company.</p>
          <p className="hint">This connection is apart from the one on the Spending page, which only reads. It can&rsquo;t reach WCF&rsquo;s real books.</p>
          <Connect label={d.lapsed ? "Connect the practice company again" : "Connect the practice company"} ask={stripeBooksApi.connect} />
        </Section>
      )}
      {d?.state === "on" && <Working d={d} onChange={change} />}
    </>
  );
}

function Working({ d, onChange }: { d: On; onChange: (d: StripeBooks) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  // What happened with one payment is said in the list, where the person is working, not up by the run.
  const [sorted, setSorted] = useState("");
  const [stuck, setStuck] = useState<{ payment: string; text: string } | null>(null);
  const { list, used } = useKeepPlace<HTMLUListElement>(d);
  const start = () => { setBusy(true); setErr(null); setSaid(""); setSorted(""); setStuck(null); };
  const run = async () => {
    start();
    try { onChange(await stripeBooksApi.run()); setSaid("Finished."); } catch (e) { setErr(stripeBooksErrorText(e)); }
    setBusy(false);
  };
  const done = async (x: LeftOver, i: number) => {
    start();
    try {
      const next = await stripeBooksApi.done(x);
      used(i);
      onChange(next);
      setSorted(`The payment from ${fullDay(x.day)} is off the list.`);
    } catch (e) { setStuck({ payment: x.payment, text: stripeBooksErrorText(e) }); }
    setBusy(false);
  };
  return (
    <>
      {d.real
        ? <p className="notice-plain">Everything here goes into WCF&rsquo;s real books, the QuickBooks company {d.company}. It starts with payments from November 20, 2026. Earlier ones were entered by hand.</p>
        : <p className="notice-plain">This is a practice run. Everything here goes to {d.company}, a practice company, and not to WCF&rsquo;s real books.</p>}
      <Section id="sb-state" title="Where the books are">
        <p>{d.through ? <>Card payments are in QuickBooks through <b>{fullDay(d.through)}</b>.</> : "No card payments are in QuickBooks yet."} Each day is added the morning after it ends.</p>
        {d.last && <Last run={d.last} />}
        <div className="row-actions">
          <button type="button" className="btn-line" disabled={busy} onClick={() => void run()}>{busy ? "Working…" : "Add days up to yesterday now"}</button>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <p role="status">{said}</p>
      </Section>
      <Section id="sb-left" title="Payments to sort by hand" count={d.unsorted.length}
        hint="The app couldn’t tell what these were for. Each one is in QuickBooks under the account for payments nobody has sorted. Look it up in Stripe, move it to the right account in QuickBooks, then mark it here.">
        <div role="status">{sorted && <p className="ok">{sorted}</p>}</div>
        {d.unsorted.length === 0 ? <p className="empty">Nothing to sort.</p> : (
          <FirstRows rows={d.unsorted} what="payments">
            {(shown) => (
              <ul ref={list} className="rows act-end">
                {shown.map((x, i) => <Left key={`${x.day} ${x.payment}`} x={x} stripe={d.stripe} busy={busy} err={stuck?.payment === x.payment ? stuck.text : null} onDone={() => void done(x, i)} />)}
              </ul>
            )}
          </FirstRows>
        )}
      </Section>
      <Section id="sb-notes" title="How it works" fold="Each day becomes one entry in QuickBooks.">
        <ul className="fin-notes">
          <li>An entry holds what came in by kind, what was given back, and Stripe&rsquo;s fees.</li>
          <li>Store orders are paid through Stripe, so they are already counted here.</li>
          <li>A payout from Stripe is a move between two WCF accounts, not new income. In the bank feed, match it to the transfer instead of adding it. If it arrives before the transfer does, leave it until the next morning.</li>
          <li>The app never changes or deletes anything in QuickBooks, and it never sends a donor&rsquo;s or buyer&rsquo;s name there.</li>
        </ul>
      </Section>
      {!d.real && <Connection id="sb-link" title="Practice connection" disconnect={async () => onChange(await stripeBooksApi.disconnect())} onEnded={() => undefined}>
        <p>Connected to <b>{d.company}</b>. This is apart from the connection on the Spending page, which only reads.</p>
      </Connection>}
    </>
  );
}

function Last({ run }: { run: LastRun }) {
  const when = `${fullDay(new Date(run.at).toLocaleDateString("en-CA"))} at ${timeOfDay(run.at)}`;
  return (
    <>
      <p>Last run {when}: {run.added ? `${plural(run.added, "day")} added` : "no new days added"}.</p>
      {run.trouble && <p className="error">{TROUBLE[run.trouble]}</p>}
      {run.stopped && <p className="error">It stopped at {fullDay(run.stopped.day)}. Reason: {run.stopped.why}. Nothing from that day on is in QuickBooks until this is put right.</p>}
      {run.agrees === true && <p>QuickBooks and Stripe agree on how much is waiting in Stripe.</p>}
      {run.agrees === false && <p className="error">QuickBooks and Stripe don&rsquo;t agree on how much is waiting in Stripe. Someone may have changed an entry in QuickBooks.</p>}
    </>
  );
}

function Left({ x, stripe, busy, err, onDone }: { x: LeftOver; stripe: string; busy: boolean; err: string | null; onDone: () => void }) {
  const day = fullDay(x.day);
  return (
    <li>
      <b>{day}</b> <span>{x.why}.</span>
      <a className="link-btn" href={`${stripe}${x.payment}`} target="_blank" rel="noopener noreferrer" aria-label={`Open in Stripe, payment from ${day}, in a new tab`}>Open in Stripe</a>
      <button type="button" className="btn-line rec" disabled={busy} onClick={onDone} aria-label={`Mark as sorted, payment from ${day}`}>Mark as sorted</button>
      {err && <p className="error" role="alert">{err}</p>}
    </li>
  );
}
