import "../styles/buddies.css";
import { useState } from "react";
import { suggestGroups, talkedLately, type BuddyGroup, type BuddyPerson, type StaffBuddies } from "../lib/buddies";
import { buddiesApi, buddiesErrorText } from "../lib/buddies-api";
import { ApiError } from "../lib/api";
import { todayEt } from "../lib/format";
import { useData } from "../lib/useData";
import { FirstRows } from "./FirstRows";
import { Said } from "./Said";
import { Section } from "./Section";

const names = (list: { name: string }[]): string => list.map((p) => p.name).join(", ").replace(/, ([^,]*)$/, " and $1");

/**
 * Battle buddies on Run a class (Seth and A.J., Dec 24 2026): who in this class calls whom for five minutes once a week, in every
 * week of the class. Staff see that a pair talked, never what was said or a number someone shared.
 */
export function BattleBuddies({ cohort }: { cohort: string }) {
  const { data, err: loadErr, reload } = useData(() => buddiesApi.list(cohort), cohort, { keep: true, text: buddiesErrorText });
  const [saved, setSaved] = useState<StaffBuddies | null>(null);
  const [picked, setPicked] = useState<string[]>([]), [plan, setPlan] = useState<BuddyPerson[][] | null>(null), [split, setSplit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null);
  const d = saved ?? data;
  const save = async (go: () => Promise<StaffBuddies>, done: string) => {
    setBusy(true);
    setErr(null);
    setSaid(null);
    try {
      setSaved(await go());
      setSaid(done);
      setPicked([]);
      setPlan(null);
      setSplit(null);
    } catch (e) {
      setErr(buddiesErrorText(e));
      if (e instanceof ApiError && e.code === "changed") { setSaved(null); setPicked([]); setPlan(null); setSplit(null); reload(); }
    } finally {
      setBusy(false);
    }
  };
  const free = d?.people.filter((p) => !p.group) ?? [], canPick = free.filter((p) => !p.own);
  const chosen = canPick.filter((p) => picked.includes(p.id));
  const pair = (groups: BuddyPerson[][]) => void save(() => buddiesApi.pair(cohort, groups.map((g) => g.map((p) => p.id))), groups.length === 1 ? `${names(groups[0])} are battle buddies now.` : `${groups.length} groups saved.`);
  return (
    <Section id="buddies" title="Battle buddies" hint="Buddies call each other for about five minutes once a week, every week of the class. Three weeks out of four is the goal. Each person sees their buddy on My class, with a reminder on My steps.">
      {!d && !loadErr && <p className="empty">Loading…</p>}
      {!d && loadErr && <p className="error" role="alert">{loadErr} <button type="button" className="link-btn" onClick={reload}>Try again</button></p>}
      <Said text={said} />
      {err && <p className="error" role="alert">{err}</p>}
      {d && !d.people.length && <p className="empty">Nobody is enrolled in this class yet.</p>}
      {d && d.groups.length > 0 && (
        <FirstRows rows={d.groups} what="groups">
          {(rows) => (
            <ul className="rows bud-groups">
              {rows.map((g) => (
                <Group key={g.id} g={g} d={d} busy={busy} asking={split === g.id} onAsk={(on) => { setSplit(on ? g.id : null); setErr(null); setSaid(null); }}
                  onSplit={(who) => void save(() => buddiesApi.split(cohort, g.id), `${names(who)} aren't buddies any more. Each of them needs a new one.`)} />
              ))}
            </ul>
          )}
        </FirstRows>
      )}
      {d && free.length > 0 && !d.cohort.finished && (plan ? (
        <div className="run-ask" role="group" aria-label="Suggested buddies">
          <p>{free.some((p) => p.team) ? "People on the same team are together where that works." : "In the order of the class list."} Nothing is saved yet.</p>
          <ul className="bud-plan">{plan.map((g) => <li key={g[0].id}>{names(g)}</li>)}</ul>
          <p className="form-actions">
            <button type="button" className="btn-red" disabled={busy} onClick={() => pair(plan)}>{busy ? "Saving…" : `Save ${plan.length === 1 ? "this group" : `these ${plan.length} groups`}`}</button>
            <button type="button" className="btn-line" onClick={() => setPlan(null)}>Not now</button>
          </p>
        </div>
      ) : (
        <fieldset className="field bud-free">
          <legend>Without a buddy ({free.length})</legend>
          {canPick.length === 1 ? <p className="hint">One person is left. Split up a pair above, then tick all three.</p> : canPick.length > 1 && <p className="hint">Tick two people, or three when the number is odd.</p>}
          <FirstRows rows={free} what="people">
            {(rows) => (
              <ul className="bud-picks">
                {rows.map((p) => (
                  <li key={p.id}>
                    <label className="check"><input type="checkbox" checked={picked.includes(p.id)} disabled={busy || p.own || (chosen.length >= 3 && !picked.includes(p.id))}
                      onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} /> <span>{p.name}{p.team && <span className="row-meta"> Team {p.team}</span>}{p.own && <span className="row-meta"> This is you. Someone else has to choose your buddy.</span>}</span></label>
                  </li>
                ))}
              </ul>
            )}
          </FirstRows>
          {canPick.length > 1 && (
            <p className="form-actions">
              <button type="button" className="btn-line" disabled={busy || chosen.length < 2} onClick={() => pair([chosen])}>Make them buddies</button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => { setPlan(suggestGroups(d.people)); setErr(null); setSaid(null); }}>Suggest pairs for everyone left</button>
            </p>
          )}
        </fieldset>
      ))}
    </Section>
  );
}

function Group({ g, d, busy, asking, onAsk, onSplit }: { g: BuddyGroup; d: StaffBuddies; busy: boolean; asking: boolean; onAsk: (on: boolean) => void; onSplit: (who: BuddyPerson[]) => void }) {
  const who = d.people.filter((p) => p.group === g.id), t = talkedLately(g, d.week, d.cohort.starts), name = names(who);
  const begun = !!d.cohort.starts && d.cohort.starts <= todayEt();
  return (
    <li>
      <div className="bud-who">
        <strong>{name}</strong>
        <span className="row-meta">
          {[begun || t.thisWeek ? (t.thisWeek ? "Talked this week" : "Not yet this week") : "The class hasn't started", t.of > 0 && `talked in ${t.count} of the last ${t.of === 1 ? "week" : `${t.of} weeks`}`].filter(Boolean).join(" · ")}
          {t.behind && <span className="tag">Check in with them</span>}
        </span>
      </div>
      {!d.cohort.finished && !who.some((p) => p.own) && !asking && <button type="button" className="link-btn" onClick={() => onAsk(true)}>Split up<span className="sr-only"> {name}</span></button>}
      {asking && (
        <div className="run-ask" role="group" aria-label={`Split up ${name}`}>
          <p>They stop seeing each other as buddies, and any phone number they shared is taken away.</p>
          <p className="form-actions">
            <button type="button" className="btn-stop" disabled={busy} onClick={() => onSplit(who)}>{busy ? "Saving…" : "Split them up"}</button>
            <button type="button" className="btn-line" onClick={() => onAsk(false)}>Keep them together</button>
          </p>
        </div>
      )}
    </li>
  );
}
