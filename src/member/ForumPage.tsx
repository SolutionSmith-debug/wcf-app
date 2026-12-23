import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import { POST_MAX, REPLY_MAX, REPORT_REASONS, type ForumPost, type ForumPosted, type ForumReply, type ForumSpace, type ReportReason } from "../lib/forum";
import { CONTACT_EMAIL } from "../legal/content";
import { onLink } from "../lib/router";
import { MY_PHOTO_URL, memberApi, memberError, peerPhotoUrl } from "./api";
import { Avatar, Message, useAction, useMemberRead } from "./parts";
import "../styles/forum.css";

/**
 * "Community": a place for the people in a class, and for graduates, to post and reply (Seth, Dec 20 2026: the
 * community moves from Mighty Networks into the web app). Each space is a list the member is already on (My class,
 * Graduates), so they see the same people here: first name, last initial and photo.
 *
 * Wording rules: this page never says WCF is watching, and never says when anyone will read or answer a post
 * (src/legal/coverage.ts). A post that is waiting says only that. The support note shows the crisis lines and never
 * says why it is there. Who moderates and what is held are WCF's settings: nothing here states them.
 */

/** What to tell a member about a community request. The rest reads as every other member page does. */
function forumError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "closed": return "The community isn't open right now. Your words weren't posted.";
      case "paused": return "New posts aren't being taken right now. Your words weren't posted, and they're still in the box.";
      case "bad_text": return `Write something first, and keep a post under ${POST_MAX.toLocaleString("en-US")} characters and a reply under ${REPLY_MAX.toLocaleString("en-US")}.`;
      case "own_post": return "That's your own post. You can take it back instead.";
      case "wcf_post": return `That post is from WCF. To raise something about it, email ${CONTACT_EMAIL}.`;
      case "not_found": return "That post isn't showing any more. Reload the page.";
      case "slow_down": return "That's a lot of posts in a short time. Take a break and try again later.";
    }
  }
  return memberError(e);
}

/** "Today, 3:10 PM", "Dec 20, 3:10 PM", or with the year once it isn't this year. */
function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return `Today, ${time}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) })}, ${time}`;
}

const spaceTitle = (s: ForumSpace): string => (s.kind === "class" ? s.name ?? "Your class" : "Graduates");
const spaceWho = (s: ForumSpace): string => (s.kind === "class" ? "the people in your class" : "everyone who has finished the course");

