import { useEffect, useMemo, useRef, useState } from "react";
import type { DogRow } from "../lib/dog-health";
import { CARD_H, CARD_W, ancestors, families, founders, layout, lineOf, pathOf, relation, type Family, type Litter, type TreeLine } from "../lib/dog-family";
import { onLink } from "../lib/router";
import { FirstRows } from "./FirstRows";
import { Section } from "./Section";

const list = (names: string[], most = 3) => {
  const shown = names.length > most ? [...names.slice(0, most), `${names.length - most} more`] : names;
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
};
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const parentsOf = (l: Litter) => (l.sire && l.dam ? `${l.sire.name} and ${l.dam.name}` : l.sire ? `${l.sire.name}, mother not recorded` : l.dam ? `${l.dam.name}, father not recorded` : null);

/** Said over a litter on the tree, so nobody has to follow the lines. */
const caption = (l: Litter) => (l.sire && l.dam ? parentsOf(l) : l.sire || l.dam ? `${(l.sire ?? l.dam)!.name}\u2019s litter` : l.name ?? "Littermates");

/** Every family of dogs, drawn from the litters in Salesforce, and how any two dogs are related. */
export function FamilyTrees({ dogs }: { dogs: DogRow[] }) {
  const [one, setOne] = useState(""), [two, setTwo] = useState("");
  const all = useMemo(() => families(dogs), [dogs]);
  const byId = useMemo(() => new Map(dogs.map((d) => [d.id, d])), [dogs]);
  const a = byId.get(one), b = byId.get(two);
  const marked = useMemo(() => {
    if (a && b) return pathOf(a, b, dogs);
    const d = a ?? b;
    return d ? lineOf(d.id, dogs) : null;
  }, [a, b, dogs]);
  const picked = [a, b].flatMap((d) => (d ? [d.id] : []));
  const mine = (f: Family) => f.dogs.some((d) => picked.includes(d.id));
  // The families of the dogs picked come first, so nobody has to look for them.
  const shown = picked.length ? [...all.families.filter(mine), ...all.families.filter((f) => !mine(f))] : all.families;
  if (!dogs.length) return <p className="empty">No dogs on record yet.</p>;
  return (
    <>
      <Section id="related" title="How dogs are related" hint="Pick one dog to mark its line on the tree. Pick a second to see how the two are related.">
        <div className="search-row dog-picks">
          <Pick id="dog-one" label="Dog" dogs={dogs} value={one} not={two} onPick={setOne} />
          <Pick id="dog-two" label="Second dog" dogs={dogs} value={two} not={one} onPick={setTwo} />
        </div>
        <div role="status">{a && b ? <Related a={a} b={b} dogs={dogs} /> : (a ?? b) && <OneLine d={(a ?? b)!} dogs={dogs} />}</div>
      </Section>
      {shown.length === 0 && <Section id="trees" title="Family trees"><p className="empty">No two dogs are joined yet. Open a dog and add its parents to start a tree.</p></Section>}
      <FirstRows rows={shown} what="families" first={10}>
        {(fs) => <>{fs.map((f) => <Tree key={f.key} f={f} marked={marked} picked={picked} />)}</>}
      </FirstRows>
      {all.alone.length > 0 && (
        <Section id="alone" title="No family on record" count={all.alone.length} fold="Dogs with no parents, puppies or littermates recorded. Open one to add its parents.">
          <FirstRows rows={all.alone} what="dogs">
            {(rows) => <ul className="kin-list">{rows.map((d) => <li key={d.id}><Card d={d} /></li>)}</ul>}
          </FirstRows>
        </Section>
      )}
    </>
  );
}

function Pick({ id, label, dogs, value, not, onPick }: { id: string; label: string; dogs: DogRow[]; value: string; not: string; onPick: (id: string) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onPick(e.target.value)}>
        <option value="">None</option>
        {dogs.filter((d) => d.id !== not).map((d) => <option key={d.id} value={d.id}>{d.name}{d.bornOn ? `, born ${d.bornOn.slice(0, 4)}` : ""}</option>)}
      </select>
    </div>
  );
}

