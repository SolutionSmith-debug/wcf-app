import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ApiError } from "../lib/api";
import {
  ALT_MAX, POST_MAX, REPLY_MAX, isFresh, takenBack, type ForumGroup, type ForumPost, type ForumPosted, type ForumReply, type ForumSpace, type ForumTopic, type MemberForum, type ReportReason,
} from "../lib/forum";
import { CONTACT_EMAIL } from "../legal/links";
import { MINE_HREF, type BuiltWorkout } from "../lib/member-workouts";
import { onLink } from "../lib/router";
import { FirstRows } from "../components/FirstRows";
import { MY_PHOTO_URL, memberApi, peerPhotoUrl, postPhotoUrl } from "./api";
import { BLOCK_WORDS, ReportForm, SupportNote, Sure, Write, forumError, messageTo, useActs, when, whichDay, type Act } from "./forum-parts";
import { Avatar, Check, Message, useMemberRead } from "./parts";
import { SharedWorkout } from "./SharedWorkout";
import { wholeJpeg } from "./photo-crop";
import "../styles/forum.css";

/**
 * "Community": a place for the people in a class, and for graduates, to post and reply (Seth, Dec 20 2026: the
 * community moves from Mighty Networks into the web app). Each space is a list the member is already on (My class,
 * Graduates), so they see the same people here: first name, last initial and photo. Graduates also have topics (a label
 * on a post), groups they can join, and private messages (Seth, Dec 23 2026: "with different topics and groups").
 *
 * "No names" is the board (Seth, Dec 24 2026): a post there shows without its writer's name. This page says what other
 * members see and never says or suggests that WCF can't see who wrote it: the member terms and privacy notice say it can.
 *
 * Wording rules: this page never says WCF is watching, and never says when anyone will read or answer a post
 * (src/legal/coverage.ts). A post that is waiting says only that. The support note shows the crisis lines and never
 * says why it is there. Who moderates and what is held are WCF's settings: nothing here states them.
 */

/** What is on the page: the class, the graduates' space (all of it or one topic), the list of groups, one group, or the board. */
type View = { tab: "class" } | { tab: "graduates"; topic: string | null } | { tab: "groups"; group: string | null } | { tab: "board" };
/** Topics and groups are named by their name here: a handle changes each time the page is read, and no two open ones share a name. */
const keyOf = (v: View): string => (v.tab === "class" || v.tab === "board" ? v.tab : v.tab === "graduates" ? `graduates:${v.topic ?? ""}` : `group:${v.group ?? ""}`);
/** What the page came with, by view. Topics and groups are read when they are shown. */
const cameWith = (d: MemberForum): Record<string, ForumSpace> =>
  Object.fromEntries(d.spaces.map((s) => [keyOf(s.kind === "class" || s.kind === "board" ? { tab: s.kind } : { tab: "graduates", topic: null }), s]));

const spaceTitle = (s: ForumSpace): string => (s.kind === "class" ? s.name ?? "Your class" : s.kind === "group" ? s.name ?? "Group" : s.kind === "board" ? "Posts without names" : "Graduates");
const spaceWho = (s: ForumSpace): string => (s.kind === "class" ? "the people in your class" : s.kind === "group" ? "graduates in this group" : s.kind === "board" ? "everyone in a class and every graduate" : "everyone who has finished the course");