export function ForumPage({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.forum, onEnd);
  // Whether they have a photo, so their own posts show it without asking for a picture that isn't there.
  const [myPhoto, setMyPhoto] = useState(false);
  useEffect(() => {
    let live = true;
    memberApi.photoStatus().then((p) => { if (live) setMyPhoto(p.photo); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const [spaces, setSpaces] = useState<ForumSpace[] | null>(null);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (r.data) setSpaces(r.data.spaces);
  }, [r.data]);
  const d = r.data;
  const space = spaces?.[Math.min(at, spaces.length - 1)] ?? null;
  const change = (ref: string, next: (s: ForumSpace) => ForumSpace) => setSpaces((all) => all?.map((s) => (s.ref === ref ? next(s) : s)) ?? null);

  return (
    <>
      <h1>Community</h1>
      {!d && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "off" && <p className="notice-plain">The community isn&rsquo;t open yet.</p>}
      {r.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show the community right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {d && !d.open && <p className="notice-plain">The community isn&rsquo;t open yet. When it is, you&rsquo;ll find it here.</p>}
      {d?.open && spaces && spaces.length === 0 && (
        <>
          <p className="notice-plain">The community is for people in a class and for graduates. Once you&rsquo;re in a class, your class&rsquo;s space will show here.</p>
          <p><a href="/member" onClick={onLink}>See your steps</a></p>
        </>
      )}
      {d?.open && space && spaces && (
        <>
          <p className="lede">A place to talk with {spaces.length > 1 ? "your class and other graduates" : spaceWho(space)}</p>
          <HowItWorks />
          {spaces.length > 1 && (
            <div className="chips" role="group" aria-label="Choose a space">
              {spaces.map((s, i) => <button key={s.kind} type="button" className="chip" aria-pressed={i === at} onClick={() => setAt(i)}>{spaceTitle(s)}</button>)}
            </div>
          )}
          <Space key={space.kind} space={space} posting={d.posting} myPhoto={myPhoto} onEnd={onEnd} change={(next) => change(space.ref, next)} reload={r.retry} />
        </>
      )}
    </>
  );
}

/** What this is and isn't, in plain words. The guidelines are draft wording for WCF to approve before the community opens. */
function HowItWorks() {
  return (
    <details className="forum-how">
      <summary>How the community works</summary>
      <ul>
        <li>Others in the space see your first name, last initial and photo beside what you write, just as you see theirs.</li>
        <li>WCF staff can read every post. A post may wait for WCF to read it before it shows to others, and WCF may take a post down.</li>
        <li>Nobody watches this page day and night, and posts aren&rsquo;t read as they arrive. It isn&rsquo;t a way to get help in an emergency: the crisis lines are at the top of every page.</li>
        <li>What&rsquo;s said here stays here. Please don&rsquo;t share someone else&rsquo;s story, name or details outside this space.</li>
        <li>Be respectful, even when you disagree. No selling or advertising.</li>
        <li>Keep private details out: phone numbers, addresses, and health or legal details, yours or anyone else&rsquo;s.</li>
        <li>If a post worries you or doesn&rsquo;t belong, choose &ldquo;Report&rdquo; under it. You can take back anything you wrote.</li>
      </ul>
    </details>
  );
}

/** Shown after a post when WCF has the note switched on. It never says why it is there, and promises nothing. */
function SupportNote() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <section ref={ref} tabIndex={-1} className="notice-plain forum-support" aria-labelledby="support-h">
      <h2 id="support-h">If today is a hard day</h2>
      <p>You don&rsquo;t have to carry it alone. You can talk with someone right now: <a href="tel:988">call 988</a> and press 1, or <a href="sms:838255">text 838255</a>, the Veterans Crisis Line, day or night. In immediate danger in the U.S., <a href="tel:911">call 911</a>.</p>
      <p>To talk with someone at WCF, choose &ldquo;Ask WCF to call me&rdquo; on <a href="/member" onClick={onLink}>My steps</a>.</p>
    </section>
  );
}

function Space({ space, posting, myPhoto, onEnd, change, reload }: { space: ForumSpace; posting: boolean; myPhoto: boolean; onEnd: (why: string) => void; change: (next: (s: ForumSpace) => ForumSpace) => void; reload: () => void }) {
  const a = useAction(forumError);
  const [support, setSupport] = useState(false);
  const guard = async <T,>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onEnd(e.code);
      throw e;
    }
  };
  const after = (p: ForumPosted) => {
    setSupport(p.support);
    return p.post.state === "waiting" ? "Thanks. Only you can see this for now: WCF reads some posts before they show to others." : "Posted.";
  };
  /** Runs one request and says whether it worked, so a box is emptied only once its words are safely sent. */
  const act = async (work: () => Promise<string | void>): Promise<boolean> => {
    let ok = false;
    await a.run(async () => {
      const done = await guard(work);
      ok = true;
      if (done) a.setMsg({ ok: true, text: done });
    });
    return ok;
  };
  const post = (text: string) => act(async () => {
    const p = await memberApi.forumPost(space.ref, text);
    change((s) => ({ ...s, posts: [p.post as ForumPost, ...s.posts] }));
    return after(p);
  });
  const reply = (thread: ForumPost, text: string) => act(async () => {
    const p = await memberApi.forumReply(thread.ref, text);
    change((s) => ({ ...s, posts: s.posts.map((t) => (t.ref === thread.ref ? { ...t, replies: [...t.replies, p.post] } : t)) }));
    return after(p);
  });
  const report = (ref: string, reason: ReportReason) => act(async () => {
    await memberApi.forumReport(ref, reason);
    return "Thanks. Your report has gone to the WCF staff who look after this space. If you think someone is in danger right now, call 911, or call 988 and press 1.";
  });
  const remove = (ref: string) => act(async () => {
    await memberApi.forumRemove(ref);
    reload();
    return "Taken back. It no longer shows to anyone in the space.";
  });
  const older = () => act(async () => {
    if (!space.more) return;
    const next = await memberApi.forumOlder(space.more);
    change((s) => ({ ...s, posts: [...s.posts, ...next.posts], more: next.more }));
  });

  return (
    <section aria-labelledby="space-h">
      <h2 id="space-h">{spaceTitle(space)}</h2>
      <p className="hint">Seen by {spaceWho(space)}, and by WCF staff.</p>
      <Message msg={a.msg} />
      {support && <SupportNote />}
      {posting
        ? <Write label={`Write to ${space.kind === "class" ? "your class" : "other graduates"}`} max={POST_MAX} busy={a.busy} button="Post" onSend={post} />
        : <p className="notice-plain">New posts aren&rsquo;t being taken right now. You can still read what&rsquo;s here.</p>}
      {space.posts.length === 0 && <p className="empty">Nothing here yet.{posting ? " You can be the first to say hello." : ""}</p>}
      <ol className="forum-threads">
        {space.posts.map((t) => (
          <li key={t.ref}>
            <Thread thread={t} posting={posting} busy={a.busy} myPhoto={myPhoto} onReply={(text) => reply(t, text)} onReport={report} onRemove={remove} />
          </li>
        ))}
      </ol>
      {space.more && <p><button type="button" className="btn-line" disabled={a.busy} onClick={() => void older()}>Show older posts</button></p>}
    </section>
  );
}

