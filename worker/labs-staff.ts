// The staff page "Blood work": /api/labs/* (Seth, Dec 28 2026: a named role sees all of it).
//
//   GET /        everyone who saved some: how many papers, the last day, how many results are outside their own paper's range
//   GET /:id     one person's papers with every line
//
// The Apex class WCF_AppLabs decides who gets an answer, as the signed-in person: the Blood work role (WCF_Lab_Viewer) only, and never
// one's own. View only: no change, no export. Each look goes in the activity log: whose, never a day, a test or a result. No AI agent
// tool reads any of this, and none may be added.

import { Hono } from "hono";
import { useMock } from "./data";
import { list, obj, unreadable } from "./fitness-data";
import { handleSfError, isSampleId, isSfId, requireSession, type C } from "./guard";
import { paperIn } from "./labs";
import { oneLine } from "./labs-in";
import { samplePeopleLabs, samplePersonLabs } from "./labs-sample";
import { SalesforceError, apex } from "./salesforce";
import { audit } from "./session";
import type { Env, Vars } from "./types";
import { isDay } from "../src/lib/handler";
import type { LabPeople, PersonLabs } from "../src/lib/labs";

const BASE = "/services/apexrest/wcfapplabs/v1";
const isPerson = (x: unknown): x is string => typeof x === "string" && (isSfId(x) || isSampleId(x));
const count = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.round(x) : 0);

export function shapePeopleLabs(raw: unknown): LabPeople {
  const o = obj(raw);
  if (!Array.isArray(o.people)) throw unreadable("the list");
  return {
    people: list(o.people, 2000).flatMap((p) => {
      const name = oneLine(p.name, 121);
      return isPerson(p.id) && name ? [{ id: p.id, name, reports: count(p.reports), lastOn: isDay(p.lastOn) ? p.lastOn : null, tests: count(p.tests), outside: count(p.outside) }] : [];
    }),
  };
}
export function shapePersonLabs(raw: unknown, id: string): PersonLabs {
  const o = obj(raw), name = oneLine(o.name, 121);
  // Salesforce answers with the long form of an Id.
  if (typeof o.id !== "string" || o.id.slice(0, 15) !== id.slice(0, 15) || !name || !Array.isArray(o.reports)) throw unreadable("the blood tests");
  return { id: o.id, name, reports: list(o.reports, 200).flatMap((r) => paperIn(r) ?? []) };
}

export const labsStaff = new Hono<{ Bindings: Env; Variables: Vars }>();
labsStaff.use("*", requireSession, async (c, next) => {
  if (new URL(c.req.url).search !== "") return c.json({ error: "bad_request" }, 400);
  await next();
});

async function look<T>(c: C, id: string | null, what: string, get: () => Promise<T>) {
  const s = c.get("session");
  const log = (outcome: "ok" | "denied" | "error", detail: string) => audit(c.env, { sfUserId: s.sfUserId, actorName: s.displayName, action: "labs.view", recordId: id, outcome, detail });
  try {
    const r = await get();
    await log("ok", what);
    return c.json(r);
  } catch (e) {
    const code = e instanceof SalesforceError ? e.code : "error";
    await log(code === "forbidden" || code === "not_found" ? "denied" : "error", `${what} (${code})`);
    return handleSfError(c, e);
  }
}

labsStaff.get("/", (c) => look(c, null, "looked at the blood work list", async () =>
  shapePeopleLabs(useMock(c.env, c.req.url) ? samplePeopleLabs() : await apex<unknown>(c.env, c.get("session"), "GET", "/people", undefined, undefined, BASE))));

labsStaff.get("/:id", (c) => {
  const id = c.req.param("id"), mock = useMock(c.env, c.req.url);
  if (!(isSfId(id) || (mock && isSampleId(id)))) return c.json({ error: "bad_request" }, 400);
  return look(c, id, "looked at one person's blood work", async () => {
    const r = mock ? samplePersonLabs(id) : await apex<unknown>(c.env, c.get("session"), "GET", "/person", { id }, undefined, BASE);
    if (!r) throw new SalesforceError("not_found", "sample person");
    return shapePersonLabs(r, id);
  });
});