export function ForumPage({ onEnd, fitness }: { onEnd: (why: string) => void; fitness: boolean }) {
  const r = useMemberRead(memberApi.forum, onEnd);
  const d = r.data;
  const problem = !d && r.problem;
  return (
    <>
      <h1>Community</h1>
      {!d && !problem && <p className="empty">Loading…</p>}
      {problem === "off" && <p className="notice-plain">The community isn&rsquo;t open yet.</p>}
      {problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show the community right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {d && !d.open && <p className="notice-plain">The community isn&rsquo;t open yet. When it is, you&rsquo;ll find it here.</p>}
      {d?.open && d.spaces.length === 0 && (
        <>
          <p className="notice-plain">The community is for people in a class and for graduates. Once you&rsquo;re in a class, your class&rsquo;s space will show here.</p>
          <p><a className="go" href="/member" onClick={onLink}>See your steps</a></p>
        </>
      )}
      {d?.open && d.spaces.length > 0 && <Community d={d} reload={r.retry} onEnd={onEnd} fitness={fitness} />}
    </>
  );
}

function Community({ d, reload, onEnd, fitness }: { d: MemberForum; fitness: boolean; reload: () => void; onEnd: (why: string) => void }) {
  // Whether they have a photo, so their own posts show it without asking for a picture that isn't there.
  const [myPhoto, setMyPhoto] = useState(false);
  const [unread, setUnread] = useState(0);
  // What was new when they came in stays marked while they are here, though opening the page counts as having looked.
  const [since] = useState(d.since);
  const [newGroups] = useState(() => d.groups.filter((g) => g.fresh).map((g) => g.name));
  const groups = d.groups.map((g) => ({ ...g, fresh: g.fresh || (g.joined && newGroups.includes(g.name)) }));
  const first = d.spaces[0];
  const [view, setView] = useState<View>(first.kind === "class" ? { tab: "class" } : { tab: "graduates", topic: null });
  const [spaces, setSpaces] = useState(() => cameWith(d));
  const [down, setDown] = useState(false);
  useEffect(() => {
    let live = true;
    memberApi.photoStatus().then((p) => { if (live) setMyPhoto(p.photo); }).catch(() => undefined);
    if (d.messages) memberApi.forumNew().then((n) => { if (live) setUnread(n.messages); }).catch(() => undefined);
    memberApi.forumSeen().catch(() => undefined);
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once a visit
  // A fresh read of the page: its spaces replace what was here, and a topic or group is read again when it is shown.
  useEffect(() => setSpaces(cameWith(d)), [d]);

  const key = keyOf(view), space = spaces[key];
  const topic = view.tab === "graduates" && view.topic ? d.topics.find((t) => t.name === view.topic) : undefined;
  const group = view.tab === "groups" && view.group ? d.groups.find((g) => g.name === view.group) : undefined;
  const all = view.tab === "graduates" || view.tab === "board" ? d.spaces.find((s) => s.kind === view.tab) : undefined;
  const open = topic ? { topic: topic.ref } : group ? { group: group.ref } : all ? { space: all.ref } : null, what = topic?.ref ?? group?.ref ?? all?.ref;
  const show = useCallback((k: string, from: { topic: string } | { group: string } | { space: string }) => {
    setDown(false);
    memberApi.forumOpen(from).then((s) => setSpaces((now) => ({ ...now, [k]: s }))).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 401) onEnd(e.code); else setDown(true);
    });
  }, [onEnd]);
  // Something they wrote or took back is in more than one view of the graduates' space (all of it, and its topic), and
  // each view has its own handles: the others are let go, and read again when next shown.
  const change = (next: (s: ForumSpace) => ForumSpace, same = false) => setSpaces((now) => {
    if (!now[key]) return now;
    const rest = same || view.tab !== "graduates" ? now : Object.fromEntries(Object.entries(now).filter(([k]) => !k.startsWith("graduates:")));
    return { ...rest, [key]: next(now[key]) };
  });
  useEffect(() => {
    if (open && !space) show(key, open);
  }, [key, what, space === undefined, show]); // eslint-disable-line react-hooks/exhaustive-deps -- `open` is `what` as an object

  const board = d.spaces.find((s) => s.kind === "board"), named = d.spaces.filter((s) => s !== board);
  const anyNew = (s: ForumSpace) => s.posts.some((p) => isFresh(p, since) || p.replies.some((x) => isFresh(x, since)));
  const tabs = [
    ...named.map((s) => ({ tab: s.kind === "class" ? "class" as const : "graduates" as const, label: spaceTitle(s), fresh: anyNew(s) })),
    ...(groups.length ? [{ tab: "groups" as const, label: "Groups", fresh: groups.some((g) => g.fresh) }] : []),
    ...(board ? [{ tab: "board" as const, label: "No names", fresh: anyNew(board) }] : []),
  ];
  const go = (tab: View["tab"]) => setView(tab === "class" || tab === "board" ? { tab } : tab === "graduates" ? { tab, topic: null } : { tab, group: null });

  return (
    <>
      <p className="lede">A place to talk with {named.length > 1 ? "your class and other graduates" : spaceWho(first)}</p>
      <HowItWorks graduate={d.spaces.some((s) => s.kind === "graduates")} photos={d.photos} board={board !== undefined} />
      {d.messages && (
        <p className="forum-to-messages">
          <a href="/member/messages" onClick={onLink} className="btn-line">Private messages</a>
          {unread > 0 && <span className="tag tag-miss">{unread} new</span>}
        </p>
      )}
      {tabs.length > 1 && (
        <div className="vtabs" role="group" aria-label="Choose a space">
          {tabs.map((t) => (
            <button key={t.tab} type="button" aria-pressed={t.tab === view.tab} onClick={() => go(t.tab)}>
              {t.label}{t.fresh && <span className="forum-dot"><span className="sr-only"> (new)</span></span>}
            </button>
          ))}
        </div>
      )}
      {view.tab === "groups" && !group && <Groups groups={groups} onOpen={(name) => setView({ tab: "groups", group: name })} onChanged={reload} onEnd={onEnd} />}
      {view.tab === "groups" && group && <p><button type="button" className="link-btn" onClick={() => setView({ tab: "groups", group: null })}>See all groups</button></p>}
      {(view.tab !== "groups" || group) && (
        // One Space for every topic, so half-written words stay in the box when the topic is changed.
        <Space key={view.tab === "graduates" ? "graduates" : key} space={space} to={all ?? space} d={d} fitness={fitness} since={since} myPhoto={myPhoto} topic={topic} group={group} onEnd={onEnd} reload={reload}
          pickTopic={(name) => setView({ tab: "graduates", topic: name })} left={() => { setView({ tab: "groups", group: null }); reload(); }} change={change} />
      )}
      {open && !space && (down
        ? <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={() => show(key, open)}>Try again</button></p>
        : <p className="empty">Loading…</p>)}
      {d.notices && <EmailMe on={d.notices.on} onEnd={onEnd} />}
    </>
  );
}

