// A small TopoJSON reader for the donor map: turns the U.S. Census boundary files in public/geo/ (from us-atlas,
// already projected to a 975 x 610 picture) into SVG paths. No outside library, nothing fetched from another site.

interface Geometry {
  type: "Polygon" | "MultiPolygon" | null;
  id?: string;
  properties?: { name?: string };
  arcs?: number[][] | number[][][];
}
export interface Topology {
  type: "Topology";
  transform?: { scale: [number, number]; translate: [number, number] };
  arcs: [number, number][][];
  objects: Record<string, { type: "GeometryCollection"; geometries: Geometry[] }>;
}
/** box: left, top, right, bottom. */
export interface Shape { id: string; name: string; d: string; box: [number, number, number, number] }

function decodeArcs(t: Topology): [number, number][][] {
  if (!t.transform) return t.arcs;
  const [sx, sy] = t.transform.scale, [tx, ty] = t.transform.translate;
  return t.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * sx + tx, y * sy + ty] as [number, number];
    });
  });
}

function ring(indexes: number[], arcs: [number, number][][], box: Shape["box"]): string {
  const pts: [number, number][] = [];
  indexes.forEach((i, k) => {
    const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i];
    a.forEach((p, j) => { if (k === 0 || j > 0) pts.push(p); });
  });
  for (const [x, y] of pts) {
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
  }
  // Two decimals: a small state fills the whole picture once it is opened.
  return pts.length ? `M${pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join("L")}Z` : "";
}

/** One SVG path per area in the named object (states or counties), keyed by its FIPS code. */
export function shapes(t: Topology, object: string): Shape[] {
  const arcs = decodeArcs(t);
  return (t.objects[object]?.geometries ?? []).flatMap((g) => {
    if (!g.id || !g.arcs) return [];
    const polys = (g.type === "Polygon" ? [g.arcs] : g.type === "MultiPolygon" ? g.arcs : []) as number[][][];
    const box: Shape["box"] = [Infinity, Infinity, -Infinity, -Infinity];
    const d = polys.map((rings) => rings.map((r) => ring(r, arcs, box)).join("")).join("");
    return d ? [{ id: String(g.id), name: g.properties?.name ?? "", d, box }] : [];
  });
}

/**
 * Up to k shading classes for these values, by rank (each class holds about the same number of areas), keeping
 * equal values together. Returns each class's [lowest, highest].
 */
export function classes(values: number[], k: number): [number, number][] {
  const v = values.filter((x) => x > 0).sort((a, b) => a - b);
  const out: [number, number][] = [];
  let start = 0;
  for (let i = 1; i <= k && start < v.length; i++) {
    let end = Math.max(start, Math.ceil((i * v.length) / k) - 1);
    while (end + 1 < v.length && v[end + 1] === v[end]) end++;
    out.push([v[start], v[end]]);
    start = end + 1;
  }
  return out;
}
