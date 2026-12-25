import { useEffect, useState } from "react";
import { ALERTS_CHANGED_EVENT, alertsApi } from "../lib/alerts-api";
import { onLink, type Route } from "../lib/router";

const EVERY_MS = 5 * 60 * 1000;

/** "Alerts" in the header with how many are waiting. Counts again every 5 minutes while the tab is open, and after marking done. */
export function AlertBell({ route }: { route: Route }) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      alertsApi.feed().then((f) => live && setCount(f.count)).catch(() => live && setCount(null));
    };
    load();
    const t = window.setInterval(load, EVERY_MS);
    document.addEventListener("visibilitychange", load);
    window.addEventListener(ALERTS_CHANGED_EVENT, load);
    return () => {
      live = false;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener(ALERTS_CHANGED_EVENT, load);
    };
  }, []);

  const n = count ?? 0;
  return (
    <a href="/alerts" onClick={onLink} className="bell cut" aria-current={route.name === "alerts" ? "page" : undefined}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" focusable="false">
        <path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.84V3a1.5 1.5 0 0 0-3 0v1.16A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2Z" />
      </svg>
      <span className="bell-text">Alerts</span>
      {n > 0 && <span className="bell-count" aria-hidden="true">{n > 99 ? "99+" : n}</span>}
      {count !== null && <span className="sr-only">{n === 0 ? ", none waiting" : `, ${n} waiting`}</span>}
    </a>
  );
}
