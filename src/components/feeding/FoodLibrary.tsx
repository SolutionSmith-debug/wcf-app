import "../../styles/feeding.css";
import { useState, type FormEvent } from "react";
import { api, errorText } from "../../lib/api";
import {
  BLANK_LABEL, BRAND_MAX, CLAIMS, FOOD_KINDS, FOOD_LIMITS, FOOD_STATUSES, KIND_WORDS, PRODUCT_MAX, SKU_MAX, SOURCE_MAX, STATUS_HINT, STORAGE_MAX, fullName, notReady,
  type DogFoods, type FoodLabel, type FoodStatus, type StaffFood,
} from "../../lib/dog-foods";
import { UNITS, UNIT_WORDS } from "../../lib/feeding";
import { shortDate, todayEt } from "../../lib/format";
import { plusDays } from "../../lib/dog-health";
import { useData } from "../../lib/useData";
import { FirstRows } from "../FirstRows";
import { LoadError } from "../LoadError";
import { Section } from "../Section";
import { Day, Num, OneOf, Pick, Words, asTyped, feedingError, few, n0, numbersIn, orNull, useForm } from "./fields";

/** Foods to check first, then the ones nobody should feed, then the rest by name. */
const ORDER: Record<FoodStatus, number> = { "Not checked": 0, Recalled: 1, "On hold": 2, Approved: 3, Retired: 4 };

