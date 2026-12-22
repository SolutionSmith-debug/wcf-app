import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { api, ApiError, errorText } from "../lib/api";
import { dueDate, shortDate, timeOfDay } from "../lib/format";
import { onLink } from "../lib/router";
import { TEAM_NAMES, type ChatState, type TeamName, type TeamPerson, type TeamsData } from "../lib/types";
import { PersonLink } from "../components/Section";

/** A column on the board: a team, or "none" for people not on a team yet. */
type Col = TeamName | "none";
const COLS: Col[] = ["none", ...TEAM_NAMES];
const colOf = (t: TeamName | null): Col => t ?? "none";
const teamOfCol = (c: Col): TeamName | null => (c === "none" ? null : c);
const colName = (c: Col) => (c === "none" ? "Not on a team" : `Team ${c}`);

const CHAT_WORDS: Record<ChatState, string> = {
  in: "In the team space",
  invited: "Invited to the space, hasn't accepted yet",
  waiting: "Waiting for them to make a Google account",
  failed: "Couldn't be added to the space (see Chat Status in Salesforce)",
  pending: "Being added to the space at the next run",
  removing: "Being taken out of the space",
};

/**
 * Resiliency team builder: drag people between "Not on a team" and Teams Alpha, Bravo and Charlie, or use each
 * person's Team menu (the same thing, for keyboards, screen readers and anyone who would rather not drag). Nothing changes
 * in Salesforce until Save. Salesforce then keeps each team's Google Chat space in step, as it already does when Team is
 * changed on an enrollment. Names and statuses only: no contact details, scores, notes or flags.
 */
