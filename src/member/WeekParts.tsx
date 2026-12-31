import { useState, type ReactNode } from "react";
import { onLink } from "../lib/router";
import { BRANCHES, branchName, cueWeeks, lessonHref, type Branch, type Carried, type WorkbookCue, type WorkbookPage } from "../lib/workbook";
import { memberApi } from "./api";
import { OutLink, longDay, useMemberRead } from "./parts";

/** The class open on this page, beside the workbook (src/components/ClassCall.tsx). */
export const callHref = (week: number): string => `${lessonHref("class", week)}?call=1`;
export const callHere = (): boolean => new URLSearchParams(location.search).get("call") === "1";

// What stands around the questions in one week of the workbook (A.J.'s participant workbook, Dec 29 2026).

/** The day of this week's class, with Zoom on the day itself. ready: known, or not to be had, so nothing on the page jumps later. finished: they come back to look something up. */
export function useSession(week: number, onEnd: (why: string) => void): { ready: boolean; finished: boolean; line: ReactNode; join: string | null } {
  const r = useMemberRead(memberApi.myClass, onEnd), k = r.data?.cohort;
  const s = k && k.state !== "finished" ? k.sessions.find((x) => x.week === week) : undefined;
  const today = s?.when === "today" && !s.canRate;
  return {
    ready: r.data !== null || r.problem !== null,
    finished: k?.state === "finished",
    join: k?.joinUrl ?? null,
    line: k && s && s.when !== "past" && (
      <p className="book-when">
        <span>{today ? <strong>Class today</strong> : longDay(s.date)}{k.time && `, ${k.time}`}</span>
        {today && k.joinUrl && !callHere() && r.data?.callOpen && <a className="btn-red" href={callHref(week)} onClick={onLink}>Join here</a>}
        {today && k.joinUrl && !callHere() && <OutLink href={k.joinUrl} className="btn-line" what="opens Zoom in a new tab">Join on Zoom</OutLink>}
      </p>
    ),
  };
}

/** The way on from the workbook: this week's check, while it is open or done. */
export function WeekCheck({ week, onEnd }: { week: number; onEnd: (why: string) => void }) {
  const checks = useMemberRead(memberApi.checks, onEnd).data, c = checks?.inClass ? checks.weeks.find((w) => w.week === week) : undefined;
  if (!c || !(c.open || c.done)) return null;
  return <p className="after"><a className="go" href={`/member/checks/${week}`} onClick={onLink}>{c.done ? `Week ${week} check done: see answers` : `Take the Week ${week} check`}</a></p>;
}

/**
 * Familiar terms from a service branch, for this week. Opens on the branch on the member's own record; any other is one press away,
 * and which one they look at is kept nowhere. Week 7 shows each branch's full list. The meanings are WCF's own, and the page says so:
 * the same letters mean something else in the service, and the questions ask about that meaning.
 */
export function BranchCues({ page, sub = false }: { page: WorkbookPage; sub?: boolean }) {
  const theirs = page.branches.filter((b) => page.cues.some((c) => c.branch === b));
  const all = [...theirs, ...BRANCHES.filter((b) => !theirs.includes(b) && page.cues.some((c) => c.branch === b))];
  const [branch, setBranch] = useState<Branch | null>(theirs[0] ?? null);
  if (all.length === 0) return null;
  const H = sub ? "h3" : "h2";
  const has = page.cues.filter((c) => c.branch === branch), week = has.filter((c) => c.week !== null), full = has.filter((c) => c.week === null);
  return (
    <section className="panel" aria-labelledby="cues-h">
      <div className="panel-head"><H id="cues-h">Service branch cues</H></div>
      <p>Familiar words, used for this program. These are WCF&rsquo;s own meanings, not official military definitions. Use any branch&rsquo;s, or your own plain words.</p>
      <div className="quick" role="group" aria-labelledby="cues-h">
        {all.map((b) => <button key={b} type="button" className="chip" aria-pressed={branch === b} onClick={() => setBranch(b)}>{branchName(b)}</button>)}
      </div>
      {branch && (
        <div className="book-cues" aria-live="polite">
          {week.length > 0 && <Cues label={`${branchName(branch)}, Week ${page.n}`} cues={week} />}
          {full.length > 0 && (page.n === 7 ? <Cues label={`Every ${branchName(branch)} cue`} cues={full} /> : (
            <details key={branch}>
              <summary>Every {branchName(branch)} cue ({full.length})</summary>
              <Cues label={`Every ${branchName(branch)} cue`} cues={full} />
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
function Cues({ label, cues }: { label: string; cues: WorkbookCue[] }) {
  return (
    <ul className="book-cue-list" aria-label={label}>
      {cues.map((c, i) => (
        <li key={i}>
          <strong>{c.cue}</strong>
          <span>{c.meaning}{c.use && <span className="book-cue-use">{c.use}</span>}</span>
          {c.goesWith && <span className="book-cue-weeks">{cueWeeks(c.goesWith)}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Week 7: what they carried forward from each week, in their own words, and a way back to a week with nothing yet. The front page lists only what they
 * wrote, so it doesn't count. sub: it stands inside a part of the page that has its own heading (a week's guided reflections), so its headings are one step down.
 */
export function CarriedForward({ rows, count = true, sub = false }: { rows: Carried[]; count?: boolean; sub?: boolean }) {
  if (rows.length === 0) return null;
  const H = sub ? "h3" : "h2", Each = sub ? "h4" : "h3";
  return (
    <section className="panel" aria-labelledby="carried-h">
      <div className="panel-head"><H id="carried-h">What you carried forward</H>{count && <span className="progress">{rows.filter((r) => r.text).length} of {rows.length} written</span>}</div>
      <ol className="book-carried">
        {rows.map((r, i) => (
          <li key={i}>
            <Each><span className="book-carried-n">Week {r.n}</span> {r.asked}</Each>
            {r.text ? <p className="book-text">{r.text}</p> : <p className="muted">Nothing here yet.</p>}
            <p><a className="link-btn" href={lessonHref("class", r.n)} onClick={onLink}>{r.text ? "Open" : "Write it in"} Week {r.n}</a></p>
          </li>
        ))}
      </ol>
    </section>
  );
}
