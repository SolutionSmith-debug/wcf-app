import { useState, type FormEvent, type ReactNode } from "react";
import { SeatAbout } from "../components/board/SeatAbout";
import { FirstRows } from "../components/FirstRows";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { Section } from "../components/Section";
import { MAX, firstName, seatTitle, type BoardHome, type BoardPerson, type BoardYours, type YourVote } from "../lib/board-meetings";
import { shortDate } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { memberApi, MY_PHOTO_URL, peerPhotoUrl } from "./api";
import { MY_BOARD, boardSays as says } from "./board-door";
import { Avatar, Message, useAction } from "./parts";

/**
 * What makes a board member's pages theirs (Seth, Dec 31 2026: "We should make each of the board members' accounts personalized."): their name,
 * photo and position at the top, a page with their own votes, meetings and tasks, and who else is on the board. The board reads each
 * other's title, bio and photo, and never an email address or a phone number.
 */
/** Their own photo has its own address: nobody is let in to their own record by another member's way. */
export const facePhoto = (p: Pick<BoardPerson, "photo" | "mine">): string | null => p.photo && (p.mine ? MY_PHOTO_URL : peerPhotoUrl(p.photo));
const Face = ({ p }: { p: BoardPerson }) => <Avatar name={p.name} src={facePhoto(p)} />;
const term = (p: BoardPerson): string => (p.termEnd ? `Term runs to ${shortDate(p.termEnd)}` : "");

export function MyCard({ me, runs }: { me: BoardPerson; runs: string | null }) {
  return (
    <section className="panel board-me" aria-labelledby="board-me-h">
      <Face p={me} />
      <div>
        <h2 id="board-me-h">Welcome, {firstName(me.name)}</h2>
        <p><strong>{seatTitle(me)}</strong></p>
        <p className="row-meta">{[me.voting ? "You vote" : "You read and take part, and don’t vote", runs && `As ${runs}, you plan and run the meetings here`, term(me)].filter(Boolean).join(" · ")}</p>
      </div>
    </section>
  );
}

const voteSays = (v: YourVote): string => (v.vote === "Signed" ? "You signed it" : v.vote === "Declined" ? "You didn’t sign it" : v.vote === "Recused" ? "You recused yourself" : v.vote === "Abstain" ? "You abstained" : `You voted ${v.vote.toLowerCase()}`);
const cameOut = (v: YourVote): string => (v.state === "Open" ? "Still open" : v.state === "Withdrawn" ? "Withdrawn" : v.result ?? "Closed");

/** One member's own votes, signatures, meetings and tasks. Nobody else's are ever here. */
export function MyRecord({ me, tasks }: { me: BoardPerson | null; tasks: ReactNode }) {
  const d = useData(memberApi.boardYours, "yours", { text: says }), links = MY_BOARD.links;
  if (!d.data) return <Section id="record" title="My record">{d.err ? <LoadError err={d.err} retry={d.reload} /> : <p className="empty">Loading…</p>}</Section>;
  const y: BoardYours = d.data, there = y.meetings.filter((m) => m.state && m.state !== "Absent").length;
  return (
    <>
      <Section id="record" title="My tasks" hint="What you were asked to review or do for the board.">{tasks}</Section>
      <Section id="my-votes" title="My votes and signatures" count={y.votes.length} hint="Each one as it was recorded, with the exact words the board voted on.">
        {y.votes.length === 0 ? <p className="empty">{me?.voting === false ? "Your seat reads and takes part, and doesn’t vote." : "None yet. They show here from your first vote on."}</p> : (
          <FirstRows rows={y.votes} what="votes" first={10}>
            {(shown) => (
              <ul className="rows board-mine">
                {shown.map((v, n) => (
                  <li key={n}>
                    <strong>{voteSays(v)}</strong>
                    <span className={v.state === "Open" ? "status is-open" : "status"}>{cameOut(v)}</span>
                    <blockquote className="board-words">{v.wording}</blockquote>
                    <span className="row-meta">{[v.way === "Written" ? "Written consent" : "In a meeting", v.at && shortDate(v.at), v.bySecretary && "said out loud, typed in by the Secretary"].filter(Boolean).join(" · ")}</span>
                    {v.meetingId && <a className="go" href={links.meeting(v.meetingId)} onClick={onLink}>{v.meeting ?? "The meeting"}</a>}
                    {!v.meetingId && v.itemId && <a className="go" href={links.item(v.itemId)} onClick={onLink}>{v.item ?? "The review item"}</a>}
                  </li>
                ))}
              </ul>
            )}
          </FirstRows>
        )}
      </Section>
      <Section id="my-meetings" title="My meetings" count={y.meetings.length} hint={y.meetings.length ? `You were at ${there} of ${y.meetings.length}, going by the roll call.` : undefined}>
        {y.meetings.length === 0 ? <p className="empty">None yet. A meeting shows here once it is over.</p> : (
          <FirstRows rows={y.meetings} what="meetings" first={10}>
            {(shown) => (
              <ul className="rows">
                {shown.map((m) => (
                  <li key={m.id}>
                    <a className="go" href={links.meeting(m.id)} onClick={onLink}>{m.title}</a>
                    {m.startsAt && <span className="row-meta">{shortDate(m.startsAt)}</span>}
                    <span className="status">{m.state === null ? "Not written down" : m.state === "Absent" ? "Absent" : `${m.state === "Left" ? "Left early" : "Present"}${m.how ? `, ${m.how === "In person" ? "in person" : m.how === "Zoom" ? "on Zoom" : "by phone"}` : ""}`}</span>
                  </li>
                ))}
              </ul>
            )}
          </FirstRows>
        )}
      </Section>
    </>
  );
}

