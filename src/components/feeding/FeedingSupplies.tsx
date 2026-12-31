import { useState, type FormEvent } from "react";
import { money, todayEt } from "../../lib/format";
import {
  BLANK_PRODUCT, DOGS_MAX, FIRST_SUPPLIES, FOOD_MAX, PRODUCTS_MAX, PRODUCT_LIMITS, REVIEW_MAX, UNITS, UNIT_WORDS, review, supplyLine, supplyTotals,
  type FeedingBook, type FeedingPlan, type Product, type Supplies, type SupplyLine,
} from "../../lib/feeding";
import { Section } from "../Section";
import type { Edit } from "./FeedingTracker";
import { Fact, Num, Pick, Words, asTyped, n0, n1, numbersIn, orNull, useForm, type Form, type Typed } from "./fields";

const PART: Record<Product["source"], string> = { main: "Main food", treatOne: "Training food 1", treatTwo: "Training food 2", other: "Something else" };
const named = (x: Product, p: FeedingPlan | null) => x.name ?? (x.source === "main" ? p?.food : null) ?? PART[x.source];
const amount = (n: number | null, x: Product) => (n === null ? "Not worked out" : `${n >= 100 ? n0(n) : n >= 10 ? n1(n) : (Math.round(n * 100) / 100).toLocaleString("en-US")} ${UNIT_WORDS[x.unit]}`);

/** What the food costs and how much to buy, from the plan, the log and the prices typed here. */
export function FeedingSupplies({ name, book, edit, staff }: { name: string; book: FeedingBook; edit: Edit; staff: boolean }) {
  const [open, setOpen] = useState(false);
  if (!book.plan) return <Section id="supplies" title="Cost and supply"><p className="empty">Make a feeding plan first. The amounts come from it.</p></Section>;
  if (open || !book.supplies) return <Section id="supplies" title={book.supplies ? "Change what you buy" : "What you buy"}><SupplyForm was={book.supplies ?? FIRST_SUPPLIES} first={!book.supplies} edit={edit} staff={staff} onDone={() => setOpen(false)} /></Section>;
  const s = book.supplies, r = review(book.days, todayEt()), lines = s.products.map((x) => supplyLine(x, s, book.plan, r.fed ? r.mainG : null)), t = supplyTotals(lines);
  const dogs = s.dogs > 1 ? `${s.dogs} dogs` : name;
  return (
    <>
      <Section id="supplies" title="Cost and supply">
        <dl className="facts">
          <Fact label="A day">{money(t.dayCost)}</Fact>
          <Fact label="A week">{money(t.weekCost)}</Fact>
          <Fact label={`${s.days} days`}>{money(t.monthCost)}</Fact>
          <Fact label={`To buy for ${s.days} days`} sub="Whole packages">{money(t.monthBuy)}</Fact>
        </dl>
        <p className="hint">For {dogs}, at the prices typed here, without tax or shipping.{t.missing > 0 && ` ${t.missing === 1 ? "One product is" : `${t.missing} products are`} left out: an amount or a price is missing.`}</p>
        <p className="row-actions"><button type="button" className="btn-red" onClick={() => setOpen(true)}>Change products or prices</button></p>
      </Section>
      <Section id="supplies-list" title="Product by product" count={s.products.length}>
        <ul className="sent">{s.products.map((x, i) => <Line key={i} x={x} l={lines[i]} s={s} plan={book.plan} />)}</ul>
        {t.usedCost > 0 && <p><strong>Used in the last 30 days: {money(t.usedCost)}.</strong>{t.notUsed > 0 && ` ${t.notUsed === 1 ? "One product is" : `${t.notUsed} products are`} left out: nobody filled in how much was used.`}</p>}
      </Section>
    </>
  );
}

function Line({ x, l, s, plan }: { x: Product; l: SupplyLine; s: Supplies; plan: FeedingPlan | null }) {
  const packs = (n: number | null, buy: number | null) => (n === null ? "not worked out" : `${n0(n)} package${n === 1 ? "" : "s"}${buy === null ? "" : `, ${money(buy)}`}`);
  return (
    <li>
      <p className="sent-head"><strong>{named(x, plan)}</strong>{l.state === "check" && <> <span className="tag">Something is missing</span></>}</p>
      {l.state === "in_main" ? <p className="sent-meta">It comes out of the main food, so it isn&rsquo;t counted again.</p> : (
        <>
          <p className="sent-meta">{amount(l.daily, x)} a day{s.dogs > 1 && " for each dog"}{l.dayCost !== null && `, ${money(l.dayCost)}`}</p>
          <p className="sent-meta">For 7 days: {packs(l.weekPacks, l.weekBuy)}. For {s.days} days: {packs(l.monthPacks, l.monthBuy)}.</p>
          {l.used !== null && <p className="sent-meta">Used in the last 30 days: {amount(l.used, x)}{l.usedCost !== null && `, ${money(l.usedCost)}`}</p>}
        </>
      )}
    </li>
  );
}

