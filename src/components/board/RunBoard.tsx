import { useState, type ReactNode } from "react";
import {
  ITEM_LANES, MAX, MEETING_KINDS, MOTION_STATES, newAgenda, type BoardHome, type ItemFull, type MeetingHead, type Motion, type Seat,
} from "../../lib/board-meetings";
import { navigate, onLink } from "../../lib/router";
import { useData } from "../../lib/useData";
import { ItemFacts, MotionCard, TaskRows, whenWhere } from "../BoardParts";
import { LoadError } from "../LoadError";
import { OpButton, OpForm, type Field } from "../OpForm";
import { Section } from "../Section";
import { useBoardDoor } from "./door";

// What whoever runs the board does outside one meeting's page: planning a meeting, writing and assigning review items, written consents and
// outcomes. The Team Room and the Chair's and Secretary's own pages use these same parts (door.ts).

const NEW_MEETING: Field[] = [
  { name: "title", label: "What to call it", kind: "text", max: MAX.title, required: true, hint: "Such as \u201cFirst quarter meeting\u201d." },
  { name: "kind", label: "Kind of meeting", kind: "select", options: MEETING_KINDS, required: true },
  { name: "startsAt", label: "Day and time", kind: "time", hint: "Can wait. The board sees the meeting only once you share it, and that needs a time." },
  { name: "minutes", label: "Minutes", kind: "number", min: 5, max: 720 },
  { name: "place", label: "Place", kind: "text", max: MAX.place, hint: "Leave empty for a meeting only on Zoom. Zoom is set up on the meeting\u2019s own page." },
];
const ITEM_FIELDS: Field[] = [
  { name: "topic", label: "What it is about", kind: "text", max: MAX.topic, required: true },
  { name: "lane", label: "What it is for", kind: "select", options: ITEM_LANES, required: true, hint: "A decision is voted on. A discussion or information isn\u2019t." },
  { name: "sponsor", label: "Who brings it", kind: "text", max: MAX.sponsor },
  { name: "neededBy", label: "Needed by", kind: "date" },
  { name: "requestedOutcome", label: "What is being asked", kind: "area", max: MAX.outcome, rows: 3 },
  { name: "recommendation", label: "Recommendation", kind: "area", max: MAX.long, rows: 3 },
  { name: "alternatives", label: "Other choices", kind: "area", max: MAX.long, rows: 3 },
  { name: "impact", label: "What it costs and changes", kind: "area", max: MAX.long, rows: 3 },
  { name: "wording", label: "Exact wording to vote on", kind: "area", max: MAX.wording, rows: 6, hint: "\u201cRESOLVED, that\u2026\u201d The board votes on these words as they stand. Changing them later makes a new version and keeps this one." },
  { name: "evidenceUrl", label: "Link to supporting documents", kind: "url", max: MAX.link, hint: "Keep the files in the board\u2019s restricted folder and paste the link here." },
];

/** The button, and the form under it. Once saved, the new meeting opens. */
export function PlanMeeting({ reload }: { reload: () => void }) {
  const { api, says, links } = useBoardDoor(), [adding, setAdding] = useState(false);
  return (
    <>
      <div className="row-actions">
        <button type="button" className="btn-red" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Plan a meeting"}</button>
      </div>
      {adding && (
        <div className="panel">
          <h2>Plan a meeting</h2>
          <p className="hint">It starts with WCF&rsquo;s one-hour agenda, which you can change. Nobody else on the board sees it until you share it, and no email goes out.</p>
          <OpForm fields={NEW_MEETING} initial={{ kind: "Quarterly", minutes: 60 }} fixed={{ agenda: newAgenda() }} submit="Save and open it" red text={says}
            run={(b) => api.add("meeting", b)} onDone={(a) => (a.id ? navigate(links.meeting(a.id)) : reload())} />
        </div>
      )}
    </>
  );
}

export function NewItem({ reload }: { reload: () => void }) {
  const { api, says, links } = useBoardDoor(), [adding, setAdding] = useState(false);
  return (
    <>
      <div className="row-actions">
        <button type="button" className="btn-red" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Add an item"}</button>
      </div>
      {adding && (
        <div className="panel">
          <h2>Add an item</h2>
          <OpForm fields={ITEM_FIELDS} initial={{ lane: "Decision" }} submit="Save and open it" red text={says} run={(b) => api.add("item", b)} onDone={(a) => (a.id ? navigate(links.item(a.id)) : reload())} />
        </div>
      )}
    </>
  );
}

