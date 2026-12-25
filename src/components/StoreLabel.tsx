import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { buyLabel, labelPrices, lookLabel, moveOrder, saveLabel, storeError, voidLabel } from "../lib/store-api";
import { CARRIERS, TRACKING, dollars, goodBox, type Box, type Carrier, type LabelLook, type LabelPrices, type StoreOrder } from "../lib/store";

type Done = (said: string) => void;

/** One order's shipping label: weigh, pick a price, buy, print. Or print or void the one it has. */
export function LabelPanel({ o, changes, onDone, onClose }: { o: StoreOrder; changes: boolean; onDone: Done; onClose: () => void }) {
  const [look, setLook] = useState<LabelLook | null>(null);
  const [err, setErr] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let on = true;
    lookLabel(o.id).then((l) => on && setLook(l), (e) => on && setErr(storeError(e)));
    return () => { on = false; };
  }, [o.id]);
  useEffect(() => box.current?.focus(), []);
  return (
    <div className="store-panel" ref={box} tabIndex={-1} role="group" aria-label={`Shipping label, order ${o.number}`}>
      <h4>Shipping label</h4>
      {err && <p className="error" role="alert">{err}</p>}
      {!look && !err && <p className="empty" role="status">Asking ShipStation…</p>}
      {look?.state === "ready" && <Buy o={o} look={look} onBought={(l) => setLook(l)} />}
      {look?.state === "bought" && <Bought o={o} label={look.label} changes={changes} onDone={onDone} />}
      <div className="row-actions"><button type="button" className="btn-line" onClick={() => (look?.state === "bought" ? onDone(`Order #${o.number} has its label.`) : onClose())}>Close</button></div>
    </div>
  );
}

const shown = (n: number | null | undefined) => (n ? String(n) : "");

function Buy({ o, look, onBought }: { o: StoreOrder; look: Extract<LabelLook, { state: "ready" }>; onBought: (l: LabelLook) => void }) {
  const id = useId();
  const [v, setV] = useState({ pounds: shown(Math.floor((look.box?.ounces ?? 0) / 16)), ounces: shown(Math.round(((look.box?.ounces ?? 0) % 16) * 10) / 10), length: shown(look.box?.length), width: shown(look.box?.width), height: shown(look.box?.height) });
  const [got, setGot] = useState<LabelPrices | null>(null);
  const [pick, setPick] = useState<string>("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<"" | "prices" | "buy">("");
  const priceRef = useRef<HTMLFieldSetElement>(null);
  useEffect(() => { if (got) priceRef.current?.focus(); }, [got]);
  // A changed box needs new prices.
  const set = (x: Partial<typeof v>) => { setV((old) => ({ ...old, ...x })); setGot(null); setPick(""); };

  const read = (): Box | null => {
    const n = (s: string) => (s.trim() === "" ? 0 : Number(s)), side = (s: string) => (s.trim() === "" ? null : Number(s));
    return goodBox({ ounces: Math.round((n(v.pounds) * 16 + n(v.ounces)) * 10) / 10, length: side(v.length), width: side(v.width), height: side(v.height) });
  };
  const prices = async (e: FormEvent) => {
    e.preventDefault();
    const box = read();
    if (!box) return setErr("Type the packed weight, and all three sides of the box in inches or none.");
    setErr(""); setBusy("prices");
    try {
      setGot(await labelPrices(o.id, box));
    } catch (x) {
      setErr(storeError(x));
    } finally {
      setBusy("");
    }
  };
  const chosen = got?.prices.find((p) => p.ref === pick);
  const buy = async () => {
    if (!chosen) return setErr("Pick a service first.");
    setErr(""); setBusy("buy");
    try {
      onBought(await buyLabel(o.id, chosen.ref));
    } catch (x) {
      setErr(storeError(x));
      setBusy("");
    }
  };
  const num = (key: keyof typeof v, label: string) => (
    <div className="field"><label htmlFor={`${id}-${key}`}>{label}</label><input id={`${id}-${key}`} inputMode="decimal" autoComplete="off" value={v[key]} disabled={busy !== ""} onChange={(e) => set({ [key]: e.target.value })} /></div>
  );
  return (
    <>
      {look.asked && <p>The customer picked <strong>{look.asked}</strong>.</p>}
      <form onSubmit={(e) => void prices(e)} noValidate>
        <div className="store-box">{num("pounds", "Pounds")}{num("ounces", "Ounces")}{num("length", "Length (in)")}{num("width", "Width (in)")}{num("height", "Height (in)")}</div>
        {!got && <div className="row-actions"><button type="submit" className="btn-red" disabled={busy !== ""}>{busy === "prices" ? "Getting prices…" : "See prices"}</button></div>}
      </form>
      {err && !got && <p className="error" role="alert">{err}</p>}
      {got && (
        <>
          <fieldset className="field store-prices" ref={priceRef} tabIndex={-1}>
            <legend>Pick a service</legend>
            <div className="radios">
              {got.prices.map((p) => (
                <label key={p.ref}><input type="radio" name={`${id}-p`} checked={pick === p.ref} disabled={busy !== ""} onChange={() => setPick(p.ref)} />{" "}
                  <span><strong>{dollars(p.cents)}</strong> {p.service}{p.days && <span className="muted"> · about {p.days} {p.days === 1 ? "day" : "days"}</span>}{p.insurance > 0 && <span className="muted"> · {dollars(p.insurance)} of it insurance</span>}</span></label>
              ))}
            </div>
          </fieldset>
          <p>Buying uses WCF&rsquo;s postage{got.balance !== null && <> ({dollars(got.balance)} left)</>}. ShipStation then marks the order shipped and the customer gets a tracking email.</p>
          {err && <p className="error" role="alert">{err}</p>}
          <div className="row-actions"><button type="button" className="btn-red" disabled={busy !== ""} onClick={() => void buy()}>{busy === "buy" ? "Buying…" : chosen ? `Buy label, ${dollars(chosen.cents)}` : "Buy label"}</button></div>
        </>
      )}
    </>
  );
}

function Bought({ o, label, changes, onDone }: { o: StoreOrder; label: Extract<LabelLook, { state: "bought" }>["label"]; changes: boolean; onDone: Done }) {
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const carrier = CARRIERS.find((c) => c === label.carrier);
  const act = async (work: () => Promise<string | null>) => {
    setErr(""); setBusy(true);
    try {
      const said = await work();
      if (said !== null) return onDone(said);
    } catch (e) {
      setErr(storeError(e));
    }
    setBusy(false);
  };
  return (
    <>
      <p role="status"><strong>Label bought{label.cents !== null && <> for {dollars(label.cents)}</>}.</strong> {label.service}{label.number && <>, {label.url ? <a href={label.url} target="_blank" rel="noopener noreferrer">{label.number}<span className="sr-only"> (tracking, new tab)</span></a> : label.number}</>}</p>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="row-actions">
        <button type="button" className="btn-red" disabled={busy} onClick={() => void act(async () => { await saveLabel(o.id, o.number); return null; })}>Print label</button>
        {!sure && <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(true)}>Void label</button>}
      </div>
      {sure && (
        <div className="notice-plain">
          <p>Voiding asks the carrier for the postage back and puts the order back in Ready to ship. If the customer already got a tracking email, that number stops working and nobody tells them.</p>
          <div className="row-actions">
            <button type="button" className="btn-stop" disabled={busy} onClick={() => void act(async () => {
              const r = await voidLabel(o.id);
              return `The label for order #${o.number} is voided.${r.reopened ? "" : " The website still shows the order as shipped: change it with Not shipped, or in WooCommerce."}`;
            })}>Void this label</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
          </div>
        </div>
      )}
      {o.step === "ship" && changes && label.number && carrier && (
        <>
          <p>ShipStation tells the website, usually within a few minutes. If this order still isn&rsquo;t under Shipped after that, mark it here. The customer gets the tracking email then.</p>
          <div className="row-actions"><button type="button" className="btn-line" disabled={busy} onClick={() => void act(async () => {
            await moveOrder(o.id, "shipped", { carrier, number: label.number! });
            return `Order #${o.number} is marked shipped.`;
          })}>Mark shipped</button></div>
        </>
      )}
    </>
  );
}