const WHOLE = { dogs: { min: 1, max: DOGS_MAX, whole: true, what: "How many dogs" }, days: { min: 1, max: REVIEW_MAX, whole: true, what: "How many days" } };
/** Every box of the form sits in one set, named by its row: p3.price. */
const boxes = (rows: { key: number; x: Product }[]): Typed => Object.fromEntries(rows.flatMap(({ key, x }) => Object.entries(asTyped(x)).map(([k, v]) => [`p${key}.${k}`, v])));

function SupplyForm({ was, first, edit, staff, onDone }: { was: Supplies; first: boolean; edit: Edit; staff: boolean; onDone: () => void }) {
  const [rows, setRows] = useState(was.products.map((_, i) => i)), [next, setNext] = useState(was.products.length);
  const f = useForm({ dogs: String(was.dogs), days: String(was.days), ...boxes(was.products.map((x, i) => ({ key: i, x }))) });
  const save = (e: FormEvent) => {
    e.preventDefault();
    const top = numbersIn(f.v, WHOLE), wrong = { ...top.wrong };
    for (const k of ["dogs", "days"] as const) if (top.n[k] === null && !wrong[k]) wrong[k] = "Type a whole number.";
    const products = rows.map((key): Product => {
      const of = (k: string) => f.v[`p${key}.${k}`] ?? "", r = numbersIn({ pack: of("pack"), price: of("price"), daily: of("daily"), used: of("used") }, PRODUCT_LIMITS);
      for (const [k, w] of Object.entries(r.wrong)) wrong[`p${key}.${k}`] = w;
      return { source: (of("source") || "other") as Product["source"], unit: (of("unit") || "count") as Product["unit"], name: orNull(of("name")), ...r.n };
    });
    if (f.check(wrong)) void edit.save("supplies", { supplies: { dogs: top.n.dogs, days: top.n.days, products } }, "Saved.").then((ok) => { if (ok) onDone(); });
  };
  const add = () => {
    for (const [k, v] of Object.entries(boxes([{ key: next, x: BLANK_PRODUCT }]))) f.set(k, v);
    setRows([...rows, next]);
    setNext(next + 1);
  };
  return (
    <form className="stack feed-form" noValidate onSubmit={save}>
      <div className="feed-grid">
        <Num f={f} k="days" label="Days to buy for" whole />
        {staff && <Num f={f} k="dogs" label="Dogs on this same plan" whole />}
      </div>
      {rows.map((key, i) => <ProductBoxes key={key} f={f} at={`p${key}`} n={i + 1} onRemove={() => setRows(rows.filter((x) => x !== key))} />)}
      {rows.length < PRODUCTS_MAX && <p className="row-actions"><button type="button" className="btn-line" onClick={add}>Add a product</button></p>}
      {edit.said}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={edit.busy}>{edit.busy ? "Saving…" : "Save"}</button>
        {!first && <button type="button" className="btn-line" disabled={edit.busy} onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
}

function ProductBoxes({ f, at, n, onRemove }: { f: Form; at: string; n: number; onRemove: () => void }) {
  const from = (f.v[`${at}.source`] ?? "other") as Product["source"], unit = UNIT_WORDS[(f.v[`${at}.unit`] || "count") as Product["unit"]];
  return (
    <fieldset className="feed-part">
      <legend>Product {n}</legend>
      <div className="feed-grid">
        <Pick f={f} k={`${at}.source`} label="Which part of the plan" from={Object.entries(PART)} blank={null} />
        <Words f={f} k={`${at}.name`} label="Name" max={FOOD_MAX} />
        <Pick f={f} k={`${at}.unit`} label="Counted in" from={UNITS.map((u) => [u, UNIT_WORDS[u]] as const)} blank={null} />
        <Num f={f} k={`${at}.pack`} label={`In one package (${unit})`} />
        <Num f={f} k={`${at}.price`} label="Price of one package ($)" />
        <Num f={f} k={`${at}.daily`} label={`Used a day (${unit})`} hint={from === "other" ? "For one dog." : "Leave blank to use the plan’s amount."} />
        <Num f={f} k={`${at}.used`} label={`Used in the last 30 days (${unit})`} hint={from === "main" ? "Leave blank to use the log’s amount." : "Optional."} />
      </div>
      <p className="row-actions"><button type="button" className="link-btn" onClick={onRemove}>Remove<span className="sr-only"> product {n}</span></button></p>
    </fieldset>
  );
}
