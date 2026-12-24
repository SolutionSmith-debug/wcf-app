import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ago, timeOfDay } from "../lib/format";
import { onLink } from "../lib/router";
import {
  APP_ROLE, AREAS, REASON_MAX, REASON_MIN, REFUSALS, ROLE_NAMES, SUPER_ROLE, TRACK_NAMES, boxBlocked, changesOf, cleanReason, formStays, groupChanges, holders, holds,
  isItem, isRefusal, itemTitle, offTrack, roleInfo, selectAll, trackInfo, whyNot, withTrack,
  type AccessChange, type AccessItem, type Area, type Picks, type RoleChange, type RoleName, type StaffAccessData, type StaffPerson, type TrackName,
} from "../lib/staff-access";
import { accessErrorText, changeAccess, changeRoles, getStaffAccess, resultErrorText } from "../lib/staff-access-api";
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
  /** Roles of a batch that weren't changed, each with its reason. */
  const [left, setLeft] = useState<string[]>([]);
  const doneRef = useRef<HTMLDivElement>(null);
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
  useEffect(() => { if (done || left.length) doneRef.current?.focus(); }, [done, left]);

  /** Makes one change. Gives back what went wrong, or null when it is done. */
  const change: Change = async (p, role, give, reason) => {
    setDone(null);
    setLeft([]);
    try {
      const a = await changeAccess(p.userId, role, give, reason);
      const more = a.also.length ? ` Also taken away: ${a.also.map(itemTitle).join(", ")}.` : "";
      setDone(`${give ? "Gave" : "Took away"} ${itemTitle(role)} ${give ? "to" : "from"} ${p.name}.${more}`);
      if (a.data) setD(a.data); else await load();
      return null;
    } catch (e) {
      // Whatever happened, show how things stand now.
      const now = await load(), wrong = accessErrorText(e);
      // Someone else changed this person first and the form went with it: the reason shows at the top instead.
      if (now && !formStays(p, now.people.find((q) => q.userId === p.userId), role, give)) setErr(wrong);
      return wrong;
    }
  };

  /** Makes several role changes. What was saved, and what wasn't and why, shows at the top of the page. */
  const changeMany: ChangeMany = async (p, changes, reason, progress) => {
    setDone(null);
    setLeft([]);
    try {
      const a = await changeRoles(p.userId, changes, reason, progress);
      const names = (give: boolean) => a.results.filter((r) => !r.error && r.give === give).map((r) => roleInfo(r.role).title).join(", ");
      const gave = names(true), took = names(false);
      setDone([gave && `Gave ${p.name}: ${gave}.`, took && `Took away from ${p.name}: ${took}.`].filter(Boolean).join(" ") || null);
      setLeft(a.results.flatMap((r) => (r.error ? [`${roleInfo(r.role).title}: ${resultErrorText(r.error)}`] : [])));
      if (a.data) setD(a.data); else await load();
      return null;
    } catch (e) {
      await load();
      return accessErrorText(e);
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
      {(done || left.length > 0) && (
        <div ref={doneRef} tabIndex={-1} className="sa-result">
          {done && <p className="notice-ok" role="status">{done}</p>}
          {left.length > 0 && (
            <div className="notice-plain" role="alert">
              <p><strong>Not changed:</strong></p>
              <ul>{left.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          )}
        </div>
      )}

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

      <Section id="sa-staff" title="Staff with roles" count={inApp.length} hint="Open a person, tick the roles they need or use Select all, and save once.">
        {inApp.length === 0 ? <p className="empty">Nobody yet.</p> : inApp.map((p) => <Person key={p.userId} d={d} p={p} change={change} changeMany={changeMany} />)}
      </Section>

      <Section id="sa-out" title="Staff without app sign-in" count={out.length} hint="Everyone else with a switched-on Salesforce user. New Salesforce users are made in Salesforce Setup.">
        {out.length === 0 ? <p className="empty">Everyone with a Salesforce user already has a role.</p> : out.map((p) => <Person key={p.userId} d={d} p={p} change={change} changeMany={changeMany} />)}
      </Section>

      <Section id="sa-log" title="Changes, latest 50" count={d.changes.length} hint="Kept in Salesforce. Changes made directly in Salesforce Setup aren't listed here: they are in Salesforce's own Setup Audit Trail.">
        {d.changes.length === 0 ? <p className="empty">No changes yet.</p> : <Changes rows={d.changes} />}
      </Section>
      <p className="hint">Salesforce admins can still change these roles in Salesforce Setup. The quarterly access review on <a href="/systems" onClick={onLink}>Systems &amp; Governance</a> lists everything everyone holds.</p>
    </>
  );
}

type ChangeMany = (p: StaffPerson, changes: RoleChange[], reason: string, progress: (done: number) => void) => Promise<string | null>;
type Change = (p: StaffPerson, role: AccessItem, give: boolean, reason: string) => Promise<string | null>;

function Person({ d, p, change, changeMany }: { d: StaffAccessData; p: StaffPerson; change: Change; changeMany: ChangeMany }) {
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
      {p.tracks.length > 0 && (
        <ul className="sent" aria-label={`Track ${p.name} is on`}>
          {p.tracks.map((t) => <HeldTrack key={t} d={d} p={p} track={t} change={change} />)}
        </ul>
      )}
      {!me && !p.active && <p className="hint">{REFUSALS.person_off} Roles can still be taken away.</p>}
      {!me && p.active && <GiveTrack d={d} p={p} change={change} />}
      {me ? <MyRoles p={p} /> : <RoleBoxes d={d} p={p} changeMany={changeMany} />}
      {!me && <TakeApp d={d} p={p} change={change} />}
    </details>
  );
}

