import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "../lib/api";
import { dueDate, shortDate } from "../lib/format";
import {
  FLAGS, NOTE_MAX, REASONS, SF_LIMITS, byPerson, levelOf, quarterLabel,
  type AccessData, type HealthData, type HeldItem, type Level, type ReviewGroup, type ReviewPerson,
} from "../lib/governance";
import { FirstRows } from "./FirstRows";
import { LoadError } from "./LoadError";
import { useData } from "../lib/useData";
import { Section } from "./Section";

// Panels for Salesforce admins: limits and storage meters (Systems & Governance), and the quarterly access review (Staff access).
// Salesforce answers both only for users with "Modify All Data" (WCF_AppGovernance).

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(path, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
const health = () => call<HealthData>("/api/governance/health");
const access = () => call<AccessData>("/api/governance/access");
const review = (note: string) => call<AccessData>("/api/governance/access", { method: "POST", body: JSON.stringify(note ? { note } : {}) });

const num = (n: number) => n.toLocaleString("en-US");
const mb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} GB` : `${num(n)} MB`);
const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 0 ? `${Math.max(1, Math.round(n / 1e3))} KB` : "0 KB");
const LEVEL: Record<Level, string> = { ok: "OK", near: "Filling up", high: "Near the limit" };

interface Meter { key: string; label: string; hint: string; used: string; limit: string; share: number; level: Level }

function meters(d: HealthData): Meter[] {
  const out: Meter[] = d.salesforce.rows.map((r) => {
    const info = SF_LIMITS[r.key];
    const f = info.unit === "mb" ? mb : num;
    return { key: r.key, label: info.label, hint: info.hint, used: f(r.used), limit: f(r.max), share: r.max > 0 ? r.used / r.max : 0, level: levelOf(r.used, r.max) };
  });
  const u = d.media;
  if (u) {
    const used = u.storedBytes + u.reservedBytes;
    const lvl = (n: number, stop: number): Level => (u.level === "full" && n / stop >= 0.75 ? "high" : levelOf(n, stop));
    out.push(
      { key: "r2-space", label: "Dog handlers' photos and videos: space", hint: `The app stops taking new ones at this line. Cloudflare stores ${bytes(u.freeBytes)} free.`,
        used: bytes(used), limit: bytes(u.stopBytes), share: used / u.stopBytes, level: lvl(used, u.stopBytes) },
      { key: "r2-writes", label: "Photo and video writes this month", hint: `The app stops at under half of the ${num(u.freeWrites)} Cloudflare gives free.`,
        used: num(u.writes), limit: num(u.stopWrites), share: u.writes / u.stopWrites, level: lvl(u.writes, u.stopWrites) },
      { key: "r2-reads", label: "Photo and video reads this month", hint: `The app stops at under half of the ${num(u.freeReads)} Cloudflare gives free.`,
        used: num(u.reads), limit: num(u.stopReads), share: u.reads / u.stopReads, level: lvl(u.reads, u.stopReads) },
    );
  }
  if (d.database) {
    out.push({ key: "d1", label: "The app's own database", hint: "Sign-ins, invitations and the activity log. This is the most one database may hold on Cloudflare's free plan.",
      used: bytes(d.database.bytes), limit: bytes(d.database.maxBytes), share: d.database.bytes / d.database.maxBytes, level: levelOf(d.database.bytes, d.database.maxBytes) });
  }
  return out;
}

/** The limits, for a Salesforce admin. Loaded by the page, so the Limits tab can say how many need a look. */
export const useHealth = (admin: boolean) => useData(() => (admin ? health() : Promise.resolve(null)), `gov-health-${admin}`);
export const limitsToCheck = (d: HealthData | null): number => (d ? meters(d).filter((m) => m.level !== "ok").length : 0);

/** Salesforce's limits and the app's own storage, each against its line. */
export function HealthPanel({ data: d, err, retry }: ReturnType<typeof useHealth>) {
  const rows = d ? meters(d) : [];
  const warn = rows.filter((m) => m.level !== "ok");
  return (
    <Section id="health" title="Limits and storage"
      hint="Salesforce's own limits for WCF, and what this app keeps at Cloudflare. Filling up from 75%, near the limit from 90%.">
      {err ? <LoadError err={err} retry={retry} /> : !d ? <p className="empty">Loading…</p> : (
        <>
          {warn.length > 0 && (
            <div className="notice-plain" role="status">
              <strong>{warn.length === 1 ? "One limit needs a look:" : `${warn.length} limits need a look:`}</strong>
              <ul className="gov-warn">{warn.map((m) => <li key={m.key}>{m.label}: {LEVEL[m.level].toLowerCase()} ({Math.floor(m.share * 100)}%)</li>)}</ul>
            </div>
          )}
          {!d.salesforce.available && <p className="empty">Salesforce didn&rsquo;t share its limits just now.</p>}
          <table className="dtable meters">
            <thead><tr><th scope="col">What</th><th scope="col">Used</th><th scope="col">Limit</th><th scope="col">Level</th></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.key}>
                  <td data-label="What"><strong>{m.label}</strong><span className="muted small gov-sub">{m.hint}</span></td>
                  <td data-label="Used">{m.used}</td>
                  <td data-label="Limit">{m.limit}</td>
                  <td data-label="Level">
                    <span className={`gov-bar ${m.level}`} aria-hidden="true"><span style={{ width: `${Math.min(100, Math.max(m.share > 0 ? 2 : 0, m.share * 100))}%` }} /></span>
                    <span className="gov-level">{Math.floor(m.share * 100)}% · {LEVEL[m.level]}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">Updated {new Date(d.asOf).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}. Salesforce updates its own counts every few minutes.</p>
        </>
      )}
    </Section>
  );
}

const GROUPS: { key: ReviewGroup; title: string; fold?: true }[] = [
  { key: "check", title: "Check these first" },
  { key: "private", title: "Private or admin access" },
  { key: "everyday", title: "Everyday access only", fold: true },
  { key: "system", title: "Website and system accounts", fold: true },
];

const ends = (i: HeldItem) => (i.expires ? ` (ends ${shortDate(i.expires)})` : "");

/** One person, shut to a line: their name, anything to check, and the private things they can open. */
function Person({ p }: { p: ReviewPerson }) {
  const first = p.reasons.slice(0, 3).map((r) => REASONS[r]).join(", ");
  const more = p.reasons.length - 3;
  return (
    <li>
      <details className="grant">
        <summary>
          <span className="gov-who">
            <strong>{p.name}</strong>
            {p.flags.map((f) => <span key={f} className="tag tag-miss">{FLAGS[f]}</span>)}
            {first && <span className="muted small">{first}{more > 0 && ` and ${more} more`}</span>}
          </span>
        </summary>
        <p className="grant-meta">
          <span className="muted small">
            {p.profile && <>{p.profile} profile · </>}{p.type && <>{p.type} account · </>}{p.lastLogin ? `Last sign-in ${shortDate(p.lastLogin)}` : "Never signed in"}
          </span>
          {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer" className="link-btn">Open in Salesforce<span className="sr-only">: {p.name} (opens a new tab)</span></a>}
        </p>
        {p.sensitive.length > 0 && (
          <ul className="gov-held">
            {p.sensitive.map((i) => <li key={i.key}><strong>{i.label}</strong>{ends(i)}: {i.reasons.map((r) => REASONS[r]).join(", ")}</li>)}
          </ul>
        )}
        {p.other.length > 0 && <p className="gov-other">{p.sensitive.length > 0 ? "Also has: " : "Has: "}{p.other.map((i) => i.label + ends(i)).join(", ")}</p>}
      </details>
    </li>
  );
}

function People({ rows, what }: { rows: ReviewPerson[]; what?: string }) {
  const list = (shown: ReviewPerson[]) => <ul className="gov-people">{shown.map((p) => <Person key={p.userId} p={p} />)}</ul>;
  return what ? <FirstRows rows={rows} what={what}>{list}</FirstRows> : list(rows);
}

/** Everyone who holds access, once each, and this quarter's sign-off. Nothing here changes anyone's access. */
export function AccessReviewPanel() {
  const { data, err, retry } = useData(access, "gov-access");
  const [saved, setSaved] = useState<AccessData | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const said = useRef<HTMLParagraphElement>(null);
  const d = saved ?? data;
  const people = useMemo(() => (d ? byPerson(d.grants) : []), [d]);
  const check = people.filter((p) => p.group === "check").length;

  // The form folds away once the review is saved, so the focus goes to the line that says it was.
  useEffect(() => { if (saved) said.current?.focus(); }, [saved]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFailed("");
    try {
      setSaved(await review(note.trim()));
      setNote("");
    } catch (x) {
      setFailed(errorText(x));
    } finally {
      setBusy(false);
    }
  }

  const form = d && (
    <form className="gov-form" onSubmit={submit}>
      <label className="note">
        What did you change? (optional)
        <textarea value={note} maxLength={NOTE_MAX} rows={2} disabled={busy} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : `Mark ${quarterLabel(d.quarter)} reviewed`}</button>
      {failed && <p className="error" role="alert">{failed}</p>}
    </form>
  );

  return (
    <Section id="access" title="Quarterly access review">
      {err ? <LoadError err={err} retry={retry} /> : !d ? <p className="empty">Loading…</p> : (
        <>
          {!d.done ? (
            <p className="notice-plain"><strong>{quarterLabel(d.quarter)} review due {dueDate(d.dueBy)}.</strong>{check > 0 && ` ${check} to check first.`}</p>
          ) : (
            <p ref={said} tabIndex={-1} className="notice-ok">
              {saved ? "Saved. " : ""}Reviewed for {quarterLabel(d.quarter)} by {d.done.by ?? "an admin"}{d.done.on && <> on {shortDate(d.done.on)}</>}.
            </p>
          )}
          <p className="hint">Open a person to see everything they can use. If they no longer need something, take it off under Roles or in Salesforce, then mark the review done.</p>

          {GROUPS.map(({ key, title, fold }) => {
            const rows = people.filter((p) => p.group === key);
            if (!rows.length) return null;
            const head = `${title} (${num(rows.length)})`;
            return fold ? (
              <details key={key} className="gov-fold"><summary>{head}</summary><People rows={rows} what="accounts" /></details>
            ) : (
              <div key={key} className="grant-group"><h3>{head}</h3><People rows={rows} /></div>
            );
          })}
          {people.length === 0 && <p className="empty">Nobody has been given any access.</p>}

          {d.done ? <details className="gov-fold"><summary>Record another review</summary>{form}</details> : form}

          {d.history.length > 0 && (
            <details className="gov-fold">
              <summary>Past reviews ({d.history.length})</summary>
              <ul className="rows">
                {d.history.map((h, i) => (
                  <li key={(h.on ?? "") + i}>
                    <strong>{quarterLabel(h.quarter)}</strong>
                    <span className="row-meta">{h.by ?? "An admin"}{h.on && ` · ${shortDate(h.on)}`}</span>
                    {h.note && <span className="row-note details-text">{h.note}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Section>
  );
}