/** Written consents: an action between meetings, which counts only once every voting director in office has signed. */
export function Consents({ d, runs, own, reload }: { d: BoardHome; runs: boolean; /** Their own signature, where they have one. */ own?: (x: Motion) => ReactNode; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const rows = [...d.written].sort((a, b) => MOTION_STATES.indexOf(a.state) - MOTION_STATES.indexOf(b.state)), items = d.items.filter((i) => i.lane === "Decision" && i.revision > 0 && !i.disposition);
  if (!d.writtenOpen && !rows.length) {
    return runs ? <Section id="written" title="Written consents" fold="Switched off until WCF’s counsel has checked the bylaws."><p>Between meetings, the board can act only if every voting director in office signs the same words. The app can do that, but it stays off here until counsel confirms that the bylaws and Florida law allow it this way.</p></Section> : null;
  }
  const topic = (x: Motion) => (x.itemId ? d.items.find((i) => i.id === x.itemId)?.topic : x.minutesOfId ? d.meetings.find((m) => m.id === x.minutesOfId)?.title : null);
  return (
    <Section id="written" title="Written consents" count={rows.length} hint="For something that can’t wait for a meeting. It takes effect only when every voting director in office has signed it from their own account. If one doesn’t, it goes to a meeting.">
      {runs && d.writtenOpen && (
        <div className="row-actions"><button type="button" className="btn-line" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Write a consent"}</button></div>
      )}
      {adding && <WrittenForm items={items.map((i) => ({ value: i.id, label: i.topic }))} onDone={() => { setAdding(false); reload(); }} />}
      {rows.length === 0 && <p className="empty">None yet.</p>}
      {rows.map((x) => (
        <MotionCard key={x.id} x={x} seats={d.seats} topic={topic(x)}>
          {own?.(x)}
          {runs && <WrittenSteps x={x} open={d.writtenOpen} secretary={d.roles.secretary} seats={d.seats} reload={reload} />}
        </MotionCard>
      ))}
    </Section>
  );
}

export function WrittenForm({ items, itemId, onDone }: { items: { value: string; label: string }[]; itemId?: string; onDone: () => void }) {
  const { api, says } = useBoardDoor();
  const about: Field[] = itemId ? [] : [
    { name: "itemId", label: "Which review item", kind: "select", options: items, hint: "Its exact wording is what everyone signs. Leave empty to write the words here." },
    { name: "wording", label: "Exact words of the action", kind: "area", max: MAX.wording, rows: 5, hint: "Only when no item is picked." },
  ];
  return (
    <div className="row-form">
      <OpForm fields={[...about, { name: "dueOn", label: "Please sign by", kind: "date" }]} fixed={{ way: "Written", ...(itemId ? { itemId, wording: null } : {}) }} submit="Save as a draft" text={says}
        check={(b) => (b.itemId || b.wording ? null : "Pick a review item, or write the exact words of the action.")}
        run={(b) => api.add("motion", { minutesOfId: null, movedById: null, secondedById: null, setNeeded: null, neededWhy: null, ...b })} onDone={onDone} />
    </div>
  );
}

const FOLLOW: Field = { name: "dueOn", label: "Finished by", kind: "date", required: true };
/** Recording the outcome: the Secretary says who carries it out. Only then may staff act on it. */
export function OutcomeForm({ x, reload }: { x: Motion; reload: () => void }) {
  const [open, setOpen] = useState(false);
  return open ? <Outcome x={x} reload={reload} /> : <div className="row-actions"><button type="button" className="btn-line" onClick={() => setOpen(true)}>Record the outcome</button></div>;
}
function Outcome({ x, reload }: { x: Motion; reload: () => void }) {
  const { api, says } = useBoardDoor();
  const staff = useData(() => api.owners(), "owners"), carried = x.result === "Carried";
  const owner: Field = { name: "ownerId", label: "Who on staff carries it out", kind: "select", options: (staff.data ?? []).map((s) => ({ value: s.id, label: s.name })), required: true };
  return (
    <div className="row-form">
      <p>{carried ? "This marks the item approved, with the signed record behind it. It is what staff act on." : "This marks the item not approved."}</p>
      {staff.err && <LoadError err={staff.err} retry={staff.retry} />}
      <OpForm fields={carried ? [owner, FOLLOW] : []} fixed={{ id: x.id, ...(carried ? {} : { ownerId: null, dueOn: null }) }} submit={carried ? "Record it as approved" : "Record it as not approved"} red text={says} run={(b) => api.step("outcome", b)} onDone={reload} />
    </div>
  );
}

export function WrittenSteps({ x, open, secretary, seats, reload }: { x: Motion; open: boolean; secretary: boolean; seats: Seat[]; reload: () => void }) {
  const { api, says } = useBoardDoor();
  const step = (what: string) => () => api.step(what, { id: x.id }), left = x.inOffice - x.answered.length, waiting = seats.filter((s) => s.active && s.voting && !x.answered.includes(s.id)).map((s) => s.name);
  return (
    <>
      {x.state === "Open" && waiting.length > 0 && <p className="row-meta">Waiting for {waiting.join(", ")}.</p>}
      {(x.state === "Draft" || x.state === "Open") && (
        <div className="row-actions">
          {x.state === "Draft" && open && <OpButton label="Send it for signatures" red confirm="Every voting director sees it on their own board pages and is asked to sign. Its words can’t change after this. No email goes out." run={step("open")} onDone={reload} text={says} />}
          {x.state === "Open" && <OpButton label="End it without everyone" confirm={`${left > 0 ? `${left} ${left === 1 ? "director hasn’t" : "directors haven’t"} answered. ` : ""}Ended now, the action does not take effect.`} run={step("close")} onDone={reload} text={says} />}
          <OpButton label="Withdraw" confirm="It stays on record as withdrawn." run={step("withdraw")} onDone={reload} text={says} />
        </div>
      )}
      {x.state === "Closed" && x.result === "Carried" && secretary && !x.recordUrl && (
        <div className="row-form">
          <OpForm inline fields={[{ name: "url", label: "Link to the signed record", kind: "url", max: MAX.link, required: true }]} fixed={{ id: x.id }} submit="File it" run={(b) => api.step("consent", b)} onDone={reload} text={says} />
        </div>
      )}
      {x.state === "Closed" && x.result === "Carried" && secretary && x.recordUrl && x.itemId && <OutcomeForm x={x} reload={reload} />}
    </>
  );
}

// ── one review item ──────────────────────────────────────────────────────────

/** What the item says, and changing it while nobody has voted on it. */
export function ItemAbout({ i, runs, reload }: { i: ItemFull; runs: boolean; reload: () => void }) {
  const { api, says } = useBoardDoor(), [edit, setEdit] = useState(false);
  return (
    <Section id="about" title="The item">
      {runs && i.motion?.state !== "Open" && !edit && (i.roles.secretary || !(i.cycleId || i.cycle)) && <div className="row-actions"><button type="button" className="btn-line" onClick={() => setEdit(true)}>Change it</button></div>}
      {edit ? (
        <>
          <OpForm fields={ITEM_FIELDS} initial={i} fixed={{ id: i.id }} changedOnly submit="Save" red text={says} run={(b) => api.step("item", b)} onDone={() => { setEdit(false); reload(); }} />
          <div className="row-actions"><button type="button" className="btn-line" onClick={() => setEdit(false)}>Close without saving</button></div>
        </>
      ) : <ItemFacts i={i} />}
    </Section>
  );
}

/** Its votes. runs: this person runs the board and nothing was decided yet. own: their own part of a vote, where they have one. */
export function ItemVotes({ i, runs, written, own, reload }: { i: ItemFull; runs: boolean; written: boolean; own?: (x: Motion) => ReactNode; reload: () => void }) {
  const { links } = useBoardDoor(), [writing, setWriting] = useState(false), sec = i.roles.secretary;
  return (
    <Section id="votes" title="Votes on it" count={i.motions.length} hint="A vote in a meeting is opened on that meeting’s page.">
      {i.motions.length === 0 && <p className="empty">Not voted on yet.</p>}
      {i.motions.map((x) => (
        <MotionCard key={x.id} x={x} seats={i.seats} topic={x.itemRevision !== null && x.itemRevision !== i.revision ? `On version ${x.itemRevision} of the wording` : undefined}>
          {own?.(x)}
          {x.way === "Written" ? (sec || i.roles.chair) && <WrittenSteps x={x} open={written} secretary={sec} seats={i.seats} reload={reload} /> : x.meetingId && <p><a className="go" href={`${links.meeting(x.meetingId)}?tab=votes`} onClick={onLink}>Open its meeting</a></p>}
        </MotionCard>
      ))}
      {runs && written && i.motion?.state !== "Open" && i.lane === "Decision" && i.revision > 0 && (
        <>
          <div className="row-actions"><button type="button" className="btn-line" aria-expanded={writing} onClick={() => setWriting((x) => !x)}>{writing ? "Close the form" : "Ask every director to sign it instead"}</button></div>
          {writing && <WrittenForm items={[]} itemId={i.id} onDone={() => { setWriting(false); reload(); }} />}
        </>
      )}
    </Section>
  );
}

/** The meeting it is on, or putting it on one. */
export function OnAgenda({ i, meetings, reload }: { i: ItemFull; meetings: MeetingHead[]; reload: () => void }) {
  const { api, says, links } = useBoardDoor();
  const meeting = i.meetings.find((m) => m.id === i.meetingId) ?? meetings.find((m) => m.id === i.meetingId), locked = i.motion?.state === "Open";
  const ahead = meetings.filter((m) => (m.status === "Planning" || m.status === "Planned" || m.status === "In session") && m.id !== i.meetingId);
  if (i.meetingId) {
    return (
      <>
      {meeting && <p className="row-meta">{whenWhere(meeting)}</p>}
      <div className="row-actions">
        <a className="go" href={links.meeting(i.meetingId)} onClick={onLink}>{meeting?.title ?? "Its meeting"}</a>
        {!locked && meeting?.status !== "Ended" && <OpButton label="Take it off that agenda" run={() => api.step("agenda", { id: i.id, meetingId: null })} onDone={reload} text={says} />}
      </div>
      </>
    );
  }
  if (!ahead.length) return <p className="hint">No meeting is planned yet. Once one is, you can put this on its agenda here.</p>;
  return (
    <OpForm inline fields={[{ name: "meetingId", label: "Put it on the agenda of", kind: "select", options: ahead.map((m) => ({ value: m.id, label: m.title })), required: true }]} fixed={{ id: i.id }} submit="Put it on" run={(b) => api.step("agenda", b)} onDone={reload} text={says} />
  );
}

/** Who was asked to read it, and what each of them said. */
export function Asked({ i, runs, reload }: { i: ItemFull; runs: boolean; reload: () => void }) {
  const { api, says, links } = useBoardDoor();
  const rows = i.tasks.filter((t) => t.kind === "Review"), [adding, setAdding] = useState(false);
  const free = i.seats.filter((s) => s.active && !rows.some((t) => t.seatId === s.id)).map((s) => ({ value: s.id, label: s.office ? `${s.name} (${s.office})` : s.name }));
  return (
    <Section id="asked" title="Who is reviewing it" count={rows.length} hint="Each one sees it on their own board pages and can write back. What they write is advice, not a vote.">
      <TaskRows onItem tasks={rows} seats={i.seats} links={links} empty="Nobody has been asked yet."
        act={runs ? (t) => !t.doneOn && <OpButton label="Take them off" confirm="They won’t see it as something to do any more." run={() => api.step("drop", { id: t.id })} onDone={reload} text={says} /> : undefined} />
      {runs && free.length > 0 && <div className="row-actions"><button type="button" className="btn-line" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Ask board members to review it"}</button></div>}
      {runs && adding && <div className="row-form"><OpForm fields={[{ name: "seatIds", label: "Who", kind: "pick", options: free, required: true }, { name: "dueOn", label: "By", kind: "date" }]} fixed={{ id: i.id }} submit="Ask them" text={says} run={(b) => api.step("assign", b)} onDone={() => { setAdding(false); reload(); }} /></div>}
    </Section>
  );
}
