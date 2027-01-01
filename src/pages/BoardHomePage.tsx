import { useEffect, useState } from "react";
import { BoardTabs } from "../components/Board";
import { ChatBox, ItemList, MeetingRows, MotionCard, TaskRows, VoteRules, type BoardLinks } from "../components/BoardParts";
import { LoadError } from "../components/LoadError";
import { OpButton, OpForm, type Field } from "../components/OpForm";
import { PersonFind } from "../components/PersonFind";
import { PersonLink, Section } from "../components/Section";
import { api } from "../lib/api";
import { ITEM_LANES, MAX, MEETING_KINDS, MOTION_STATES, newAgenda, type BoardHome, type Motion, type Seat } from "../lib/board-meetings";
import { boardApi, boardErrorText } from "../lib/board-meetings-api";
import { navigate, type BoardTab } from "../lib/router";
import { useData } from "../lib/useData";

export const BOARD_LINKS: BoardLinks = { meeting: (id) => `/board/meeting/${id}`, item: (id) => `/board/item/${id}` };

const NEW_MEETING: Field[] = [
  { name: "title", label: "What to call it", kind: "text", max: MAX.title, required: true, hint: "Such as \u201cFirst quarter meeting\u201d." },
  { name: "kind", label: "Kind of meeting", kind: "select", options: MEETING_KINDS, required: true },
  { name: "startsAt", label: "Day and time", kind: "time", hint: "Can wait. The board sees the meeting only once you share it, and that needs a time." },
  { name: "minutes", label: "Minutes", kind: "number", min: 5, max: 720 },
  { name: "place", label: "Place", kind: "text", max: MAX.place, hint: "Leave empty for a meeting only on Zoom. Zoom is set up on the meeting\u2019s own page." },
];
export const ITEM_FIELDS: Field[] = [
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

/**
 * The board, for the Secretary, the Chair and the staff contact (Seth, Dec 31 2026: "Board meeting tab at Zoom capability add board chat
 * review items ability to assign review items voting privileges approval status front end board user accounts meeting records minutes review").
 */
export function BoardHomePage({ tab }: { tab: BoardTab }) {
  const { data: d, err, reload, retry } = useData(() => boardApi.home(), "board", { keep: true, text: boardErrorText });
  const runs = !!d && (d.roles.secretary || d.roles.chair);
  return (
    <>
      <div className="page-head">
        <h1>Board</h1>
        <p className="fresh">Meetings, votes, minutes and what the board is asked to review. Times are Eastern.</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <BoardTabs here={runs || tab === "items" ? tab : "meetings"} runs={runs} />
          {tab === "items" ? <Items d={d} runs={runs} /> : tab === "chat" && runs ? <Chat /> : tab === "members" && runs ? <Members d={d} reload={reload} /> : <Meetings d={d} runs={runs} reload={reload} />}
        </>
      )}
    </>
  );
}

function Meetings({ d, runs, reload }: { d: BoardHome; runs: boolean; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const late = (m: { startsAt: string | null }) => m.startsAt ?? "9";
  const ahead = d.meetings.filter((m) => m.status === "Planning" || m.status === "Planned" || m.status === "In session").sort((a, b) => late(a).localeCompare(late(b)));
  const past = d.meetings.filter((m) => !ahead.includes(m)).sort((a, b) => late(b).localeCompare(late(a)));
  const actions = d.tasks.filter((t) => t.kind === "Action" && !t.doneOn);
  return (
    <>
      <VoteRules written={d.writtenOpen} />
      {runs && (
        <div className="row-actions">
          <button type="button" className="btn-red" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Plan a meeting"}</button>
        </div>
      )}
      {adding && (
        <div className="panel">
          <h2>Plan a meeting</h2>
          <p className="hint">It starts with WCF&rsquo;s one-hour agenda, which you can change. Nobody on the board sees it until you share it, and no email goes out.</p>
          <OpForm fields={NEW_MEETING} initial={{ kind: "Quarterly", minutes: 60 }} fixed={{ agenda: newAgenda() }} submit="Save and open it" red text={boardErrorText}
            run={(b) => boardApi.add("meeting", b)} onDone={(a) => (a.id ? navigate(BOARD_LINKS.meeting(a.id)) : reload())} />
        </div>
      )}
      <Section id="ahead" title="Coming up" count={ahead.length}><MeetingRows meetings={ahead} links={BOARD_LINKS} empty="No meeting is planned." /></Section>
      <Written d={d} runs={runs} reload={reload} />
      <Section id="actions" title="Action items still open" count={actions.length} hint="From any meeting: who does what, by when.">
        <TaskRows tasks={actions} seats={d.seats} links={BOARD_LINKS} empty="Nothing is open."
          act={runs ? (t) => <OpButton label="Mark done" run={() => boardApi.step("done", { id: t.id, done: true })} onDone={reload} text={boardErrorText} /> : undefined} />
      </Section>
      <Section id="past" title="Past meetings" count={past.length}><MeetingRows meetings={past} links={BOARD_LINKS} empty="None yet." /></Section>
    </>
  );
}

/** Written consents: an action between meetings, which counts only once every voting director in office has signed. */
function Written({ d, runs, reload }: { d: BoardHome; runs: boolean; reload: () => void }) {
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
          {runs && <WrittenSteps x={x} open={d.writtenOpen} secretary={d.roles.secretary} seats={d.seats} reload={reload} />}
        </MotionCard>
      ))}
    </Section>
  );
}