/** What this is and isn't, in plain words. The guidelines are draft wording for WCF to approve before the community opens. */
function HowItWorks({ graduate, photos, board }: { graduate: boolean; photos: boolean; board: boolean }) {
  return (
    <details className="forum-how">
      <summary>How the community works</summary>
      <ul>
        <li>Others in the space see your first name, last initial and photo beside what you write, just as you see theirs.</li>
        {board && <li>Under No names, others see what you write but not your name or photo, and only the day you wrote it. People who know you may still recognize your story. It stays there even if you leave a class, until you take it back.</li>}
        {graduate && <li>Every graduate can read what&rsquo;s under Graduates. Only the graduates who join a group can read what&rsquo;s in it, and any graduate can join. If you leave a group, what you wrote there stops showing to the others.</li>}
        <li>WCF staff can read every post. A post may wait for WCF to read it before it shows to others, and WCF may take a post down.</li>
        <li>Nobody watches this page day and night, and posts aren&rsquo;t read as they arrive. It isn&rsquo;t a way to get help in an emergency: the crisis lines are at the top of every page.</li>
        <li>What&rsquo;s said here stays here. Please don&rsquo;t share someone else&rsquo;s story, name or details outside this space.</li>
        <li>Be respectful, even when you disagree. No selling or advertising.</li>
        <li>Keep private details out: phone numbers, addresses, and health or legal details, yours or anyone else&rsquo;s.</li>
        {photos && <li>Only post a photo you took or may share, and ask first if someone else is in it.</li>}
        <li>If a post worries you or doesn&rsquo;t belong, choose &ldquo;Report&rdquo; under it. You can take back anything you wrote.</li>
      </ul>
    </details>
  );
}