export function TeamsPage({ cohort }: { cohort: string }) {
  const [d, setD] = useState<TeamsData | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  /** Enrollment Id → the team it will have after Save. Only people who differ from Salesforce. */
  const [draft, setDraft] = useState<Map<string, TeamName | null>>(new Map());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [said, setSaid] = useState("");
  const [drag, setDrag] = useState<{ id: string; name: string; x: number; y: number; over: Col | null } | null>(null);
  const msgRef = useRef<HTMLParagraphElement>(null);

  const load = useCallback(() => {
    setLoadErr(null);
    api.teams(cohort).then(setD).catch((e) => setLoadErr(errorText(e)));
  }, [cohort]);
  useEffect(() => {
    setD(null);
    setDraft(new Map());
    setMsg(null);
    load();
  }, [load]);
  useEffect(() => { if (msg) msgRef.current?.focus(); }, [msg]);

  // Leaving with moves not saved: the browser asks first.
  const dirty = draft.size > 0;
  useEffect(() => {
    if (!dirty) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty]);

  const back = `/resiliency?cohort=${encodeURIComponent(cohort)}`;
  const head = (
    <div className="page-head">
      <p className="back"><a href={back} onClick={onLink}>Resiliency</a></p>
      <h1>Teams</h1>
      <p className="fresh">{d ? <>{d.cohort.name}. Updated {timeOfDay(d.asOf)}.</> : "Team Alpha, Bravo and Charlie for one cohort."}</p>
    </div>
  );
  if (loadErr) return <>{head}<p className="error" role="alert">{loadErr}</p></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;

  const now = (p: TeamPerson): TeamName | null => (draft.has(p.id) ? draft.get(p.id)! : p.team);
  const counts = new Map<TeamName, number>(TEAM_NAMES.map((t) => [t, d.people.filter((p) => p.inClass && now(p) === t).length]));
  const sizes = [...counts.values()];
  const uneven = Math.max(...sizes) - Math.min(...sizes) > 1;
  const waiting = d.people.filter((p) => p.inClass && p.movable && now(p) === null);
  const editing = d.canEdit && !d.cohort.finished;

  function move(p: TeamPerson, to: TeamName | null) {
    // Someone who has left the class can only come off their team (or go back to it).
    if (!p.movable || (to !== null && !p.inClass && to !== p.team) || now(p) === to) return;
    const next = new Map(draft);
    if (to === p.team) next.delete(p.id); else next.set(p.id, to);
    setDraft(next);
    setMsg(null);
    setSaid(`${p.name} moved to ${colName(colOf(to))}. ${next.size} ${next.size === 1 ? "change" : "changes"} not saved yet.`);
  }

  /** Everyone in class who isn't on a team goes to the smallest team, in board order (as Salesforce's Week 1 placement does). */
  function fillEvenly() {
    const n = new Map(counts);
    const next = new Map(draft);
    for (const p of waiting) {
      const best = TEAM_NAMES.reduce((a, t) => (n.get(t)! < n.get(a)! ? t : a), TEAM_NAMES[0]);
      n.set(best, n.get(best)! + 1);
      if (best === p.team) next.delete(p.id); else next.set(p.id, best);
    }
    setDraft(next);
    setMsg(null);
    setSaid(`${waiting.length} ${waiting.length === 1 ? "person" : "people"} placed on the smallest teams. ${next.size} changes not saved yet.`);
  }

  function undo() {
    setDraft(new Map());
    setMsg(null);
    setSaid("Changes undone. The teams are as Salesforce has them.");
  }

  async function save() {
    const moves = d!.people.filter((p) => draft.has(p.id)).map((p) => ({ id: p.id, from: p.team, to: draft.get(p.id) ?? null }));
    if (moves.length === 0) return;
    setBusy(true);
    try {
      const fresh = await api.saveTeams(cohort, moves);
      setD(fresh);
      setDraft(new Map());
      const n = fresh.saved ?? moves.length;
      const chat = fresh.chat.on
        ? fresh.cohort.automation
          ? " Within the hour Salesforce moves them in Google Chat and emails each person who moved."
          : " This cohort's automation is off, so Google Chat changes wait until you choose Update Google Chat now."
        : "";
      setMsg({ ok: true, text: `Saved. ${n} ${n === 1 ? "person" : "people"} moved.${chat}` });
    } catch (e) {
      if (e instanceof ApiError && e.code === "changed" && Array.isArray(e.body.people)) {
        setD(e.body as unknown as TeamsData);
        setDraft(new Map());
      }
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setBusy(true);
    try {
      await api.syncTeams(cohort);
      setMsg({ ok: true, text: "Salesforce is creating any team space that's missing and adding, moving or removing people now. Members get the usual emails, and the usual staff email about team spaces lists what changed." });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  // ── dragging (mouse, touch or pen). The Team menu on each card does the same without dragging. ──
  function startDrag(e: ReactPointerEvent<HTMLSpanElement>, p: TeamPerson) {
    if (!editing || !p.movable || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: p.id, name: p.name, x: e.clientX, y: e.clientY, over: colOf(now(p)) });
  }
  function dragMove(e: ReactPointerEvent<HTMLSpanElement>) {
    if (!drag) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-col]");
    const over = (el?.dataset.col as Col | undefined) ?? null;
    // Near the top or bottom of the screen, scroll so a team further down (on a phone) can be reached.
    if (e.clientY < 70) window.scrollBy(0, -14);
    else if (e.clientY > window.innerHeight - 110) window.scrollBy(0, 14);
    setDrag({ ...drag, x: e.clientX, y: e.clientY, over });
  }
  function dragEnd() {
    if (!drag) return;
    const p = d!.people.find((x) => x.id === drag.id);
    if (p && drag.over) move(p, teamOfCol(drag.over));
    setDrag(null);
  }

  const chatNote = !d.chat.available
    ? "Your Salesforce access doesn't include the team chat fields, so where people stand in Google Chat isn't shown."
    : !d.chat.on
      ? "Salesforce's Google Chat step is switched off, so saving changes teams in Salesforce only: nobody is added to a space or emailed."
      : d.cohort.automation
        ? "Salesforce keeps each team's Google Chat space in step. Within the hour after you save, people are added to their new team's space (or taken out of their old one) and emailed."
        : "This cohort's automation is off, so Google Chat spaces change only when you choose Update Google Chat now.";
  const week1 = d.cohort.finished ? null
    : d.cohort.placedAt
      ? `Salesforce placed the Week 1 attendees on teams on ${shortDate(d.cohort.placedAt)}. Later arrivals join the smallest team the next morning, and Week 1 make-ups when they finish.`
      : d.cohort.week1
        ? `Halfway through Week 1 (${dueDate(d.cohort.week1)}), Salesforce puts everyone who has joined the Zoom and isn't on a team yet on the smallest team. Anyone you place before then keeps their team.`
        : null;

  return (
    <>
      {head}
      <section className="panel" aria-labelledby="how-h">
        <div className="panel-head"><h2 id="how-h">How it works</h2></div>
        {editing ? (
          <p className="hint">Drag a person by the grip to another team, or choose their team in the menu on their card. Nothing changes in Salesforce until you save.</p>
        ) : (
          <p className="hint">{d.cohort.finished ? "This class has finished, so its teams are shown as they ended." : "Your Salesforce access lets you see these teams but not change them."}</p>
        )}
        {week1 && <p className="hint">{week1}</p>}
        <p className="hint">{chatNote}</p>
        {editing && d.chat.on && (
          <button type="button" className="btn-line" onClick={() => void syncNow()} disabled={busy || dirty}
            aria-describedby={dirty ? "sync-why" : undefined}>Update Google Chat now</button>
        )}
        {editing && d.chat.on && dirty && <p id="sync-why" className="hint after">Save your changes first.</p>}
      </section>

      {msg && <p ref={msgRef} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      <p className="sr-only" aria-live="polite">{said}</p>

      {!editing && uneven && <p className="hint">The teams differ by more than one person ({Math.min(...sizes)} to {Math.max(...sizes)}).</p>}
      {d.people.length === 0 ? <p className="empty">{d.cohort.finished ? "No one from this class is listed here." : "No one is enrolled in this cohort yet."}</p> : (
        <div className="teams-board">
          {COLS.map((col) => {
            const team = teamOfCol(col);
            const rows = d.people.filter((p) => colOf(now(p)) === col);
            const space = team ? d.teams.find((t) => t.name === team) : undefined;
            const inClass = rows.filter((p) => p.inClass).length;
            return (
              <section key={col} className={`team-col${drag && drag.over === col ? " drop" : ""}`} data-col={col} aria-labelledby={`col-${col}`}>
                <div className="team-head">
                  <h2 id={`col-${col}`}>{colName(col)} <span className="head-count">({inClass})</span></h2>
                  {team && d.chat.available && (
                    space?.url
                      ? <a href={space.url} target="_blank" rel="noopener noreferrer" className="small">Open the space<span className="sr-only"> for Team {team} (Google Chat, opens in a new tab)</span></a>
                      : <span className="small muted">{space?.space ? "Space made, no link saved" : "No Google Chat space yet"}</span>
                  )}
                </div>
                {rows.length === 0 ? <p className="empty small">{col === "none" ? "Everyone is on a team." : "No one yet."}</p> : (
                  <ul className="team-list">
                    {rows.map((p) => {
                      const moved = draft.has(p.id);
                      return (
                        <li key={p.id} className={`tcard${moved ? " moved" : ""}${drag?.id === p.id ? " lifted" : ""}${p.inClass ? "" : " left"}`}>
                          {editing && p.movable ? (
                            <span className="grip" aria-hidden="true" title="Drag to another team"
                              onPointerDown={(e) => startDrag(e, p)} onPointerMove={dragMove} onPointerUp={dragEnd} onPointerCancel={() => setDrag(null)}>⠿</span>
                          ) : <span className="grip off" aria-hidden="true" />}
                          <div className="tcard-body">
                            <PersonLink id={p.personId} name={p.name} />
                            <span className="row-meta">
                              {p.own ? "Your own enrollment: another staff member moves you."
                                : !p.inClass ? `${p.status}. Take them off the team to take them out of its space.`
                                : moved ? `Moved from ${colName(colOf(p.team))}, not saved yet`
                                : p.chat ? CHAT_WORDS[p.chat] : ""}
                            </span>
                            {editing && p.movable && (
                              <label className="tmove">
                                <span className="sr-only">Team for {p.name}</span>
                                <select value={colOf(now(p))} onChange={(e) => move(p, teamOfCol(e.target.value as Col))} disabled={busy}>
                                  {COLS.filter((c) => p.inClass || c === "none" || c === colOf(p.team)).map((c) => <option key={c} value={c}>{colName(c)}</option>)}
                                </select>
                              </label>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      {editing && d.people.length > 0 && (
        <div className={`team-bar${dirty ? " dirty" : ""}`} role="region" aria-label="Save teams">
          <span className="team-bar-count">
            {dirty ? `${draft.size} ${draft.size === 1 ? "change" : "changes"} not saved` : "No changes"}
            {uneven && <span className="hint-inline"> The teams differ by more than one person ({Math.min(...sizes)} to {Math.max(...sizes)}).</span>}
          </span>
          <button type="button" className="btn-line" onClick={fillEvenly} disabled={busy || waiting.length === 0}>Fill teams evenly</button>
          <button type="button" className="btn-line" onClick={undo} disabled={busy || !dirty}>Undo changes</button>
          <button type="button" className="btn-red" onClick={() => void save()} disabled={busy || !dirty}>{busy ? "Saving…" : "Save teams"}</button>
        </div>
      )}

      {drag && <div className="drag-ghost" aria-hidden="true" style={{ left: drag.x + 12, top: drag.y + 12 }}>{drag.name}</div>}
    </>
  );
}
