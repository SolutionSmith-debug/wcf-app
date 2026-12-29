import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ago, timeOfDay } from "../lib/format";
import {
  APP_ROLE, AREAS, REASON_MAX, REASON_MIN, REFUSALS, ROLE_NAMES, SUPER_ROLE, TRACK_NAMES, aloneIn, cleanReason, draftBlocked, drafted, formStays, groupChanges, hasTickAll, holders, holds,
  inArea, isItem, isRefusal, isSensitive, isTrack, itemTitle, notAlone, offTrack, roleInfo, stepsOf, tickAll, trackBlocked, trackInfo, trackStep, whyNot, withTrack,
  type AccessChange, type AccessItem, type AccessStep, type Area, type Draft, type RoleName, type StaffAccessData, type StaffPerson, type TrackName,
} from "../lib/staff-access";
import { accessErrorText, changeAccess, getStaffAccess, resultErrorText, saveSteps } from "../lib/staff-access-api";
import { AccessReviewPanel } from "../components/Governance";
import { PageTabs } from "../components/PageTabs";
import { Section } from "../components/Section";
import { StaffProfiles } from "../components/StaffProfiles";
import type { AccessTab } from "../lib/router";

const roleCount = (n: number) => `${n} ${n === 1 ? "role" : "roles"}`;
/** "Resiliency track", "Resiliency track and 1 role", "3 roles" or "no roles". What comes with the track isn't counted twice. */
function summaryOf(p: StaffPerson): string {
  const own = p.roles.filter((h) => !withTrack(p, h.name)).length;
  const parts = [...p.tracks.map((t) => `${trackInfo(t).title} track`), ...(own ? [roleCount(own)] : [])];
  return (parts.join(" and ") || "no roles") + (own && !holds(p, APP_ROLE) ? ", no app sign-in" : "");
}
const SENSITIVE = ROLE_NAMES.filter((r) => roleInfo(r).sensitive);
/** Everything but the everyday roles, one fold for each kind. */
const FOLDS = (Object.keys(AREAS) as Area[]).filter((a) => a !== "everyday");

const TabRow = ({ tab }: { tab: AccessTab }) => (
  <PageTabs label="Staff access" tabs={[
    { href: "/staff-access", label: "Roles", on: tab === "roles" },
    { href: "/staff-access?tab=profiles", label: "Profiles", on: tab === "profiles" },
    { href: "/staff-access?tab=review", label: "Quarterly access review", on: tab === "review" },
  ]} />
);

/**
 * Staff access: the app's roles (super admins), and the quarterly access review of everything everyone holds in Salesforce
 * (Salesforce admins; Seth, Dec 28 2026: "should be moved under staff access"). Each tab keeps its own rule, so one can be
 * closed to somebody who may open the other.
 */
export function StaffAccessPage({ tab }: { tab: AccessTab }) {
  if (tab === "roles") return <Roles />;
  if (tab === "profiles") return (
    <>
      <div className="page-head">
        <h1>Staff access</h1>
        <p className="fresh">The people who share each Salesforce login. Each one signs in with their last name and a PIN only they know, so what they do carries their name.</p>
      </div>
      <TabRow tab="profiles" />
      <StaffProfiles />
    </>
  );
  return (
    <>
      <div className="page-head">
        <h1>Staff access</h1>
        <p className="fresh">Once a quarter, check that everyone still needs what they can use.</p>
      </div>
      <TabRow tab="review" />
      <AccessReviewPanel />
    </>
  );
}

/**
 * The roles: a super admin gives and takes away the app's own roles for other staff. Salesforce decides everything
 * (Apex class WCF_AppAccess); this page explains the rules before you press, and never offers your own row.
 */
