import { useEffect, useRef, useState } from "react";
import { schedulesApi } from "../../lib/calendar-api";
import { addDays, longDay } from "../../lib/format";
import { NEW_MEETING, formOf, nextHeld, repeatText, spanText, type Held, type Instead, type Meeting, type MeetingForm as Form } from "../../lib/schedule";
import { FirstRows } from "../FirstRows";
import { LinkCaution } from "../LinkCaution";
import { LoadError } from "../LoadError";
import { Said } from "../Said";
import { Section } from "../Section";
import { MeetingForm } from "./MeetingForm";
import { useSchedules } from "./useSchedules";

/** What the form is open on: a new meeting, one that is there, or one day of a repeating one at another time. */
type Doing = { what: "new" } | { what: "change"; m: Meeting } | { what: "one"; m: Meeting; at: Held };

/** Staff's own meetings: the ones that wait for a yes or no, then every one that is coming up. Nobody gets an email about them. */
export function MeetingsTab() {
  const s = useSchedules(), { d } = s, [doing, setDoing] = useState<Doing | null>(null);
  if (!d) return s.err ? <LoadError err={s.err} retry={s.retry} /> : <p className="empty">Loading…</p>;
  const next = d.meetings.flatMap((m) => { const at = nextHeld(m, d.today); return at ? [{ m, at }] : []; }).sort((a, b) => a.at.startsAt.localeCompare(b.at.startsAt));
  const asked = next.filter(({ m }) => !m.everyone && m.says === "-"), rest = next.filter((x) => !asked.includes(x));
  const open = (x: Doing) => { s.clear(); setDoing(x); };
  const save = (f: Form) => {
    const instead: Instead | null = doing?.what === "one" ? { id: doing.m.id, rev: doing.m.rev, day: doing.at.day } : null;
    void s.press(() => (doing?.what === "change" ? schedulesApi.change(doing.m.id, doing.m.rev, f) : schedulesApi.add(f, instead)),
      doing?.what === "change" ? `${f.title} is changed.` : instead ? `This one is now on ${longDay(f.day)}. The others stay as they are.` : `${f.title} is set. Whoever you asked sees it in the Team Room.`).then((ok) => { if (ok) setDoing(null); });
  };
  const rows = (list: typeof next) => <ul className="booked staff">{list.map(({ m, at }) => <Row key={m.id + m.rev} m={m} at={at} s={s} onOpen={open} />)}</ul>;
  return (
    <>
      <Said text={s.said} />
      {s.bad && !doing && <p className="error" role="alert">{s.bad}</p>}
      {doing ? (
        <MeetingForm key={doing.what} d={d} busy={s.busy} bad={s.bad} onSave={save} onCancel={() => { s.clear(); setDoing(null); }} one={doing.what === "one"} answered={doing.what === "change" && doing.m.people.some((p) => p.says !== "-")}
          title={doing.what === "new" ? "Set up a meeting" : doing.what === "change" ? `Change ${doing.m.title}` : `Move the one on ${longDay(doing.at.day)}`} button={doing.what === "new" ? "Set it up" : doing.what === "change" ? "Save the change" : "Move this one"}
          start={doing.what === "new" ? NEW_MEETING(addDays(d.today, 1)) : { ...formOf(doing.m), ...(doing.what === "one" ? { day: doing.at.day, repeats: "none" as const, until: "" } : {}) }} />
      ) : <p><button type="button" className="btn-red" onClick={() => open({ what: "new" })}>Set up a meeting</button></p>}
      {asked.length > 0 && <Section id="asked" title="Can you come?" count={asked.length}>{rows(asked)}</Section>}
      <Section id="next" title="Your meetings" count={rest.length} hint="The ones you’re in, and the ones for everyone. Soonest first.">
        {rest.length === 0 ? <p className="empty">No meetings are coming up.</p> : <FirstRows rows={rest} what="meetings">{rows}</FirstRows>}
      </Section>
    </>
  );
}

