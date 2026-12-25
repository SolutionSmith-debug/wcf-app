// Sample shipping labels (localhost only). No money, no carrier, and every order is made up (store.ts).

import type { Box, LabelLook, StoreOrder } from "../src/lib/store";
import { mockMove, trackingUrl } from "./store";
import type { Rate } from "./shipstation";

const RATES: Omit<Rate, "cents" | "insurance">[] = [
  { carrierId: "sample", code: "usps_ground_advantage", carrier: "USPS", service: "USPS Ground Advantage", days: 4 }, { carrierId: "sample", code: "ups_ground_saver", carrier: "UPS", service: "UPS Ground Saver", days: 5 },
  { carrierId: "sample", code: "usps_priority_mail", carrier: "USPS", service: "USPS Priority Mail", days: 2 }, { carrierId: "sample", code: "ups_2nd_day_air", carrier: "UPS", service: "UPS 2nd Day Air", days: 2 },
];
const START = [512, 655, 874, 1930];

const bought = (o: StoreOrder): LabelLook => {
  const t = o.tracking[0];
  return { state: "bought", label: { carrier: t.carrier, service: "USPS Ground Advantage", number: t.number, url: trackingUrl(t.carrier, t.number), cents: 512, boughtAt: o.shippedAt } };
};
export const mockLook = (o: StoreOrder): LabelLook =>
  (o.tracking.length ? bought(o) : { state: "ready", box: { ounces: 7, length: 8, width: 6, height: 4 }, asked: o.shipping });
export const mockPrices = (b: Box): { rates: Rate[]; balance: number } =>
  ({ rates: RATES.map((r, i) => ({ ...r, cents: START[i] + Math.round(b.ounces) * 9, insurance: 0 })), balance: 5760 });
export function mockBuy(o: StoreOrder, code: string): LabelLook {
  const carrier = RATES.find((r) => r.code === code)?.carrier ?? "USPS", number = `SAMPLE${o.id}`;
  mockMove(o.id, { to: "shipped", carrier, number });
  return bought({ ...o, tracking: [{ carrier, number, url: null }], shippedAt: new Date().toISOString() });
}
export const mockVoid = (_o: StoreOrder): void => {};
export function mockPdf(o: StoreOrder): ArrayBuffer {
  const page = `BT /F1 18 Tf 24 380 Td (SAMPLE LABEL) Tj 0 -28 Td (Order ${o.id}. Not for mailing.) Tj ET`;
  const parts = [
    "<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 288 432] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${page.length} >>\nstream\n${page}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let s = "%PDF-1.4\n";
  const at = parts.map((p, i) => { const n = s.length; s += `${i + 1} 0 obj\n${p}\nendobj\n`; return n; });
  const xref = s.length;
  s += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(s).buffer as ArrayBuffer;
}
