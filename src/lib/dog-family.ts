// The family tree of every dog (the Family tree tab on the staff Dogs page): who belongs to which family, where each dog is drawn,
// and how two dogs are related. It works only from the litters in Salesforce, so it says what is recorded and nothing more: never
// which dogs to breed. No browser or Worker globals here.

import type { DogRow } from "./dog-health";

export interface Litter { key: string; name: string | null; bornOn: string | null; sire: DogRow | null; dam: DogRow | null; dogs: DogRow[] }
export interface Family { key: string; dogs: DogRow[]; litters: Litter[] }

const byBirth = (a: DogRow, b: DogRow) => (a.bornOn ?? "9999").localeCompare(b.bornOn ?? "9999") || a.name.localeCompare(b.name);

/** Every litter with its dogs and parents. A dog with no litter stands alone, as a litter of one. */
export function littersOf(dogs: DogRow[]): Litter[] {
  const byId = new Map(dogs.map((d) => [d.id, d]));
  const out = new Map<string, Litter>();
  for (const d of [...dogs].sort(byBirth)) {
    const key = d.litterId ?? d.id;
    const l = out.get(key);
    if (l) l.dogs.push(d);
    else out.set(key, { key, name: d.litter, bornOn: d.bornOn, sire: byId.get(d.sireId ?? "") ?? null, dam: byId.get(d.damId ?? "") ?? null, dogs: [d] });
  }
  return [...out.values()];
}

