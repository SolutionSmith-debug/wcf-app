import "../styles/shop.css";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useFirst } from "../components/FirstRows";
import { Section } from "../components/Section";
import { ShopTabs } from "../components/ShopTabs";
import { timeOfDay } from "../lib/format";
import {
  PLACE, PLACES, SHOP_MAX, canBuy, fromCents, nowPrice, offersOf, price, priceRange, toCents, type OfferChanges, type Place, type ShopChanges, type ShopOffer, type ShopProduct, type ShopProductsData,
} from "../lib/shop";
import { addProduct, getProducts, savePicture, saveProduct, shopError } from "../lib/shop-api";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { wholeJpeg } from "../member/photo-crop";

const SHOWS: [string, string, (p: ShopProduct) => boolean][] = [
  ["all", "All", () => true],
  ["website", "On the website", (p) => p.place === "website" || p.place === "both"],
  ["members", "In the members' shop", (p) => p.place === "members" || p.place === "both"],
  ["hidden", "Hidden", (p) => p.place === "hidden"],
];

/**
 * Shop products (Seth, Dec 23 2026: "build in the regular website and this website shop controls"): every product on
 * WCF's website, where it shows, and its price, stock, words and picture. Shop products role only. The products are the
 * website's own: a save here changes the live shop. Shipping, tax, payments and coupons stay in WooCommerce.
 */
export function ShopProductsPage() {
  const { data, err, reload, retry } = useData<ShopProductsData>(getProducts, "shop-products", { keep: true, text: shopError });
  const d = err ? null : data;
  return (
    <>
      <div className="page-head">
        <h1>Shop products</h1>
        <p className="fresh">
          What WCF sells, on the website and in the members&rsquo; shop.{d && <> Updated {timeOfDay(d.asOf)}.</>}{" "}
          <button type="button" className="link-btn" onClick={reload}>Refresh</button>
        </p>
      </div>
      <ShopTabs tab="products" />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && !d.configured && <p className="notice-plain">Products aren&rsquo;t connected yet. A website administrator makes the key in WooCommerce, under WCF App Shop.</p>}
      {d && d.configured && !d.available && <p className="error" role="alert">The website didn&rsquo;t answer. Try Refresh in a minute. If it keeps happening, check WCF App Shop in WooCommerce.</p>}
      {d?.available && <Products d={d} reload={reload} />}
    </>
  );
}

const NEW = 0;
function Products({ d, reload }: { d: ShopProductsData; reload: () => void }) {
  const [show, setShow] = useState("all");
  const [find, setFind] = useState("");
  const [edit, setEdit] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const said = useRef<HTMLParagraphElement>(null), searchId = useId();
  useEffect(() => { if (msg) said.current?.focus(); }, [msg]);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const test = SHOWS.find(([k]) => k === show)![2];
  const rows = d.products.filter((p) => test(p) && words.every((w) => p.name.toLowerCase().includes(w)));
  const { shown, more } = useFirst(rows, "products");
  const done = (text: string) => { setEdit(null); setMsg(text); reload(); };
  const open = (id: number) => { setMsg(null); setEdit(id); };
  return (
    <>
      {!d.canChange && <p className="notice-plain">You can look, but not change anything yet. A website administrator switches changes on in WooCommerce, under WCF App Shop.</p>}
      {!d.membersOpen && <p className="notice-plain">The members&rsquo; shop is closed. You can set up what goes in it now. Members see it once a website administrator opens it in WooCommerce, under WCF App Shop.</p>}
      {d.truncated && <p className="notice-plain">There are more products than the website sends at once. Open WooCommerce for the rest.</p>}
      {msg && <p ref={said} tabIndex={-1} className="notice-ok" role="status">{msg}</p>}
      {d.canChange && (edit === NEW ? (
        <Section id="shop-new" title="Add a product"><ProductForm p={null} d={d} onDone={done} onCancel={() => setEdit(null)} /></Section>
      ) : <p><button type="button" className="btn-red" onClick={() => open(NEW)}>Add a product</button></p>)}
      <Section id="shop-list" title="Products" count={rows.length}>
        <div className="chips" role="group" aria-label="Which products">
          {SHOWS.map(([k, label, f]) => <button key={k} type="button" className="chip" aria-pressed={show === k} onClick={() => setShow(k)}>{label} ({d.products.filter(f).length})</button>)}
        </div>
        <div className="field shop-find">
          <label htmlFor={searchId}>Find a product</label>
          <input id={searchId} type="search" value={find} autoComplete="off" onChange={(e) => setFind(e.target.value)} />
        </div>
        {rows.length === 0 ? <p className="empty">No products here.</p> : (
          <ul className="shop-rows">
            {shown.map((p) => (
              <li key={p.id}>
                <Row p={p} canChange={d.canChange && edit !== p.id} onEdit={() => open(p.id)} />
                {edit === p.id && <ProductForm p={p} d={d} onDone={done} onCancel={() => setEdit(null)} />}
              </li>
            ))}
          </ul>
        )}
        {more}
      </Section>
      <p className="hint">These are the website&rsquo;s own products, so a change here shows to shoppers right away. Shipping prices, tax, payments and coupons are set in WooCommerce. Products are hidden here, never deleted.</p>
    </>
  );
}

