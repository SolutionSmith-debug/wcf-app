import type { MemberAttendance, MyMakeup, MyNight, MyNightState } from "../lib/attendance-types";
import { longDay } from "./parts";

/** "Monday, January 11 at 7:00 PM ET": a moment in Eastern time, in the same words as the make-up email. */
export function dueText(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
  const time = d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  return `${day} at ${time} ET`;
}

/** A night with no record says so about the night, never about the person: it is not a missed session. */
const NIGHT_TEXT: Record<MyNightState, string> = {
  present: "You were there.",
  partial: "You joined part of this session.",
  missed: "We missed you at this session.",
  unrecorded: "Attendance wasn\u2019t recorded for this session.",
};

/**
 * Under one past session on My class: the member's own attendance, and their make-up when there is one.
 * Words only, in ordinary text: no colour carries the meaning.
 */
export function NightNote({ n }: { n: MyNight }) {
  return (
    <div className={`s-att att-${n.state}`}>
      <p className="att-state">{n.state === "present" && <span aria-hidden="true">✓ </span>}{NIGHT_TEXT[n.state]}</p>
      {n.makeup && <MakeupNote m={n.makeup} />}
    </div>
  );
}

/** Where their make-up stands. A closed one never says why. The link itself stays in the email WCF sent. */
function MakeupNote({ m }: { m: MyMakeup }) {
  if (m.state === "done") return <p>Make-up done{m.doneOn ? `: ${longDay(m.doneOn)}` : ""}.</p>;
  if (m.state === "closed") return <p>The make-up for this session has closed.</p>;
  const due = dueText(m.due);
  const stakes = !m.required ? "" : due ? " Finishing it by then keeps your place in this class." : " Finishing it keeps your place in this class.";
  if (m.state === "coming") {
    return <p>A make-up is on its way. WCF will email you a link when the recording is ready.{due && ` It will be due ${due}.`}{stakes}</p>;
  }
  return (
    <>
      <p><strong>Your make-up is open{due ? ` until ${due}` : ""}.</strong> Use the link WCF emailed you: watch the session, then answer the short worksheet.{stakes}</p>
      {m.watchedEnough ? <p>You&rsquo;ve watched the session. The worksheet is still to do.</p>
        : m.watched ? <p>Watched so far: {m.watched}%.</p> : null}
    </>
  );
}

/** Their night for one session of the class the page is showing: the week and the day must both match. */
export function nightOf(a: MemberAttendance | null, s: { week: number; date: string }): MyNight | undefined {
  return a?.nights.find((n) => n.week === s.week && n.date === s.date);
}

/** The open make-up that is due first, among the sessions of the class the page is showing. */
export function openMakeup(a: MemberAttendance | null, sessions: { week: number; date: string }[]): MyNight | undefined {
  return sessions.flatMap((s) => {
    const n = nightOf(a, s);
    return n?.makeup?.state === "open" ? [n] : [];
  }).sort((x, y) => (x.makeup!.due ?? "9").localeCompare(y.makeup!.due ?? "9"))[0];
}
