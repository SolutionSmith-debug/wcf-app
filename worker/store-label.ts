// Shipping labels for shop orders, bought from WCF's own ShipStation account (Seth, Dec 24 2026: "manage our full shop
// workflow from the backend, including generating shipping labels").
//
//   POST /api/store/orders/:id/label         what ShipStation holds: ready for a label, or the label it has
//   POST /api/store/orders/:id/label/prices  {ounces, length, width, height}  saves the packed box and prices each service
//   POST /api/store/orders/:id/label/buy     {ref}  buys at a price that was shown. Spends postage; ShipStation then marks the
//                                            order shipped, and the customer gets their tracking email
//   POST /api/store/orders/:id/label/print   the label as a PDF
//   POST /api/store/orders/:id/label/void    cancels it, asks for the postage back, and opens the order again
//
// Who may: WCF Store Orders, asked of Salesforce every time. The browser sends an order number and a sealed price, never a
// ShipStation id. Only an order the shop says is paid, printed and not held gets a label. One order can't be bought twice: a
// claim in D1 (the order number, for 10 minutes) stops a second press, and ShipStation is asked for a label it already has.
// The buyer's address is only on the PDF, which isn't kept here. The log gets the order number and the step, never a price.

import { Hono } from "hono";
import { goodBox, type LabelLook, type StoreOrder } from "../src/lib/store";
import { open, seal } from "./crypto";
import { useMock } from "./data";
import { jsonObject, requireAppWrite, requireSession, type C } from "./guard";
import { now } from "./session";
import { ShopError, shopConfigured } from "./shop";
import { ShipError, buy, choose, findShipment, labelPdf, labels, labelsConfigured, pack, prices, voidLabel, withoutBuyer, type Label, type Shipment } from "./shipstation";
import { mockBuy, mockLook, mockPdf, mockPrices, mockVoid } from "./store-label-sample";
import { ORDER_ID, findOrder, logOrder, mayUse, reopenOrder, storeFail, trackingUrl } from "./store";
import type { Env, Vars } from "./types";

/** A shown price can be bought for this long. */
const PRICE_S = 20 * 60;
const CLAIM_S = 10 * 60;

/** Why not, in the app's own words. */
export class LabelNo extends Error {
  constructor(readonly code: string, readonly status: 400 | 404 | 409 | 502 = 409, readonly said = "") { super(code); }
}

const claimKey = (id: string) => `store_label:${id}`;
/** Only one buyer at a time for an order. Old claims go as new ones come. */
async function claim(env: Env, id: string): Promise<boolean> {
  const t = now();
  await env.DB.prepare("DELETE FROM app_state WHERE key LIKE 'store_label:%' AND updated_at < ?").bind(t - CLAIM_S).run();
  return (await env.DB.prepare("INSERT INTO app_state (key, value, updated_at) VALUES (?1, '1', ?2) ON CONFLICT (key) DO NOTHING RETURNING key").bind(claimKey(id), t).first()) !== null;
}
const letGo = (env: Env, id: string) => env.DB.prepare("DELETE FROM app_state WHERE key = ?").bind(claimKey(id)).run();

const shown = (l: Label): LabelLook => ({ state: "bought", label: { ...l.shown, url: l.shown.number ? trackingUrl(l.shown.carrier, l.shown.number) : null } });

async function theOrder(c: C, id: string): Promise<StoreOrder> {
  const o = await findOrder(c, Number(id));
  if (!o) throw new LabelNo("order_not_found", 404);
  return o;
}
async function theShipment(c: C, o: StoreOrder): Promise<Shipment> {
  const state = /(?:^|, )([A-Z]{2})$/.exec(o.place ?? "")?.[1] ?? null;
  const s = await findShipment(c.env, { number: o.number, placedAt: o.placedAt, state });
  if (s === "none") throw new LabelNo("not_in_shipstation");
  if (s === "many") throw new LabelNo("split_order");
  return s;
}
const mustShip = (o: StoreOrder) => { if (o.step !== "ship") throw new LabelNo("not_ready_to_ship"); };