/** A box to write in, with how much room is left. It empties only once what was written has been sent. */
function Write({ label, max, busy, button, onSend, onCancel }: { label: string; max: number; busy: boolean; button: string; onSend: (text: string) => Promise<boolean>; onCancel?: () => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const left = max - text.trim().length;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || left < 0) return;
    void onSend(text).then((ok) => {
      if (!ok) return;
      setText("");
      onCancel?.();
    });
  };
  return (
    <form className="forum-write" onSubmit={submit}>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea id={id} rows={3} value={text} maxLength={max * 2} aria-describedby={`${id}-n`} onChange={(e) => setText(e.target.value)} />
        <p className="hint" id={`${id}-n`}>{left >= 0 ? `${left.toLocaleString("en-US")} characters left` : `${(-left).toLocaleString("en-US")} characters too long`}</p>
      </div>
      <div className="search-row">
        <button type="submit" className="btn-line" disabled={busy || !text.trim() || left < 0}>{busy ? "Sending…" : button}</button>
        {onCancel && <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

interface ThreadProps {
  thread: ForumPost; posting: boolean; busy: boolean; myPhoto: boolean;
  onReply: (text: string) => Promise<boolean>; onReport: (ref: string, reason: ReportReason) => Promise<boolean>; onRemove: (ref: string) => Promise<boolean>;
}
function Thread({ thread, posting, busy, myPhoto, onReply, onReport, onRemove }: ThreadProps) {
  const [replying, setReplying] = useState(false);
  const canReply = posting && thread.state === "shown";
  return (
    <article className="forum-thread" aria-label={thread.state === "gone" ? "A post that is no longer showing" : `Post from ${who(thread)}`}>
      <Entry post={thread} busy={busy} myPhoto={myPhoto} onReport={onReport} onRemove={onRemove} />
      {thread.replies.length > 0 && (
        <ol className="forum-replies" aria-label="Replies">
          {thread.replies.map((p) => <li key={p.ref}><Entry post={p} busy={busy} myPhoto={myPhoto} onReport={onReport} onRemove={onRemove} reply /></li>)}
        </ol>
      )}
      {canReply && !replying && <p className="forum-actions"><button type="button" className="link-btn" onClick={() => setReplying(true)}>Reply</button></p>}
      {canReply && replying && <Write label={`Reply to ${who(thread)}`} max={REPLY_MAX} busy={busy} button="Send reply" onSend={onReply} onCancel={() => setReplying(false)} />}
    </article>
  );
}

const who = (p: ForumReply): string => (p.mine ? "you" : p.wcf ? "Warriors Choice Foundation" : p.name ?? "a member");

/** One post or reply: who, when, the words as plain text, and what its reader can do with it. */
function Entry({ post, busy, myPhoto, onReport, onRemove, reply = false }: { post: ForumReply; busy: boolean; myPhoto: boolean; onReport: (ref: string, reason: ReportReason) => Promise<boolean>; onRemove: (ref: string) => Promise<boolean>; reply?: boolean }) {
  const [ask, setAsk] = useState<"report" | "remove" | null>(null);
  const [reported, setReported] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const id = useId();
  if (post.state === "gone") return <p className="forum-gone">This post is no longer showing.</p>;
  const name = post.mine ? "You" : post.wcf ? "Warriors Choice Foundation" : post.name ?? "A member";
  const what = reply ? "reply" : "post";
  return (
    <div className={`forum-entry${reply ? " is-reply" : ""}`}>
      <div className="forum-by">
        {post.wcf ? <span className="avatar avatar-none" aria-hidden="true">WCF</span> : <Avatar name={post.name ?? "You"} src={post.mine ? (myPhoto ? MY_PHOTO_URL : null) : post.photo && peerPhotoUrl(post.photo)} />}
        <span><strong>{name}</strong>{post.wcf && <span className="tag forum-tag">WCF staff</span>}<span className="row-meta forum-when">{when(post.at)}</span></span>
      </div>
      {post.state === "waiting" && <p className="forum-state">Only you can see this for now. WCF reads some posts before they show to others.</p>}
      {post.state === "hidden" && <p className="forum-state">WCF took this {what} down, so it doesn&rsquo;t show to anyone else. To ask about it, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
      <p className="forum-text">{post.text}</p>
      {ask === null && (
        <p className="forum-actions">
          {post.mine && <button type="button" className="link-btn" disabled={busy} onClick={() => setAsk("remove")}>Take back<span className="sr-only"> your {what}</span></button>}
          {!post.mine && !post.wcf && !reported && <button type="button" className="link-btn" disabled={busy} onClick={() => setAsk("report")}>Report<span className="sr-only"> this {what} from {name}</span></button>}
          {reported && <span className="row-meta">Reported</span>}
        </p>
      )}
      {ask === "remove" && (
        <div className="notice-plain" role="group" aria-label={`Take back your ${what}`}>
          <p>Take this {what} back? It will stop showing to everyone in the space. WCF staff can still read it.</p>
          <div className="search-row">
            <button type="button" className="btn-line" disabled={busy} onClick={() => void onRemove(post.ref)}>Take it back</button>
            <button type="button" className="link-btn" onClick={() => setAsk(null)}>Keep it</button>
          </div>
        </div>
      )}
      {ask === "report" && (
        <form className="notice-plain" onSubmit={(e) => { e.preventDefault(); if (reason) void onReport(post.ref, reason).then((ok) => { if (ok) { setReported(true); setAsk(null); } }); }}>
          <fieldset className="field">
            <legend>Why are you reporting this {what}?</legend>
            <div className="radios">
              {REPORT_REASONS.map((x) => (
                <label key={x.value} className="check" htmlFor={`${id}-${x.value}`}>
                  <input id={`${id}-${x.value}`} type="radio" name={`${id}-why`} checked={reason === x.value} onChange={() => setReason(x.value)} />
                  <span>{x.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="hint">Your report goes to the WCF staff who look after this space. The person who wrote the {what} isn&rsquo;t told who reported it. A report isn&rsquo;t read right away: if someone may be in danger now, call 911, or call 988 and press 1.</p>
          <div className="search-row">
            <button type="submit" className="btn-line" disabled={busy || !reason}>Send report</button>
            <button type="button" className="link-btn" onClick={() => setAsk(null)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
