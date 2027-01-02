import { useEffect, useState } from "react";
import { BoardTabs } from "../components/Board";
import { ChatBox, ItemList, MeetingRows, TaskRows, VoteRules } from "../components/BoardParts";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { OpButton } from "../components/OpForm";
import { FoundEmail, PersonFind } from "../components/PersonFind";
import { PersonLink, Section } from "../components/Section";
import { Consents, NewItem, PlanMeeting } from "../components/board/RunBoard";
import { SeatAbout } from "../components/board/SeatAbout";
import { BoardDoorContext } from "../components/board/door";
import { firstName, seatTitle, type BoardHome, type BoardPerson, type Seat } from "../lib/board-meetings";
import { BOARD_LINKS, STAFF_BOARD, boardApi, boardErrorText } from "../lib/board-meetings-api";
import { shortDate } from "../lib/format";
import type { BoardTab } from "../lib/router";
import { useData } from "../lib/useData";

/**
 * The board, for the Secretary, the Chair and the staff contact (Seth, Dec 31 2026: "Board meeting tab at Zoom capability add board chat
 * review items ability to assign review items voting privileges approval status front end board user accounts meeting records minutes review").
 */
export function BoardHomePage({ tab }: { tab: BoardTab }) {
  const { data: d, err, reload, retry } = useData(() => boardApi.home(), "board", { keep: true, text: boardErrorText });
  const runs = !!d && (d.roles.secretary || d.roles.chair);
  return (
    <BoardDoorContext.Provider value={STAFF_BOARD}>
      <div className="page-head">
        <h1>Board</h1>
        <p className="fresh">Meetings, votes, minutes and what the board is asked to review. Times are Eastern.</p>
      </div>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <BoardTabs here={runs || tab === "items" ? tab : "meetings"} runs={runs} />
          {tab === "items" ? <Items d={d} runs={runs} reload={reload} /> : tab === "chat" && runs ? <Chat /> : tab === "members" && runs ? <Members d={d} reload={reload} /> : <Meetings d={d} runs={runs} reload={reload} />}
        </>
      )}
    </BoardDoorContext.Provider>
  );
}

function Meetings({ d, runs, reload }: { d: BoardHome; runs: boolean; reload: () => void }) {
  const late = (m: { startsAt: string | null }) => m.startsAt ?? "9";
  const ahead = d.meetings.filter((m) => m.status === "Planning" || m.status === "Planned" || m.status === "In session").sort((a, b) => late(a).localeCompare(late(b)));
  const past = d.meetings.filter((m) => !ahead.includes(m)).sort((a, b) => late(b).localeCompare(late(a)));
  const actions = d.tasks.filter((t) => t.kind === "Action" && !t.doneOn);
  return (
    <>
      <VoteRules written={d.writtenOpen} />
      {runs && <PlanMeeting reload={reload} />}
      <Section id="ahead" title="Coming up" count={ahead.length}><MeetingRows meetings={ahead} links={BOARD_LINKS} empty="No meeting is planned." /></Section>
      <Consents d={d} runs={runs} reload={reload} />
      <Section id="actions" title="Action items still open" count={actions.length} hint="From any meeting: who does what, by when.">
        <TaskRows tasks={actions} seats={d.seats} links={BOARD_LINKS} empty="Nothing is open."
          act={runs ? (t) => <OpButton label="Mark done" run={() => boardApi.step("done", { id: t.id, done: true })} onDone={reload} text={boardErrorText} /> : undefined} />
      </Section>
      <Section id="past" title="Past meetings" count={past.length}><MeetingRows meetings={past} links={BOARD_LINKS} empty="None yet." /></Section>
    </>
  );
}