/** The email that says something is new. WCF switches it on for everyone; each member can switch it off. */
function EmailMe({ on, onEnd }: { on: boolean; onEnd: (why: string) => void }) {
  const [is, setIs] = useState(on);
  const { busy, msg, act } = useActs(forumError, onEnd);
  const flip = (next: boolean) => {
    if (busy) return;
    setIs(next);
    void act(async () => {
      await memberApi.forumNotices(next);
      return next ? "Saved. We'll email you when something is new." : "Saved. We won't email you about this any more.";
    }).then((ok) => { if (!ok) setIs(!next); });
  };
  return (
    <section className="panel forum-email" aria-labelledby="email-h">
      <div className="panel-head"><h2 id="email-h">Email</h2></div>
      <Message msg={msg} />
      <Check checked={is} onChange={flip}>Email me when someone answers me or sends me a message</Check>
      <p className="hint">At most one until you&rsquo;ve been back. It says only that something is new in your WCF account: never what, who wrote it, or which program you&rsquo;re in.</p>
    </section>
  );
}

// ── groups ───────────────────────────────────────────────────────────────────

const howMany = (n: number) => (n === 0 ? "Nobody has joined yet" : n === 1 ? "1 graduate" : `${n.toLocaleString("en-US")} graduates`);

/** The groups they have joined first, then the rest. How many are in each, never who. */
function Groups({ groups, onOpen, onChanged, onEnd }: { groups: ForumGroup[]; onOpen: (name: string) => void; onChanged: () => void; onEnd: (why: string) => void }) {
  const { busy, msg, act } = useActs(forumError, onEnd);
  const join = (g: ForumGroup) => act(async () => {
    await memberApi.forumGroup(g.ref, true);
    onChanged();
    return `You're in ${g.name}. Others in the group can see what you post there.`;
  });
  const rows = [...groups.filter((g) => g.joined), ...groups.filter((g) => !g.joined)];
  return (
    <section className="panel" aria-labelledby="groups-h">
      <div className="panel-head"><h2 id="groups-h">Groups</h2></div>
      <p className="hint">For graduates with something in common. Join as many as you like, and leave whenever you want.</p>
      <Message msg={msg} />
      <FirstRows rows={rows} what="groups">
        {(shown) => (
          <ul className="rows act-end forum-groups">
            {shown.map((g) => (
              <li key={g.name}>
                <strong>{g.name}</strong>
                {g.fresh && <span className="tag tag-miss">New</span>}
                {g.joined && <span className="tag">Joined</span>}
                <span className="row-meta">{howMany(g.members)}</span>
                {g.about && <p className="row-note">{g.about}</p>}
                {g.joined ? <button type="button" className="btn-line rec" onClick={() => onOpen(g.name)}>Open<span className="sr-only"> {g.name}</span></button>
                  : <button type="button" className="btn-line rec" disabled={busy} onClick={() => void join(g)}>Join<span className="sr-only"> {g.name}</span></button>}
              </li>
            ))}
          </ul>
        )}
      </FirstRows>
    </section>
  );
}

// ── one space ────────────────────────────────────────────────────────────────

