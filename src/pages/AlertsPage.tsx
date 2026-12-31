import { useEffect, useMemo, useRef, useState } from "react";
import { ALERT_AREAS, PER_KIND, fullKinds, moreWaiting, type AlertArea, type AlertFeed, type AlertItem } from "../lib/alerts";
import { alertsApi } from "../lib/alerts-api";
import { errorText } from "../lib/api";
import { addDays, shortDate, timeOfDay, todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { Filter } from "../components/Filter";

function dayLabel(on: string): string {
  const today = todayEt();
  if (on === today) return "Today";
  if (on === addDays(today, -1)) return "Yesterday";
  return shortDate(on);
}

/**
 * Alerts: each thing the daily report emails list (a new interest form, an intake, a service dog application, a website
 * inquiry, a form problem...), newest first, until the person marks it done. Seth, Dec 21 2026: "the daily reports
 * should show up as alerts". Only records this person can read in Salesforce; never their own record.
 */
export function AlertsPage({ area: start }: { area: string | null }) {
  const [feed, setFeed] = useState<AlertFeed | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [area, setArea] = useState<AlertArea | null>(ALERT_AREAS.find((a) => a === start) ?? null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ keys: string[]; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(0);
  const undoRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let live = true;
    alertsApi.feed().then((f) => { if (live) { setFeed(f); setHidden(new Set()); setErr(null); } }).catch((e) => live && setErr(errorText(e)));
    return () => { live = false; };
  }, [n]);

  const areas = useMemo(() => ALERT_AREAS.filter((a) => feed?.kinds.some((k) => k.area === a)), [feed]);
  const open = (feed?.items ?? []).filter((i) => !hidden.has(i.key));
  const shown = open.filter((i) => !area || i.area === area);
  const days: { on: string; items: AlertItem[] }[] = [];
  for (const i of shown) {
    const last = days[days.length - 1];
    if (last && last.on === i.on) last.items.push(i); else days.push({ on: i.on, items: [i] });
  }

  async function mark(keys: string[], text: string) {
    if (!keys.length) return;
    setBusy(true);
    setErr(null);
    try {
      await alertsApi.mark(keys, true);
      setHidden((h) => new Set([...h, ...keys]));
      setUndo({ keys, text });
      requestAnimationFrame(() => undoRef.current?.focus());
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function putBack() {
    if (!undo) return;
    setBusy(true);
    try {
      await alertsApi.mark(undo.keys, false);
      setHidden((h) => new Set([...h].filter((k) => !undo.keys.includes(k))));
      // Put back after the list was read again: those alerts aren't in it any more, so read it once more.
      if (undo.keys.some((k) => !feed?.items.some((i) => i.key === k))) setN((x) => x + 1);
      setUndo(null);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const head = (
    <div className="page-head">
      <h1>Alerts</h1>
      <p className="fresh">
        What the daily report emails list, from the last {feed?.days ?? 14} days, until you mark it done.
        {feed?.asOf && <> Updated {timeOfDay(feed.asOf)}.</>}{" "}
        <button type="button" className="link-btn" onClick={() => setN((x) => x + 1)}>Refresh</button>
      </p>
    </div>
  );
  if (!feed) return <>{head}{err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>}</>;

  const doneCount = feed.done + hidden.size;
  // The list stops at the newest 200. The bell counts every one, so say how many more wait.
  const more = moreWaiting(feed);
  const full = fullKinds(feed);
  return (
    <>
      {head}
      {feed.superAdmin && <p><a className="go" href="/alerts/settings" onClick={onLink}>Choose who gets which alerts and reports</a></p>}

      {areas.length > 1 && (
        <Filter label="About">
          <button type="button" className="chip" aria-pressed={area === null} onClick={() => setArea(null)}>All ({open.length})</button>
          {areas.map((a) => (
            <button key={a} type="button" className="chip" aria-pressed={area === a} onClick={() => setArea(a)}>
              {a} ({open.filter((i) => i.area === a).length})
            </button>
          ))}
        </Filter>
      )}

      <div aria-live="polite">
        {undo && (
          <div className="alert-undo">
            <span>{undo.text}</span>
            <button ref={undoRef} type="button" className="btn-line" onClick={() => void putBack()} disabled={busy}>Undo</button>
          </div>
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}

      {shown.length === 0 ? (
        more === 0 ? <p className="empty">Nothing waiting{area ? ` for ${area}` : ""}. New alerts show up here as they happen.</p>
          : open.length === 0 ? (
            <p className="empty">
              {more} more {more === 1 ? "alert is" : "alerts are"} waiting.{" "}
              <button type="button" className="link-btn" onClick={() => setN((x) => x + 1)}>Show them</button>
            </p>
          ) : <p className="empty">None for {area} among the newest {feed.items.length} alerts. {more} more {more === 1 ? "is" : "are"} waiting behind them: mark some done, then Refresh.</p>
      ) : (
        <>
          <div className="alert-bar">
            <span>{shown.length} waiting{area ? ` for ${area}` : ""}</span>
            <button type="button" className="btn-line" disabled={busy}
              onClick={() => void mark(shown.map((i) => i.key), `Marked ${shown.length} done.`)}>
              Mark all {shown.length} done
            </button>
          </div>
          {more > 0 && <p className="hint">The list holds the newest {feed.items.length} alerts. {more} more {more === 1 ? "is" : "are"} waiting behind them: mark some done, then Refresh.</p>}
          {full.length > 0 && (
            <p className="hint">
              Only the newest {PER_KIND} of each kind show at a time, and these have that many: {full.join(", ")}. Older ones may be waiting behind them: mark some done, then Refresh.
            </p>
          )}
          {days.map((d) => (
            <section key={d.on} aria-labelledby={`day-${d.on}`}>
              <h2 className="alert-day" id={`day-${d.on}`}>{dayLabel(d.on)}</h2>
              <ul className="alert-list">
                {d.items.map((i) => (
                  <li key={i.key} className="alert-row">
                    <div className="alert-what">
                      <span className="alert-title">{i.title}{area ? "" : ` · ${i.area}`}</span>
                      {i.link ? <a href={i.link} onClick={onLink} className="link-btn plink">{i.name}</a> : <strong>{i.name}</strong>}
                      {(i.detail || i.at) && <span className="row-meta">{[i.detail, i.at ? timeOfDay(i.at) : null].filter(Boolean).join(" · ")}</span>}
                    </div>
                    <button type="button" className="btn-line rec" disabled={busy}
                      aria-label={`Mark done: ${i.title}, ${i.name}`} onClick={() => void mark([i.key], `Marked done: ${i.title}, ${i.name}.`)}>
                      Done
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {doneCount > 0 && <p className="hint">{doneCount} marked done in the last {feed.days} days. They stay done for you only; others still see their own.</p>}
    </>
  );
}