function Roles() {
  const [d, setD] = useState<StaffAccessData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** What wasn't changed in a save, each with its reason. */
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

  /** Makes everything chosen for one person. What was saved, and what wasn't and why, shows at the top of the page. */
  const save: Save = async (p, steps, reason, progress) => {
    setDone(null);
    setLeft([]);
    try {
      const a = await saveSteps(p.userId, steps, reason, progress);
      const made = a.results.filter((r) => !r.error);
      const names = (give: boolean) => made.flatMap((r) => (r.give === give && !isTrack(r.role) ? [itemTitle(r.role)] : [])).join(", ");
      const gave = names(true), took = names(false), track = made.find((r) => isTrack(r.role));
      setDone([
        track && `${track.give ? `Put ${p.name} on` : `Took ${p.name} off`} ${itemTitle(track.role)}.`,
        a.also.length > 0 && `Also taken away: ${a.also.map(itemTitle).join(", ")}.`,
        gave && `Gave ${p.name}: ${gave}.`, took && `Took away from ${p.name}: ${took}.`,
      ].filter(Boolean).join(" ") || null);
      setLeft(a.results.flatMap((r) => (r.error ? [`${capital(itemTitle(r.role))}: ${resultErrorText(r.error)}`] : [])));
      if (a.data) setD(a.data); else await load();
      return null;
    } catch (e) {
      // The form can go with the reload, when someone else changed this person first: the reason then shows at the top.
      const now = await load(), wrong = accessErrorText(e), q = now?.people.find((x) => x.userId === p.userId);
      if (now && (!q || (q.roles.length > 0) !== (p.roles.length > 0))) setErr(wrong);
      return wrong;
    }
  };

  const head = (
    <>
    <div className="page-head">
      <h1>Staff access</h1>
      <p className="fresh">
        Who can do what in this app. Every change is written down with your name and your reason.
        {d && <> Updated {timeOfDay(d.asOf)}. <button type="button" className="link-btn" onClick={() => void load()}>Refresh</button></>}
      </p>
    </div>
    <TabRow tab="roles" />
    </>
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

      <Section id="sa-staff" title="Staff with roles" count={inApp.length} hint="Open a person, pick a track or tick roles, and save once.">
        {inApp.length === 0 ? <p className="empty">Nobody yet.</p> : inApp.map((p) => <Person key={p.userId} d={d} p={p} change={change} save={save} />)}
      </Section>

      <Section id="sa-out" title="Staff without roles" count={out.length} hint="Everyone else with a switched-on Salesforce user. New Salesforce users are made in Salesforce Setup.">
        {out.length === 0 ? <p className="empty">Everyone with a Salesforce user already has a role.</p> : out.map((p) => <Person key={p.userId} d={d} p={p} change={change} save={save} />)}
      </Section>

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
        <p className="hint">Every track also gets Home and Alerts for its own follow-ups, and can find any person and their contact details. High-risk follow-ups, scores, money and board roles are never part of a track.</p>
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

      <details className="panel sa-ref">
        <summary>What each role opens</summary>
        <dl>
          {ROLE_NAMES.map((r) => <div key={r}><dt>{roleInfo(r).title}</dt><dd>{roleInfo(r).what}</dd></div>)}
        </dl>
      </details>

      <Section id="sa-log" title="Changes, latest 50" count={d.changes.length} hint="Kept in Salesforce. Changes made directly in Salesforce Setup aren't listed here: they are in Salesforce's own Setup Audit Trail.">
        {d.changes.length === 0 ? <p className="empty">No changes yet.</p> : <Changes rows={d.changes} />}
      </Section>
      <p className="hint">Salesforce admins can still change these roles in Salesforce Setup. The quarterly access review lists everything everyone holds.</p>
    </>
  );
}

type Save = (p: StaffPerson, steps: AccessStep[], reason: string, progress: (done: number) => void) => Promise<string | null>;
type Change = (p: StaffPerson, role: AccessItem, give: boolean, reason: string) => Promise<string | null>;
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

function Person({ d, p, change, save }: { d: StaffAccessData; p: StaffPerson; change: Change; save: Save }) {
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
      {me ? (
        <>
          <p className="notice-plain">{REFUSALS.own_access}</p>
          <p><strong>What you have:</strong> {p.roles.map((h) => roleInfo(h.name).title).join(", ") || "no roles"}.</p>
        </>
      ) : (
        <>
          {!p.active && <p className="hint">{REFUSALS.person_off} Roles can still be taken away.</p>}
          {!p.trackSettled && p.tracks.map((t) => <FinishTrack key={t} d={d} p={p} track={t} change={change} />)}
          <AccessForm d={d} p={p} save={save} />
          <TakeApp d={d} p={p} change={change} />
        </>
      )}
    </details>
  );
}

