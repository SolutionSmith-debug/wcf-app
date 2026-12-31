import { useId, useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import {
  AGES, FOOD_SOURCES, MEETS_WORDS, MINIMUMS, NEVER_FOODS, POISON_LINE, dryMatter, labelProblem, meets, productCode,
  type DogFoodAnswer, type DogFoodFacts,
} from "../lib/dog-food";
import { plainNumber } from "../lib/labs";
import { Filter } from "./Filter";

const percent = (s: string): number | null => plainNumber(s.replace("%", ""));
const Out = ({ href, children }: { href: string; children: string }) => <a className="go" href={href} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> (opens in a new tab)</span></a>;

/** The dog food guide: by age, what a bag's numbers mean, a food by its barcode, and foods that are never safe. For handlers and staff.
 * ages: false once WCF's own handbook is there: it says how often to feed at each age, and only one page should. */
export function DogFood({ lookUp, staff = false, ages = true }: { lookUp: (code: string) => Promise<DogFoodAnswer>; staff?: boolean; ages?: boolean }) {
  const [label, setLabel] = useState({ protein: "", fat: "", moisture: "" });
  return (
    <>
      <p className="notice-plain">{staff ? "This is what dog handlers see. It comes from the sources at the bottom, and a vet hasn’t reviewed it for WCF yet." : "This is general guidance from the sources at the bottom. Your vet knows your dog: ask them before you change food or add a supplement."}</p>
      {ages && <Ages />}
      <Barcode lookUp={lookUp} onUse={(f) => setLabel({ protein: String(f.protein ?? ""), fat: String(f.fat ?? ""), moisture: String(f.moisture ?? "") })} />
      <Label v={label} onChange={setLabel} />
      <section className="panel" aria-labelledby="supp-h">
        <div className="panel-head"><h2 id="supp-h">Supplements</h2></div>
        <p>A food labeled complete and balanced already has the vitamins and minerals a healthy dog needs. Extra calcium, phosphorus or vitamin D is rarely needed and can do harm, most of all in puppies.</p>
        <p>Before you give any supplement, show your vet the label.</p>
      </section>
      <section className="panel" aria-labelledby="never-h">
        <div className="panel-head"><h2 id="never-h">Never feed these</h2></div>
        <ul>{NEVER_FOODS.map((f) => <li key={f}>{f}</li>)}</ul>
        <p>If your dog ate one of these, call your vet or {POISON_LINE.name} at <a href={`tel:${POISON_LINE.tel}`}>{POISON_LINE.phone}</a> right away. The poison line may charge a fee.</p>
      </section>
      <section className="panel" aria-labelledby="src-h">
        <div className="panel-head"><h2 id="src-h">Where this comes from</h2></div>
        <ul className="sent">{FOOD_SOURCES.map((s) => <li key={s.url}><Out href={s.url}>{s.name}</Out></li>)}</ul>
      </section>
    </>
  );
}

function Ages() {
  const [at, setAt] = useState("adult");
  const a = AGES.find((x) => x.id === at)!;
  return (
    <section className="panel" aria-labelledby="age-h">
      <div className="panel-head"><h2 id="age-h">What to feed, by age</h2></div>
      <Filter label="My dog is" wrap>{AGES.map((x) => <button key={x.id} type="button" className="chip" aria-pressed={x.id === at} onClick={() => setAt(x.id)}>{x.label}</button>)}</Filter>
      <div aria-live="polite">
        <h3>{a.meals}</h3>
        <p>{a.food}</p>
        <ul>{a.watch.map((w) => <li key={w}>{w}</li>)}</ul>
      </div>
    </section>
  );
}

const ERRORS: Record<string, string> = {
  bad_code: "Those numbers aren't a product code. Check each digit.",
  food_busy: "Too many foods are being looked up right now. Wait a minute and try again.",
};
function Barcode({ lookUp, onUse }: { lookUp: (code: string) => Promise<DogFoodAnswer>; onUse: (f: DogFoodFacts) => void }) {
  const id = useId();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [food, setFood] = useState<DogFoodFacts | null>(null);
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setMsg(null);
    setFood(null);
    try {
      const c = await work();
      if (!c) return;
      setCode(c);
      const { food: f } = await lookUp(c);
      setFood(f);
      if (!f) setMsg("That food isn't in the list. Many U.S. dog foods aren't yet. You can still check its label below.");
    } catch (e) {
      setMsg((e instanceof ApiError && ERRORS[e.code]) || "We couldn't look that up right now. You can still check the label below.");
    } finally {
      setBusy(false);
    }
  };
  const photo = (f: File) => run(async () => {
    const c = await import("../lib/barcode").then((m) => m.readBarcode(f)).catch(() => null);
    if (!c) setMsg("We couldn't read a barcode in that photo. Hold the bag flat, fill the picture with the bars, or type the numbers.");
    return c;
  });
  const type = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const c = productCode(code);
      if (!c) setMsg(ERRORS.bad_code);
      return c;
    });
  };
  return (
    <section className="panel" aria-labelledby="scan-h">
      <div className="panel-head"><h2 id="scan-h">Look up a food</h2></div>
      <div className="field">
        <label htmlFor={`${id}-photo`}>Take a photo of the barcode</label>
        <p className="hint" id={`${id}-ph`}>It&rsquo;s read on this device. The photo isn&rsquo;t sent or saved.</p>
        <input id={`${id}-photo`} type="file" accept="image/*" capture="environment" aria-describedby={`${id}-ph`} disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void photo(f); e.target.value = ""; }} />
      </div>
      <form className="search-row" onSubmit={type}>
        <div className="field"><label htmlFor={`${id}-code`}>Or type the numbers under it</label><input id={`${id}-code`} type="text" inputMode="numeric" autoComplete="off" maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} /></div>
        <button type="submit" className="btn-red" disabled={busy || !code.trim()}>{busy ? "Looking…" : "Look it up"}</button>
      </form>
      <div aria-live="polite">
        {msg && <p className="notice-plain">{msg}</p>}
        {food && <Found f={food} onUse={onUse} />}
      </div>
    </section>
  );
}

