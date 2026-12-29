// The Family tree tab: who is in which family, where each dog is drawn, and how two dogs are related.
import { describe, expect, it } from "vitest";
import { CARD_W, families, layout, lineOf, pathOf, relation, type Tree } from "../src/lib/dog-family";
import type { DogRow } from "../src/lib/dog-health";

/** name: [sex, litter, father, mother]. Names stand in for Ids. */
const make = (all: Record<string, [sex: string, litter?: string | null, sire?: string | null, dam?: string | null]>): DogRow[] =>
  Object.entries(all).map(([name, [sex, litter, sire, dam]], i) => ({
    id: name, name, sex: sex === "M" ? "Male" : "Female", status: null, breed: null, bornOn: `20${10 + i}-01-01`, handlerId: null, handlerName: null,
    litter: litter ?? null, litterId: litter ?? null, sireId: sire ?? null, damId: dam ?? null, heats: [],
  }));
const PACK = make({
  Titan: ["M"], Freya: ["F"], Duke: ["M"], Willow: ["F"], Nova: ["F", "E", "Titan", "Freya"],
  Luna: ["F", "B", "Duke", "Nova"], Bear: ["M", "B", "Duke", "Nova"], Rex: ["M", "C", "Duke", "Willow"], Atlas: ["M"],
  Juniper: ["F", "D", "Atlas", "Luna"], Pip: ["M", "F", "Bear", "Ivy"], Ivy: ["F"], Scout: ["M"], Moss: ["M", "Z"], Fern: ["F", "Z"],
});
const get = (n: string, dogs = PACK) => dogs.find((d) => d.name === n)!;
const says = (a: string, b: string, dogs = PACK) => relation(get(a, dogs), get(b, dogs), dogs).says;

function clear(t: Tree): void {
  for (const row of t.rows) {
    const xs = row.map((p) => p.x).sort((a, b) => a - b);
    xs.slice(1).forEach((x, i) => expect(x - xs[i]).toBeGreaterThanOrEqual(CARD_W));
    for (const p of row) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x + CARD_W).toBeLessThanOrEqual(t.width); expect(p.y).toBeLessThan(t.height); }
  }
}

describe("families", () => {
  it("joins dogs by parents, puppies and litters, and names whoever is left", () => {
    const f = families(PACK);
    expect(f.families.map((x) => x.dogs.length)).toEqual([12, 2]);
    expect(f.families[1].dogs.map((d) => d.name)).toEqual(["Moss", "Fern"]);
    expect(f.alone.map((d) => d.name)).toEqual(["Scout"]);
    expect(families([])).toEqual({ families: [], alone: [] });
  });

  it("a parent the list doesn't have is left out", () => {
    expect(families(make({ A: ["M", "L", "gone", null] })).alone).toHaveLength(1);
  });
});

describe("where each dog is drawn", () => {
  it("every dog once, below both its parents, and none on top of another", () => {
    const f = families(PACK).families[0], t = layout(f);
    expect(t.rows.flat().map((p) => p.dog.name).sort()).toEqual(f.dogs.map((d) => d.name).sort());
    const row = new Map(t.rows.flatMap((r, i) => r.map((p) => [p.dog.name, i] as const)));
    for (const d of f.dogs) for (const p of [d.sireId, d.damId]) if (p) expect(row.get(d.name)!).toBeGreaterThan(row.get(p)!);
    expect([row.get("Titan"), row.get("Duke"), row.get("Atlas"), row.get("Juniper")]).toEqual([0, 1, 2, 3]);
    clear(t);
  });

  it("copes with a father who also had puppies with his own granddaughter, and with a wrong record that goes in a circle", () => {
    const back = make({ Old: ["M"], Ma: ["F"], Kid: ["F", "1", "Old", "Ma"], Pa: ["M"], Grand: ["F", "2", "Pa", "Kid"], Last: ["M", "3", "Old", "Grand"] });
    const t = layout(families(back).families[0]);
    expect(t.rows).toHaveLength(4);
    clear(t);
    const loop = make({ A: ["M", "1", "B"], B: ["M", "2", "A"] });
    expect(layout(families(loop).families[0]).rows.flat()).toHaveLength(2);
    expect(relation(loop[0], loop[1], loop).related).toBe(true);
  });

  it("a big kennel is still laid out quickly and clear", () => {
    const all: Record<string, [string, string?, string?, string?]> = {};
    for (let i = 0; i < 10; i++) all[`0-${i}`] = [i % 2 ? "F" : "M"];
    for (let g = 1; g < 8; g++) for (let i = 0; i < 60; i++) { const l = Math.floor(i / 6); all[`${g}-${i}`] = [i % 2 ? "F" : "M", `${g}/${l}`, `${g - 1}-${(l * 2) % 10}`, `${g - 1}-${(l * 2 + 3) % 10}`]; }
    for (const f of families(make(all)).families) clear(layout(f));
  });
});

describe("how two dogs are related", () => {
  it.each([
    ["Luna", "Duke", ["Duke is Luna\u2019s father."]],
    ["Titan", "Luna", ["Titan is Luna\u2019s grandfather."]],
    ["Juniper", "Freya", ["Freya is Juniper\u2019s great-grandmother."]],
    ["Luna", "Bear", ["Luna and Bear are littermates."]],
    ["Luna", "Rex", ["Luna and Rex share one parent: Duke."]],
    ["Juniper", "Pip", ["Juniper and Pip are cousins.", "They both come from Duke and Nova.", "Duke is Juniper\u2019s grandfather and Pip\u2019s grandfather.", "Nova is Juniper\u2019s grandmother and Pip\u2019s grandmother."]],
    ["Juniper", "Rex", ["They both come from Duke.", "Duke is Juniper\u2019s grandfather and Rex\u2019s father."]],
    ["Atlas", "Luna", ["Nothing on record joins Atlas and Luna."]],
  ])("%s and %s", (a, b, want) => {
    expect(says(a, b)).toEqual(want);
  });

  it("says every way when there are two, and full siblings from two litters", () => {
    const d = make({ Old: ["M"], Ma: ["F"], Kid: ["F", "1", "Old", "Ma"], Bro: ["M", "2", "Old", "Ma"], Pup: ["M", "3", "Bro", "Kid"] });
    expect(says("Kid", "Bro", d)).toEqual(["Kid and Bro have the same parents, from different litters."]);
    expect(says("Pup", "Kid", d)).toEqual(["Kid is Pup\u2019s mother.", "They also both come from Old and Ma.", "Old is Pup\u2019s grandfather and Kid\u2019s father.", "Ma is Pup\u2019s grandmother and Kid\u2019s mother."]);
  });

  it("two dogs' path is only the dogs that join them", () => {
    expect([...pathOf(get("Juniper"), get("Rex"), PACK)].sort()).toEqual(["Duke", "Juniper", "Luna", "Rex"]);
    expect([...pathOf(get("Moss"), get("Fern"), PACK)].sort()).toEqual(["Fern", "Moss"]);
    expect([...pathOf(get("Atlas"), get("Rex"), PACK)].sort()).toEqual(["Atlas", "Rex"]);
  });

  it("a dog's line is its ancestors and descendants, not its brothers", () => {
    expect([...lineOf("Luna", PACK)].sort()).toEqual(["Duke", "Freya", "Juniper", "Luna", "Nova", "Titan"]);
  });
});