export function WrittenForm({ items, itemId, onDone }: { items: { value: string; label: string }[]; itemId?: string; onDone: () => void }) {
  const about: Field[] = itemId ? [] : [
    { name: "itemId", label: "Which review item", kind: "select", options: items, hint: "Its exact wording is what everyone signs. Leave empty to write the words here." },
    { name: "wording", label: "Exact words of the action", kind: "area", max: MAX.wording, rows: 5, hint: "Only when no item is picked." },
  ];
  return (
    <div className="row-form">
      <OpForm fields={[...about, { name: "dueOn", label: "Please sign by", kind: "date" }]} fixed={{ way: "Written", ...(itemId ? { itemId, wording: null } : {}) }} submit="Save as a draft" text={boardErrorText}
        check={(b) => (b.itemId || b.wording ? null : "Pick a review item, or write the exact words of the action.")}
        run={(b) => boardApi.add("motion", { minutesOfId: null, movedById: null, secondedById: null, setNeeded: null, neededWhy: null, ...b })} onDone={onDone} />
    </div>
  );
}

const FOLLOW: Field = { name: "dueOn", label: "Finished by", kind: "date", required: true };
/** Recording the outcome: the Secretary says who carries it out. Only then may staff act on it. */
export function OutcomeForm({ x, reload }: { x: Motion; reload: () => void }) {
  const staff = useData(() => api.staff(), "staff"), carried = x.result === "Carried", [open, setOpen] = useState(false);
  if (!open) return <div className="row-actions"><button type="button" className="btn-line" onClick={() => setOpen(true)}>Record the outcome</button></div>;
  const owner: Field = { name: "ownerId", label: "Who on staff carries it out", kind: "select", options: (staff.data?.staff ?? []).map((s) => ({ value: s.id, label: s.name })), required: true };
  return (
    <div className="row-form">
      <p>{carried ? "This marks the item approved, with the signed record behind it. It is what staff act on." : "This marks the item not approved."}</p>
      {staff.err && <LoadError err={staff.err} retry={staff.retry} />}
      <OpForm fields={carried ? [owner, FOLLOW] : []} fixed={{ id: x.id, ...(carried ? {} : { ownerId: null, dueOn: null }) }} submit={carried ? "Record it as approved" : "Record it as not approved"} red text={boardErrorText} run={(b) => boardApi.step("outcome", b)} onDone={reload} />
    </div>
  );
}

export function WrittenSteps({ x, open, secretary, seats, reload }: { x: Motion; open: boolean; secretary: boolean; seats: Seat[]; reload: () => void }) {
  const step = (what: string) => () => boardApi.step(what, { id: x.id }), left = x.inOffice - x.answered.length, waiting = seats.filter((s) => s.active && s.voting && !x.answered.includes(s.id)).map((s) => s.name);
  return (
    <>
      {x.state === "Open" && waiting.length > 0 && <p className="row-meta">Waiting for {waiting.join(", ")}.</p>}
      {(x.state === "Draft" || x.state === "Open") && (
        <div className="row-actions">
          {x.state === "Draft" && open && <OpButton label="Send it for signatures" red confirm="Every voting director sees it on their own board pages and is asked to sign. Its words can’t change after this. No email goes out." run={step("open")} onDone={reload} text={boardErrorText} />}
          {x.state === "Open" && <OpButton label="End it without everyone" confirm={`${left > 0 ? `${left} ${left === 1 ? "director hasn’t" : "directors haven’t"} answered. ` : ""}Ended now, the action does not take effect.`} run={step("close")} onDone={reload} text={boardErrorText} />}
          <OpButton label="Withdraw" confirm="It stays on record as withdrawn." run={step("withdraw")} onDone={reload} text={boardErrorText} />
        </div>
      )}
      {x.state === "Closed" && x.result === "Carried" && secretary && !x.recordUrl && (
        <div className="row-form">
          <OpForm inline fields={[{ name: "url", label: "Link to the signed record", kind: "url", max: MAX.link, required: true }]} fixed={{ id: x.id }} submit="File it" run={(b) => boardApi.step("consent", b)} onDone={reload} text={boardErrorText} />
        </div>
      )}
      {x.state === "Closed" && x.result === "Carried" && secretary && x.recordUrl && x.itemId && <OutcomeForm x={x} reload={reload} />}
    </>
  );
}

