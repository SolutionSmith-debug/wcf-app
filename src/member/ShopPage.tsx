import "../styles/shop.css";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import { CONTACT_EMAIL } from "../legal/links";
import { SHOP_MAX, price, type MemberOffer, type MemberProduct } from "../lib/shop";
import { memberApi, memberError } from "./api";
import { useMemberRead } from "./parts";

type Cart = Record<number, number>;
/** What is in the cart, kept in memory only: it lasts between pages, and goes when the member signs out or closes the page. */
let kept: Cart = {};
export function forgetCart(): void { kept = {}; }

interface Line { offer: MemberOffer; product: MemberProduct; qty: number }
const lineName = (l: Line) => (l.offer.name ? `${l.product.name}, ${l.offer.name}` : l.product.name);

/**
 * "Shop" (Seth, Dec 23 2026: "a store that only our app users can access"). Members pick here and pay on WCF's own
 * website, which gets what they picked and never who they are. The app never sees a card or an address.
 */
export function ShopPage({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.shop, onEnd);
  const [cart, setCartState] = useState<Cart>(kept);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (problem) alert.current?.focus(); }, [problem]);
  const products = r.data?.products;
  const setCart = (c: Cart) => { kept = c; setCartState(c); };

  // Only what the shop still has: something that sold out drops off, and a count is cut to what is left.
  const lines = useMemo<Line[]>(() => (products ?? []).flatMap((product) => product.offers.flatMap((offer) => {
    const qty = Math.min(cart[offer.id] ?? 0, offer.most);
    return qty > 0 ? [{ offer, product, qty }] : [];
  })), [products, cart]);
  const count = lines.reduce((n, l) => n + l.qty, 0), total = lines.reduce((n, l) => n + l.qty * l.offer.price, 0);
  const put = (o: MemberOffer, qty: number, words: string) => { setProblem(null); setCart({ ...cart, [o.id]: qty }); setSaid(words); };

  const checkout = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const { url } = await memberApi.shopCheckout(lines.map((l) => ({ id: l.offer.id, qty: l.qty })));
      if (url) return location.assign(url);   // stays "busy" while the website opens
      setSaid("");
      setProblem("This is sample data, so there is no website to pay on. In the real app, WCF's checkout opens now with these in the cart.");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return onEnd(e.code);
      setProblem(memberError(e));
      if (e instanceof ApiError && e.code === "not_available") r.retry();
    }
    setBusy(false);
  };

  const shop = r.data;
  return (
    <>
      <h1>Shop</h1>
      <p className="lede">A shop for people with a WCF account. You pick things here and pay on WCF&rsquo;s website.</p>
      <p className="sr-only" role="status">{said}</p>
      {!shop && !r.problem && <p className="empty">Loading…</p>}
      {r.problem && <p className="error" role="alert">We can&rsquo;t show the shop right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {shop && !shop.open && <p className="notice-plain">The shop is closed right now. Look again another day.</p>}
      {shop?.open && shop.products.length === 0 && <p className="notice-plain">There&rsquo;s nothing in the shop yet. Look again another day.</p>}
      {shop?.open && shop.products.length > 0 && (
        <>
          <ul className="shop-grid">
            {shop.products.map((p) => <li key={p.id}><Product p={p} cart={cart} add={(o) => put(o, Math.min((cart[o.id] ?? 0) + 1, o.most), `${p.name} is in your cart.`)} /></li>)}
          </ul>
          {count > 0 && (
            <p className="shop-bar"><span>{count} in your cart, {price(total)}</span> <a className="btn-line" href="#cart">Go to cart</a></p>
          )}
          <section className="panel shop-cart" id="cart" aria-labelledby="cart-h" tabIndex={-1}>
            <div className="panel-head"><h2 id="cart-h">Your cart</h2></div>
            {problem && <p ref={alert} tabIndex={-1} className="error" role="alert">{problem}</p>}
            {lines.length === 0 ? <p className="empty">Your cart is empty.</p> : (
              <>
                <ul className="shop-lines">
                  {lines.map((l) => <CartLine key={l.offer.id} l={l} set={(n) => put(l.offer, n, n === 0 ? `${lineName(l)} is out of your cart.` : `${lineName(l)}: ${n} in your cart.`)} />)}
                </ul>
                <p className="shop-total"><span>Total before shipping and tax</span> <strong>{price(total)}</strong></p>
                <button type="button" className="btn-red" disabled={busy} onClick={() => void checkout()}>{busy ? "Opening checkout…" : "Check out on WCF's website"}</button>
                <p className="hint">The website asks where to ship it, adds shipping and any tax, and takes your payment. You have 2 hours to finish once it opens. We don&rsquo;t send it anything about you, only what&rsquo;s in your cart. It replaces anything already in your cart on the website.</p>
              </>
            )}
            <p className="hint">A question about an order? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
          </section>
        </>
      )}
    </>
  );
}

