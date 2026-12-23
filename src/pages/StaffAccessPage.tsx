import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ago, timeOfDay } from "../lib/format";
import { onLink } from "../lib/router";
import {
  APP_ROLE, AREAS, REASON_MAX, REASON_MIN, REFUSALS, ROLE_NAMES, SUPER_ROLE, TRACK_NAMES, cleanReason, holders, holds, isItem, isRefusal, isRole, isTrack,
  itemTitle, roleInfo, trackInfo, whyNot, withTrack,
  type AccessChange, type AccessItem, type Area, type RoleName, type StaffAccessData, type StaffPerson, type TrackName,
} from "../lib/staff-access";
import { accessErrorText, changeAccess, getStaffAccess } from "../lib/staff-access-api";
import { Section } from "../components/Section";

const roleCount = (n: number) => `${n} ${n === 1 ? "role" : "roles"}`;
/** "Resiliency track", "Resiliency track and 1 role", "3 roles" or "no roles". What comes with the track isn't counted twice. */
function summaryOf(p: StaffPerson): string {
  const own = p.roles.filter((h) => !withTrack(p, h.name)).length;
  const parts = [...p.tracks.map((t) => `${trackInfo(t).title} track`), ...(own ? [roleCount(own)] : [])];
  return parts.join(" and ") || "no roles";
}
const SENSITIVE = ROLE_NAMES.filter((r) => roleInfo(r).sensitive);

/**
 * Staff access: a super admin gives and takes away the app's own roles for other staff. Salesforce decides everything
 * (Apex class WCF_AppAccess); this page explains the rules before you press, and never offers your own row.
 */