function MyRoles({ p }: { p: StaffPerson }) {
  return (
    <ul className="sent" aria-label="What you have">
      {p.roles.map((h) => (
        <li key={h.name}><p className="sent-head"><strong>{roleInfo(h.name).title}</strong></p><p className="sent-meta">{roleInfo(h.name).what}</p></li>
      ))}
    </ul>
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
  const wide = offTrack(p);
  if (wide.length > 0) return <p className="hint">No track while {p.name} has {wide.map((r) => roleInfo(r).title).join(", ")}: that opens more than a track would. Take it away first.</p>;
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

const shortWhy: Partial<Record<string, string>> = { role_missing: "not set up yet" };

/** Every role as a box: ticked is held. Tick and untick as many as needed, or select all, then one reason saves the lot. */
function RoleBoxes({ d, p, changeMany }: { d: StaffAccessData; p: StaffPerson; changeMany: ChangeMany }) {
  const id = useId();
  const [picks, setPicks] = useState<Picks>({});
  const [saved, setSaved] = useState<number | null>(null);
  const busy = saved !== null;
  const changes = changesOf(p, picks);
  const give = changes.filter((c) => c.give), take = changes.filter((c) => !c.give);
  const shown = p.active ? ROLE_NAMES : ROLE_NAMES.filter((r) => holds(p, r));
  if (!shown.length) return null;
  const ticked = (r: RoleName) => (holds(p, r) ? picks[r] !== false : changes.some((c) => c.role === r));
  /** Why a box can't be changed, or what comes with changing it. */
  const note = (r: RoleName): string | null => {
    const held = p.roles.find((h) => h.name === r);
    if (r === APP_ROLE) return held ? (held.via ? null : "To take this away, use the button below the list.") : "Comes with any role you tick.";
    const no = boxBlocked(d, p, picks, r);
    if (no === "one_person") return `${holders(d, r)[0]?.name ?? "Someone else"} has it. One person at a time.`;
    if (no === "role_conflict") return `Can't be held together with ${itemTitle(roleInfo(r).notWith as RoleName)}.`;
    if (no === "via_track") return "Comes with the track.";
    if (no === "on_track") return "Only for staff on no track: a track opens its own program's pages.";
    if (no === "via_group") return `Comes through the permission set group ${held?.via}. Change it in Salesforce Setup.`;
    return no ? `${(shortWhy[no] ?? "not available").replace(/^n/, "N")}.` : null;
  };
  const fixed = (r: RoleName) => busy || (r === APP_ROLE ? holds(p, r) || give.some((c) => c.role !== APP_ROLE) : boxBlocked(d, p, picks, r) !== null && !changes.some((c) => c.role === r));
  const titles = (cs: RoleChange[]) => cs.map((c) => roleInfo(c.role).title).join(", ");
  const everything = selectAll(d, p, picks);
  const more = changesOf(p, everything).length !== changes.length;

  async function save(why: string) {
    setSaved(0);
    const wrong = await changeMany(p, changes, why, setSaved);
    setSaved(null);
    if (!wrong) setPicks({});
    return wrong;
  }

  return (
    <div className="sa-give">
      <p className="sa-give-head" id={`${id}-h`}>Roles<span className="sr-only"> of {p.name}</span></p>
      {p.active && (
        <div className="row-actions">
          <button type="button" className="btn-line" disabled={busy || !more} onClick={() => setPicks(everything)}>Select all<span className="sr-only"> roles for {p.name}</span></button>
          {changes.length > 0 && <button type="button" className="link-btn" disabled={busy} onClick={() => setPicks({})}>Undo what I ticked</button>}
        </div>
      )}
      {p.active && <p className="hint">Select all leaves a few for you to tick: Super admin, Safety lead or deputy, and Board Secretary or Chair. One person can&rsquo;t hold both of a pair.</p>}
      <div role="group" aria-labelledby={`${id}-h`}>
        {(Object.keys(AREAS) as Area[]).map((a) => {
          const rs = shown.filter((r) => roleInfo(r).area === a);
          if (!rs.length) return null;
          return (
            <fieldset key={a} className="sa-area">
              <legend>{AREAS[a]}</legend>
              <div className="sa-boxes">
                {rs.map((r) => {
                  const n = note(r), changed = changes.some((c) => c.role === r);
                  return (
                    <div key={r} className={`sa-box${changed ? " changed" : ""}`}>
                      <input type="checkbox" id={`${id}-${r}`} checked={ticked(r)} disabled={fixed(r)} aria-describedby={`${id}-${r}-d`}
                        onChange={(e) => setPicks({ ...picks, [r]: e.target.checked })} />
                      <div>
                        <label htmlFor={`${id}-${r}`}>{roleInfo(r).title}</label>
                        {changed && <span className="tag">{holds(p, r) ? "Will be taken away" : "Will be given"}</span>}
                        <p className="small muted" id={`${id}-${r}-d`}>{roleInfo(r).what}{n && <> <strong>{n}</strong></>}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>
      {changes.length > 0 && (
        <ReasonForm label={`Save ${changes.length === 1 ? "1 change" : `${changes.length} changes`} for ${p.name}`} button={changes.length === 1 ? "Save 1 change" : `Save ${changes.length} changes`}
          busyText={`Saving, ${saved ?? 0} of ${changes.length} done…`} quiet
          ask={give.some((c) => roleInfo(c.role).sensitive) ? "Why, and who approved it?" : "Why?"} onCancel={() => setPicks({})} onSave={save}>
          {give.length > 0 && <p><strong>Give:</strong> {titles(give)}.</p>}
          {take.length > 0 && <p><strong>Take away:</strong> {titles(take)}.</p>}
          {give.some((c) => c.role === SUPER_ROLE) && <p className="notice-plain">{p.name} will be able to give any role on this page to anyone but themselves, and to take yours away.</p>}
          {take.filter((c) => roleInfo(c.role).single).map((c) => <p key={c.role} className="notice-plain">Nobody is {roleInfo(c.role).title.toLowerCase()} until you give it to someone else.</p>)}
          {changes.some((c) => roleInfo(c.role).sensitive) && <p className="notice-plain">WCF&rsquo;s admin mailbox is told about the private and powerful roles here. The same reason is written down for each role.</p>}
        </ReasonForm>
      )}
    </div>
  );
}

/** Taking app sign-in away takes every role with it, so it is a step of its own. */
function TakeApp({ d, p, change }: { d: StaffAccessData; p: StaffPerson; change: Change }) {
  const [open, setOpen] = useState(false);
  if (whyNot(d, p, APP_ROLE, false)) return null;
  const others = p.roles.filter((h) => h.name !== APP_ROLE && !h.via).map((h) => roleInfo(h.name).title);
  if (!open) return <div className="row-actions"><button type="button" className="btn-line" onClick={() => setOpen(true)}>Take app sign-in and every role away<span className="sr-only"> from {p.name}</span></button></div>;
  return (
    <ReasonForm label={`Take app sign-in away from ${p.name}`} button="Take away" ask="Why?" onCancel={() => setOpen(false)} onSave={(why) => change(p, APP_ROLE, false, why)}>
      <p className="notice-plain">
        {p.name} is signed out of the app and can&rsquo;t sign in again.{others.length > 0 && <> These go too: {others.join(", ")}.</>} Their Salesforce user stays on: switch that off in Salesforce Setup if they have left.
      </p>
    </ReasonForm>
  );
}

/** quiet: the form opens while someone is still ticking boxes, so it doesn't take the cursor. */
function ReasonForm(props: { label: string; ask: string; button: string; busyText?: string; quiet?: boolean; children?: ReactNode; onSave: (why: string) => Promise<string | null>; onCancel: () => void }) {
  const id = useId();
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const live = useRef(true);
  const quiet = props.quiet === true;
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { live.current = true; if (!quiet) box.current?.focus(); return () => { live.current = false; }; }, [quiet]);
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
          <button type="submit" className="btn-red" disabled={busy}>{busy ? props.busyText ?? "Saving…" : props.button}</button>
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
        {groupChanges(rows).map((g) => {
          const c = g[0], more = resultText(c);
          const what = g.map((x) => (x.role ? itemTitle(x.role) : "a role no longer listed")).join(", ");
          return (
            <tr key={c.ref}>
              <td data-label="When">{c.on ? new Date(c.on).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "–"}</td>
              <td data-label="Change">{c.give ? "Gave" : "Took away"} <strong>{what}</strong> {c.give ? "to" : "from"} {c.person ?? "someone"}</td>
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