function Found({ f, onUse }: { f: DogFoodFacts; onUse: (f: DogFoodFacts) => void }) {
  const facts = ([["Protein", f.protein], ["Fat", f.fat], ["Fiber", f.fiber], ["Moisture", f.moisture], ["Ash", f.ash]] as const).filter(([, n]) => n !== null);
  return (
    <>
      <h3>{f.name}</h3>
      {f.brand && <p className="sent-meta">{f.brand}</p>}
      {facts.length > 0
        ? <dl className="facts">{facts.map(([k, n]) => <div key={k}><dt>{k}</dt><dd>{n}%</dd></div>)}</dl>
        : <p>Its percents aren&rsquo;t in the list. Type them from the bag below.</p>}
      <h4>Ingredients</h4>
      <p>{f.ingredients ?? "Not in the list. Check the bag."}</p>
      {f.protein !== null && f.fat !== null && <p className="row-actions"><button type="button" className="btn-line" onClick={() => { onUse(f); document.getElementById("label-h")?.scrollIntoView({ block: "start" }); }}>Use these numbers below</button></p>}
      <p className="hint">From Open Pet Food Facts, a list anyone can edit. Recipes change, so go by the bag.</p>
      <p><Out href={f.url}>See it on Open Pet Food Facts</Out></p>
    </>
  );
}

type LabelText = { protein: string; fat: string; moisture: string };
function Label({ v, onChange }: { v: LabelText; onChange: (v: LabelText) => void }) {
  const id = useId();
  const protein = percent(v.protein), fat = percent(v.fat), moisture = percent(v.moisture);
  const any = v.protein || v.fat || v.moisture, whole = v.protein && v.fat && v.moisture, problem = whole ? labelProblem(protein, fat, moisture) : null;
  const field = (k: keyof LabelText, label: string) => (
    <div className="field"><label htmlFor={`${id}-${k}`}>{label}</label><input id={`${id}-${k}`} type="text" inputMode="decimal" autoComplete="off" maxLength={6} value={v[k]} onChange={(e) => onChange({ ...v, [k]: e.target.value })} /></div>
  );
  return (
    <section className="panel" aria-labelledby="label-h">
      <div className="panel-head"><h2 id="label-h">Check a label</h2></div>
      <p>First look for the words &ldquo;complete and balanced&rdquo; and the life stage it covers. Then type the percents from the &ldquo;guaranteed analysis&rdquo; box.</p>
      <div className="search-row">{field("protein", "Crude protein %")}{field("fat", "Crude fat %")}{field("moisture", "Moisture %")}</div>
      <div aria-live="polite">
        {problem && <p className="notice-plain">{problem}</p>}
        {any && !whole && <p className="hint">Fill in all three.</p>}
        {whole && !problem && (
          <table className="dtable">
            <caption className="sr-only">This food with the water taken out</caption>
            <thead><tr><th scope="col">With the water taken out</th><th scope="col">This food</th><th scope="col">Lowest allowed</th><th scope="col">What that means</th></tr></thead>
            <tbody>
              {(["protein", "fat"] as const).map((k) => {
                const dry = dryMatter(k === "protein" ? protein! : fat!, moisture!);
                return (
                  <tr key={k}>
                    <td data-label="With the water taken out">{k === "protein" ? "Protein" : "Fat"}</td><td data-label="This food"><strong>{dry}%</strong></td>
                    <td data-label="Lowest allowed">Puppies {MINIMUMS[k].growth}%, adults {MINIMUMS[k].adult}%</td><td data-label="What that means">{MEETS_WORDS[meets(k, dry)]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <p className="hint">Wet food looks lower on the label because it is mostly water. Taking the water out lets you compare a can with a bag. These are minimums, not targets.</p>
    </section>
  );
}
