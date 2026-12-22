// A US ZIP code to a point on the map, here in the Worker, so the ZIP a member types goes to no geocoding company.
// The table (zip-points.ts) is the Census ZCTA Gazetteer to 2 decimal places, read the first time it's needed.
//
// A ZIP that is only PO boxes, one building or one big organisation has no Census area, so it has no point here.
// We don't guess one: a wrong point would list the wrong places as "near you".

import { ZIP_COUNT, ZIP_POINTS } from "./zip-points";

export interface Point { lat: number; lng: number }

let zips: Uint32Array | null = null, lats: Int16Array, lngs: Int16Array;

function load(): void {
  const bytes = Uint8Array.from(atob(ZIP_POINTS), (ch) => ch.charCodeAt(0));
  const z = new Uint32Array(ZIP_COUNT), la = new Int16Array(ZIP_COUNT), lo = new Int16Array(ZIP_COUNT);
  let at = 0;
  const next = (): number => {
    let n = 0, mul = 1, b: number;
    do {
      b = bytes[at++];
      n += (b & 0x7f) * mul;
      mul *= 128;
    } while (b & 0x80);
    return n % 2 === 0 ? n / 2 : -(n + 1) / 2; // zigzag
  };
  let zip = 0, lat = 0, lng = 0;
  for (let i = 0; i < ZIP_COUNT; i++) {
    zip += next(); lat += next(); lng += next();
    z[i] = zip; la[i] = lat; lo[i] = lng;
  }
  if (at !== bytes.length) throw new Error("zip_points_corrupt");
  zips = z; lats = la; lngs = lo;
}

/** "33458" or "33458-1234" (spaces around it allowed) to its 5 digits; anything else is not a ZIP code. */
export function cleanZip(x: unknown): string | null {
  if (typeof x !== "string" || x.length > 20) return null;
  const m = /^\s*(\d{5})(?:-?\d{4})?\s*$/.exec(x);
  return m ? m[1] : null;
}

/** The ZIP's point, or null when the Census has no area for it. */
export function zipPoint(zip5: string): Point | null {
  if (!/^\d{5}$/.test(zip5)) return null;
  if (!zips) load();
  const want = Number(zip5);
  let lo = 0, hi = zips!.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, v = zips![mid];
    if (v === want) return { lat: lats[mid] / 100, lng: lngs[mid] / 100 };
    if (v < want) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}