function Items({ d, runs }: { d: BoardHome; runs: boolean }) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      {runs && (
        <div className="row-actions">
          <button type="button" className="btn-red" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Add an item"}</button>
        </div>
      )}
      {adding && (
        <div className="panel">
          <h2>Add an item</h2>
          <OpForm fields={ITEM_FIELDS} initial={{ lane: "Decision" }} submit="Save and open it" red text={boardErrorText} run={(b) => boardApi.add("item", b)} onDone={(a) => a.id && navigate(BOARD_LINKS.item(a.id))} />
        </div>
      )}
      <Section id="items" title="Review items" count={d.items.length} hint="Everything the board is asked to look at or decide, and where each one stands. Open one to assign it, put it on an agenda or see the answers.">
        <ItemList items={d.items} links={BOARD_LINKS} meetings={d.meetings} empty="Nothing is up for review." />
      </Section>
    </>
  );
}

function Chat() {
  return (
    <Section id="chat" title="Board chat" hint="Between the board members and whoever runs the board. Each item and each meeting has its own part of it too.">
      <ChatBox about="all" links={BOARD_LINKS} does={{ load: (n) => boardApi.chat(n), say: (text) => boardApi.add("say", { text }), errorText: boardErrorText }} />
    </Section>
  );
}

/** Who sits on the board, and whose app account opens each seat's own pages. */
function Members({ d, reload }: { d: BoardHome; reload: () => void }) {
  const seats = d.seats.filter((s) => s.active);
  return (
    <Section id="members" title="Members and their accounts" count={seats.length}
      hint="Seats, titles and who may vote come from the roster. Here you say whose record a seat is, and open that person’s own board pages. They sign in with an ordinary WCF account: whether someone has one, and the invitation for it, are on their record’s page.">
      {!d.accountsOpen && <p className="notice">Board members&rsquo; own pages are switched off here. You can link each seat to a person now, and open the pages once they are switched on.</p>}
      {seats.length === 0 ? <p className="empty">The roster has nobody on it yet.</p> : <ul className="rows">{seats.map((s) => <Member key={s.id} s={s} on={d.accountsOpen} reload={reload} />)}</ul>}
    </Section>
  );
}

function Member({ s, on, reload }: { s: Seat; on: boolean; reload: () => void }) {
  const [finding, setFinding] = useState(false);
  useEffect(() => setFinding(false), [s.personId]);
  const save = (body: { contactId: string | null; open: boolean }) => boardApi.step("account", { id: s.id, ...body });
  return (
    <li>
      <span className="work-name">{s.name}</span>
      <span className="row-meta">{[s.office, s.type, s.voting ? "votes" : "doesn’t vote", s.verified ? "verified" : "not verified on the roster yet"].filter(Boolean).join(" · ")}</span>
      <span className={s.open ? "status is-open" : "status"}>{s.open ? "Pages open" : s.personId ? "Pages closed" : "No person linked"}</span>
      <div className="row-form">
        <div className="row-actions board-seat">
          {s.personId && <span className="row-meta">Their record: <PersonLink id={s.personId} name={s.person ?? "a person in Salesforce"} /></span>}
          {s.personId && !s.open && on && <OpButton label="Open their board pages" confirm={`${s.person ?? "This person"} will see the board’s meetings, items, minutes and chat${s.voting ? ", and can vote" : ""}. No email goes out.`} run={() => save({ contactId: s.personId!, open: true })} onDone={reload} text={boardErrorText} />}
          {s.open && <OpButton label="Close their board pages" confirm="They can’t open the board’s pages from now on. Their votes and messages stay on record." run={() => save({ contactId: s.personId!, open: false })} onDone={reload} text={boardErrorText} />}
          {!s.open && <button type="button" className="btn-line" aria-expanded={finding} onClick={() => setFinding((x) => !x)}>{finding ? "Close the search" : s.personId ? "Link someone else" : "Link their record"}</button>}
        </div>
        {finding && (
          <PersonFind id={`seat-${s.id}`} label={`Find ${s.name} in Salesforce`} none="Nobody found. Try their email address.">
            {(p) => <OpButton label={`Link ${p.name}`} run={() => save({ contactId: p.id, open: false })} onDone={reload} text={boardErrorText} />}
          </PersonFind>
        )}
      </div>
    </li>
  );
}
