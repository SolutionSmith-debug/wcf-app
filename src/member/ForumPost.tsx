import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../lib/api";
import {
  REPLY_MAX, branches, isFresh, isWcfOnly, replyTakenBack, startOf, type Branch, type ForumPost, type ForumReply, type ForumSpace, type ForumThread, type MemberForum, type PostCard, type ReportReason,
} from "../lib/forum";
import { CONTACT_EMAIL } from "../legal/links";
import type { BuiltWorkout } from "../lib/member-workouts";
import { onLink } from "../lib/router";
import { FirstRows } from "../components/FirstRows";
import { LinkCaution } from "../components/LinkCaution";
import { PostGift, PostTitle } from "../components/PostFeature";
import { MediaTile } from "../components/SponsorGallery";
import { MY_PHOTO_URL, memberApi, peerPhotoUrl, postPhotoUrl, postVideoUrl } from "./api";
import { BLOCK_WORDS, ReportForm, SupportNote, Sure, WHO, Write, forumError, messageTo, spaceTitle, useActs, when, whichDay, type Act } from "./forum-parts";
import { Avatar, Message } from "./parts";
import { SharedWorkout } from "./SharedWorkout";

/**
 * One post, opened (Seth, Dec 24 2026: "a subject and then can open the post and see the full text and replies underneath, and you
 * can further reply to keep the conversation going"). The subject, all of the post, a box to answer it, and the replies, each one
 * under what it answers with its own Reply. The wording rules at the top of ForumPage.tsx hold here too.
 *
 * Replies step in to the right three times (twice on a phone) and then stay in line, so a long talk never gets squeezed. Each says
 * who it answers, so the order is clear without the steps.
 */

/** What the reader can do here, and what an entry needs to know to show it. */
interface Can {
  fitness: boolean; messages: boolean; busy: boolean; myPhoto: boolean; since: string | null;
  report: (ref: string, reason: ReportReason) => ReturnType<Act>;
  remove: (ref: string) => ReturnType<Act>; block: (person: string, name: string) => ReturnType<Act>;
  /** Take back their yes to a post from WCF about them. */
  stop: (ref: string) => ReturnType<Act>;
}
/** What a reply needs to be answered: null when nothing more can be written here. */
interface Answering { send: (to: string, text: string) => Promise<boolean>; words: Map<string, string>; button: string }

export interface OpenPostProps {
  /** Its handle, from the address. */
  at: string;
  /** What the list already has of it, shown while the rest is read. */
  first: { post: ForumPost; space: Pick<ForumSpace, "kind" | "name"> } | null;
  d: MemberForum; fitness: boolean; since: string | null; words: Map<string, string>; myPhoto: boolean; onEnd: (why: string) => void;
  /** Read the lists again. */
  reload: () => void;
  /** What changed, for the list it came from: null takes it off. */
  changed: (next: (p: ForumPost) => ForumPost | null) => void;
}

