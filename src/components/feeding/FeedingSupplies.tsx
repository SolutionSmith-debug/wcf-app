import { useState, type FormEvent } from "react";
import { money, shortDate, todayEt } from "../../lib/format";
import { plusDays } from "../../lib/dog-health";
import type { FoodItem } from "../../lib/dog-foods";
import {
  BLANK_PRODUCT, DOGS_MAX, FIRST_SUPPLIES, FOOD_MAX, LOG_BACK_DAYS, PRODUCTS_MAX, PRODUCT_LIMITS, REVIEW_MAX, UNITS, UNIT_WORDS, bookSums, libraryFood, review, supplyLine, supplyTotals,
  type FeedingBook, type FeedingPlan, type Product, type Stock, type Supplies, type SupplyLine,
} from "../../lib/feeding";
import { Section } from "../Section";
import type { Edit } from "./FeedingTracker";
import { Day, Fact, Num, Pick, Words, asTyped, few, n0, numbersIn, orNull, useForm, type Form, type Typed } from "./fields";

const PART: Record<Product["source"], string> = { main: "Main food", treatOne: "Training food 1", treatTwo: "Training food 2", other: "Something else" };
const named = (x: Product, p: FeedingPlan | null) => x.name ?? (x.source === "main" ? p?.food : null) ?? PART[x.source];
const amount = (n: number | null, x: Product) => (n === null ? "Not worked out" : `${few(n)} ${UNIT_WORDS[x.unit]}`);
const cost = (n: number | null) => (n === null ? "Not worked out" : money(n));
const home = (x: Product) => x.sealed !== null || x.left !== null;

/** What the food costs and how much to buy, from the plan, the log and the prices typed here. */
export function FeedingSupplies({ name, book, foods, edit, staff }: { name: string; book: FeedingBook; foods: FoodItem[]; edit: Edit; staff: boolean }) {
  const [open, setOpen] = useState(false);
  if (!book.plan) return <Section id="supplies" title="Cost and supply"><p className="empty">Make a feeding plan first. The amounts come from it.</p></Section>;
  if (open || !book.supplies) return <Section id="supplies" title={book.supplies ? "Change what you buy" : "What you buy"}><SupplyForm was={book.supplies ?? FIRST_SUPPLIES} food={libraryFood(book.plan, foods)} first={!book.supplies} edit={edit} staff={staff} onDone={() => setOpen(false)} /></Section>;
  const s = book.supplies, r = review(book.days, todayEt()), sums = bookSums(book, foods), lines = s.products.map((x) => supplyLine(x, s, book.plan, r.fed ? r.mainG : null, sums)), t = supplyTotals(lines);
  const dogs = s.dogs > 1 ? `${s.dogs} dogs` : name;
  return (
    <>
      <Section id="supplies" title="Cost and supply">
        <dl className="facts">
          <Fact label="A day">{cost(t.dayCost)}</Fact>
          <Fact label="A week">{cost(t.weekCost)}</Fact>
          <Fact label={`${s.days} days`}>{cost(t.monthCost)}</Fact>
          <Fact label={`To buy for ${s.days} days`} sub={s.products.some(home) ? "Whole packages, after what is at home" : "Whole packages"}>{cost(t.monthBuy)}</Fact>
        </dl>
        <p className="hint">For {dogs}, at the prices typed here, without tax or shipping.{t.missing > 0 && ` ${t.missing === 1 ? "One product is" : `${t.missing} products are`} left out: an amount or a price is missing.`}</p>
        {s.countedOn && s.products.some(home) && <p>What is at home was counted on {shortDate(s.countedOn)}. Count again before you shop.</p>}
        <p className="row-actions"><button type="button" className="btn-red" onClick={() => setOpen(true)}>Change products, prices or what&rsquo;s at home</button></p>
      </Section>
      <Section id="supplies-list" title="Product by product" count={s.products.length}>
        <ul className="sent">{s.products.map((x, i) => <Line key={i} x={x} l={lines[i]} s={s} plan={book.plan} />)}</ul>
        {t.usedCost !== null && t.usedCost > 0 && <p><strong>Used in the last 30 days: {money(t.usedCost)}.</strong>{t.notUsed > 0 && ` ${t.notUsed === 1 ? "One product is" : `${t.notUsed} products are`} left out: nobody filled in how much was used.`}</p>}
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
          {l.stock && <Home x={x} k={l.stock} s={s} />}
          {l.used !== null && <p className="sent-meta">Used in the last 30 days: {amount(l.used, x)}{l.usedCost !== null && `, ${money(l.usedCost)}`}</p>}
        </>
      )}
    </li>
  );
}

/** How long what is at home lasts, and what is thrown away because it was open too long. */
function Home({ x, k, s }: { x: Product; k: Stock; s: Supplies }) {
  const each = x.pack && x.price !== null ? x.price / x.pack : null;
  return (
    <>
      {k.lasts !== null && s.countedOn && <p className="sent-meta"><strong>{k.lasts >= s.days ? `What is at home lasts past ${shortDate(plusDays(s.countedOn, s.days - 1))}.` : k.lasts === 0 ? "What is at home doesn\u2019t last a day." : `What is at home lasts through ${shortDate(plusDays(s.countedOn, k.lasts - 1))}.`}</strong></p>}
      {k.waste !== null && k.waste > 0.005 && <p className="sent-meta">Thrown away because it was open for more than {x.openDays} days: {amount(k.waste, x)}{each !== null && `, ${money(k.waste * each)}`}. A smaller package may waste less.</p>}
    </>
  );
}