interface SpaceProps {
  /** Missing while a topic or a group is being read: its name, and the choice of topic, still show. */
  space: ForumSpace | undefined;
  /** Where a new post goes: known in the graduates' space even while a topic is being read. */
  to: ForumSpace | undefined; d: MemberForum; fitness: boolean; since: string | null; myPhoto: boolean; topic?: ForumTopic; group?: ForumGroup; onEnd: (why: string) => void;
  reload: () => void; pickTopic: (name: string | null) => void; left: () => void;
  /** same = nothing was written or taken back: only more of this view was read. */
  change: (next: (s: ForumSpace) => ForumSpace, same?: boolean) => void;
}
function Space({ space, to, d, fitness, since, myPhoto, topic, group, onEnd, reload, pickTopic, left, change }: SpaceProps) {
  const { busy, msg, act } = useActs(forumError, onEnd);
  const [support, setSupport] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const pickId = useId();
  const board = space?.kind === "board", graduates = !group && !board && space?.kind !== "class";
  const after = (p: ForumPosted) => {
    setSupport(p.support);
    return p.post.state === "waiting" ? "Thanks. Only you can see this for now: WCF reads some posts before they show to others." : "Posted.";
  };
  const post = (text: string, more: { topic?: string; photo?: string; alt?: string }) => act(async () => {
    if (!to) return;
    const p = await memberApi.forumPost(to.ref, text, more);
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
    change((s) => ({ ...s, posts: takenBack(s.posts, ref) }));
    return "Taken back. It no longer shows to anyone in the space.";
  });
  const block = (person: string, name: string) => act(async () => {
    await memberApi.block(person, true);
    reload();
    return `${name} is blocked. Their posts don't show to you, and they aren't told. You can undo it under Private messages.`;
  });
  const older = () => act(async () => {
    if (!space?.more) return;
    const next = await memberApi.forumOlder(space.more);
    change((s) => ({ ...s, posts: [...s.posts, ...next.posts], more: next.more }), true);
  });
  const leave = () => act(async () => {
    if (!group) return;
    await memberApi.forumGroup(group.ref, false);
    left();
  });
  const can: Can = { fitness, posting: d.posting, messages: d.messages, busy, myPhoto, since, reply, report, remove, block };

  return (
    <section aria-labelledby="space-h">
      <h2 id="space-h">{group?.name ?? (space ? spaceTitle(space) : "Graduates")}</h2>
      {group?.about && <p>{group.about}</p>}
      {space && <p className="hint">Seen by {spaceWho(space)}, and by WCF staff.</p>}
      {group && !leaving && <p><button type="button" className="link-btn" disabled={busy} onClick={() => setLeaving(true)}>Leave this group</button></p>}
      {group && leaving && (
        <Sure label={`Leave ${group.name}`} busy={busy} yes="Leave the group" no="Stay" onYes={() => void leave()} onNo={() => setLeaving(false)}>
          Leave {group.name}? What you wrote here stops showing to the others. It shows again if you come back.
        </Sure>
      )}
      <Message msg={msg} />
      {support && <SupportNote />}
      {graduates && d.topics.length > 0 && (
        <div className="field forum-topic">
          <label htmlFor={pickId}>Show</label>
          <select id={pickId} value={topic?.name ?? ""} onChange={(e) => pickTopic(e.target.value || null)}>
            <option value="">Every topic</option>
            {d.topics.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
          {topic?.about && <p className="hint">{topic.about}</p>}
        </div>
      )}
      {to && d.posting && <Compose space={to} topics={graduates ? d.topics : []} topic={topic} photos={d.photos && !board} fitness={fitness && !board} busy={busy} hold={!space} onSend={post} />}
      {space && (
        <>
          {!d.posting && <p className="notice-plain">New posts aren&rsquo;t being taken right now. You can still read what&rsquo;s here.</p>}
          {space.posts.length === 0 && <p className="empty">Nothing here yet.{d.posting ? " You can be the first to say hello." : ""}</p>}
          <ol className="forum-threads">
            {space.posts.map((t) => <li key={t.ref}><Thread thread={t} topicShown={!topic} board={board} can={can} /></li>)}
          </ol>
          {space.more && <p><button type="button" className="btn-line" disabled={busy} onClick={() => void older()}>Show older posts</button></p>}
        </>
      )}
    </section>
  );
}

/** What goes with a new post. */
interface Extra { base64: string; preview: string }
const PHOTO_NO: Record<Exclude<Awaited<ReturnType<typeof wholeJpeg>>, object>, string> = {
  cant_open: "We can't open that picture on this device. Choose a JPG or PNG photo, or take a new one.",
  too_small: "That picture is too small. Choose a bigger photo.",
  too_thin: "That picture is too long and thin. Choose another photo.",
  too_big: "That picture is too big to send. Choose another photo.",
};

/** A new post: the words, and for graduates a topic if they want one. Where WCF takes photos, one of those too. hold = what's here is still being read. */
function Compose({ space, topics, topic, photos, fitness, busy, hold, onSend }: { space: ForumSpace; topics: ForumTopic[]; topic?: ForumTopic; photos: boolean; fitness: boolean; busy: boolean; hold: boolean; onSend: (text: string, more: { topic?: string; photo?: string; alt?: string }) => Promise<boolean> }) {
  const id = useId();
  const [under, setUnder] = useState("");
  const [photo, setPhoto] = useState<Extra | null>(null);
  const [alt, setAlt] = useState("");
  const [no, setNo] = useState<string | null>(null);
  // A big photo takes a moment to make smaller: the post waits for it, or it would go without its photo.
  const [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const clear = () => {
    setPhoto(null);
    setAlt("");
    setNo(null);
    if (file.current) file.current.value = "";
  };
  const pick = async (f: File | undefined) => {
    setNo(null);
    if (!f) return;
    setReading(true);
    const r = await wholeJpeg(f).catch(() => "cant_open" as const);
    setReading(false);
    if (typeof r !== "string") return setPhoto(r);
    clear();
    setNo(PHOTO_NO[r]);
  };
  const send = async (text: string) => {
    const at = topic?.ref ?? topics.find((t) => t.name === under)?.ref;
    const ok = await onSend(text, { ...(at ? { topic: at } : {}), ...(photo ? { photo: photo.base64, ...(alt.trim() ? { alt: alt.trim() } : {}) } : {}) });
    if (ok) {
      clear();
      setUnder("");
    }
    return ok;
  };
  const to = space.kind === "class" ? "Write to your class" : space.kind === "group" ? `Write to ${space.name ?? "the group"}` : topic ? `Write to other graduates about ${topic.name}` : "Write to other graduates";
  const choose = topics.length > 0 && !topic;
  if (space.kind === "board") {
    return (
      <Write label="Write something" max={POST_MAX} busy={busy} hold={hold} button="Post without your name" onSend={send}
        note="Others see your words, not your name or photo. Leave out details that would tell people it’s you." />
    );
  }
  return (
    <Write label={to} max={POST_MAX} busy={busy} hold={hold || reading} button="Post" onSend={send}>
      {(choose || photos) && (
        <details className="forum-more">
          <summary>{choose && photos ? "Add a topic or a photo" : photos ? "Add a photo" : "Add a topic"}</summary>
          {choose && (
            <div className="field">
              <label htmlFor={`${id}-t`}>Topic</label>
              <select id={`${id}-t`} value={under} onChange={(e) => setUnder(e.target.value)}>
                <option value="">No topic</option>
                {topics.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
              </select>
            </div>
          )}
          {photos && (
            <div className="field">
              <label htmlFor={`${id}-p`}>Photo</label>
              <p className="hint" id={`${id}-ph`}>Check what&rsquo;s in it first: faces, house numbers and paperwork show too. We make it smaller on this device before it&rsquo;s sent, which also leaves out where it was taken.</p>
              <input ref={file} id={`${id}-p`} type="file" accept="image/*" aria-describedby={`${id}-ph`} disabled={busy || reading} onChange={(e) => void pick(e.target.files?.[0])} />
              {reading && <p className="hint" role="status">Getting your photo ready…</p>}
              {no && <p className="error" role="alert">{no}</p>}
            </div>
          )}
          {photo && (
            <>
              <img className="forum-photo" src={photo.preview} alt="The photo you chose" />
              <div className="field">
                <label htmlFor={`${id}-a`}>What&rsquo;s in the photo?</label>
                <p className="hint" id={`${id}-ah`}>A few words for people who can&rsquo;t see it.</p>
                <input id={`${id}-a`} type="text" maxLength={ALT_MAX} value={alt} aria-describedby={`${id}-ah`} onChange={(e) => setAlt(e.target.value)} />
              </div>
              <p><button type="button" className="link-btn" onClick={clear}>Take the photo off</button></p>
            </>
          )}
        </details>
      )}
      {fitness && <p className="hint">Want to share a workout you built? Open it under <a href={MINE_HREF} onClick={onLink}>My workouts</a> and choose Share.</p>}
    </Write>
  );
}

// ── posts ────────────────────────────────────────────────────────────────────

/** What the reader can do here, and what an entry needs to know to show it. */
interface Can {
  fitness: boolean; posting: boolean; messages: boolean; busy: boolean; myPhoto: boolean; since: string | null;
  reply: (thread: ForumPost, text: string) => ReturnType<Act>; report: (ref: string, reason: ReportReason) => ReturnType<Act>;
  remove: (ref: string) => ReturnType<Act>; block: (person: string, name: string) => ReturnType<Act>;
}

function Thread({ thread, topicShown, board, can }: { thread: ForumPost; topicShown: boolean; board: boolean; can: Can }) {
  const [replying, setReplying] = useState(false);
  const canReply = can.posting && thread.state === "shown";
  return (
    <article className="forum-thread" aria-label={thread.state === "gone" ? "A post that is no longer showing" : `Post from ${who(thread)}`}>
      <Entry post={thread} topic={topicShown ? thread.topic : null} picture={thread.picture} alt={thread.alt} workout={thread.workout} board={board} can={can} />
      {thread.replies.length > 0 && (
        <ol className="forum-replies" aria-label="Replies">
          {thread.replies.map((p) => <li key={p.ref}><Entry post={p} board={board} can={can} reply /></li>)}
        </ol>
      )}
      {canReply && !replying && <p className="forum-actions"><button type="button" className="link-btn" onClick={() => setReplying(true)}>Reply</button></p>}
      {canReply && replying && <Write label={`Reply to ${who(thread)}`} max={REPLY_MAX} busy={can.busy} button={board ? "Reply without your name" : "Send reply"} onSend={(text) => can.reply(thread, text)} onCancel={() => setReplying(false)} />}
    </article>
  );
}

const who = (p: ForumReply): string => (p.mine ? "you" : p.wcf ? "Warriors Choice Foundation" : p.name ?? "a member");

/** One post or reply: who, when, the words as plain text, its photo, and what its reader can do with it. */
function Entry({ post, topic = null, picture = null, alt = null, workout = null, board, can, reply = false }: { post: ForumReply; topic?: string | null; picture?: string | null; alt?: string | null; workout?: BuiltWorkout | null; board: boolean; can: Can; reply?: boolean }) {
  const [ask, setAsk] = useState<"report" | "remove" | "block" | null>(null);
  const [reported, setReported] = useState(false);
  if (post.state === "gone") return <p className="forum-gone">This post is no longer showing.</p>;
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
      {post.state === "waiting" && <p className="forum-state">Only you can see this for now. WCF reads some posts before they show to others.</p>}
      {post.state === "hidden" && <p className="forum-state">WCF took this {what} down, so it doesn&rsquo;t show to anyone else. To ask about it, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
      <p className="forum-text">{post.text}</p>
      {picture && <img className="forum-photo" src={postPhotoUrl(picture)} alt={alt ?? "Photo with no description"} loading="lazy" decoding="async" />}
      {workout && <SharedWorkout w={workout} mine={post.mine} canSave={can.fitness} />}
      {ask === null && (
        <p className="forum-actions">
          {post.mine && <button type="button" className="link-btn" disabled={can.busy} onClick={() => setAsk("remove")}>Take back<span className="sr-only"> your {what}</span></button>}
          {can.messages && person && <button type="button" className="link-btn" onClick={() => messageTo(person)}>Message<span className="sr-only"> {name}</span></button>}
          {!post.mine && !post.wcf && !reported && <button type="button" className="link-btn" disabled={can.busy} onClick={() => setAsk("report")}>Report<span className="sr-only"> this {what} from {name}</span></button>}
          {reported && <span className="row-meta">Reported</span>}
          {person && <button type="button" className="link-btn" disabled={can.busy} onClick={() => setAsk("block")}>Block<span className="sr-only"> {name}</span></button>}
        </p>
      )}
      {ask === "remove" && (
        <Sure label={`Take back your ${what}`} busy={can.busy} yes="Take it back" no="Keep it" onYes={() => void can.remove(post.ref)} onNo={() => setAsk(null)}>
          Take this {what} back? It will stop showing to everyone in the space. WCF staff can still read it.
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