/** A track put on in Salesforce Setup is missing its follow-up filter: giving it again from here adds that. */
function FinishTrack({ d, p, track, change }: { d: StaffAccessData; p: StaffPerson; track: TrackName; change: Change }) {
  const [open, setOpen] = useState(false);
  const { title } = trackInfo(track);
  return (
    <div className="sa-finish">
      <p className="notice-plain">The {title} track was put on in Salesforce Setup, so its follow-up filter is missing and {p.name} sees no follow-ups. Finish it here.</p>
      {open
        ? <ReasonForm label={`Finish the ${title} track for ${p.name}`} button="Finish the track" ask="Why?" onCancel={() => setOpen(false)} onSave={(why) => change(p, track, true, why)} />
        : !whyNot(d, p, track, true) && <div className="row-actions"><button type="button" className="btn-line" onClick={() => setOpen(true)}>Finish the {title} track<span className="sr-only"> for {p.name}</span></button></div>}
    </div>
  );
}

/**
 * Everything one person can do, saved once (Seth, Dec 23 2026): a track first, then the everyday roles, then the private
 * and powerful ones folded by kind. Nothing changes until Save, and each change is still checked and logged on its own.
 */
function AccessForm({ d, p, save }: { d: StaffAccessData; p: StaffPerson; save: Save }) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>({ picks: {} });
  const [why, setWhy] = useState("");
  const [saved, setSaved] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const busy = saved !== null;
  const { picks } = draft;
  const steps = stepsOf(p, draft), track = trackStep(p, draft), q = drafted(p, draft);
  const only = aloneIn(steps);
  const leaving = track !== null && !track.give;
  const changing = (r: RoleName) => steps.some((s) => s.role === r);
  const ticked = (r: RoleName) => holds(p, r) !== changing(r) || (holds(q, r) && !changing(r));
  const pick = (next: Draft) => { setErr(null); setDraft(next); };

  /** Why a box can't be changed, or who has the role now. */
  const note = (r: RoleName): string | null => {
    if (r === APP_ROLE) return withTrack(q, r) ? "Comes with the track" : holds(p, r) ? "Needed for every role" : "Comes with any role you tick";
    const no = draftBlocked(d, p, draft, r);
    if (no === "one_person") return `${holders(d, r)[0]?.name ?? "Someone else"} has it. One person at a time.`;
    if (no === "role_conflict") return `Not together with ${itemTitle(roleInfo(r).notWith as RoleName)}`;
    if (no === "via_track") return "Comes with the track";
    if (no === "on_track") return "Only for staff on no track";
    if (no === "via_group") return `Comes through the group ${p.roles.find((h) => h.name === r)?.via}. Change it in Salesforce Setup.`;
    if (no) return no === "role_missing" ? "Not set up yet" : "Not available";
    if (!only && notAlone(p, draft, r)) return "Needs a save of its own. Save or undo your other changes first.";
    if (!changing(r)) return null;
    if (r === SUPER_ROLE && !holds(p, r)) return `${p.name} could give any role here to anyone else, and take yours away.`;
    return roleInfo(r).single && holds(p, r) ? `Nobody is ${roleInfo(r).title.toLowerCase()} until you give it to someone else.` : null;
  };
  const fixed = (r: RoleName) => busy || (r === APP_ROLE
    ? holds(q, r) || steps.some((s) => s.give && s.role !== APP_ROLE)
    : (draftBlocked(d, p, draft, r) !== null || notAlone(p, draft, r)) && !changing(r));
  const shownIn = (a: Area) => inArea(a).filter((r) => p.active || holds(p, r));
  const boxes = (rs: RoleName[]) => rs.map((r) => {
    const n = note(r);
    return (
      <label key={r} className={`sa-role${changing(r) ? " changed" : ""}${fixed(r) ? " locked" : ""}`}>
        <input type="checkbox" checked={ticked(r)} disabled={fixed(r)} aria-labelledby={`${id}-${r}`} aria-describedby={n ? `${id}-${r}-n` : undefined}
          onChange={(e) => pick({ ...draft, picks: { ...picks, [r]: e.target.checked } })} />
        <span><span id={`${id}-${r}`}>{roleInfo(r).title}</span>{n && <small id={`${id}-${r}-n`}>{n}</small>}</span>
      </label>
    );
  });
  /** Ticks every role in one group that can be given. A private group has its own, inside it, so its roles are always a second press. */
  const tickAllIn = (a: Area) => {
    if (!p.active || !hasTickAll(a)) return null;
    const next = tickAll(d, q, picks, a);
    const more = !only && stepsOf(p, { ...draft, picks: next }).length !== steps.length;
    return (
      <button type="button" className="btn-line" disabled={busy || !more} onClick={() => pick({ ...draft, picks: next })}>
        {a === "everyday" ? "Tick all everyday roles" : "Tick all in this group"}<span className="sr-only">{a !== "everyday" && ` (${AREAS[a]})`} for {p.name}</span>
      </button>
    );
  };

  const titles = (give: boolean) => steps.flatMap((s) => (s.give === give && !isTrack(s.role) ? [itemTitle(s.role)] : []));
  const give = titles(true), take = titles(false);
  const short = give.length + take.length <= 4;
  const list = (verb: string, names: string[]) => names.length > 0 && `${verb}: ${names.join(", ")}.`;
  const count = `${steps.length} ${steps.length === 1 ? "change" : "changes"}`;
  const sum = !steps.length ? `No changes yet for ${p.name}.` : [
    `${count} for ${p.name}.`, track && (track.give ? `Put on ${itemTitle(track.role)}.` : `Take off ${itemTitle(track.role)}.`),
    short ? list("Give", give) : give.length > 0 && `Give ${roleCount(give.length)}.`, short ? list("Take away", take) : take.length > 0 && `Take away ${roleCount(take.length)}.`,
  ].filter(Boolean).join(" ");
  const reason = cleanReason(why);
  const own = p.roles.filter((h) => !h.via).map((h) => roleInfo(h.name).title);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason || !steps.length || busy) return;
    setSaved(0);
    setErr(null);
    const wrong = await save(p, steps, reason, (n) => { if (live.current) setSaved(n); });
    if (!live.current) return;   // done: this person moved to the other list
    setSaved(null);
    if (wrong) { setErr(wrong); return; }
    setDraft({ picks: {} });
    setWhy("");
  }

  if (!p.active && !p.roles.length) return null;
  return (
    <form className="sa-form" onSubmit={submit} aria-label={`What ${p.name} can do`}>
      <p className="sa-step"><span className="sa-num" aria-hidden="true">1</span><strong id={`${id}-t`}>A track<span className="sr-only"> for {p.name}</span></strong><span className="hint">Sign-in and everything for that work, in one step.</span></p>
      <Tracks d={d} p={p} draft={draft} busy={busy} labelledBy={`${id}-t`} pick={(t) => pick({ ...draft, track: t })} />

      {leaving ? (
        <p className="notice-plain">
          {p.name} is signed out of the app and can&rsquo;t sign in again{own.length > 0 && <>. These go too: {own.join(", ")}</>}. To move them to another track, save this first, then pick the new one. Their Salesforce user stays on: switch that off in Salesforce Setup if they have left.
        </p>
      ) : (
        <>
          <p className="sa-step">
            <span className="sa-num" aria-hidden="true">2</span><strong>Single roles<span className="sr-only"> for {p.name}</span></strong>
            {p.active && (
              <span className="sa-all">
                {Object.keys(picks).length > 0 && <button type="button" className="link-btn" disabled={busy} onClick={() => pick({ ...draft, picks: {} })}>Undo what I ticked</button>}
                {tickAllIn("everyday")}
              </span>
            )}
          </p>
          {only && <p className="notice-plain">{roleInfo(only).title} is saved on its own, with its own reason. Save it or untick it to change anything else.</p>}
          {shownIn("everyday").length > 0 && <fieldset className="sa-roles"><legend className="sr-only">{AREAS.everyday}</legend>{boxes(shownIn("everyday"))}</fieldset>}
          {FOLDS.map((a) => {
            const rs = shownIn(a), on = rs.filter(ticked).length, changed = rs.filter(changing).length;
            return rs.length > 0 && (
              <details key={a} className="sa-fold">
                <summary>{AREAS[a]} ({rs.length})<span className="sa-held">{on ? `${on} ticked` : "none ticked"}{changed > 0 && `, ${changed} changing`}</span></summary>
                {hasTickAll(a) && p.active && <p className="sa-tick">{tickAllIn(a)}</p>}
                <fieldset className="sa-roles"><legend className="sr-only">{AREAS[a]}</legend>{boxes(rs)}</fieldset>
              </details>
            );
          })}
        </>
      )}
      {!short && (
        <div className="sa-list">
          {give.length > 0 && <p><strong>Give:</strong> {give.join(", ")}.</p>}
          {take.length > 0 && <p><strong>Take away:</strong> {take.join(", ")}.</p>}
        </div>
      )}
      <p className="hint sa-after" id={`${id}-h`}>
        Other super admins can read the reason, so leave out private details.{steps.some((s) => isSensitive(s.role)) && " WCF\u2019s admin mailbox is told about a track and about private or powerful roles."}
      </p>
      <div className={`sa-bar${steps.length ? " dirty" : ""}`}>
        <p className="sa-sum" role="status">{sum}</p>
        <div className="sa-line">
          <label htmlFor={`${id}-why`}>{steps.some((s) => s.give && isSensitive(s.role)) ? "Why, and who approved it?" : "Why?"}</label>
          <input type="text" id={`${id}-why`} autoComplete="off" maxLength={REASON_MAX} value={why} disabled={busy} onChange={(e) => setWhy(e.target.value)} aria-describedby={`${id}-h`} />
          <button type="submit" className="btn-red" disabled={busy || !steps.length || !reason}>{busy ? `Saving, ${saved} of ${steps.length} done…` : steps.length ? `Save ${count}` : "Save"}</button>
        </div>
        {steps.length > 0 && !reason && <p className="hint">Save wakes up once there&rsquo;s a reason of at least {REASON_MIN} characters.</p>}
        {err && <p className="error" role="alert">{err}</p>}
      </div>
    </form>
  );
}

