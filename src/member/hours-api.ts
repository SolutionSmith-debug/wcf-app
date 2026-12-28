import { ApiError, send } from "../lib/api";
import { VOLUNTEER_TERMS } from "../lib/member-events";
import type { MyHours, WorkEntry } from "../lib/volunteer-hours";
import { keepPage } from "./keep-page";

/** Where a volunteer's hours come from: their account, or their own link. href or save, for the certificate. */
export interface HoursSource {
  read: () => Promise<MyHours>;
  send: (e: WorkEntry, agree: boolean) => Promise<MyHours>;
  undo: (ref: string) => Promise<MyHours>;
  href?: (period: string) => string;
  save?: (period: string) => Promise<void>;
}
const post = <T,>(path: string, body: Record<string, unknown>) => send<T>(path, { method: "POST", body: JSON.stringify(body) });
const agreed = (agree: boolean) => (agree ? { agree: VOLUNTEER_TERMS.version } : {});

export const accountHours: HoursSource = {
  read: () => send("/api/member/hours"),
  send: (e, agree) => keepPage(() => post("/api/member/hours", { ...e, ...agreed(agree) })),
  undo: (ref) => keepPage(() => post("/api/member/hours/undo", { ref })),
  href: (period) => `/api/member/hours/certificate/${period}.pdf`,
};

/** The token goes in the body of each call, never in an address. */
export function linkHours(token: string): HoursSource {
  const at = (step: string) => `/api/hours-link/${step}`;
  return {
    read: () => post(at("open"), { token }),
    send: (e, agree) => post(at("log"), { token, ...e, ...agreed(agree) }),
    undo: (ref) => post(at("undo"), { token, ref }),
    save: async (period) => {
      const res = await fetch(at("certificate"), { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-WCF-App": "1" }, body: JSON.stringify({ token, period }) });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        throw new ApiError(res.status, typeof b.error === "string" ? b.error : `http_${res.status}`, b);
      }
      const url = URL.createObjectURL(await res.blob()), a = document.createElement("a");
      a.href = url;
      a.download = "WCF-Service-Hours.pdf";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  };
}
