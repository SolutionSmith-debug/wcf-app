import "../styles/store.css";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { STORE_STEPS, type StoreData, type StoreOrder, type StoreStep } from "../lib/store";
import { Section } from "../components/Section";
import { ShopTabs } from "../components/ShopTabs";

const SHIPSTATION = "https://ship15.shipstation.com/";
const STEP: Record<StoreStep, { title: string; hint: string; none: string }> = {
  print: { title: "To print", hint: "Paid orders with ornaments that nobody has marked printed.", none: "Nothing to print." },
  ship: {
    title: "Ready to ship",
    hint: "Printed, or nothing to print. Make the label in ShipStation and mark it shipped there: the order moves to Shipped here and the customer gets their tracking email.",
    none: "Nothing waiting to ship.",
  },
  payment: { title: "Waiting for payment", hint: "WooCommerce is holding these until they are paid. Don't ship them yet.", none: "No orders waiting for payment." },
  shipped: { title: "Shipped", hint: "", none: "Nothing shipped lately." },
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Store orders: the website shop's orders from paid, to printed, to shipped. WCF Store Orders permission set only. */
export function StorePage() {
  const { data, err, reload, retry } = useData<StoreData>(() => api.storeOrders(), "store", { keep: true });
  const d = err ? null : data;
  const [msg, setMsg] = useState<{ ok: boolean; text: string; undo?: StoreOrder } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const msgRef = useRef<HTMLDivElement>(null);

  // The button that was pressed moves away with its order, so the result takes the focus.
  useEffect(() => { if (msg) msgRef.current?.focus(); }, [msg]);

  const mark = async (o: StoreOrder, printed: boolean) => {
    setBusy(o.id);
    setMsg(null);
    try {
      const { order } = await api.markPrinted(o.id, printed);
      setMsg({ ok: true, text: printed ? `Order #${o.number} marked printed.` : `Order #${o.number} is back in To print.`, undo: printed ? order : undefined });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>Store orders</h1>
        <p className="fresh">
          Website shop orders, from paid to shipped.{d && <> Updated {timeOfDay(d.asOf)}.</>}{" "}
          <button type="button" className="link-btn" onClick={() => { setMsg(null); reload(); }}>Refresh</button>
        </p>
      </div>
      <ShopTabs tab="orders" />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {msg && (
        <div ref={msgRef} tabIndex={-1} role="status" className={msg.ok ? "notice-ok store-msg" : "error store-msg"}>
          <span>{msg.text}</span>
          {msg.undo && <button type="button" className="link-btn" disabled={busy !== null} onClick={() => mark(msg.undo!, false)}>Undo</button>}
        </div>
      )}
      {d && !d.configured && <p className="notice-plain">The website shop isn&rsquo;t connected yet. A website administrator makes its key in WooCommerce, under WCF App Link.</p>}
      {d && d.configured && !d.available && <p className="error" role="alert">The website shop didn&rsquo;t answer. Try Refresh in a minute. If it keeps happening, check that WCF App Link is on in WooCommerce.</p>}
      {d && d.available && <Orders d={d} busy={busy} mark={mark} />}
    </>
  );
}

function Orders({ d, busy, mark }: { d: StoreData; busy: number | null; mark: (o: StoreOrder, printed: boolean) => void }) {
  const at = (s: StoreStep) => d.orders.filter((o) => o.step === s);
  return (
    <>
      <nav aria-label="Orders by step">
        <ul className="stage-bar store-bar">
          {STORE_STEPS.map((s) => (
            <li key={s} className={s === "shipped" ? "closed" : undefined}>
              <span className="stage-count">{at(s).length}</span>
              <a className="stage-name" href={`#store-${s}`}>{STEP[s].title}</a>
              {s === "shipped" && <span className="small muted">last {d.shippedDays} days</span>}
            </li>
          ))}
        </ul>
      </nav>
      {d.truncated && <p className="notice-plain" role="status">There are more orders than the shop sends at once. Open WooCommerce for the rest.</p>}
      {d.printList.length > 0 && (
        <Section id="store-list" title="Print list" hint="Every ornament still to print, added up across paid orders.">
          <table className="dtable">
            <thead><tr><th scope="col">Print</th><th scope="col">Ornament</th><th scope="col">For orders</th></tr></thead>
            <tbody>
              {d.printList.map((r) => (
                <tr key={`${r.name}|${r.options}`}>
                  <td data-label="Print" className="store-qty">{r.quantity}</td>
                  <th scope="row" data-label="Ornament">{r.name}{r.options && <span className="muted small"> · {r.options}</span>}</th>
                  <td data-label="For orders">{r.orders.map((n) => `#${n}`).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
      {STORE_STEPS.map((s) => (
        <Section key={s} id={`store-${s}`} title={STEP[s].title} count={at(s).length} hint={STEP[s].hint || undefined}>
          {s === "ship" && at(s).length > 0 && <p><a className="go" href={SHIPSTATION} target="_blank" rel="noopener noreferrer">Open ShipStation<span className="sr-only"> (new tab)</span></a></p>}
          {at(s).length === 0 ? <p className="empty">{STEP[s].none}</p> : (
            <ul className="store-orders">{at(s).map((o) => <Order key={o.id} o={o} busy={busy === o.id} mark={mark} />)}</ul>
          )}
        </Section>
      ))}
    </>
  );
}

const placed = (n: number) => (n === 0 ? "less than a day ago" : n === 1 ? "1 day ago" : `${n} days ago`);

function Order({ o, busy, mark }: { o: StoreOrder; busy: boolean; mark: (o: StoreOrder, printed: boolean) => void }) {
  const open = o.step !== "shipped";
  return (
    <li>
      <h3>
        Order #{o.number}
        {o.late && <span className="tag-overdue">Waiting {plural(o.days, "day")}</span>}
        {o.missing && <span className="tag">Not in ShipStation yet</span>}
      </h3>
      <p className="row-meta">{o.name}{o.place && <> · {o.place}</>}{open && <> · placed {placed(o.days)}</>}{open && o.shipping && <> · {o.shipping}</>}</p>
      <ul className="store-items">
        {o.items.map((i, n) => (
          <li key={n}><strong>{i.quantity} × {i.name}</strong>{i.options && <span className="muted"> · {i.options}</span>}{open && i.print && !o.printedAt && <span className="tag">Print</span>}</li>
        ))}
      </ul>
      {open && o.note && <p className="store-note"><strong>Customer note:</strong> {o.note}</p>}
      <Track o={o} />
      {open && (
        <div className="row-actions">
          {o.toPrint > 0 && !o.printedAt && (
            <button type="button" className={o.step === "print" ? "btn-red" : "btn-line"} disabled={busy} onClick={() => mark(o, true)}>Mark printed<span className="sr-only">, order {o.number}</span></button>
          )}
          {o.toPrint > 0 && o.printedAt && (
            <button type="button" className="btn-line" disabled={busy} onClick={() => mark(o, false)}>Not printed yet<span className="sr-only">, order {o.number}</span></button>
          )}
          {o.url && <a className="btn-line" href={o.url} target="_blank" rel="noopener noreferrer">Open in WooCommerce<span className="sr-only">, order {o.number} (new tab)</span></a>}
        </div>
      )}
    </li>
  );
}

const stamp = (iso: string | null) => (iso ? `${shortDate(iso).replace(/, \d{4}$/, "")}, ${timeOfDay(iso)}` : "");

/** Ordered, printed, shipped: what is done and when. The words carry the state, not only the marks. */
function Track({ o }: { o: StoreOrder }) {
  const steps: { label: string; done: boolean; when: string }[] = [
    { label: o.step === "payment" ? "Ordered, not paid" : "Ordered", done: true, when: stamp(o.placedAt) },
    ...(o.toPrint > 0
      ? [{ label: o.printedAt ? "Printed" : o.step === "shipped" ? "Print not recorded" : "To print", done: o.printedAt !== null, when: stamp(o.printedAt) }]
      : []),
    { label: o.step === "shipped" ? "Shipped" : "Not shipped", done: o.step === "shipped", when: stamp(o.shippedAt) },
  ];
  return (
    <>
      <ol className="store-track" aria-label={`Progress of order ${o.number}`}>
        {steps.map((s) => (
          <li key={s.label} className={s.done ? "done" : undefined}>
            <span className="store-step">{s.label}</span>
            {s.when && <span className="small muted">{s.when}</span>}
          </li>
        ))}
      </ol>
      {o.step === "shipped" && (
        <p className="small">
          {o.tracking.length === 0 ? "No tracking number recorded." : o.tracking.map((t, i) => (
            <span key={t.number}>{i > 0 && ", "}{t.carrier}{" "}
              {t.url ? <a href={t.url} target="_blank" rel="noopener noreferrer">{t.number}<span className="sr-only"> (tracking, new tab)</span></a> : t.number}
            </span>
          ))}
        </p>
      )}
    </>
  );
}