/** Shipped with a label from somewhere else, or handed over. */
export function ShippedForm({ o, onDone, onClose }: { o: StoreOrder; onDone: Done; onClose: () => void }) {
  const id = useId();
  const [how, setHow] = useState<Carrier | "hand">("USPS");
  const [number, setNumber] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const first = useRef<HTMLSelectElement>(null);
  useEffect(() => first.current?.focus(), []);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const n = number.replace(/\s+/g, "");
    if (how !== "hand" && !TRACKING.test(n)) return setErr("Type the tracking number: letters, numbers and dashes.");
    setErr(""); setBusy(true);
    try {
      await moveOrder(o.id, "shipped", how === "hand" ? undefined : { carrier: how, number: n });
      onDone(`Order #${o.number} is marked shipped.`);
    } catch (x) {
      setErr(storeError(x));
      setBusy(false);
    }
  };
  return (
    <form className="store-panel" onSubmit={(e) => void send(e)} noValidate aria-label={`Mark order ${o.number} shipped`}>
      <h4>Mark shipped</h4>
      <p>For a label made somewhere else, or an order handed over. The customer gets the shop&rsquo;s email that it&rsquo;s complete.</p>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="store-box">
        <div className="field"><label htmlFor={`${id}-how`}>How it went</label>
          <select ref={first} id={`${id}-how`} value={how} onChange={(e) => setHow(e.target.value as Carrier | "hand")}>{CARRIERS.map((c) => <option key={c}>{c}</option>)}<option value="hand">Handed over</option></select></div>
        {how !== "hand" && <div className="field store-wide"><label htmlFor={`${id}-n`}>Tracking number</label><input id={`${id}-n`} autoComplete="off" value={number} maxLength={80} onChange={(e) => setNumber(e.target.value)} /></div>}
      </div>
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Mark shipped"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}