const answers: Record<ShipError["code"], [string, 409 | 502]> = {
  refused: ["label_refused", 409], bad_address: ["label_address", 409], no_funds: ["label_no_funds", 409], bad_key: ["label_key", 502], unknown: ["shipstation_unavailable", 502],
};

/** A plain no from ShipStation, with its reason for staff. Anything else as it was. */
function inWords(e: unknown, s: Shipment): unknown {
  if (!(e instanceof ShipError) || (e.code !== "refused" && e.code !== "bad_address")) return e;
  console.error("store_label", e.message);
  return new LabelNo(...answers[e.code], withoutBuyer(e.said, s));
}

/** The checks every label route shares, then the work, then what went wrong in the app's words. */
async function run(c: C, action: string | null, work: (id: string) => Promise<Response>): Promise<Response> {
  const id = c.req.param("id") ?? "";
  if (!ORDER_ID.test(id)) return c.json({ error: "bad_request" }, 400);
  if (!useMock(c.env, c.req.url)) {
    try {
      await mayUse(c);
    } catch (e) {
      if (action) await logOrder(c, action, id, "denied");
      return storeFail(c, e);
    }
    if (!shopConfigured(c.env) || !labelsConfigured(c.env)) return c.json({ error: "labels_off" }, 409);
  }
  try {
    const r = await work(id);
    if (action) await logOrder(c, action, id, "ok");
    return r;
  } catch (e) {
    let no: LabelNo;
    if (e instanceof LabelNo) no = e;
    else if (e instanceof ShipError) no = new LabelNo(...answers[e.code]);
    else if (e instanceof ShopError) no = new LabelNo("shop_unavailable", 502);
    else throw e;
    if (!(e instanceof LabelNo)) console.error("store_label", e.message);
    if (action) await logOrder(c, action, id, "error", no.code);
    return c.json({ error: no.code, ...(no.said ? { said: no.said } : {}) }, no.status);
  }
}

export const storeLabel = new Hono<{ Bindings: Env; Variables: Vars }>();
storeLabel.use("/orders/:id/label", requireSession, requireAppWrite);
storeLabel.use("/orders/:id/label/*", requireSession, requireAppWrite);

storeLabel.post("/orders/:id/label", (c) => run(c, null, async (id) => {
  const o = await theOrder(c, id);
  if (useMock(c.env, c.req.url)) return c.json(mockLook(o));
  const s = await theShipment(c, o), have = await labels(c.env, s.id);
  if (have.length) return c.json(shown(have[0]));
  mustShip(o);
  return c.json({ state: "ready", box: s.box, asked: s.asked ?? o.shipping } satisfies LabelLook);
}));

storeLabel.post("/orders/:id/label/prices", async (c) => {
  const body = await jsonObject(c), box = body && Object.keys(body).length === 4 ? goodBox(body) : null;
  if (!box) return c.json({ error: "bad_request" }, 400);
  return run(c, null, async (id) => {
    const o = await theOrder(c, id);
    mustShip(o);
    const mock = useMock(c.env, c.req.url);
    let shipment = "sample", got: Awaited<ReturnType<typeof prices>>;
    if (mock) got = mockPrices(box);
    else {
      const s = await theShipment(c, o);
      if (s.status !== "pending" || (await labels(c.env, s.id)).length) throw new LabelNo("has_label");
      await pack(c.env, s, box).catch((e) => { throw inWords(e, s); });
      shipment = s.id;
      got = await prices(c.env, s.id);
    }
    if (got.rates.length === 0) throw new LabelNo("no_prices");
    const until = now() + PRICE_S;
    const list = await Promise.all(got.rates.map(async ({ carrierId, code, ...r }) => ({ ref: await seal(c.env.TOKEN_ENC_KEY, JSON.stringify({ k: "label", o: id, r: carrierId, v: code, s: shipment, u: until })), ...r })));
    return c.json({ prices: list, balance: got.balance });
  });
});

