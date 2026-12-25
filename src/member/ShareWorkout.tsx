import { useId, useState, type ReactNode } from "react";
import { ApiError } from "../lib/api";
import { POST_MAX, type MemberForum } from "../lib/forum";
import { MESSAGE_MAX, REPORT_CONTEXT, type MemberMessages } from "../lib/messages";
import type { MyWorkout } from "../lib/member-workouts";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { SupportNote, forumError, messageError, useActs } from "./forum-parts";
import { Message } from "./parts";

interface Places { forum: MemberForum; messages: MemberMessages | null }

/**
 * Share one workout, in a community post or a private message (Seth, Dec 23 2026: "share it with other users or in
 * posts"). Nothing is shared until this is sent, and each time is a choice of its own. The plan goes: never what they
 * logged. Who can see it is the post's or the message's own rule, so someone with neither reads why, and what opens it.
 */
export function ShareWorkout({ w, community, onEnd }: { w: MyWorkout; community: boolean; onEnd: (why: string) => void }) {
  const [to, setTo] = useState<Places | null>(null);
  const { busy, msg, act } = useActs(forumError, onEnd);
  const look = () => act(async () => {
    const forum = await memberApi.forum();
    setTo({ forum, messages: forum.open && forum.messages ? await memberApi.messages() : null });
  });
  let body: ReactNode;
  if (!community || (to && !to.forum.open)) body = <p>The community isn&rsquo;t open yet, so there&rsquo;s nobody to share with here for now. Your workout stays with you.</p>;
  else if (!to) {
    body = (
      <>
        <p>Put it in a community post, or send it to one person in a private message. Only the plan goes: never your reps, your weight or your log.</p>
        <button type="button" className="btn-line" disabled={busy} onClick={() => void look()}>{busy ? "Loading…" : "Share this workout"}</button>
      </>
    );
  } else if (!to.forum.spaces.length) body = <p>Sharing happens in the community, which is for people in a class and for alumni. This workout stays with you, and you can use and log it any time.</p>;
  else body = <Send w={w} to={to} onEnd={onEnd} />;
  return (
    <section className="panel" aria-labelledby="share-h">
      <div className="panel-head"><h2 id="share-h">Share it</h2></div>
      <Message msg={msg} />
      {body}
    </section>
  );
}

const sendError = (e: unknown): string => {
  if (e instanceof ApiError && e.code === "not_found") return "That can't be shared there any more. Reload the page and try again.";
  return e instanceof ApiError && ["off", "changed", "not_taking", "wait_reply"].includes(e.code) ? messageError(e) : forumError(e);
};

function Send({ w, to: { forum, messages }, onEnd }: { w: MyWorkout; to: Places; onEnd: (why: string) => void }) {
  const id = useId(), graduate = forum.spaces.some((s) => s.kind === "graduates");
  const [where, setWhere] = useState(""), [text, setText] = useState(`Here's a workout I built: ${w.title}.`), [support, setSupport] = useState(false);
  const { busy, msg, act } = useActs(sendError, onEnd);
  const [kind, ref] = where.split(":"), people = messages?.takes ? messages.people : [], max = kind === "person" ? MESSAGE_MAX : POST_MAX, left = max - text.trim().length;
  const groups = forum.groups.filter((g) => g.joined), person = people.find((p) => p.ref === ref);
  const send = () => act(async () => {
    if (kind === "person") {
      const s = await memberApi.sendMessage({ person: ref! }, text, w.ref);
      setSupport(s.support);
      setWhere("");
      return `Sent to ${(person?.name ?? "them").replace(/\.$/, "")}.`;
    }
    const space = kind === "group" ? (await memberApi.forumOpen({ group: ref! })).ref : ref!;
    const p = await memberApi.forumPost(space, w.title, text, { workout: w.ref });
    setSupport(p.support);
    setWhere("");
    return p.post.state === "waiting" ? "Thanks. Only you can see this post for now: WCF reads some posts before they show to others." : "Posted.";
  });
  const none = !forum.posting && !people.length;
  return (
    <>
      <Message msg={msg} />
      {support && <SupportNote />}
      {!forum.posting && <p>New posts aren&rsquo;t being taken right now.</p>}
      {!none && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (where && text.trim() && left >= 0) void send(); }}>
          <div className="field">
            <label htmlFor={`${id}-w`}>Share with</label>
            <select id={`${id}-w`} required value={where} onChange={(e) => setWhere(e.target.value)}>
              <option value="">Choose one</option>
              {forum.posting && (
                <optgroup label="In a post">
                  {forum.spaces.filter((s) => s.kind === "class" || s.kind === "graduates").map((s) => <option key={s.ref} value={`space:${s.ref}`}>{s.kind === "class" ? `Your class${s.name ? `: ${s.name}` : ""}` : "All alumni"}</option>)}
                  {groups.map((g) => <option key={g.ref} value={`group:${g.ref}`}>Group: {g.name}</option>)}
                </optgroup>
              )}
              {people.length > 0 && <optgroup label="In a private message">{people.map((p) => <option key={p.ref} value={`person:${p.ref}`}>{p.name}</option>)}</optgroup>}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${id}-t`}>Your words</label>
            <textarea id={`${id}-t`} rows={3} maxLength={max * 2} value={text} aria-describedby={`${id}-n`} onChange={(e) => setText(e.target.value)} />
            <p className="hint" id={`${id}-n`}>
              {left < 0 && `${-left} characters too long. `}
              {kind === "person" ? `Private between the two of you. If one of you reports it, a WCF moderator sees it and the ${REPORT_CONTEXT} messages before it.`
                : "Everyone in that space sees your post with your first name and last initial, and WCF staff can read it."} They see the exercises, sets, reps, rest and notes, and can save a copy to keep. Nothing you logged goes with it.
            </p>
          </div>
          <button type="submit" className="btn-line" disabled={busy || !where || !text.trim() || left < 0}>{busy ? "Sending…" : kind === "person" ? "Send" : "Post"}</button>
        </form>
      )}
      {!graduate && <p className="hint">Once you finish the course you can also share with all alumni.</p>}
      {messages?.on && !messages.takes && <p className="hint">To send it to one person, turn on private messages first. <a className="link-btn" href="/member/messages" onClick={onLink}>Turn them on</a></p>}
    </>
  );
}