function Product({ p, cart, add }: { p: MemberProduct; cart: Cart; add: (o: MemberOffer) => void }) {
  const id = useId();
  const [pick, setPick] = useState<number>(() => (p.offers.find((o) => o.most > 0) ?? p.offers[0]).id);
  const [broken, setBroken] = useState(false);
  const o = p.offers.find((x) => x.id === pick) ?? p.offers[0];
  const inCart = Math.min(cart[o.id] ?? 0, o.most), full = inCart >= o.most;
  return (
    <article className="shop-card" aria-labelledby={`${id}-n`}>
      {p.picture && !broken ? <img src={p.picture} alt="" width="600" height="600" loading="lazy" decoding="async" onError={() => setBroken(true)} /> : <div className="shop-nopic" aria-hidden="true" />}
      <h2 className="shop-name" id={`${id}-n`}>{p.name}</h2>
      {p.only && <p className="shop-only"><span className="tag">Only in the app</span></p>}
      <p className="shop-price">
        {o.was !== null && <><span className="sr-only">Regular price </span><s>{price(o.was)}</s><span className="sr-only">, now </span> </>}<strong>{price(o.price)}</strong>
      </p>
      {p.text && <p className="shop-text">{p.text}</p>}
      <div className="shop-buy">
        {(p.offers.length > 1 || o.name) && (
          <div className="field">
            <label htmlFor={id}>Choose one<span className="sr-only"> for {p.name}</span></label>
            <select id={id} value={o.id} onChange={(e) => setPick(Number(e.target.value))}>
              {p.offers.map((x) => <option key={x.id} value={x.id}>{x.name}{x.most === 0 ? " (out of stock)" : x.price !== p.offers[0].price ? ` (${price(x.price)})` : ""}</option>)}
            </select>
          </div>
        )}
        {o.most === 0 ? <p className="shop-out">Out of stock</p> : (
          <button type="button" className="btn-line" disabled={full} onClick={() => add(o)}>{full ? "That's the most we can sell you" : inCart > 0 ? "Add another" : "Add to cart"}<span className="sr-only">: {p.name}{o.name && `, ${o.name}`}</span></button>
        )}
        {inCart > 0 && <p className="hint">{inCart} in your cart</p>}
      </div>
    </article>
  );
}

function CartLine({ l, set }: { l: Line; set: (n: number) => void }) {
  const id = useId(), name = lineName(l);
  return (
    <li>
      <span className="shop-line-name">{name}<span className="muted small"> {price(l.offer.price)} each</span></span>
      <label className="sr-only" htmlFor={id}>How many: {name}</label>
      <select id={id} value={l.qty} onChange={(e) => set(Number(e.target.value))}>
        {Array.from({ length: Math.min(l.offer.most, SHOP_MAX.each) }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
      </select>
      <strong className="shop-line-sum">{price(l.qty * l.offer.price)}</strong>
      <button type="button" className="link-btn" onClick={() => { set(0); document.getElementById("cart")?.focus({ preventScroll: true }); }}>Remove<span className="sr-only"> {name}</span></button>
    </li>
  );
}