/** Everyone on the board, with a photo, a title and a bio. */
export function BoardFolk({ roles, reload }: { roles: BoardHome["roles"]; /** The card at the top is theirs too. */ reload: () => void }) {
  const d = useData(async () => (await memberApi.boardPeople()).people, "people", { keep: true, text: says }), runs = roles.chair || roles.secretary;
  const [open, setOpen] = useState<string | null>(null);
  const again = () => { setOpen(null); d.reload(); reload(); };
  return (
    <Section id="folk" title="Who’s on the board" count={d.data?.length} hint="Only the board and the staff who run it see these pages.">
      {!d.data ? d.err ? <LoadError err={d.err} retry={d.reload} /> : <p className="empty">Loading…</p> : (
        <ul className="board-folk">
          {d.data.map((p) => {
            const mine = p.mine, can = mine || runs, on = open === p.id;
            return (
              <li key={p.id}>
                <Face p={p} />
                <div>
                  <h3>{p.name}{mine && <span className="row-meta"> (you)</span>}</h3>
                  <p><strong>{seatTitle(p)}</strong></p>
                  <p className="row-meta">{[p.voting ? "Votes" : "Doesn’t vote", term(p)].filter(Boolean).join(" · ")}</p>
                  {p.bio && !on && <Bio text={p.bio} name={p.name} />}
                  {p.bio && !on && !mine && <LinkCaution text={p.bio} />}
                  {!p.bio && mine && !on && <p className="row-meta">You have no bio here yet.</p>}
                  {can && (
                    <div className="row-actions">
                      <button type="button" className="btn-line" aria-expanded={on} onClick={() => setOpen(on ? null : p.id)}>{on ? "Close without saving" : runs ? `Change ${mine ? "my" : `${firstName(p.name)}’s`} title or bio` : p.bio ? "Change my bio" : "Write my bio"}</button>
                      {mine && !on && <a className="go" href="/member/account" onClick={onLink}>Change my photo</a>}
                    </div>
                  )}
                  {on && (runs ? <SeatAbout p={p} onDone={again} /> : <MyBio bio={p.bio ?? ""} onDone={again} />)}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/** A long bio opens at its first paragraph. */
function Bio({ text, name }: { text: string; name: string }) {
  const [all, setAll] = useState(false), parts = text.split(/\n{2,}/), short = parts[0].length > 420 ? `${parts[0].slice(0, 400).replace(/\s+\S*$/, "")}…` : parts[0], more = short !== text;
  return (
    <>
      <p className="board-notes">{all ? text : short}</p>
      {more && <p><button type="button" className="link-btn" aria-expanded={all} onClick={() => setAll((x) => !x)}>{all ? "Show less" : "Read more"}<span className="sr-only"> about {name}</span></button></p>}
    </>
  );
}

function MyBio({ bio, onDone }: { bio: string; onDone: () => void }) {
  const a = useAction(says), [text, setText] = useState(bio);
  const save = (e: FormEvent) => { e.preventDefault(); void a.run(async () => { await memberApi.boardStep("bio", { bio: text.trim() || null }); onDone(); }); };
  return (
    <form className="op-form" onSubmit={save}>
      <div className="field">
        <label htmlFor="my-bio">My bio</label>
        <textarea id="my-bio" rows={8} maxLength={MAX.bio} value={text} aria-describedby="my-bio-h" onChange={(e) => setText(e.target.value)} />
        <span className="hint" id="my-bio-h">Only the board and the staff who run it read this. Changing it here doesn&rsquo;t change the website.</span>
      </div>
      <Message msg={a.msg} near />
      <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Saving…" : "Save my bio"}</button>
    </form>
  );
}