/** WCF's library of dog foods: what the label says, who may pick it, and every earlier version. */
export function FoodLibrary() {
  const { data, err, retry } = useData(api.dogFoods, "dog-foods");
  const [changed, setChanged] = useState<DogFoods | null>(null), [open, setOpen] = useState<string | null>(null), [text, setText] = useState(""), [status, setStatus] = useState(""), [saved, setSaved] = useState(false);
  const d = changed ?? data;
  if (err) return <LoadError err={err} retry={retry} />;
  if (!d) return <p className="empty">Loading…</p>;
  const t = text.trim().toLowerCase(), was = d.foods.find((f) => f.ref === open) ?? null;
  const rows = d.foods.filter((f) => (!status || f.status === status) && (!t || `${fullName(f)} ${f.sku ?? ""}`.toLowerCase().split(/\s+/).some((w) => w.startsWith(t)) || fullName(f).toLowerCase().startsWith(t)))
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || fullName(a).localeCompare(fullName(b)));
  const pick = (ref: string | null) => { setSaved(false); setOpen(ref); };
  if (open !== null) return <Section id="foods" title={was ? fullName(was) : "Add a food"}><FoodForm key={open} was={was} onDone={(next) => { if (next) { setChanged(next); setSaved(true); } setOpen(null); }} /></Section>;
  return (
    <Section id="foods" title="Food library" count={rows.length} hint="The numbers come from each food’s own label. Handlers can pick the approved ones for a feeding plan. Being on the list isn’t a recommendation.">
      {saved && <p className="notice-ok" role="status">Saved.</p>}
      {d.mayChange && <p className="row-actions"><button type="button" className="btn-red" onClick={() => pick("new")}>Add a food</button></p>}
      <div className="search-row">
        <div className="field">
          <label htmlFor="food-find">Find a food or maker</label>
          <input id="food-find" type="search" autoComplete="off" maxLength={80} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="food-status">Status</label>
          <select id="food-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any</option>
            {FOOD_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      {rows.length === 0 ? <p className="empty">{d.foods.length ? "No food matches that." : "No foods yet."}</p> : (
        <FirstRows key={`${t}-${status}`} rows={rows} what="foods">
          {(shown) => (
            <table className="dtable">
              <caption className="sr-only">Dog foods</caption>
              <thead><tr><th scope="col">Food</th><th scope="col">Status</th><th scope="col">Kind</th><th scope="col">Calories in a kilogram</th><th scope="col">Package</th><th scope="col">Label checked</th></tr></thead>
              <tbody>
                {shown.map((f) => (
                  <tr key={f.ref}>
                    <td data-label="Food">{d.mayChange ? <button type="button" className="link-btn" onClick={() => pick(f.ref)}>{fullName(f)}</button> : <strong>{fullName(f)}</strong>}{f.sku && <span className="feed-sub">{f.sku}</span>}</td>
                    <td data-label="Status">{f.status === "Approved" ? "Approved" : <span className={f.status === "Recalled" ? "tag tag-miss" : "tag"}>{f.status}</span>}</td>
                    <td data-label="Kind">{KIND_WORDS[f.kind]}<span className="feed-sub">{f.claim}</span></td>
                    <td data-label="Calories in a kilogram">{f.kcalKg === null ? "Not filled in" : n0(f.kcalKg)}</td>
                    <td data-label="Package">{f.pack === null || !f.unit ? "Not filled in" : `${few(f.pack)} ${UNIT_WORDS[f.unit]}`}{f.openDays !== null && <span className="feed-sub">Keeps {f.openDays} days open</span>}</td>
                    <td data-label="Label checked">{f.checkedOn ? shortDate(f.checkedOn) : "Not yet"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </FirstRows>
      )}
    </Section>
  );
}

function FoodForm({ was, onDone }: { was: StaffFood | null; onDone: (next: DogFoods | null) => void }) {
  const today = todayEt(), f = useForm({ ...asTyped(was ?? BLANK_LABEL), ...(!was && { kind: "", claim: "" }), status: was?.status ?? "Not checked" });
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const status = f.v.status as FoodStatus;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const { n, wrong } = numbersIn(f.v, FOOD_LIMITS);
    if (!f.v.product.trim()) wrong.product = "Type the food’s name as it is on the label.";
    if (!f.v.kind) wrong.kind = "Pick what kind of food it is.";
    if (!f.v.claim) wrong.claim = "Pick what the label says.";
    if (n.pack !== null && !f.v.unit) wrong.unit = "Pick what the package is counted in.";
    if (n.pack === null && f.v.unit && !wrong.pack) wrong.pack = "Type how much is in a package, or clear what it’s counted in.";
    const label: FoodLabel = {
      ...n, product: f.v.product.trim(), brand: orNull(f.v.brand), sku: orNull(f.v.sku), kind: (f.v.kind || "Dry") as FoodLabel["kind"], claim: (f.v.claim || "Not complete") as FoodLabel["claim"], unit: orNull(f.v.unit) as FoodLabel["unit"],
      storage: orNull(f.v.storage), source: orNull(f.v.source), checkedOn: orNull(f.v.checkedOn),
    };
    if (label.checkedOn && label.checkedOn > today) wrong.checkedOn = "Pick today or an earlier day.";
    if (!f.check({ ...(status === "Approved" ? notReady(label) : {}), ...wrong })) return;
    setBusy(true);
    setErr(null);
    try {
      onDone(await api.saveDogFood(was, status, label));
    } catch (x) {
      setErr(feedingError(errorText)(x));
      setBusy(false);
    }
  };
  return (
    <form className="stack feed-form" noValidate onSubmit={(e) => void save(e)}>
      <p className="hint">Type what the label says, one line for each exact product and recipe.{was && ` This is version ${was.version}. A changed label is a new version: plans made before keep the numbers they had.`}</p>
      <div className="feed-grid">
        <Words f={f} k="brand" label="Maker" max={BRAND_MAX} />
        <Words f={f} k="product" label="Name of the food" max={PRODUCT_MAX} />
        <Words f={f} k="sku" label="Product number (optional)" max={SKU_MAX} />
        <Pick f={f} k="kind" label="Kind of food" from={FOOD_KINDS.map((k) => [k, KIND_WORDS[k]] as const)} blank={was ? null : "Pick one"} />
        <Pick f={f} k="claim" label="Complete and balanced for" hint="As the label says it." from={CLAIMS} blank={was ? null : "Pick one"} />
        <Num f={f} k="kcalKg" label="Calories in a kilogram" hint="On the label as kcal/kg." />
        <Num f={f} k="pack" label="How much is in a package" />
        <Pick f={f} k="unit" label="Counted in" from={UNITS.map((u) => [u, UNIT_WORDS[u]] as const)} />
        <Num f={f} k="openDays" label="Days it keeps once opened" whole />
        <Words f={f} k="storage" label="How to store it" max={STORAGE_MAX} />
        <Words f={f} k="source" label="Where you read the label" hint="The bag itself, or the maker’s page." max={SOURCE_MAX} />
        <Day f={f} k="checkedOn" label="Day the label was checked" min={plusDays(today, -1830)} max={today} optional />
      </div>
      <OneOf f={f} k="status" label="Status" hint={STATUS_HINT[status]} from={FOOD_STATUSES.map((s) => [s, s] as const)} />
      {err && <p className="error" role="alert">{err}</p>}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : was ? "Save the food" : "Add the food"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={() => onDone(null)}>Cancel</button>
      </div>
      {was && was.steps.length > 0 && (
        <details className="more">
          <summary>Earlier changes</summary>
          <ul className="sent">{was.steps.map((s, i) => <li key={i}><p className="sent-head"><strong>{shortDate(s.at)}</strong>{s.by && ` by ${s.by}`}</p><p className="sent-meta">Version {s.version}, {s.status.toLowerCase()}{s.kcalKg !== null && `, ${n0(s.kcalKg)} calories in a kilogram`}</p></li>)}</ul>
        </details>
      )}
    </form>
  );
}