const WHOLE = { dogs: { min: 1, max: DOGS_MAX, whole: true, what: "How many dogs" }, days: { min: 1, max: REVIEW_MAX, whole: true, what: "How many days" } };
/** Every box of the form sits in one set, named by its row: p3.price. */
const boxes = (rows: { key: number; x: Product }[]): Typed => Object.fromEntries(rows.flatMap(({ key, x }) => Object.entries(asTyped(x)).map(([k, v]) => [`p${key}.${k}`, v])));

function SupplyForm({ was, food, first, edit, staff, onDone }: { was: Supplies; food: FoodItem | null; first: boolean; edit: Edit; staff: boolean; onDone: () => void }) {
  const [rows, setRows] = useState(was.products.map((_, i) => i)), [next, setNext] = useState(was.products.length);
  const today = todayEt(), f = useForm({ dogs: String(was.dogs), days: String(was.days), countedOn: was.countedOn ?? "", ...boxes(was.products.map((x, i) => ({ key: i, x }))) });
  const save = (e: FormEvent) => {
    e.preventDefault();
    const top = numbersIn(f.v, WHOLE), wrong = { ...top.wrong };
    for (const k of ["dogs", "days"] as const) if (top.n[k] === null && !wrong[k]) wrong[k] = "Type a whole number.";
    const products = rows.map((key): Product => {
      const of = (k: string) => f.v[`p${key}.${k}`] ?? "", r = numbersIn(Object.fromEntries(Object.keys(PRODUCT_LIMITS).map((k) => [k, of(k)])), PRODUCT_LIMITS), openedOn = orNull(of("openedOn"));
      for (const [k, w] of Object.entries(r.wrong)) wrong[`p${key}.${k}`] = w;
      if ((r.n.sealed !== null || r.n.left !== null || openedOn) && !f.v.countedOn) wrong.countedOn = "Pick the day you counted what is at home.";
      if (openedOn && f.v.countedOn && openedOn > f.v.countedOn) wrong[`p${key}.openedOn`] = "It can\u2019t be opened after the day you counted.";
      return { source: (of("source") || "other") as Product["source"], unit: (of("unit") || "count") as Product["unit"], name: orNull(of("name")), openedOn, ...r.n };
    });
    if (f.check(wrong)) void edit.save("supplies", { supplies: { dogs: top.n.dogs, days: top.n.days, countedOn: orNull(f.v.countedOn), products } }, "Saved.").then((ok) => { if (ok) onDone(); });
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
        <Day f={f} k="countedOn" label="Day you counted what’s at home" hint="Blank if you don’t count. Change it each time you count again." min={plusDays(today, -LOG_BACK_DAYS)} max={today} optional />
      </div>
      {rows.map((key, i) => <ProductBoxes key={key} f={f} at={`p${key}`} n={i + 1} food={food} today={today} onRemove={() => setRows(rows.filter((x) => x !== key))} />)}
      {rows.length < PRODUCTS_MAX && <p className="row-actions"><button type="button" className="btn-line" onClick={add}>Add a product</button></p>}
      {edit.said}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={edit.busy}>{edit.busy ? "Saving…" : "Save"}</button>
        {!first && <button type="button" className="btn-line" disabled={edit.busy} onClick={onDone}>Cancel</button>}
      </div>
    </form>
  );
}

function ProductBoxes({ f, at, n, food, today, onRemove }: { f: Form; at: string; n: number; food: FoodItem | null; today: string; onRemove: () => void }) {
  const from = (f.v[`${at}.source`] ?? "other") as Product["source"], unit = UNIT_WORDS[(f.v[`${at}.unit`] || "count") as Product["unit"]];
  // What WCF's list says about the plan's own food, to compare with the bag: never filled in.
  const lib = from === "main" ? food : null, counts = ["sealed", "left", "openedOn"].some((k) => f.v[`${at}.${k}`]);
  return (
    <fieldset className="feed-part">
      <legend>Product {n}</legend>
      <div className="feed-grid">
        <Pick f={f} k={`${at}.source`} label="Which part of the plan" from={Object.entries(PART)} blank={null} />
        <Words f={f} k={`${at}.name`} label="Name" max={FOOD_MAX} />
        <Pick f={f} k={`${at}.unit`} label="Counted in" from={UNITS.map((u) => [u, UNIT_WORDS[u]] as const)} blank={null} />
        <Num f={f} k={`${at}.pack`} label={`In one package (${unit})`} hint={lib?.pack && lib.unit ? `WCF’s list says ${few(lib.pack)} ${UNIT_WORDS[lib.unit]}.` : undefined} />
        <Num f={f} k={`${at}.price`} label="Price of one package ($)" />
        <Num f={f} k={`${at}.daily`} label={`Used a day (${unit})`} hint={from === "other" ? "For one dog." : "Leave blank to use the plan’s amount."} />
        <Num f={f} k={`${at}.used`} label={`Used in the last 30 days (${unit})`} hint={from === "main" ? "Leave blank to use the log’s amount." : "Optional."} />
        <Num f={f} k={`${at}.openDays`} label="Days it keeps once opened" hint={lib?.openDays ? `WCF’s list says ${lib.openDays}. Your label comes first.` : "From the label. Optional."} whole />
      </div>
      <details className="more" open={counts || undefined}>
        <summary>What&rsquo;s at home<span className="sr-only">, product {n}</span></summary>
        <div className="feed-grid">
          <Num f={f} k={`${at}.sealed`} label="Packages not opened" whole />
          <Num f={f} k={`${at}.left`} label={`Left in the open one (${unit})`} />
          <Day f={f} k={`${at}.openedOn`} label="Day it was opened" min={plusDays(today, -730)} max={today} optional />
        </div>
      </details>
      <p className="row-actions"><button type="button" className="link-btn" onClick={onRemove}>Remove<span className="sr-only"> product {n}</span></button></p>
    </fieldset>
  );
}
