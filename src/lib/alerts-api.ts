// The staff side's calls for alerts and the super admin "Alerts and reports" settings (worker/alerts.ts).
import { ApiError, SIGNED_OUT_EVENT, send } from "./api";
import type { AlertFeed, AlertSave, AlertSettings } from "./alerts";

/** Fired after alerts are marked done or put back, so the bell in the header counts again. */
export const ALERTS_CHANGED_EVENT = "wcf:alerts-changed";

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(path, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

export const alertsApi = {
  feed: () => req<AlertFeed>("/api/alerts"),
  mark: async (keys: string[], done: boolean) => {
    const r = await req<{ ok: true; done: number }>(`/api/alerts/${done ? "done" : "undone"}`, { method: "POST", body: JSON.stringify({ keys }) });
    window.dispatchEvent(new Event(ALERTS_CHANGED_EVENT));
    return r;
  },
  settings: () => req<AlertSettings>("/api/alerts/settings"),
  save: (change: AlertSave) => req<AlertSettings>("/api/alerts/settings", { method: "POST", body: JSON.stringify(change) }),
};