function Row({ m, at, s, onOpen }: { m: Meeting; at: Held; s: ReturnType<typeof useSchedules>; onOpen: (x: Doing) => void }) {
  const [sure, setSure] = useState<"which" | "skip" | "drop" | null>(null), ask = useRef<HTMLParagraphElement>(null), again = m.repeats !== "none", day = longDay(at.day);
  useEffect(() => { if (sure) ask.current?.focus(); }, [sure]);
  const by = (x: "yes" | "no" | "-") => m.people.filter((p) => p.says === x).map((p) => p.name).join(", ");
  const answer = (says: "yes" | "no") => void s.press(() => schedulesApi.answer(m.id, says), says === "yes" ? `You’re coming to ${m.title}.` : `You can’t come to ${m.title}. Whoever set it up sees that.`);
  return (
    <li>
      <h3>{m.title}</h3>
      <p><strong>{day}, {spanText(at.startsAt, at.endsAt)}</strong>{again ? `. ${repeatText(m)}.` : ""}</p>
      <p className="row-meta">{m.says === null ? "You set this up." : m.hostName ? `Set up by ${m.hostName}.` : ""}{m.everyone ? " For everyone." : ""}{m.place ? ` ${m.place}.` : ""}</p>
      {m.people.length > 0 && <p className="row-meta">{[by("yes") && `Coming: ${by("yes")}.`, by("no") && `Can’t: ${by("no")}.`, by("-") && `Not answered yet: ${by("-")}.`].filter(Boolean).join(" ")}</p>}
      {m.notes && <><p className="booked-note">{m.notes}</p><LinkCaution text={m.notes} staff /></>}
      {sure === "which" ? (
        <div className="notice-plain">
          <p ref={ask} tabIndex={-1}>Change what?</p>
          <p className="row-actions">
            <button type="button" className="btn-line" onClick={() => onOpen({ what: "one", m, at })}>Move the one on {day}</button>
            <button type="button" className="btn-line" onClick={() => setSure("skip")}>Leave out the one on {day}</button>
            <button type="button" className="btn-line" onClick={() => onOpen({ what: "change", m })}>Change all of them</button>
            <button type="button" className="btn-line" onClick={() => setSure("drop")}>Cancel all of them</button>
            <button type="button" className="link-btn" onClick={() => setSure(null)}>Close</button>
          </p>
        </div>
      ) : sure ? (
        <div className="notice-plain">
          <p ref={ask} tabIndex={-1}>{sure === "skip" ? `Leave out the one on ${day}? The others stay.` : again ? `Cancel every ${m.title}? All its days come off the calendar.` : `Cancel ${m.title}?`}</p>
          <p className="row-actions">
            <button type="button" className="btn-stop" disabled={s.busy} onClick={() => void s.press(() => (sure === "skip" ? schedulesApi.skip({ id: m.id, rev: m.rev, day: at.day }) : schedulesApi.drop(m.id, m.rev)), sure === "skip" ? `There is no ${m.title} on ${day}.` : `${m.title} is cancelled.`).then(() => setSure(null))}>{sure === "skip" ? "Yes, leave it out" : "Yes, cancel it"}</button>
            <button type="button" className="btn-line" disabled={s.busy} onClick={() => setSure(null)}>Keep it</button>
          </p>
        </div>
      ) : (
        <p className="row-actions">
          {m.link && <a className="go" href={m.link} target="_blank" rel="noopener noreferrer">Join on Zoom<span className="sr-only">: {m.title} (opens in a new tab)</span></a>}
          {m.says !== null && m.says !== "yes" && <button type="button" className="btn-line" disabled={s.busy} onClick={() => answer("yes")}>I can come<span className="sr-only"> to {m.title}</span></button>}
          {m.says !== null && m.says !== "no" && <button type="button" className="btn-line" disabled={s.busy} onClick={() => answer("no")}>I can&rsquo;t<span className="sr-only"> come to {m.title}</span></button>}
          {m.canChange && <button type="button" className="btn-line" disabled={s.busy} onClick={() => (again ? setSure("which") : onOpen({ what: "change", m }))}>Change it<span className="sr-only">: {m.title}</span></button>}
          {m.canChange && !again && <button type="button" className="btn-line" disabled={s.busy} onClick={() => setSure("drop")}>Cancel it<span className="sr-only">: {m.title}</span></button>}
        </p>
      )}
    </li>
  );
}