function Related({ a, b, dogs }: { a: DogRow; b: DogRow; dogs: DogRow[] }) {
  const r = relation(a, b, dogs);
  return (
    <>
      <p className="tree-says"><strong>{r.says[0]}</strong></p>
      {r.says.slice(1).map((s) => <p key={s}>{s}</p>)}
      <p className="hint">This goes only by the parents recorded in Salesforce. Dogs can be related in ways nobody has recorded.</p>
    </>
  );
}

function OneLine({ d, dogs }: { d: DogRow; dogs: DogRow[] }) {
  const byId = new Map(dogs.map((x) => [x.id, x]));
  const up = ancestors(d.id, byId).size - 1, down = lineOf(d.id, dogs).size - 1 - up;
  return <p className="tree-says"><strong>{d.name}</strong>: {up + down === 0 ? "no parents or puppies on record." : `${many(up, "ancestor")} and ${many(down, "descendant")} on record, marked below.`}</p>;
}

function Card({ d, from, state }: { d: DogRow; from?: string | null; state?: "picked" | "marked" }) {
  return (
    <a className={["kin cut", state].filter(Boolean).join(" ")} href={`/service-dog/dogs/${d.id}`} onClick={onLink} title={d.name}>
      <strong>{d.name}</strong>
      <span>{[d.sex, d.status].filter(Boolean).join(" · ") || "Nothing recorded"}</span>
      {from && <span className="sr-only">Parents: {from}.</span>}
      {state && <span className="sr-only">{state === "picked" ? "Picked" : "Marked"}</span>}
    </a>
  );
}

/** One family, oldest at the top. It can be wider than the screen, so it slides sideways inside its panel. */
function Tree({ f, marked, picked }: { f: Family; marked: Set<string> | null; picked: string[] }) {
  const t = useMemo(() => layout(f), [f]);
  const box = useRef<HTMLDivElement>(null);
  const first = f.litters.length === 1 ? f.litters[0].name ?? list(f.dogs.map((d) => d.name)) : `Family of ${list(founders(f).map((d) => d.name))}`;
  const find = picked.find((id) => f.dogs.some((d) => d.id === id));
  useEffect(() => {
    const el = box.current, card = el?.querySelector<HTMLElement>(".picked")?.parentElement;
    if (el && card) el.scrollLeft = card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2;
  }, [find]);
  const from = new Map(f.litters.flatMap((l) => l.dogs.map((d) => [d.id, parentsOf(l)] as const)));
  const on = (l: TreeLine) => !!marked && [l.parents, l.dogs].every((ids) => ids.some((id) => marked.has(id)));
  const joined = f.litters.filter((l) => l.sire || l.dam || l.dogs.length > 1).length;
  return (
    <Section id={`family-${f.key}`} title={first} hint={`${many(f.dogs.length, "dog")}, ${many(joined, "litter")}. Oldest at the top. Pick a dog to open its page.`}>
      <div ref={box} className="ftree-box" role="group" tabIndex={0} aria-label={`Family tree: ${first}`}>
        <div className="ftree" style={{ width: `${t.width}rem`, height: `${t.height}rem` }}>
          <svg viewBox={`0 0 ${t.width} ${t.height}`} aria-hidden="true">
            {t.lines.filter((l) => !on(l)).map((l) => <path key={l.d} d={l.d} />)}
            {t.lines.filter(on).map((l) => <path key={l.d} d={l.d} className="marked" />)}
          </svg>
          {t.litters.map((p) => (
            <p key={p.litter.key} className="ftree-litter" aria-hidden="true" style={{ left: `${p.x}rem`, top: `${p.y}rem`, width: `${p.w}rem` }} title={[parentsOf(p.litter), p.litter.name].filter(Boolean).join(" · ")}>
              <span>{caption(p.litter)}</span>
            </p>
          ))}
          {t.rows.map((row, i) => (
            <ul key={i} aria-label={`Generation ${i + 1}`}>
              {row.map(({ dog, x, y }) => (
                <li key={dog.id} style={{ left: `${x}rem`, top: `${y}rem`, width: `${CARD_W}rem`, height: `${CARD_H}rem` }}>
                  <Card d={dog} from={from.get(dog.id)} state={picked.includes(dog.id) ? "picked" : marked?.has(dog.id) ? "marked" : undefined} />
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </Section>
  );
}