function Items({ d, runs, reload }: { d: BoardHome; runs: boolean; reload: () => void }) {
  return (
    <>
      {runs && <NewItem reload={reload} />}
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
  const seats = d.seats.filter((s) => s.active), people = useData(async () => (await boardApi.people()).people, "people", { keep: true, text: boardErrorText });
  const again = () => { people.reload(); reload(); };
  return (
    <Section id="members" title="Members and their accounts" count={seats.length}
      hint="Seats, titles and who may vote come from the roster. Here you say whose record a seat is, and open that person’s own board pages. They sign in with an ordinary WCF account, which you can invite them to here. The title and bio are what the board reads about them. The Chair and the Secretary can also run meetings from their own pages.">
      {!d.accountsOpen && <p className="notice">Board members&rsquo; own pages are switched off here. You can link each seat to a person now, and open the pages once they are switched on.</p>}
      {seats.length === 0 ? <p className="empty">The roster has nobody on it yet.</p> : <ul className="rows">{seats.map((s) => <Member key={s.id} s={s} p={people.data?.find((p) => p.id === s.id) ?? null} on={d.accountsOpen} secretary={d.roles.secretary} reload={again} />)}</ul>}
    </Section>
  );
}

function Member({ s, p, on, secretary, reload }: { s: Seat; /** What the board reads about them. */ p: BoardPerson | null; on: boolean; secretary: boolean; reload: () => void }) {
  const [finding, setFinding] = useState(false), [writing, setWriting] = useState(false);
  useEffect(() => setFinding(false), [s.personId]);
  const save = (body: { contactId: string | null; open: boolean }) => boardApi.step("account", { id: s.id, ...body });
  return (
    <li>
      <span className="work-name">{s.name}</span>
      <span className="row-meta">{[seatTitle(s), s.title && s.type, s.voting ? "votes" : "doesn’t vote", s.verified ? "verified" : "not verified on the roster yet"].filter(Boolean).join(" · ")}</span>
      <span className={s.open ? "status is-open" : "status"}>{s.open ? "Pages open" : s.personId ? "Pages closed" : "No person linked"}</span>
      <div className="row-form">
        <div className="row-actions board-seat">
          {s.personId && <span className="row-meta">Their record: <PersonLink id={s.personId} name={s.person ?? "a person in Salesforce"} /></span>}
          {s.personId && !s.open && on && <OpButton label="Open their board pages" confirm={`${s.person ?? "This person"} will see the board’s meetings, items, minutes and chat${s.voting ? ", and can vote" : ""}.${s.office === "Chair" || s.office === "Secretary" ? ` As ${s.office}, they can also plan and run the board’s meetings there.` : ""} No email goes out.`} run={() => save({ contactId: s.personId!, open: true })} onDone={reload} text={boardErrorText} />}
          {s.open && <OpButton label="Close their board pages" confirm="They can’t open the board’s pages from now on. Their votes and messages stay on record." run={() => save({ contactId: s.personId!, open: false })} onDone={reload} text={boardErrorText} />}
          {!s.open && <button type="button" className="btn-line" aria-expanded={finding} onClick={() => setFinding((x) => !x)}>{finding ? "Close the search" : s.personId ? "Link someone else" : "Link their record"}</button>}
          {p && <button type="button" className="btn-line" aria-expanded={writing} onClick={() => setWriting((x) => !x)}>{writing ? "Close without saving" : "Change title or bio"}</button>}
        </div>
        {p && !writing && <p className="row-meta">{p.bio ? `Bio: ${p.bio.length > 160 ? `${p.bio.slice(0, 150).replace(/\s+\S*$/, "")}…` : p.bio}` : "No bio yet."}</p>}
        {p?.bio && !writing && <LinkCaution text={p.bio} staff />}
        {p && writing && <SeatAbout p={p} onDone={() => { setWriting(false); reload(); }} />}
        {s.personId && s.open && <SeatAccountLine s={s} on={on && secretary} reload={reload} />}
        {finding && (
          <PersonFind id={`seat-${s.id}`} label={`Find ${s.name} in Salesforce`} none="Nobody found. Try their email address.">
            {(p, _name, q) => <><OpButton label={`Link ${p.name}`} run={() => save({ contactId: p.id, open: false })} onDone={reload} text={boardErrorText} /><FoundEmail p={p} q={q} place /></>}
          </PersonFind>
        )}
      </div>
    </li>
  );
}

const HAS: Record<"none" | "invited" | "review" | "active", string> = { none: "No account yet", invited: "Invited", review: "An account waits for approval", active: "Has an account" };
/** Whether they can sign in yet, and the invitation. Nothing goes before someone has seen where the email would go and what it says. */
function SeatAccountLine({ s, on, reload }: { s: Seat; on: boolean; reload: () => void }) {
  const [look, setLook] = useState<{ to: string; same: string[] } | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const a = s.account;
  if (!a) return null;
  const act = async (work: () => Promise<void>) => { if (busy) return; setBusy(true); setMsg(null); try { await work(); } catch (e) { setMsg({ ok: false, text: boardErrorText(e) }); } finally { setBusy(false); } };
  const send = () => act(async () => { const r = await boardApi.invite(s.id); setMsg({ ok: true, text: r.held ? "Invitation made. Real email is off here, so an admin can read the code in Systems & Governance." : `Invitation sent to ${look?.to}.` }); setLook(null); reload(); });
  return (
    <div className="board-account">
      <p><strong>{HAS[a.state]}</strong>{a.since && a.state !== "none" ? ` since ${shortDate(a.since)}` : ""}{a.state === "active" ? ". Their board pages open with it." : "."}{a.state === "review" ? " Approve it on their record’s page." : ""}</p>
      {on && !look && (a.state === "none" || a.state === "invited") && <div className="row-actions"><button type="button" className="btn-line" disabled={busy} onClick={() => void act(async () => setLook(await boardApi.inviteTo(s.id)))}>{a.state === "invited" ? "Send a new code" : "Invite them to their account"}</button></div>}
      {look && (
        <div className="notice">
          <p>One email goes to <strong>{look.to}</strong>. It welcomes {firstName(s.name)} as {s.title ?? seatTitle(s)}, says what is on their board pages, and carries a code to create their account with. No reminders follow it.</p>
          {look.same.length > 0 && <p>{look.same.length === 1 ? "Another record has" : "Other records have"} the same email address: {look.same.join(", ")}. The account opens {s.person ?? "the linked person"}&rsquo;s record only.</p>}
          <div className="row-actions"><button type="button" className="btn-red" disabled={busy} onClick={() => void send()}>{busy ? "Sending…" : "Send the invitation"}</button><button type="button" className="btn-line" disabled={busy} onClick={() => setLook(null)}>Not now</button></div>
        </div>
      )}
      {msg && <p className={msg.ok ? "ok" : "error"} role="status">{msg.text}</p>}
    </div>
  );
}