export function OpenPost({ at, first, d, fitness, since, words, myPhoto, onEnd, reload, changed }: OpenPostProps) {
  const [t, setT] = useState<ForumThread | "gone" | null>(null);
  const [down, setDown] = useState(false);
  const { busy, msg, act } = useActs(forumError, onEnd);
  // Where the last thing was done, so what came of it shows there: a reply's handle, the post's, or null for the top of the page.
  const [spot, setSpot] = useState<string | null>(null);
  const [support, setSupport] = useState(false);
  // What they have just written to the post itself comes first, so it is never past the end of a long list.
  const [mine, setMine] = useState<string[]>([]);
  const read = useCallback(() => {
    setDown(false);
    memberApi.forumThread(at).then(setT).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 401) onEnd(e.code); else if (e instanceof ApiError && e.status === 404) setT("gone"); else setDown(true);
    });
  }, [at, onEnd]);
  useEffect(read, [read]);
  const head = useRef<HTMLHeadingElement>(null);
  const post = t === "gone" ? null : t?.post ?? first?.post ?? null, space = t && t !== "gone" ? t : first?.space ?? null, here = post !== null;
  useEffect(() => { if (here) head.current?.focus({ preventScroll: true }); }, [here]);

  const doing = (where: string | null, work: () => Promise<string | void>) => {
    setSpot(where);
    setSupport(false);
    return act(work);
  };
  const thread = t !== null && t !== "gone" ? t : null;
  const show = (next: (now: ForumThread) => ForumThread) => setT((now) => (now && now !== "gone" ? next(now) : now));
  const send = (to: string, text: string) => doing(to, async () => {
    const p = await memberApi.forumReply(to, text);
    show((now) => ({ ...now, post: { ...now.post, count: now.post.count + 1 }, replies: [...now.replies, p.post] }));
    if (p.post.to === null) setMine((x) => [p.post.ref, ...x]);
    changed((x) => ({ ...x, count: x.count + 1 }));
    setSupport(p.support);
    return p.post.state === "waiting" ? "Thanks. Only you can see this for now: WCF reads some posts before they show to others." : "Posted.";
  });
  const can: Can = {
    fitness, messages: d.messages, busy, myPhoto, since,
    report: (ref, reason) => doing(ref, async () => {
      await memberApi.forumReport(ref, reason);
      return "Thanks. Your report has gone to the WCF staff who look after this space. If you think someone is in danger right now, call 911, or call 988 and press 1.";
    }),
    remove: (ref) => doing(null, async () => {
      await memberApi.forumRemove(ref);
      if (ref === post?.ref) {
        changed(() => null);
        // Others' replies stay, with nothing above them.
        read();
      } else {
        show((now) => ({ ...now, post: { ...now.post, count: now.post.count - 1 }, replies: replyTakenBack(now.replies, ref) }));
        changed((x) => ({ ...x, count: Math.max(0, x.count - 1) }));
      }
      return "Taken back. It no longer shows to anyone in the space.";
    }),
    block: (person, name) => doing(null, async () => {
      await memberApi.block(person, true);
      reload();
      read();
      return `${name} is blocked. Their posts don't show to you, and they aren't told. You can undo it under Private messages.`;
    }),
    stop: (ref) => doing(null, async () => {
      await memberApi.forumAbout(ref, false);
      changed(() => null);
      setT("gone");
      return "Done. That post no longer shows to anyone in the community.";
    }),
  };
  const all = <p><a className="go" href="/member/community" onClick={onLink}>See all posts</a></p>;
  if (!post || !space) {
    return (
      <>
        <h1>Community</h1>
        <Message msg={msg} />
        {t === "gone" ? <><p className="notice-plain">That post isn&rsquo;t showing any more.</p>{all}</>
          : down ? <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={read}>Try again</button></p> : <p className="empty">Loading…</p>}
      </>
    );
  }
  const board = space.kind === "board", readOnly = isWcfOnly(space.kind), count = thread?.post.count ?? post.count;
  const answer: Answering | null = thread && d.posting && !readOnly && post.state === "shown" ? { send, words, button: board ? "Reply without your name" : "Send reply" } : null;
  const said = (ref: string | null) => (spot === ref ? <><Message msg={msg} near />{support && <SupportNote />}</> : null);
  const tree = thread ? branches(thread.replies, (r) => r.ref, (r) => r.to, (r) => r.state === "gone") : [];
  const rows = [...mine.flatMap((ref) => tree.filter((b) => b.reply.ref === ref)), ...tree.filter((b) => !mine.includes(b.reply.ref))];
  return (
    <article className="forum-open">
      <h1 ref={head} tabIndex={-1} className="as-written">{post.title ?? (post.state === "gone" ? "A post that is no longer showing" : post.mine ? "Your post" : post.nameless ? "A post without a name" : `Post from ${who(post)}`)}</h1>
      <p className="hint">In {spaceTitle(space)}. Seen by {WHO[space.kind]}{readOnly ? "" : ", and by WCF staff"}.</p>
      {said(null)}
      <div className={post.card?.feature ? "forum-thread is-feature" : "forum-thread"}>
        <Entry post={post} topic={post.topic} picture={post.picture} alt={post.alt} workout={post.workout} card={post.card} subject={post.title} board={board} can={can} />
        {answer && <Write label={post.mine ? "Add a reply" : `Reply to ${post.nameless ? "this post" : who(post)}`} max={REPLY_MAX} busy={busy} button={answer.button} onSend={(text) => send(post.ref, text)} kept={{ words, at: `reply:${post.ref}` }} />}
        {said(post.ref)}
        {!d.posting && !readOnly && <p className="notice-plain">New replies aren&rsquo;t being taken right now. You can still read what&rsquo;s here.</p>}
      </div>
      {!readOnly && (
        <section aria-labelledby="replies-h">
          <h2 id="replies-h">{count === 0 ? "No replies yet" : count === 1 ? "1 reply" : `${count.toLocaleString("en-US")} replies`}</h2>
          {!thread && (down ? <p className="error" role="alert">We can&rsquo;t show the replies right now. <button type="button" className="link-btn" onClick={read}>Try again</button></p> : count > 0 && <p className="empty">Loading…</p>)}
          <FirstRows rows={rows} what="answers to this post">
            {(shown) => (
              <ol className="forum-replies is-top">
                {shown.map((b) => <Reply key={b.reply.ref} b={b} level={1} board={board} can={can} answer={answer} said={said} />)}
              </ol>
            )}
          </FirstRows>
          {thread !== null && thread.missing > 0 && <p className="hint">{thread.missing === 1 ? "1 newer reply isn’t shown" : `${thread.missing.toLocaleString("en-US")} newer replies aren’t shown`}: this post has more than one page can hold.</p>}
        </section>
      )}
    </article>
  );
}

