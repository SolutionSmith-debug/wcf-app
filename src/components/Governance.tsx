import { useState, type FormEvent } from "react";
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "../lib/api";
import { dueDate, shortDate } from "../lib/format";
import {
  FLAGS, NOTE_MAX, REASONS, SF_LIMITS, levelOf, quarterLabel,
  type AccessData, type AccessGrant, type HealthData, type Level,
} from "../lib/governance";
import { LoadError } from "./LoadError";
import { useData } from "../lib/useData";
import { Section } from "./Section";

// Systems & Governance panels for Salesforce admins: limits and storage meters, and the quarterly access review.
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

/** Salesforce's limits and the app's own storage, each against its line. */
export function HealthPanel() {
  const { data: d, err, retry } = useData(health, "gov-health");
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

const RANK_HEAD = ["Sensitive access", "The WCF app's permission sets", "Everything else assigned"];
const rank = (g: AccessGrant) => (g.sensitive.length ? 0 : g.wcf ? 1 : 2);
const KIND = { set: "Permission set", group: "Permission set group", profile: "Profile" } as const;

function Grant({ g }: { g: AccessGrant }) {
  const flagged = g.holders.filter((h) => h.flags.length).length;
  return (
    <details className="grant" open={g.sensitive.length > 0}>
      <summary>
        <span>{g.label} <span className="muted">({g.holders.length} {g.holders.length === 1 ? "person" : "people"}{flagged ? `, ${flagged} flagged` : ""})</span></span>
      </summary>
      <p className="grant-meta">
        <span className="muted small">{KIND[g.kind]}{g.name && g.name !== g.label ? ` · ${g.name}` : ""}</span>
        {g.sensitive.map((r) => <span key={r} className="tag">{REASONS[r]}</span>)}
        {g.url && <a href={g.url} target="_blank" rel="noopener noreferrer" className="link-btn">Open in Salesforce<span className="sr-only"> (opens a new tab)</span></a>}
      </p>
      <table className="dtable">
        <thead><tr><th scope="col">Person</th><th scope="col">Profile</th><th scope="col">Last sign-in</th><th scope="col">Check</th></tr></thead>
        <tbody>
          {g.holders.map((h) => (
            <tr key={h.userId}>
              <td data-label="Person">
                {h.url ? <a className="link-btn plink" href={h.url} target="_blank" rel="noopener noreferrer">{h.name}<span className="sr-only"> in Salesforce (opens a new tab)</span></a> : h.name}
                {h.type && <span className="muted small"> · {h.type}</span>}
              </td>
              <td data-label="Profile">{h.profile ?? "–"}</td>
              <td data-label="Last sign-in">{h.lastLogin ? shortDate(h.lastLogin) : "Never"}{h.expires && <span className="muted small gov-sub">Access ends {shortDate(h.expires)}</span>}</td>
              <td data-label="Check">{h.flags.length ? h.flags.map((f) => <span key={f} className="tag tag-miss">{FLAGS[f]}</span>) : <span className="muted">–</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Who holds which permission set, flags, and this quarter's sign-off. Nothing here changes anyone's access. */
export function AccessReviewPanel() {
  const { data, err, retry } = useData(access, "gov-access");
  const [saved, setSaved] = useState<AccessData | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const d = saved ?? data;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      setSaved(await review(note.trim()));
      setNote("");
      setMsg({ ok: true, text: "Saved. The list as it stands now is kept with your review in Salesforce." });
    } catch (x) {
      setMsg({ ok: false, text: errorText(x) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section id="access" title="Quarterly access review"
      hint="Who holds which permission set in Salesforce. Once a quarter, an admin looks down each list, takes off access people no longer need (in Salesforce Setup, or on the Staff access page for the app's own roles), then marks the review done here. Nothing on this page changes anyone's access.">
      {err ? <LoadError err={err} retry={retry} /> : !d ? <p className="empty">Loading…</p> : (
        <>
          {d.done ? (
            <p className="notice-ok">Reviewed for {quarterLabel(d.quarter)} by {d.done.by ?? "an admin"}{d.done.on && <> on {shortDate(d.done.on)}</>}.</p>
          ) : (
            <p className="notice-plain"><strong>{quarterLabel(d.quarter)} review not done yet.</strong> Due by {dueDate(d.dueBy)}.</p>
          )}
          <dl className="facts gov-facts">
            <div><dt>Active users on these lists</dt><dd>{num(d.people)}</dd></div>
            <div><dt>Users flagged (switched-off users too)</dt><dd>{num(d.flagged)}</dd></div>
            <div><dt>Lists</dt><dd>{num(d.grants.length)}</dd></div>
          </dl>
          <p className="hint">Flags: {FLAGS.inactive.toLowerCase()} (access left on), no sign-in for {d.staleDays} days, or never signed in. Profiles are listed only when they give admin powers or a WCF safety, score, spending or approvals permission.</p>

          {[0, 1, 2].map((r) => {
            const gs = d.grants.filter((g) => rank(g) === r);
            if (!gs.length) return null;
            return (
              <div key={r} className="grant-group">
                <h3>{RANK_HEAD[r]}</h3>
                {gs.map((g) => <Grant key={g.kind + g.id} g={g} />)}
              </div>
            );
          })}
          {d.grants.length === 0 && <p className="empty">Nothing is assigned.</p>}

          <form className="update gov-form" onSubmit={submit}>
            <fieldset disabled={busy}>
              <legend>{d.done ? `Record another review for ${quarterLabel(d.quarter)}` : `Mark ${quarterLabel(d.quarter)} reviewed`}</legend>
              <label className="note">
                What did you change? (optional)
                <textarea value={note} maxLength={NOTE_MAX} rows={3} onChange={(e) => setNote(e.target.value)} placeholder="For example: took the score viewer off someone who left" />
              </label>
              <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Mark reviewed"}</button>
            </fieldset>
            {msg && <p className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
          </form>

          {d.history.length > 0 && (
            <>
              <h3>Past reviews</h3>
              <table className="dtable">
                <thead><tr><th scope="col">Quarter</th><th scope="col">When</th><th scope="col">Who</th><th scope="col">People</th><th scope="col">Flagged</th><th scope="col">Note</th></tr></thead>
                <tbody>
                  {d.history.map((h, i) => (
                    <tr key={(h.on ?? "") + i}>
                      <td data-label="Quarter">{quarterLabel(h.quarter)}</td>
                      <td data-label="When">{h.on ? shortDate(h.on) : "–"}</td>
                      <td data-label="Who">{h.by ?? "–"}</td>
                      <td data-label="People">{num(h.people)}</td>
                      <td data-label="Flagged">{num(h.flagged)}</td>
                      <td data-label="Note">{h.note ? <span className="details-text">{h.note}</span> : <span className="muted">–</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </Section>
  );
}