/** Which track, as one choice. Only the choices that can be made are open, and the line below says why the rest aren't. */
function Tracks({ d, p, draft, busy, labelledBy, pick }: { d: StaffAccessData; p: StaffPerson; draft: Draft; busy: boolean; labelledBy: string; pick: (t: TrackName | null | undefined) => void }) {
  const name = useId();
  const on: TrackName | null = p.tracks[0] ?? null;
  if (!on && !p.active) return <p className="hint">On no track.</p>;
  if (!on && !p.trackFits) return <p className="hint">No track: {p.name}&rsquo;s Salesforce profile{p.profile && <> ({p.profile})</>} already opens more than a track would.</p>;
  const step = trackStep(p, draft), alone = aloneIn(stepsOf(p, draft)) !== null;
  const now = step ? (step.give ? step.role : null) : on;
  const wide = offTrack(p).filter((r) => draft.picks[r] !== false).concat(ROLE_NAMES.filter((r) => roleInfo(r).noTrack && draft.picks[r] && !holds(p, r)));
  const missing = TRACK_NAMES.filter((t) => t !== on && d.tracksNotReady.includes(t));
  const line = on
    ? (now ? `Brings: ${trackInfo(on).roles.map((r) => roleInfo(r).title).join(", ")}. To take it away, choose No track.` : null)
    : wide.length ? `No track while ${wide.map((r) => roleInfo(r).title).join(" and ")} ${wide.length === 1 ? "is" : "are"} ticked: ${wide.length === 1 ? "that role opens" : "those roles open"} more than a track may see.`
      : now ? `Brings: ${trackInfo(now).roles.map((r) => roleInfo(r).title).join(", ")}.` : "On no track, the roles below are given one by one.";
  return (
    <>
      <div className="sa-roles" role="radiogroup" aria-labelledby={labelledBy} aria-describedby={line ? `${name}-l` : undefined}>
        {[null, ...TRACK_NAMES].map((t) => {
          const off = busy || (alone && t !== now) || (t !== null && t !== on && t !== now && (on !== null || trackBlocked(d, p, draft.picks, t) !== null));
          return (
            <label key={t ?? "none"} className={`answer${off ? " locked" : ""}${step && t === now ? " changed" : ""}`}>
              <input type="radio" name={name} checked={t === now} disabled={off} onChange={() => pick(t === on ? undefined : t)} />
              <span>{t ? trackInfo(t).title : "No track"}{t && missing.includes(t) && <small>Not set up yet</small>}</span>
            </label>
          );
        })}
      </div>
      {line && <p className="hint" id={`${name}-l`}>{line}</p>}
    </>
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
    <form className="update gov-form sa-why" onSubmit={submit} aria-label={props.label}>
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