function stockWords(p: ShopProduct): string {
  if (p.kind === "choices") {
    const out = p.choices.filter((c) => !canBuy(c)).length;
    return p.choices.length === 0 ? "No choices set up" : out === 0 ? "All choices in stock" : out === p.choices.length ? "Out of stock" : `${out} of ${p.choices.length} choices out of stock`;
  }
  return p.qty === null ? (p.inStock ? "In stock" : "Out of stock") : p.qty > 0 ? `${p.qty} in stock` : "Out of stock";
}

function Row({ p, canChange, onEdit }: { p: ShopProduct; canChange: boolean; onEdit: () => void }) {
  const [broken, setBroken] = useState(false);
  const prices = offersOf(p).flatMap((o) => nowPrice(o) ?? []);
  const sale = offersOf(p).some((o) => o.sale !== null);
  return (
    <div className="shop-row">
      {p.picture && !broken ? <img src={p.picture} alt="" width="88" height="88" loading="lazy" decoding="async" onError={() => setBroken(true)} /> : <div className="shop-nopic" aria-hidden="true" />}
      <div className="shop-row-words">
        <h3>{p.name}</h3>
        <p className="row-meta"><strong>{priceRange(prices)}</strong>{sale && " on sale"} · {stockWords(p)}</p>
        <p className="row-meta">Shows: {PLACE[p.place].name}</p>
      </div>
      <div className="row-actions">
        {canChange && <button type="button" className="btn-line" onClick={onEdit}>Change<span className="sr-only"> {p.name}</span></button>}
        {p.url && <a className="btn-line" href={p.url} target="_blank" rel="noopener noreferrer">Open in WooCommerce<span className="sr-only">: {p.name} (new tab)</span></a>}
      </div>
    </div>
  );
}

// ── the form ─────────────────────────────────────────────────────────────────

/** Price and stock as typed. count: the shop counts how many are left. */
interface Typed { price: string; sale: string; count: boolean; qty: string; inStock: boolean }
const typed = (o: ShopOffer | null): Typed => ({ price: fromCents(o?.price ?? null), sale: fromCents(o?.sale ?? null), count: (o?.qty ?? null) !== null, qty: String(o?.qty ?? ""), inStock: o?.inStock ?? true });

/** Only what is different from the product, or what is wrong. */
function offerChanges(t: Typed, o: ShopOffer | null, who: string): { set: OfferChanges; bad: string[] } {
  const set: OfferChanges = {}, bad: string[] = [], was = typed(o);
  const regular = toCents(t.price), sale = t.sale.trim() ? toCents(t.sale) : null;
  if (t.price !== was.price) {
    if (regular === null || regular < SHOP_MAX.minCents || regular > SHOP_MAX.cents) bad.push(`${who}: type a price from $0.50 to $5,000, like 24.99.`);
    else set.price = regular;
  }
  if (t.sale !== was.sale) {
    if (t.sale.trim() && (sale === null || sale < SHOP_MAX.minCents)) bad.push(`${who}: type a sale price like 19.99, or leave it empty.`);
    else set.sale = sale;
  }
  if (bad.length === 0 && (set.price !== undefined || typeof set.sale === "number") && sale !== null && regular !== null && sale >= regular) bad.push(`${who}: the sale price has to be lower than the regular price.`);
  if (t.count !== was.count || (t.count && t.qty !== was.qty)) {
    if (!t.count) set.qty = null;
    else if (!/^\d{1,6}$/.test(t.qty.trim()) || Number(t.qty) > SHOP_MAX.qty) bad.push(`${who}: type how many are left, like 12.`);
    else set.qty = Number(t.qty);
  }
  if (!t.count && (t.inStock !== was.inStock || was.count)) set.inStock = t.inStock;
  return { set, bad };
}