async function readPrice(c: C, id: string, ref: string): Promise<{ carrier: string; service: string; shipment: string }> {
  let p: Record<string, unknown> = {};
  try {
    p = JSON.parse(await open(c.env.TOKEN_ENC_KEY, ref)) as Record<string, unknown>;
  } catch { /* not one of ours */ }
  if (p.k !== "label" || p.o !== id || typeof p.r !== "string" || typeof p.v !== "string" || typeof p.s !== "string" || typeof p.u !== "number") throw new LabelNo("bad_request", 400);
  if (p.u < now()) throw new LabelNo("price_old");
  return { carrier: p.r, service: p.v, shipment: p.s };
}

storeLabel.post("/orders/:id/label/buy", async (c) => {
  const body = await jsonObject(c);
  if (!body || Object.keys(body).length !== 1 || typeof body.ref !== "string" || body.ref.length > 2000) return c.json({ error: "bad_request" }, 400);
  const ref = body.ref;
  return run(c, "store.label_bought", async (id) => {
    const p = await readPrice(c, id, ref);
    if (!(await claim(c.env, id))) throw new LabelNo("label_busy");
    let bought = false, unsure = false;
    try {
      // The shop is asked again right before money is spent: the order may have been held, refunded or shipped meanwhile.
      const o = await theOrder(c, id);
      mustShip(o);
      if (useMock(c.env, c.req.url)) return c.json(mockBuy(o, p.service));
      const s = await theShipment(c, o);
      if (s.id !== p.shipment || s.status !== "pending" || (await labels(c.env, s.id)).length) throw new LabelNo("has_label");
      // Nothing is bought yet here, so an unclear answer is no more than "try again".
      await choose(c.env, s, p.carrier, p.service).catch((e) => { throw inWords(e, s); });
      let l: Label;
      try {
        l = await buy(c.env, s.id);
      } catch (x) {
        const e = inWords(x, s);
        if (!(e instanceof ShipError) || e.code !== "unknown") throw e;
        // It may have been bought all the same: look before saying anything.
        unsure = true;
        const have = await labels(c.env, s.id).catch(() => []);
        if (!have.length) throw new LabelNo("label_unknown", 502);
        l = have[0];
      }
      bought = true;
      return c.json(shown(l));
    } finally {
      // Kept after a purchase or an unclear answer, so another press can't buy a second one while ShipStation catches up.
      if (!bought && !unsure) await letGo(c.env, id);
    }
  });
});

/** The label an order has now. */
async function theLabel(c: C, id: string): Promise<{ o: StoreOrder; l: Label }> {
  const o = await theOrder(c, id), have = await labels(c.env, (await theShipment(c, o)).id);
  if (!have.length) throw new LabelNo("no_label");
  return { o, l: have[0] };
}

storeLabel.post("/orders/:id/label/print", (c) => run(c, "store.label_printed", async (id) => {
  const file = useMock(c.env, c.req.url) ? mockPdf(await theOrder(c, id)) : await labelPdf(c.env, (await theLabel(c, id)).l);
  return new Response(file, { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="WCF-label-${id}.pdf"` } });
}));

storeLabel.post("/orders/:id/label/void", (c) => run(c, "store.label_voided", async (id) => {
  let o: StoreOrder;
  if (useMock(c.env, c.req.url)) mockVoid(o = await theOrder(c, id));
  else {
    const got = await theLabel(c, id);
    o = got.o;
    if (!(await voidLabel(c.env, got.l.id))) throw new LabelNo("void_refused");
  }
  await letGo(c.env, id);
  // The label is gone whatever the shop says next, so the answer keeps the two apart.
  return c.json({ voided: true, reopened: o.step === "shipped" ? await reopenOrder(c, o.id) : true });
}));