/** Dogs joined by a parent, a puppy or a litter are one family, largest first. A dog joined to nobody is in `alone`. */
export function families(dogs: DogRow[]): { families: Family[]; alone: DogRow[] } {
  const litters = littersOf(dogs), up = new Map(dogs.map((d) => [d.id, d.id]));
  const root = (x: string): string => {
    let r = x;
    while (up.get(r) !== r) r = up.get(r)!;
    up.set(x, r);
    return r;
  };
  for (const l of litters) for (const d of [...l.dogs, l.sire, l.dam]) if (d) up.set(root(d.id), root(l.dogs[0].id));
  const groups = new Map<string, Family>();
  for (const l of litters) {
    const r = root(l.dogs[0].id), f = groups.get(r) ?? { key: r, dogs: [], litters: [] };
    f.dogs.push(...l.dogs);
    f.litters.push(l);
    groups.set(r, f);
  }
  const all = [...groups.values()];
  return {
    families: all.filter((f) => f.dogs.length > 1).map((f) => ({ ...f, dogs: f.dogs.sort(byBirth), key: f.dogs[0].id })).sort((a, b) => b.dogs.length - a.dogs.length || a.dogs[0].name.localeCompare(b.dogs[0].name)),
    alone: all.filter((f) => f.dogs.length === 1).map((f) => f.dogs[0]).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** The dogs a family starts from: nobody in it is recorded as their parent. Used to name it. */
export const founders = (f: Family): DogRow[] => f.litters.filter((l) => !l.sire && !l.dam).flatMap((l) => l.dogs);

// ── where each dog is drawn ──────────────────────────────────────────────────
// Rows are generations, oldest on top. Every length is in rem, so the tree grows with the person's text size.

export const CARD_W = 9.5, CARD_H = 3.9;
const GAP = 0.75, LITTER_GAP = 2, LANE = 0.55, LABEL_H = 1.5, MARGIN = 0.5;

export interface PlacedDog { dog: DogRow; x: number; y: number }
/** A litter's caption, over its dogs. */
export interface PlacedLitter { litter: Litter; x: number; y: number; w: number }
/** One line on the tree, from these parents to these dogs: a parent's way down to a litter, or the last step to one dog. */
export interface TreeLine { d: string; parents: string[]; dogs: string[] }
export interface Tree { width: number; height: number; rows: PlacedDog[][]; litters: PlacedLitter[]; lines: TreeLine[] }

interface Unit { litter: Litter | null; w: number; x: number; ups: Unit[]; downs: Unit[] }

/** Moves units as near as they can get to where they want to be, keeping their order and never touching. */
function settle(row: Unit[], want: number[]): void {
  const offset: number[] = [];
  let at = 0;
  row.forEach((u, i) => { offset.push(at); at += u.w + (row[i + 1] && (u.litter || row[i + 1].litter) ? LITTER_GAP : GAP); });
  // Units that would overlap are pushed together into one block, which then stands at the average of what they wanted.
  const blocks: { sum: number; n: number }[] = [];
  want.forEach((w, i) => {
    blocks.push({ sum: w - offset[i], n: 1 });
    while (blocks.length > 1 && blocks.at(-2)!.sum / blocks.at(-2)!.n > blocks.at(-1)!.sum / blocks.at(-1)!.n) {
      const last = blocks.pop()!, before = blocks.at(-1)!;
      before.sum += last.sum;
      before.n += last.n;
    }
  });
  let i = 0;
  for (const b of blocks) for (let k = 0; k < b.n; k++, i++) row[i].x = b.sum / b.n + offset[i];
}

/**
 * Which row each litter goes in: below both its parents. A dog with no recorded parents stands beside its mate, so a couple reads
 * as one, except beside its own descendant. Three passes are enough for couples of couples, and the limit keeps it from going on.
 */
function generations(f: Family, home: Map<string, Litter>): Map<Litter, number> {
  const byId = new Map(f.dogs.map((d) => [d.id, d])), least = new Map<Litter, number>();
  let depth = new Map<Litter, number>();
  const measure = () => {
    depth = new Map();
    const open = new Set<Litter>();
    const find = (l: Litter): number => {
      const had = depth.get(l);
      if (had !== undefined) return had;
      // Salesforce is asked not to save a dog as its own ancestor. If one is there anyway, the walk stops instead of going round.
      if (open.has(l)) return 0;
      open.add(l);
      const n = Math.max(least.get(l) ?? 0, ...[l.sire, l.dam].flatMap((p) => (p ? [find(home.get(p.id)!) + 1] : [])));
      open.delete(l);
      depth.set(l, n);
      return n;
    };
    f.litters.forEach(find);
  };
  measure();
  const couples = f.litters.flatMap((l) => (l.sire && l.dam ? [[l.sire, l.dam], [l.dam, l.sire]] : []))
    .filter(([d, mate]) => { const h = home.get(d.id)!; return !h.sire && !h.dam && !ancestors(mate.id, byId).has(d.id); });
  for (let i = 0; i < 3; i++) {
    for (const [d, mate] of couples) { const h = home.get(d.id)!; least.set(h, Math.max(least.get(h) ?? 0, depth.get(home.get(mate.id)!)!)); }
    measure();
  }
  const top = Math.min(...depth.values());
  return new Map([...depth].map(([l, n]) => [l, n - top]));
}

export function layout(f: Family): Tree {
  const home = new Map(f.litters.flatMap((l) => l.dogs.map((d) => [d.id, l] as const)));
  const depth = generations(f, home);
  const rows: Unit[][] = Array.from({ length: Math.max(...depth.values()) + 1 }, () => []);
  const unit = new Map<Litter, Unit>();
  for (const l of f.litters) {
    const u: Unit = { litter: l, w: l.dogs.length * CARD_W + (l.dogs.length - 1) * GAP, x: 0, ups: [], downs: [] };
    unit.set(l, u);
    rows[depth.get(l)!].push(u);
  }
  // A parent more than one row up gets a place of its own in each row between, so its line never runs behind another dog.
  interface Way { litter: Litter; parent: DogRow; stops: Unit[] }
  const ways: Way[] = [];
  for (const l of f.litters) for (const p of [l.sire, l.dam]) {
    if (!p) continue;
    const from = depth.get(home.get(p.id)!)!, to = depth.get(l)!;
    if (from >= to) continue;
    const stops: Unit[] = [unit.get(home.get(p.id)!)!];
    for (let r = from + 1; r < to; r++) {
      const s: Unit = { litter: null, w: 0, x: 0, ups: [], downs: [] };
      rows[r].push(s);
      stops.push(s);
    }
    stops.push(unit.get(l)!);
    stops.slice(1).forEach((s, i) => { s.ups.push(stops[i]); stops[i].downs.push(s); });
    ways.push({ litter: l, parent: p, stops });
  }

  const middle = (u: Unit) => u.x + u.w / 2;
  const dogX = (id: string) => { const l = home.get(id)!; return unit.get(l)!.x + l.dogs.findIndex((d) => d.id === id) * (CARD_W + GAP) + CARD_W / 2; };
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  /** Where a unit wants its middle: under its parents, or over its puppies. */
  const under = (u: Unit) => {
    const parents = u.litter ? [u.litter.sire, u.litter.dam].filter((p) => p !== null) : [];
    return u.ups.length ? mean(u.ups.map((p) => { const mine = p.litter && parents.find((d) => p.litter!.dogs.includes(d)); return mine ? dogX(mine.id) : middle(p); })) : middle(u);
  };
  const over = (u: Unit) => (u.downs.length ? mean(u.downs.map(middle)) : middle(u));
  const place = (row: Unit[], to: (u: Unit) => number, sort: boolean) => {
    const at = new Map(row.map((u) => [u, to(u)]));
    if (sort) row.sort((a, b) => at.get(a)! - at.get(b)!);
    settle(row, row.map((u) => at.get(u)! - u.w / 2));
  };
  // Start each row in the order the tree is walked from its dogs down, so mates begin beside each other.
  const seen = new Set<Unit>(), order: Unit[] = [];
  const walk = (u: Unit) => { if (seen.has(u)) return; seen.add(u); order.push(u); u.downs.forEach((d) => { d.ups.forEach(walk); walk(d); }); };
  rows.flat().forEach(walk);
  const place0 = new Map(order.map((u, i) => [u, i]));
  for (const row of rows) { row.sort((a, b) => place0.get(a)! - place0.get(b)!); settle(row, row.map(() => 0)); }
  for (let i = 0; i < 12; i++) {
    const sort = i < 8;
    rows.slice(1).forEach((r) => place(r, under, sort));
    rows.slice(0, -1).reverse().forEach((r) => place(r, over, sort));
  }
  rows.slice(1).forEach((r) => place(r, under, false));
  const left = Math.min(...rows.flat().map((u) => u.x)) - MARGIN;
  for (const u of rows.flat()) u.x -= left;
  const width = Math.max(...rows.flat().map((u) => u.x + u.w)) + MARGIN;

  // Each parent leaves its card at a place of its own for each litter, so two litters never share a line.
  const leaves = new Map<Way, number>();
  for (const d of f.dogs) {
    const mine = ways.filter((w) => w.parent === d).sort((a, b) => middle(a.stops[1]) - middle(b.stops[1]));
    mine.forEach((w, i) => leaves.set(w, dogX(d.id) + ((i + 1) / (mine.length + 1) - 0.5) * CARD_W * 0.8));
  }
  // Between two rows, lines going sideways each get a height of their own unless they are clear of each other.
  const placed: Tree = { width, height: 0, rows: [], litters: [], lines: [] };
  const n = (x: number) => String(Math.round(x * 100) / 100);
  let y = MARGIN;
  rows.forEach((row, r) => {
    const legs = new Map<Unit, { x: number; way: Way }[]>();
    for (const w of ways) {
      const at = w.stops.findIndex((s, k) => k > 0 && row.includes(s));
      if (at < 1) continue;
      const s = w.stops[at];
      legs.set(s, [...(legs.get(s) ?? []), { x: at === 1 ? leaves.get(w)! : middle(w.stops[at - 1]), way: w }]);
    }
    const lanes: [number, number][][] = [];
    const laneOf = new Map<Unit, number>();
    const spread = (u: Unit): [number, number] => { const xs = [...legs.get(u)!.map((l) => l.x), middle(u)]; return [Math.min(...xs), Math.max(...xs)]; };
    for (const u of [...legs.keys()].sort((a, b) => spread(a)[0] - spread(b)[0])) {
      const [a, b] = spread(u);
      let k = lanes.findIndex((lane) => lane.every(([c, d]) => b < c - 0.3 || a > d + 0.3));
      if (k < 0) k = lanes.push([]) - 1;
      lanes[k].push([a, b]);
      laneOf.set(u, k);
    }
    const top = y;
    if (r > 0) y += (lanes.length + 1) * LANE;
    const labelled = row.some((u) => u.litter && (u.litter.sire || u.litter.dam || u.litter.dogs.length > 1));
    const label = y;
    if (labelled) y += LABEL_H + LANE;
    for (const [u, ls] of legs) {
      const lane = top + (laneOf.get(u)! + 1) * LANE, mid = middle(u);
      const end = u.litter ? label : y + CARD_H;
      for (const l of ls) placed.lines.push({ parents: [l.way.parent.id], dogs: l.way.litter.dogs.map((d) => d.id), d: `M${n(l.x)} ${n(top)}V${n(lane)}H${n(mid)}V${n(end)}` });
    }
    const dogs: PlacedDog[] = [];
    for (const u of row) {
      const l = u.litter;
      if (!l) continue;
      l.dogs.forEach((dog, i) => dogs.push({ dog, x: u.x + i * (CARD_W + GAP), y }));
      if (!l.sire && !l.dam && l.dogs.length < 2) continue;
      placed.litters.push({ litter: l, x: u.x, y: label, w: u.w });
      const parents = [l.sire, l.dam].flatMap((p) => p?.id ?? []);
      l.dogs.forEach((d, i) => placed.lines.push({ parents, dogs: [d.id], d: `M${n(middle(u))} ${n(label + LABEL_H)}H${n(u.x + i * (CARD_W + GAP) + CARD_W / 2)}V${n(y)}` }));
    }
    placed.rows.push(dogs);
    y += CARD_H;
  });
  placed.height = y + MARGIN;
  return placed;
}

// ── who is related to whom ───────────────────────────────────────────────────

/** Every ancestor of a dog on record and how many steps up, itself at 0. The shortest way counts. */
export function ancestors(id: string, byId: Map<string, DogRow>): Map<string, number> {
  const out = new Map<string, number>();
  for (let look = [id], n = 0; look.length; n++) {
    const next: string[] = [];
    for (const x of look) {
      const d = byId.get(x);
      if (!d || out.has(x)) continue;
      out.set(x, n);
      next.push(...[d.sireId, d.damId].filter((p) => p !== null));
    }
    look = next;
  }
  return out;
}

/** One dog's own line: itself, everyone it comes from and everyone who comes from it. */
export function lineOf(id: string, dogs: DogRow[]): Set<string> {
  const byId = new Map(dogs.map((d) => [d.id, d]));
  return new Set([...ancestors(id, byId).keys(), ...dogs.filter((d) => ancestors(d.id, byId).has(id)).map((d) => d.id)]);
}

/** The dogs to mark for two that are related: both of them, whoever joins them, and every dog on the way there. */
export function pathOf(a: DogRow, b: DogRow, dogs: DogRow[]): Set<string> {
  const byId = new Map(dogs.map((d) => [d.id, d])), { through } = relation(a, b, dogs);
  const on = [...ancestors(a.id, byId).keys(), ...ancestors(b.id, byId).keys()].filter((x) => { const up = ancestors(x, byId); return through.some((t) => up.has(t)); });
  return new Set([a.id, b.id, ...on]);
}

const by = (d: DogRow, male: string, female: string, either: string) => (d.sex === "Male" ? male : d.sex === "Female" ? female : either);
const names = (list: string[]) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const great = (n: number) => "great-".repeat(Math.max(0, n));

/** How two dogs are related, in sentences. `related` is false when nothing on record joins them. `through` = the dogs that join them. */
export function relation(a: DogRow, b: DogRow, dogs: DogRow[]): { related: boolean; says: string[]; through: string[] } {
  const byId = new Map(dogs.map((d) => [d.id, d]));
  const upA = ancestors(a.id, byId), upB = ancestors(b.id, byId);
  const says: string[] = [];
  const older = upB.has(a.id) ? a : upA.has(b.id) ? b : null;
  if (older) {
    const younger = older === a ? b : a, n = (older === a ? upB : upA).get(older.id)!;
    says.push(`${older.name} is ${younger.name}\u2019s ${n === 1 ? by(older, "father", "mother", "parent") : great(n - 2) + by(older, "grandfather", "grandmother", "grandparent")}.`);
  }
  const parents = (d: DogRow) => [d.sireId, d.damId].filter((p) => p !== null && byId.has(p)) as string[];
  const both = parents(a).filter((p) => parents(b).includes(p));
  const littermates = a.litterId !== null && a.litterId === b.litterId;
  if (littermates) says.push(`${a.name} and ${b.name} are littermates.`);
  else if (both.length === 2) says.push(`${a.name} and ${b.name} have the same parents, from different litters.`);
  else if (both.length === 1) says.push(`${a.name} and ${b.name} share one parent: ${byId.get(both[0])!.name}.`);
  // Other ancestors they share, each only where the two lines meet: one of its puppies is on one dog's line and not on the other's.
  // Anything further up is reached through a dog already named. Two dogs with the same parents share everything above them.
  const meets = (x: string) => dogs.some((d) => (d.sireId === x || d.damId === x) && upA.has(d.id) !== upB.has(d.id));
  const nearest = littermates || both.length === 2 ? [] : [...upA.keys()].filter((x) => upB.has(x) && x !== a.id && x !== b.id && !both.includes(x) && meets(x));
  if (nearest.length) {
    const steps = (d: DogRow, up: Map<string, number>, x: string) => `${d.name}\u2019s ${up.get(x) === 1 ? by(byId.get(x)!, "father", "mother", "parent") : great(up.get(x)! - 2) + by(byId.get(x)!, "grandfather", "grandmother", "grandparent")}`;
    const also = says.length ? "also " : "";
    if (!says.length && nearest.length === 2 && nearest.every((x) => upA.get(x) === 2 && upB.get(x) === 2)) says.push(`${a.name} and ${b.name} are cousins.`);
    says.push(`They ${also}both come from ${names(nearest.map((x) => byId.get(x)!.name))}.`);
    for (const x of nearest.slice(0, 6)) says.push(`${byId.get(x)!.name} is ${steps(a, upA, x)} and ${steps(b, upB, x)}.`);
  }
  return { related: says.length > 0, through: [...(older ? [older.id] : []), ...both, ...nearest], says: says.length ? says : [`Nothing on record joins ${a.name} and ${b.name}.`] };
}