function ProductForm({ p, d, onDone, onCancel }: { p: ShopProduct | null; d: ShopProductsData; onDone: (said: string) => void; onCancel: () => void }) {
  const uid = useId(), f = (n: string) => `${uid}-${n}`;
  // The product as it was opened. If it changes meanwhile, the website refuses the save instead of undoing someone's work.
  const [from, setFrom] = useState(p);
  const [v, setV] = useState({ name: p?.name ?? "", text: p?.text ?? "", place: (p?.place ?? "hidden") as Place, ounces: p?.ounces ? String(p.ounces) : "", shipClass: String(p?.shipClass ?? ""), category: p?.categories.length === 1 ? String(p.categories[0]) : "" });
  const [one, setOne] = useState<Typed>(() => typed(p));
  const [each, setEach] = useState<Record<number, Typed>>(() => Object.fromEntries((p?.choices ?? []).map((c) => [c.id, typed(c)])));
  const [photo, setPhoto] = useState<{ base64: string; preview: string } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const top = useRef<HTMLInputElement>(null), errs = useRef<HTMLDivElement>(null);
  useEffect(() => top.current?.focus(), []);
  useEffect(() => { if (problems.length) errs.current?.focus(); }, [problems]);
  const set = (x: Partial<typeof v>) => setV((o) => ({ ...o, ...x }));
  const many = (from?.categories.length ?? 0) > 1;

  const pick = async (file: File | undefined) => {
    setProblems([]);
    if (!file) return setPhoto(null);
    const r = await wholeJpeg(file);
    if (typeof r !== "string") return setPhoto(r);
    setPhoto(null);
    setProblems([r === "cant_open" ? "That picture can't be opened on this device. Choose a JPG or PNG." : r === "too_small" ? "That picture is too small. Choose a bigger one." : r === "too_thin" ? "That picture is too long and thin. Crop it closer to a square." : "That picture is too big. Choose a smaller one."]);
  };

  const read = (): { changes: ShopChanges; bad: string[] } => {
    const changes: ShopChanges = {}, bad: string[] = [];
    const name = v.name.trim(), oz = Number(v.ounces);
    if (!name) bad.push("Give it a name.");
    else if (name !== from?.name) changes.name = name;
    if (v.text.trim() !== (from?.text ?? "")) changes.text = v.text.trim();
    if (v.place !== from?.place) changes.place = v.place;
    if (v.ounces !== (from?.ounces ? String(from.ounces) : "") || !from) {
      if (!v.ounces.trim() || !(oz > 0) || oz > SHOP_MAX.ounces) bad.push("Type the packed weight in ounces, like 7. Shipping prices depend on it.");
      else changes.ounces = oz;
    }
    if (v.shipClass && Number(v.shipClass) !== from?.shipClass) changes.shipClass = Number(v.shipClass);
    else if (!from && !v.shipClass && d.shipClasses.length > 0) bad.push("Pick a package size.");
    if (v.category && !(from?.categories.length === 1 && from.categories[0] === Number(v.category))) changes.category = Number(v.category);
    else if (!from && !v.category) bad.push("Pick a category.");
    if (from?.kind === "choices") {
      const choices = from.choices.flatMap((c) => {
        const r = offerChanges(each[c.id], c, c.name);
        bad.push(...r.bad);
        return Object.keys(r.set).length ? [{ id: c.id, ...r.set }] : [];
      });
      if (choices.length) changes.choices = choices;
    } else {
      const r = offerChanges(one, from, "Price and stock");
      Object.assign(changes, r.set);
      bad.push(...r.bad);
      if (!from && !one.price.trim() && r.bad.length === 0) bad.push("Type a price, like 24.99.");
      if (from && v.place !== "hidden" && !one.price.trim()) bad.push("Give it a price before you show it anywhere.");
    }
    return { changes, bad };
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { changes, bad } = read();
    if (bad.length) return setProblems(bad);
    if (Object.keys(changes).length === 0 && !photo) return setProblems(["Nothing is different yet."]);
    setBusy(true);
    setProblems([]);
    let saved = from;
    try {
      if (Object.keys(changes).length > 0) saved = from ? await saveProduct(from, changes) : await addProduct(changes);
      if (photo && saved) {
        try {
          saved = await savePicture(saved, photo.base64);
        } catch (x) {
          // The rest is saved, so a second try sends the picture alone.
          setFrom(saved);
          setOne(typed(saved));
          setEach(Object.fromEntries(saved.choices.map((c) => [c.id, typed(c)])));
          set({ name: saved.name, text: saved.text });
          setBusy(false);
          return setProblems([`Everything but the picture is saved. ${shopError(x)}`]);
        }
      }
      onDone(from ? `${v.name.trim()} is saved.` : `${v.name.trim()} is added. It shows: ${PLACE[v.place].name}.`);
    } catch (x) {
      setProblems([shopError(x)]);
      setBusy(false);
    }
  };

  return (
    <form className="shop-form" onSubmit={(e) => void submit(e)} noValidate aria-label={from ? `Change ${from.name}` : "Add a product"}>
      {problems.length > 0 && (
        <div ref={errs} tabIndex={-1} className="error" role="alert"><ul className="plain-list">{problems.map((x) => <li key={x}>{x}</li>)}</ul></div>
      )}
      <div className="field"><label htmlFor={f("name")}>Name</label><input ref={top} id={f("name")} value={v.name} maxLength={SHOP_MAX.name} onChange={(e) => set({ name: e.target.value })} /></div>
      <fieldset className="field">
        <legend>Where it shows</legend>
        <div className="radios">
          {PLACES.map((x) => (
            <label key={x}><input type="radio" name={f("place")} checked={v.place === x} onChange={() => set({ place: x })} /> <span><strong>{PLACE[x].name}</strong><br /><span className="muted small">{PLACE[x].what}</span></span></label>
          ))}
        </div>
      </fieldset>
      {from?.kind === "choices"
        ? from.choices.map((c) => <OfferFields key={c.id} title={c.name} t={each[c.id]} set={(t) => setEach((o) => ({ ...o, [c.id]: t }))} />)
        : <OfferFields title="Price and stock" t={one} set={setOne} />}
      <div className="field">
        <label htmlFor={f("text")}>Short description</label>
        {from?.styled ? <p className="hint">This one has formatting, so it&rsquo;s changed in WooCommerce.</p>
          : <textarea id={f("text")} rows={4} value={v.text} maxLength={SHOP_MAX.text} onChange={(e) => set({ text: e.target.value })} />}
      </div>
      <div className="shop-fields">
        {many ? <p className="hint">It&rsquo;s in {from!.categories.length} categories. Change those in WooCommerce.</p> : (
          <div className="field"><label htmlFor={f("cat")}>Category</label>
            <select id={f("cat")} value={v.category} onChange={(e) => set({ category: e.target.value })}>
              <option value="">Pick one</option>{d.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
        )}
        <div className="field"><label htmlFor={f("oz")}>Packed weight, in ounces</label><input id={f("oz")} inputMode="decimal" value={v.ounces} onChange={(e) => set({ ounces: e.target.value })} /></div>
        {d.shipClasses.length > 0 && (
          <div className="field"><label htmlFor={f("ship")}>Package size</label>
            <select id={f("ship")} value={v.shipClass} onChange={(e) => set({ shipClass: e.target.value })}>
              <option value="">Pick one</option>{d.shipClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
        )}
      </div>
      <div className="field">
        <label htmlFor={f("pic")}>{from?.picture ? "New main picture" : "Picture"}</label>
        <input id={f("pic")} type="file" accept="image/*" disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
        {photo && <img className="shop-newpic" src={photo.preview} alt="The picture you picked" />}
      </div>
      {v.place !== "hidden" && v.place !== from?.place && <p className="notice-plain">{v.place === "members" ? "People signed in to the app can buy this as soon as you save." : "Anyone can buy this on the live website as soon as you save."}</p>}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : from ? "Save changes" : "Add product"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function OfferFields({ title, t, set }: { title: string; t: Typed; set: (t: Typed) => void }) {
  const id = useId();
  const regular = toCents(t.price), sale = t.sale.trim() ? toCents(t.sale) : null;
  return (
    <fieldset className="field shop-offer">
      <legend>{title}</legend>
      <div className="shop-fields">
        <div className="field"><label htmlFor={`${id}-p`}>Price ($)</label><input id={`${id}-p`} inputMode="decimal" value={t.price} onChange={(e) => set({ ...t, price: e.target.value })} /></div>
        <div className="field"><label htmlFor={`${id}-s`}>Sale price ($), if any</label><input id={`${id}-s`} inputMode="decimal" value={t.sale} onChange={(e) => set({ ...t, sale: e.target.value })} /></div>
        <div className="field"><label htmlFor={`${id}-k`}>Stock</label>
          <select id={`${id}-k`} value={t.count ? "count" : t.inStock ? "in" : "out"} onChange={(e) => set({ ...t, count: e.target.value === "count", inStock: e.target.value !== "out" })}>
            <option value="in">In stock, not counted</option><option value="count">Count how many are left</option><option value="out">Out of stock</option>
          </select></div>
        {t.count && <div className="field"><label htmlFor={`${id}-q`}>How many are left</label><input id={`${id}-q`} inputMode="numeric" value={t.qty} onChange={(e) => set({ ...t, qty: e.target.value })} /></div>}
      </div>
      {sale !== null && regular !== null && sale < regular && <p className="hint">Shoppers pay {price(sale)} instead of {price(regular)}.</p>}
    </fieldset>
  );
}