export function StaffAccessPage() {
  const [d, setD] = useState<StaffAccessData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const load = useCallback(async () => {
    try {
      const now = await getStaffAccess();
      setD(now);
      setErr(null);
      return now;
    } catch (e) {
      setErr(accessErrorText(e));
      return null;
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // The button that was pressed is gone after a change, so focus moves to the result.
  useEffect(() => { if (done) doneRef.current?.focus(); }, [done]);

  /** Makes one change. Gives back what went wrong, or null when it is done. */
  const change: Change = async (p, role, give, reason) => {
    setDone(null);
    try {
      const a = await changeAccess(p.userId, role, give, reason);
      const more = a.also.length ? ` Also taken away: ${a.also.map(itemTitle).join(", ")}.` : "";
      setDone(`${give ? "Gave" : "Took away"} ${itemTitle(role)} ${give ? "to" : "from"} ${p.name}.${more}`);
      if (a.data) setD(a.data); else await load();
      return null;
    } catch (e) {
      // Whatever happened, show how things stand now.
      const now = await load(), wrong = accessErrorText(e);
      // Someone else made the same change first: the form is gone with it, so the reason shows at the top instead.
      const same = now?.people.some((q) => q.userId === p.userId && (isTrack(role) ? q.tracks.includes(role) : holds(q, role)) === give);
      if (same && (!give || role === APP_ROLE)) setErr(wrong);
      return wrong;
    }
  };

  const head = (
    <div className="page-head">
      <h1>Staff access</h1>
      <p className="fresh">
        Who can do what in this app. Every change is written down with your name and your reason.
        {d && <> Updated {timeOfDay(d.asOf)}. <button type="button" className="link-btn" onClick={() => void load()}>Refresh</button></>}
      </p>
    </div>
  );
  if (!d) return <>{head}{err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>}</>;

  const inApp = d.people.filter((p) => p.roles.length > 0);
  const out = d.people.filter((p) => p.roles.length === 0);
  return (
    <>
      {head}
      {err && <p className="error" role="alert">{err}</p>}
      {done && <p ref={doneRef} tabIndex={-1} className="notice-ok" role="status">{done}</p>}

      <Section id="sa-tracks" title="Tracks" hint="One track per manager. A track brings app sign-in and everything that work needs, in one step. Leadership is on no track.">
        <table className="dtable">
          <thead><tr><th scope="col">Track</th><th scope="col">Opens</th><th scope="col">Stays closed</th><th scope="col">Who is on it</th></tr></thead>
          <tbody>
            {TRACK_NAMES.map((t) => {
              const on = d.people.filter((p) => p.active && p.tracks.includes(t));
              return (
                <tr key={t}>
                  <td data-label="Track"><strong>{trackInfo(t).title}</strong></td>
                  <td data-label="Opens"><span className="details-text">{trackInfo(t).opens}</span></td>
                  <td data-label="Stays closed"><span className="details-text">{trackInfo(t).closed}</span></td>
                  <td data-label="Who is on it">
                    {on.length ? on.map((p) => p.name).join(", ") : <span className="muted">{d.tracksNotReady.includes(t) ? "Not set up yet" : "Nobody"}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="hint">Every track also gets Home, My work and Alerts for its own follow-ups, and can find any person and their contact details. High-risk follow-ups, scores, money and board roles are never part of a track.</p>
      </Section>

      <Section id="sa-key" title="Private and powerful roles" hint="Who holds each one now. Give these to as few people as possible.">
        <table className="dtable">
          <thead><tr><th scope="col">Role</th><th scope="col">Who has it</th></tr></thead>
          <tbody>
            {SENSITIVE.map((r) => {
              const h = holders(d, r);
              return (
                <tr key={r}>
                  <td data-label="Role"><strong>{roleInfo(r).title}</strong></td>
                  <td data-label="Who has it">
                    {h.length ? h.map((p) => p.name).join(", ") : <span className="muted">{d.notReady.includes(r) ? "Not set up yet" : "Nobody"}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {holders(d, "WCF_Safety_Lead").length === 0 && (
          <p className="notice-plain">
            {holders(d, "WCF_Safety_Deputy").length === 0
              ? "There is no safety lead or deputy, so new high-risk follow-ups wait with nobody assigned."
              : "There is no safety lead, so new high-risk follow-ups go to the deputy."}
          </p>
        )}
      </Section>

      <Section id="sa-staff" title="Staff with roles" count={inApp.length} hint="Open a person to change their track or roles.">
        {inApp.length === 0 ? <p className="empty">Nobody yet.</p> : inApp.map((p) => <Person key={p.userId} d={d} p={p} change={change} />)}
      </Section>

      <Section id="sa-out" title="Staff without app sign-in" count={out.length} hint="Everyone else with a switched-on Salesforce user. New Salesforce users are made in Salesforce Setup.">
        {out.length === 0 ? <p className="empty">Everyone with a Salesforce user already has a role.</p> : out.map((p) => <Person key={p.userId} d={d} p={p} change={change} />)}
      </Section>

      <Section id="sa-log" title="Changes, latest 50" count={d.changes.length} hint="Kept in Salesforce. Changes made directly in Salesforce Setup aren't listed here: they are in Salesforce's own Setup Audit Trail.">
        {d.changes.length === 0 ? <p className="empty">No changes yet.</p> : <Changes rows={d.changes} />}
      </Section>
      <p className="hint">Salesforce admins can still change these roles in Salesforce Setup. The quarterly access review on <a href="/systems" onClick={onLink}>Systems &amp; Governance</a> lists everything everyone holds.</p>
    </>
  );
}

type Change = (p: StaffPerson, role: AccessItem, give: boolean, reason: string) => Promise<string | null>;

function Person({ d, p, change }: { d: StaffAccessData; p: StaffPerson; change: Change }) {
  const me = p.userId === d.me;
  return (
    <details className="grant">
      <summary>
        <span>{p.name}{me && " (you)"} <span className="muted">({summaryOf(p)})</span></span>
      </summary>
      <p className="grant-meta">
        {p.title && <span className="muted small">{p.title}</span>}
        <span className="muted small">{p.lastLogin ? `Last signed in to Salesforce ${ago(p.lastLogin)}` : "Never signed in to Salesforce"}</span>
        {!p.active && <span className="tag tag-miss">User switched off</span>}
        {p.sfAdmin && <span className="tag">Salesforce admin</span>}
      </p>
      {me && <p className="notice-plain">{REFUSALS.own_access}</p>}
      {(p.tracks.length > 0 || p.roles.length > 0) && (
        <ul className="sent" aria-label={`What ${p.name} has`}>
          {p.tracks.map((t) => <HeldTrack key={t} d={d} p={p} track={t} change={change} />)}
          {p.roles.filter((h) => !withTrack(p, h.name)).map((h) => <Held key={h.name} d={d} p={p} role={h.name} via={h.via} change={change} />)}
        </ul>
      )}
      {!me && (p.active ? <><GiveTrack d={d} p={p} change={change} /><Give d={d} p={p} change={change} /></> : <p className="hint">{REFUSALS.person_off}</p>)}
    </details>
  );
}

/** The track someone is on: what it brings, and taking all of it away. */
function HeldTrack({ d, p, track, change }: { d: StaffAccessData; p: StaffPerson; track: TrackName; change: Change }) {
  const [open, setOpen] = useState<"take" | "again" | null>(null);
  const info = trackInfo(track);
  const own = p.roles.filter((h) => !h.via).map((h) => roleInfo(h.name).title);
  const close = () => setOpen(null);
  return (
    <li className="sa-track">
      <p className="sent-head"><strong>{info.title} track</strong></p>
      <p className="sent-meta"><strong>Opens:</strong> {info.opens}</p>
      <p className="sent-meta"><strong>Stays closed:</strong> {info.closed}</p>
      <p className="sent-meta"><strong>Comes with it:</strong> {info.roles.map((r) => roleInfo(r).title).join(", ")}.</p>
      {!p.trackSettled && (
        <p className="notice-plain">This track was put on in Salesforce Setup, so its follow-up filter is missing and {p.name} sees no follow-ups. Finish it here.</p>
      )}
      {!open && p.userId !== d.me && (
        <div className="row-actions">
          {!p.trackSettled && !whyNot(d, p, track, true) && <button type="button" className="btn-line" onClick={() => setOpen("again")}>Finish the {info.title} track<span className="sr-only"> for {p.name}</span></button>}
          <button type="button" className="btn-line" onClick={() => setOpen("take")}>Take the track away<span className="sr-only">: {info.title}, from {p.name}</span></button>
        </div>
      )}
      {open === "again" && (
        <ReasonForm label={`Finish the ${info.title} track for ${p.name}`} button="Finish the track" ask="Why?" onCancel={close} onSave={(why) => change(p, track, true, why)} />
      )}
      {open === "take" && (
        <ReasonForm label={`Take the ${info.title} track away from ${p.name}`} button="Take the track away" ask="Why?" onCancel={close} onSave={(why) => change(p, track, false, why)}>
          <p className="notice-plain">
            {p.name} is signed out of the app and can&rsquo;t sign in again{own.length > 0 && <>. These go too: {own.join(", ")}</>}. To move them to another track, give it next. Their Salesforce user stays on: switch that off in Salesforce Setup if they have left.
          </p>
        </ReasonForm>
      )}
    </li>
  );
}

/** Put someone on a track: one press, read what it opens, say why. Nothing here for people whose profile a track can't narrow. */
function GiveTrack({ d, p, change }: { d: StaffAccessData; p: StaffPerson; change: Change }) {
  const [track, setTrack] = useState<TrackName | null>(null);
  if (p.tracks.length > 0) return null;
  if (!p.trackFits) return <p className="hint">No track: {p.name}&rsquo;s Salesforce profile{p.profile && <> ({p.profile})</>} already opens more than a track would.</p>;
  const info = track ? trackInfo(track) : null;
  return (
    <div className="sa-give">
      <p className="sa-give-head" id={`gt-${p.userId}`}>Put on a track<span className="sr-only">: {p.name}</span></p>
      <div className="row-actions" role="group" aria-labelledby={`gt-${p.userId}`}>
        {TRACK_NAMES.map((t) => {
          const no = whyNot(d, p, t, true);
          return (
            <button key={t} type="button" className="btn-line" aria-pressed={track === t} disabled={no !== null} onClick={() => setTrack(track === t ? null : t)}>
              {trackInfo(t).title}{no && ` (${shortWhy[no] ?? "not available"})`}
            </button>
          );
        })}
      </div>
      {track && info && (
        <ReasonForm key={track} label={`Put ${p.name} on the ${info.title} track`} button="Give this track" ask="Why, and who approved it?" onCancel={() => setTrack(null)}
          onSave={(why) => change(p, track, true, why)}>
          <p><strong>Opens:</strong> {info.opens}</p>
          <p><strong>Stays closed:</strong> {info.closed}</p>
          <p className="notice-plain">WCF&rsquo;s admin mailbox is told when a track is given or taken away.</p>
        </ReasonForm>
      )}
    </div>
  );
}

/** One role someone holds, and taking it away. */
function Held({ d, p, role, via, change }: { d: StaffAccessData; p: StaffPerson; role: RoleName; via: string | null; change: Change }) {
  const [open, setOpen] = useState(false);
  const info = roleInfo(role);
  const no = whyNot(d, p, role, false);
  const others = p.roles.filter((h) => h.name !== role && !h.via).map((h) => roleInfo(h.name).title);
  return (
    <li>
      <p className="sent-head"><strong>{info.title}</strong></p>
      <p className="sent-meta">{info.what}</p>
      {via && <p className="sent-meta">Comes through the permission set group {via}. Change it in Salesforce Setup.</p>}
      {!no && !open && (
        <div className="row-actions">
          <button type="button" className="btn-line" onClick={() => setOpen(true)}>Take away<span className="sr-only"> {info.title} from {p.name}</span></button>
        </div>
      )}
      {open && (
        <ReasonForm label={`Take ${info.title} away from ${p.name}`} button="Take away" ask="Why?" onCancel={() => setOpen(false)}
          onSave={(why) => change(p, role, false, why)}>
          {role === APP_ROLE && (
            <p className="notice-plain">
              {p.name} is signed out of the app and can&rsquo;t sign in again.{others.length > 0 && <> These go too: {others.join(", ")}.</>} Their Salesforce user stays on: switch that off in Salesforce Setup if they have left.
            </p>
          )}
          {info.single && <p className="notice-plain">Nobody is {info.title.toLowerCase()} until you give it to someone else.</p>}
        </ReasonForm>
      )}
    </li>
  );
}

const shortWhy: Partial<Record<string, string>> = { role_missing: "not set up yet", role_conflict: "can't be the same person" };

/** Pick a role to give, read what it opens, say why. */
function Give({ d, p, change }: { d: StaffAccessData; p: StaffPerson; change: Change }) {
  const id = useId();
  const [role, setRole] = useState<RoleName | "">("");
  const free = ROLE_NAMES.filter((r) => !holds(p, r));
  if (!holds(p, APP_ROLE)) return <GiveApp p={p} change={change} />;
  if (!free.length) return null;
  const info = role ? roleInfo(role) : null;
  const note = (r: RoleName): string => {
    const no = whyNot(d, p, r, true);
    if (!no) return "";
    return ` (${no === "one_person" ? `${holders(d, r)[0]?.name ?? "someone"} has it` : shortWhy[no] ?? "not available"})`;
  };
  return (
    <div className="sa-give">
      <div className="inline-form">
        <label htmlFor={id}>Give a role<span className="sr-only"> to {p.name}</span></label>
        <select id={id} value={role} onChange={(e) => setRole(isRole(e.target.value) ? e.target.value : "")}>
          <option value="">Choose…</option>
          {(Object.keys(AREAS) as Area[]).map((a) => {
            const rs = free.filter((r) => roleInfo(r).area === a);
            return rs.length ? (
              <optgroup key={a} label={AREAS[a]}>
                {rs.map((r) => <option key={r} value={r} disabled={whyNot(d, p, r, true) !== null}>{roleInfo(r).title}{note(r)}</option>)}
              </optgroup>
            ) : null;
          })}
        </select>
      </div>
      {role && info && (
        <ReasonForm key={role} label={`Give ${info.title} to ${p.name}`} button="Give this role" onCancel={() => setRole("")}
          ask={info.sensitive ? "Why do they need it, and who approved it?" : "Why do they need it?"}
          onSave={(why) => change(p, role, true, why)}>
          <p>{info.what}</p>
          {role === SUPER_ROLE && <p className="notice-plain">{p.name} will be able to give any role on this page to anyone but themselves, and to take yours away.</p>}
          {info.sensitive && role !== SUPER_ROLE && <p className="notice-plain">This is a private or powerful role. WCF&rsquo;s admin mailbox is told when it is given or taken away.</p>}
        </ReasonForm>
      )}
    </div>
  );
}

/** Someone with no app sign-in: that comes first. */
function GiveApp({ p, change }: { p: StaffPerson; change: Change }) {
  const [open, setOpen] = useState(false);
  if (!open) return <div className="row-actions"><button type="button" className="btn-line" onClick={() => setOpen(true)}>Give app sign-in<span className="sr-only"> to {p.name}</span></button></div>;
  return (
    <ReasonForm label={`Give app sign-in to ${p.name}`} button="Give app sign-in" ask="Why do they need it?" onCancel={() => setOpen(false)} onSave={(why) => change(p, APP_ROLE, true, why)}>
      <p>They can sign in with their Salesforce user and see what Salesforce already lets them see. You can then give them other roles.</p>
    </ReasonForm>
  );
}

function ReasonForm(props: { label: string; ask: string; button: string; children?: ReactNode; onSave: (why: string) => Promise<string | null>; onCancel: () => void }) {
  const id = useId();
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const live = useRef(true);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { live.current = true; box.current?.focus(); return () => { live.current = false; }; }, []);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = cleanReason(why);
    if (!clean) { setErr(REFUSALS.bad_reason); box.current?.focus(); return; }
    setBusy(true);
    setErr(null);
    const wrong = await props.onSave(clean);
    if (!live.current) return;   // done: this form is gone from the page
    setBusy(false);
    if (wrong) setErr(wrong); else props.onCancel();
  }
  return (
    <form className="update gov-form sa-form" onSubmit={submit} aria-label={props.label}>
      <fieldset disabled={busy}>
        <legend>{props.label}</legend>
        {props.children}
        <label className="note" htmlFor={id}>
          {props.ask}
          <textarea ref={box} id={id} rows={2} maxLength={REASON_MAX} value={why} onChange={(e) => setWhy(e.target.value)}
            aria-invalid={err === REFUSALS.bad_reason || undefined} aria-describedby={`${id}-h`} />
        </label>
        <p className="hint" id={`${id}-h`}>At least {REASON_MIN} characters. Other super admins can read it, so leave out private details.</p>
        <div className="row-actions">
          <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : props.button}</button>
          <button type="button" className="link-btn" onClick={props.onCancel}>Cancel</button>
        </div>
      </fieldset>
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

const STATUS: Record<AccessChange["status"], string> = { Started: "Not confirmed", Done: "Done", Refused: "Refused", Failed: "Failed" };

function resultText(c: AccessChange): string | null {
  if (!c.result) return c.status === "Started" ? "Written down but not confirmed yet. Refresh in a minute." : null;
  if (isRefusal(c.result)) return REFUSALS[c.result];
  if (c.result === "forbidden") return "The person who asked was no longer a super admin.";
  // "Also taken away: WCF_Score_Viewer, ..." in the names used on this page.
  return c.result.replace(/WCF_[A-Za-z_]+/g, (n) => (isItem(n) ? itemTitle(n) : n));
}

function Changes({ rows }: { rows: AccessChange[] }) {
  return (
    <table className="dtable">
      <thead><tr><th scope="col">When</th><th scope="col">Change</th><th scope="col">By</th><th scope="col">Reason</th><th scope="col">Result</th></tr></thead>
      <tbody>
        {rows.map((c) => {
          const more = resultText(c);
          return (
            <tr key={c.ref}>
              <td data-label="When">{c.on ? new Date(c.on).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–"}</td>
              <td data-label="Change">{c.give ? "Gave" : "Took away"} <strong>{c.role ? itemTitle(c.role) : "a role no longer listed"}</strong> {c.give ? "to" : "from"} {c.person ?? "someone"}</td>
              <td data-label="By">{c.by ?? "–"}</td>
              <td data-label="Reason"><span className="details-text">{c.reason ?? "–"}</span></td>
              <td data-label="Result">{STATUS[c.status]}{more && <span className="muted small gov-sub">{more}</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