/** One reply and the answers under it, which can be folded away. */
function Reply({ b, above, level, board, can, answer, said }: { b: Branch<ForumReply>; above?: ForumReply; level: number; board: boolean; can: Can; answer: Answering | null; said: (ref: string) => ReactNode }) {
  const p = b.reply, to = p.nameless ? "this reply" : who(p);
  // Words they left half-written open the box again when they come back.
  const [writing, setWriting] = useState(() => Boolean(answer?.words.get(`reply:${p.ref}`)));
  const [folded, setFolded] = useState(false);
  return (
    <li>
      <Entry post={p} above={above} board={board} can={can} reply said={said(p.ref)}>
        {answer && p.state === "shown" && !writing && <button type="button" className="link-btn" onClick={() => setWriting(true)}>Reply<span className="sr-only"> to {to}</span></button>}
        {b.answers.length > 0 && <button type="button" className="link-btn" aria-expanded={!folded} onClick={() => setFolded(!folded)}>{folded ? "Show" : "Hide"} {b.under}<span className="forum-word"> {b.under === 1 ? "reply" : "replies"}</span><span className="sr-only"> under {p.state === "gone" ? "this" : to}</span></button>}
      </Entry>
      {answer && writing && (
        <Write open label={p.mine ? "Add a reply" : `Reply to ${to}`} max={REPLY_MAX} busy={can.busy} button={answer.button} onSend={(text) => answer.send(p.ref, text)} kept={{ words: answer.words, at: `reply:${p.ref}` }}
          onCancel={() => { answer.words.delete(`reply:${p.ref}`); setWriting(false); }} />
      )}
      {b.answers.length > 0 && !folded && (
        <ol className={level >= 3 ? "forum-replies is-flat" : level === 2 ? "forum-replies is-deep" : "forum-replies"}>
          {b.answers.map((x) => <Reply key={x.reply.ref} b={x} above={p} level={level + 1} board={board} can={can} answer={answer} said={said} />)}
        </ol>
      )}
    </li>
  );
}

/** What a post says and shows: for one from WCF, its subject, and a video that loads only once someone plays it. */
export function Words({ title = null, text, picture, alt, card }: { title?: string | null; text: string | null; picture: string | null; alt: string | null; card: PostCard | null }) {
  const about = card && { ...card, title, who: card.about };
  return (
    <>
      {about && <PostTitle p={about} face={card.about && <Avatar name={card.about} src={card.aboutMe ? MY_PHOTO_URL : card.aboutPhoto && peerPhotoUrl(card.aboutPhoto)} />} />}
      <p className="forum-text">{text}</p>
      <PostGift gift={card?.gift ?? null} />
      {picture && card?.video ? <div className="forum-video"><MediaTile m={{ key: picture, kind: "video", caption: alt ?? "Video", on: null, picture: postPhotoUrl(picture), video: postVideoUrl(card.video) }} /></div>
        : picture && <img className="forum-photo" src={postPhotoUrl(picture)} alt={alt ?? "Photo with no description"} loading="lazy" decoding="async" />}
    </>
  );
}

const who = (p: ForumReply): string => (p.mine ? "you" : p.wcf ? "Warriors Choice Foundation" : p.name ?? "a member");

