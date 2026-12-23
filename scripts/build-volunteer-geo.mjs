// Builds public/geo/volunteer-areas.json for the volunteer skills map (Volunteers page). Run after changing us-atlas or
// the areas in src/lib/volunteer-areas.ts: npm run geo
//
//  - florida: the 14 Florida areas as single shapes (counties joined along their shared borders), with the county lines
//    inside them, from us-atlas's Census county boundaries. Small, so the page needn't load the whole country's counties.
//  - states: where a number can sit on each state of the donor map's picture (public/geo/states-albers-10m.json).
//
// "at" is the middle of an area's widest part and the third number of a state is how far that is from its edge; "left" and
// "right" are where the area ends beside "at", islands included, for a name written next to it.

import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runnerImport } from "vite";

const require = createRequire(import.meta.url);
const { module: { FLORIDA_AREAS } } = await runnerImport("./src/lib/volunteer-areas.ts");

function reader(topology) {
  const { scale: [sx, sy], translate: [tx, ty] } = topology.transform;
  const arcs = topology.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
  });
  return (i) => (i < 0 ? arcs[~i].slice().reverse() : arcs[i]);
}
const polygons = (g) => (g.type === "Polygon" ? [g.arcs] : g.type === "MultiPolygon" ? g.arcs : []);

/** Rings from arcs that each belong to one side only: follow each arc to the one that starts where it ends. */
function stitch(arcs) {
  const starts = new Map(), at = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  for (const a of arcs) { const k = at(a[0]); starts.set(k, [...(starts.get(k) ?? []), a]); }
  const rings = [];
  for (const first of arcs) {
    if (!starts.get(at(first[0]))?.includes(first)) continue;
    const ring = [first[0]];
    for (let a = first; a;) {
      const from = starts.get(at(a[0]));
      from.splice(from.indexOf(a), 1);
      ring.push(...a.slice(1));
      a = at(ring[0]) === at(ring[ring.length - 1]) ? null : starts.get(at(ring[ring.length - 1]))?.[0];
    }
    rings.push(ring);
  }
  return rings;
}

const crossings = (rings, y) => rings.flatMap((r) => r.flatMap(([x1, y1], i) => {
  const [x2, y2] = r[(i + 1) % r.length];
  return (y1 > y) !== (y2 > y) ? [x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)] : [];
})).sort((a, b) => a - b);

/** The point inside these rings that is farthest from any edge, near enough: a grid, then a finer one around the best. */
function middle(rings) {
  const all = rings.flat(), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const edges = rings.flatMap((r) => r.map((p, i) => [p, r[(i + 1) % r.length]]));
  const gap = (x, y) => Math.min(...edges.map(([[x1, y1], [x2, y2]]) => {
    const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
  }));
  let best = { x: 0, y: 0, r: -1 }, box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  for (let pass = 0; pass < 3; pass++) {
    const stepX = (box[2] - box[0]) / 24, stepY = (box[3] - box[1]) / 24;
    for (let y = box[1] + stepY / 2; y < box[3]; y += stepY) {
      const cut = crossings(rings, y);
      for (let x = box[0] + stepX / 2; x < box[2]; x += stepX) {
        if (cut.filter((c) => c < x).length % 2 === 0) continue;
        const r = gap(x, y);
        if (r > best.r) best = { x, y, r };
      }
    }
    box = [best.x - stepX, best.y - stepY, best.x + stepX, best.y + stepY];
  }
  return { at: [round(best.x), round(best.y)], r: round(best.r) };
}
const round = (n) => Math.round(n * 10) / 10;
const beside = (rings, y) => { const xs = [-10, -5, 0, 5, 10].flatMap((dy) => crossings(rings, y + dy)); return { left: round(Math.min(...xs)), right: round(Math.max(...xs)) }; };
const area2 = (r) => Math.abs(r.reduce((s, [x1, y1], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x1 * y2 - x2 * y1; }, 0));
const line = (pts) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");

// ── Florida ──
const counties = require("us-atlas/counties-10m.json");
const countyArc = reader(counties);
const shapes = new Map(counties.objects.counties.geometries.filter((g) => g.id.startsWith("12")).map((g) => [g.id, g]));
const listed = FLORIDA_AREAS.flatMap((a) => a.fips);
if (listed.length !== shapes.size || new Set(listed).size !== listed.length || listed.some((f) => !shapes.has(f))) throw new Error("Every Florida county must be in exactly one area.");

const lonLat = [...shapes.values()].flatMap((g) => polygons(g).flat(2).flatMap(countyArc));
const west = Math.min(...lonLat.map((p) => p[0])), east = Math.max(...lonLat.map((p) => p[0]));
const south = Math.min(...lonLat.map((p) => p[1])), north = Math.max(...lonLat.map((p) => p[1]));
// A plain picture, true to shape at Florida's middle: one degree of longitude is narrower than one of latitude.
const squeeze = Math.cos((((south + north) / 2) * Math.PI) / 180), WIDTH = 600, scale = WIDTH / ((east - west) * squeeze);
const flat = ([lon, lat]) => [(lon - west) * squeeze * scale, (north - lat) * scale];
const height = Math.ceil((north - south) * scale);

/** An area in two parts: the number goes on the part with this county, where most of its people live. */
const NUMBER_ON = { "FL-daytona": "12127" };
const inside = (rings, [x, y]) => crossings(rings, y).filter((c) => c < x).length % 2 === 1;
const ringsOf = (f) => polygons(shapes.get(f)).map((p) => p[0].flatMap((i, k) => (k ? countyArc(i).slice(1) : countyArc(i))).map(flat));

const florida = FLORIDA_AREAS.map((area) => {
  const used = area.fips.flatMap((f) => polygons(shapes.get(f)).flat(2));
  const uses = new Map();
  for (const i of used) { const k = i < 0 ? ~i : i; uses.set(k, (uses.get(k) ?? 0) + 1); }
  const rings = stitch(used.filter((i) => uses.get(i < 0 ? ~i : i) === 1).map((i) => countyArc(i).map(flat)));
  const inner = [...uses].filter(([, n]) => n === 2).map(([k]) => countyArc(k).map(flat));
  const bySize = rings.slice().sort((a, b) => area2(b) - area2(a));
  const on = NUMBER_ON[area.id] ? middle(ringsOf(NUMBER_ON[area.id])).at : null;
  const { at } = middle([on ? bySize.find((r) => inside([r], on)) : bySize[0]]);
  return { id: area.id, d: rings.map((r) => `${line(r.slice(0, -1))}Z`).join(""), lines: inner.map(line).join(""), at, ...beside(rings, at[1]) };
});

// ── the states ──
const albers = require("us-atlas/states-albers-10m.json");
const stateArc = reader(albers);
const states = Object.fromEntries(albers.objects.states.geometries.map((g) => {
  const rings = polygons(g).map((p) => p[0].flatMap((i, k) => (k ? stateArc(i).slice(1) : stateArc(i))));
  const { at, r } = middle([rings.sort((a, b) => area2(b) - area2(a))[0]]);
  return [g.id, [...at, r]];
}));

const out = JSON.stringify({ source: "U.S. Census Bureau cartographic boundary files (2017), via us-atlas", florida: { width: WIDTH, height, areas: florida }, states });
writeFileSync("public/geo/volunteer-areas.json", out);
console.log(`Florida: ${florida.length} areas, ${WIDTH} x ${height}. States: ${Object.keys(states).length}. ${Math.round(out.length / 1024)} KB.`);