/** One post or reply: who, when, the words as plain text, its photo, and what its reader can do with it. above = the reply it answers. subject = its subject, already at the top of the page. said = what came of the last thing done here. */
function Entry({ post, topic = null, picture = null, alt = null, workout = null, card = null, subject = null, board, can, reply = false, above, said, children }: { post: ForumReply; topic?: string | null; picture?: string | null; alt?: string | null; workout?: BuiltWorkout | null; card?: PostCard | null; subject?: string | null; board: boolean; can: Can; reply?: boolean; above?: ForumReply; said?: ReactNode; children?: ReactNode }) {
  const [ask, setAsk] = useState<"report" | "remove" | "block" | "stop" | null>(null);
  const [reported, setReported] = useState(false);
  // A reply keeps Message and Block behind "More", so a long talk reads as words and not as rows of buttons. Report is always in view.
  const [more, setMore] = useState(!reply);
  if (post.state === "gone") return <><p className="forum-gone">This {reply ? "reply" : "post"} is no longer showing.</p>{children && <p className="forum-actions">{children}</p>}</>;
  const name = post.mine ? "You" : post.wcf ? "Warriors Choice Foundation" : post.name ?? "A member";
  const what = reply ? "reply" : "post", person = post.person;
  return (
    <div className={`forum-entry${reply ? " is-reply" : ""}`}>
      <div className="forum-by">
        {post.wcf ? <span className="avatar avatar-none" aria-hidden="true">WCF</span> : post.nameless ? <span className="avatar avatar-none" aria-hidden="true">?</span> : <Avatar name={post.name ?? "You"} src={post.mine ? (can.myPhoto ? MY_PHOTO_URL : null) : post.photo && peerPhotoUrl(post.photo)} />}
        <span>
          <strong>{name}</strong>
          {post.wcf && <span className="tag forum-tag">WCF staff</span>}
          {isFresh(post, can.since) && <span className="tag tag-miss forum-tag">New</span>}
          <span className="row-meta forum-when">{board ? whichDay(post.at) : when(post.at)}{post.nameless && post.mine && " · Others don’t see your name"}{topic && ` · ${topic}`}</span>
        </span>
      </div>
      {above && above.state !== "gone" && <p className="forum-to">Replying to {above.nameless && !above.mine ? <>&ldquo;{startOf(above.text, 40)}&rdquo;</> : who(above)}</p>}
      {post.state === "waiting" && <p className="forum-state">Only you can see this for now. WCF reads some posts before they show to others.</p>}
      {post.state === "hidden" && <p className="forum-state">WCF took this {what} down, so it doesn&rsquo;t show to anyone else. To ask about it, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
      <Words text={post.text} picture={picture} alt={alt} card={card} />
      {!post.mine && !post.wcf && <LinkCaution text={subject ? `${subject}\n${post.text ?? ""}` : post.text} />}
      {workout && <SharedWorkout w={workout} mine={post.mine} canSave={can.fitness} />}
      {ask === null && (
        <p className="forum-actions">
          {children}
          {post.mine && <button type="button" className="link-btn" disabled={can.busy} onClick={() => setAsk("remove")}>Take back<span className="sr-only"> your {what}</span></button>}
          {more && can.messages && person && <button type="button" className="link-btn" onClick={() => messageTo(person)}>Message<span className="sr-only"> {name}</span></button>}
          {!post.mine && !post.wcf && !reported && <button type="button" className="link-btn" disabled={can.busy} onClick={() => setAsk("report")}>Report<span className="sr-only"> this {what} from {name}</span></button>}
          {reported && <span className="row-meta">Reported</span>}
          {card?.aboutMe && <button type="button" className="link-btn" disabled={can.busy} onClick={() => setAsk("stop")}>Stop showing this post about you</button>}
          {more && person && <button type="button" className="link-btn" disabled={can.busy} onClick={() => setAsk("block")}>Block<span className="sr-only"> {name}</span></button>}
          {reply && person && <button type="button" className="link-btn" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Less" : "More"}<span className="sr-only"> for {name}</span></button>}
        </p>
      )}
      {said}
      {ask === "remove" && (
        <Sure label={`Take back your ${what}`} busy={can.busy} yes="Take it back" no="Keep it" onYes={() => void can.remove(post.ref)} onNo={() => setAsk(null)}>
          Take this {what} back? It will stop showing to everyone in the space. WCF staff can still read it.
        </Sure>
      )}
      {ask === "stop" && (
        <Sure label="Stop showing this post about you" busy={can.busy} yes="Stop showing it" no="Leave it" onYes={() => void can.stop(post.ref)} onNo={() => setAsk(null)}>
          Stop showing this post? It goes away for everyone, and it can&rsquo;t be put back.
        </Sure>
      )}
      {ask === "block" && person && (
        <Sure label={`Block ${name}`} busy={can.busy} yes={`Block ${name}`} onYes={() => void can.block(person, name)} onNo={() => setAsk(null)}>Block {name}? {BLOCK_WORDS}</Sure>
      )}
      {ask === "report" && (
        <ReportForm what={what} busy={can.busy} onCancel={() => setAsk(null)} onSend={(reason) => void can.report(post.ref, reason).then((ok) => { if (ok) { setReported(true); setAsk(null); } })}>
          Your report goes to the WCF staff who look after this space. The person who wrote the {what} isn&rsquo;t told who reported it.
        </ReportForm>
      )}
    </div>
  );
}
