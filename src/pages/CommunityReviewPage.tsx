import "../styles/donor-pages.css";
import "../styles/forum.css";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { etTime, timeOfDay } from "../lib/format";
import { onLink, type ForumTab } from "../lib/router";
import {
  ABOUT_MAX, GROUP_NAME_MAX, HIDE_REASONS, PHRASES_MAX, REPLY_MAX, REPORTS_TO_HIDE_MAX, SPACE_NAMES, cleanPhrase, isOnlyOne, isWcfOnly, reportLabel, type Coach, type SETTING_FLAGS,
  type ForumOverview, type ForumSettings, type HideReason, type SpaceKey, type StaffCursor, type StaffGroup, type StaffMessage, type StaffMessageLine, type StaffPost, type StaffSpace, type StaffSpaceData,
  type StaffThread,
  branches, byNobody, type Branch,
} from "../lib/forum";
import { asDay, type BuiltWorkout } from "../lib/member-workouts";
import { REPORT_CONTEXT } from "../lib/messages";
import {
  decideMessage, decidePost, dropPostVideo, forumStaffError, getForum, getForumSpace, getWriter, postAsWcf, replyAsWcf, saveForumSettings, saveGroup, setCoach, staffPostPhotoUrl,
  staffPostVideoUrl,
} from "../lib/forum-api";
import { LinkCaution } from "../components/LinkCaution";
import { DayTable } from "../components/LiftViews";
import { FoundEmail, PersonFind, whyFound } from "../components/PersonFind";
import { PostGift, PostTitle } from "../components/PostFeature";
import { PageTabs } from "../components/PageTabs";
import { PersonLink, Section } from "../components/Section";
import { MediaTile } from "../components/SponsorGallery";
import { WcfPostForm } from "../components/WcfPostForm";

/**
 * Member community (staff), in two rows of tabs with one block to a tab, like Systems & Governance (Seth, Dec 28 2026):
 * Posts, for moderators, and Setup. A tab's number is what needs a moderator. The blocks are the posts waiting for a moderator, private messages somebody reported, every space, the
 * topics and groups alumni choose from, the class coaches, and WCF's settings. Posts from WCF (a spotlight, something someone
 * earned, how a dog should do a thing) are written in the "From WCF" and "The standard" spaces (Seth and A.J., Dec 24 2026).
 *
 * A private message is here only because one of its two people reported it, with the few before it. There is no way to
 * open or search the rest, and members are told exactly this before they write one (src/lib/messages.ts).
 *
 * Who moderates is the Community moderator role (given on Staff access), never a name in code. How a worrying post is
 * handled is a set of switches a super admin changes here. Both were still open with A.J. when this was built
 * (Dec 23 2026), so nothing on this page states a promise: a watch phrase only puts a post in front of a person.
 */
export function CommunityReviewPage({ tab: asked }: { tab: ForumTab }) {
  const [d, setD] = useState<ForumOverview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const load = useCallback(async () => {
    try {
      setD(await getForum());
      setErr(null);
    } catch (e) {
      setErr(forumStaffError(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // The button that was pressed often goes away with its post, so the result takes the focus.
  useEffect(() => { if (done) doneRef.current?.focus(); }, [done]);
  // What was just saved was said on the tab it happened on.
  useEffect(() => { setDone(null); }, [asked]);

  /** Runs one change. Gives back what went wrong, or null when it is done. */
  const act = async (work: () => Promise<string>): Promise<string | null> => {
    setDone(null);
    try {
      setDone(await work());
      await load();
      return null;
    } catch (e) {
      await load();
      return forumStaffError(e);
    }
  };

  const head = (
    <div className="page-head">
      <h1>Member community</h1>
      <p className="fresh">
        Where members in a class, and alumni, post, reply and message each other.
        {d && <> {d.settings.open ? "Open to members now." : "Closed to members now."}{d.moderators.length === 0 && " Nobody moderates."}</>}
        {d && <> Updated {timeOfDay(d.asOf)}. <button type="button" className="link-btn" onClick={() => { setDone(null); void load(); }}>Refresh</button></>}
      </p>
    </div>
  );
  if (!d) return <>{head}{err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>}</>;

  type Tab = { key: ForumTab; label: string; count?: number; has: boolean };
  const posts: Tab[] = [
    { key: "read", label: "To read", count: d.queue.length, has: d.moderator },
    { key: "messages", label: "Reported messages", count: d.messages.length, has: d.moderator && (d.settings.messages || d.messages.length > 0) },
    { key: "spaces", label: "Spaces", has: d.moderator },
  ];
  const setup: Tab[] = [
    { key: "now", label: "Where things stand", has: true },
    { key: "coaches", label: "Class coaches", has: d.moderator },
    { key: "topics", label: "Topics and groups", has: d.moderator },
    { key: "settings", label: "Settings", has: true },
  ];
  // A tab this person isn't offered opens the first one they are.
  const offered = [...posts, ...setup].filter((t) => t.has);
  const tab = (offered.find((t) => t.key === asked) ?? offered[0]).key;
  const row = (label: string, tabs: Tab[]) => tabs.some((t) => t.has) && (
    <>
      <h2>{label}</h2>
      <PageTabs label={label} tabs={tabs.filter((t) => t.has).map((t) => ({
        href: t.key === "read" ? "/member-community" : `/member-community?tab=${t.key}`, label: t.count ? `${t.label} (${t.count})` : t.label, on: t.key === tab,
      }))} />
    </>
  );
  // The other tabs stay on the page, hidden, so a half-written post or unsaved settings are still there on the way back.
  const panel = (key: ForumTab, body: ReactNode) => offered.some((t) => t.key === key) && <div hidden={key !== tab}>{body}</div>;

  return (
    <>
      {head}
      {err && <p className="error" role="alert">{err}</p>}
      {done && <p ref={doneRef} tabIndex={-1} className="notice-ok" role="status">{done}</p>}
      <div className="sys-tabs">{row("Posts", posts)}{row("Setup", setup)}</div>
      {!d.moderator && (
        <p className="notice-plain">You can change the settings, but you don&rsquo;t hold the Community moderator role, so members&rsquo; posts aren&rsquo;t shown to you.</p>
      )}
      {panel("read", <Queue d={d} act={act} />)}
      {panel("messages", <Reported messages={d.messages} act={act} />)}
      {panel("spaces", <Spaces spaces={d.spaces} topics={d.groups.filter((g) => g.kind === "topic" && g.active)} act={act} />)}
      {panel("now", <Standing d={d} />)}
      {panel("coaches", <Coaches coaches={d.coaches} act={act} />)}
      {panel("topics", <Groups groups={d.groups} act={act} />)}
      {panel("settings", d.canSet
        ? <SettingsForm key={`${d.changedOn ?? ""}:${d.moderators.length}`} d={d} onSaved={(next) => { setD(next); setDone("Settings saved."); }} />
        : <SettingsRead s={d.settings} />)}
    </>
  );
}

type Act = (work: () => Promise<string>) => Promise<string | null>;
const yesNo = (b: boolean) => (b ? "Yes" : "No");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const spaceName = (s: { kind: string; name?: string | null; space?: string | null }) => (isOnlyOne(s.kind) ? SPACE_NAMES[s.kind] : s.name ?? s.space ?? (s.kind === "class" ? "A class" : "A group"));

/** How things stand right now, in sentences. */
function Standing({ d }: { d: ForumOverview }) {
  const s = d.settings;
  const none = d.moderators.length === 0;
  return (
    <Section id="mc-standing" title="Where things stand">
      <ul className="forum-facts">
        <li>
          {s.open ? <><strong>Open.</strong> Members in a class, and alumni, can read their spaces.</> : <><strong>Closed.</strong> Members see &ldquo;The community isn&rsquo;t open yet&rdquo; and nothing else.</>}
        </li>
        <li>
          {none
            ? <><strong>Nobody moderates.</strong> Nobody holds the Community moderator role, so the community can&rsquo;t be opened and members can&rsquo;t post.</>
            : <><strong>Moderators ({d.moderators.length}):</strong> {d.moderators.join(", ")}.</>}{" "}
          A super admin gives and takes away the role. <a className="link-btn" href="/staff-access" onClick={onLink}>Open Staff access</a>
        </li>
        {s.open && <li>{s.posting && !none ? "Members can post and reply." : "Members can read but not post."}</li>}
        {s.open && s.board && <li>Members can post without their name on the No names board. Moderators can see who wrote a post there.</li>}
        {s.open && (
          <li>
            Classmates, and alumni, {s.messages && !none ? "can send each other private messages" : "can’t send private messages"}.{" "}
            {s.photos ? `A post can carry a photo${s.reviewPhotos || s.reviewFirst ? ", and a moderator sees it first" : ""}.` : "Posts can’t carry a photo."}{" "}
            {s.emailNotices ? "Members get an email when something is new for them." : "Nobody is emailed when something is new."}
          </li>
        )}
        <li>{d.builtIn ? "Nobody has saved the settings yet, so the built-in ones apply." : `Settings last changed${d.changedBy ? ` by ${d.changedBy}` : ""}${d.changedOn ? `, ${etTime(d.changedOn)}` : ""}.`}</li>
      </ul>
      <p className="hint">
        Nothing here watches the community for you. A post is read when a moderator opens this page. Watch phrases and members&rsquo; reports only decide which posts are under To read and which come first: they
        never replace reading the posts, and they say nothing certain about the person who wrote one.
      </p>
    </Section>
  );
}

// ── one post, with what a moderator can do ───────────────────────────────────

const STATUS: Record<StaffPost["status"], string> = { waiting: "Waiting", shown: "Showing", hidden: "Taken down", removed: "Taken back by its writer" };
const HELD: Record<NonNullable<StaffPost["heldFor"]>, string> = { review: "Every post is read first", watch: "Matched a watch phrase", reported: "Reported by members", photo: "Every photo is seen first", yes: "The person it’s about hasn’t said yes yet" };

function PostView({ p, act, context = true, children }: { p: StaffPost; act: Act; context?: boolean; children?: ReactNode }) {
  const [ask, setAsk] = useState(false);
  const [reason, setReason] = useState<HideReason | "">("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  // It went up by itself, matched a watch phrase, and no moderator has read it yet.
  const flagged = p.watch && p.status === "shown" && !p.decided;
  // Once someone has decided and nothing new has come in, there is nothing left to read first.
  const first = p.reports.some((r) => r.reason === "safety") || (p.watch && (p.status === "waiting" || flagged || p.reports.length > 0));
  const run = async (action: "show" | "hide") => {
    setBusy(true);
    setErr(null);
    const problem = await act(async () => {
      await decidePost(p.id, action, action === "hide" ? (reason as HideReason) : null);
      return action === "hide" ? `${p.ref} taken down. It no longer shows to members.` : p.status === "shown" ? `${p.ref} stays showing, and is off the list.` : `${p.ref} now shows to the space.`;
    });
    setBusy(false);
    if (problem) setErr(problem); else setAsk(false);
  };
  const unanswered = p.card !== null && p.card.answer !== null && p.card.answer !== "yes";
  const decidable = !p.own && p.status !== "removed" && !(unanswered && p.status === "hidden");
  return (
    <div className="forum-post">
      <p className="forum-meta">
        <span>{p.ref}</span>
        {context && <span>{spaceName(p)}</span>}
        {p.topic && <span>Topic: {p.topic}</span>}
        <span>{etTime(p.at)}</span>
        <span className="tag">{STATUS[p.status]}</span>
        {first && <span className="forum-flag">Read first</span>}
      </p>
      <p className="forum-by">
        {p.nameless ? <Writer p={p} /> : <strong>{p.author ? <PersonLink id={p.author.personId} name={p.author.name} /> : byNobody(p)}</strong>}
        {p.postedBy && <span className="muted"> (posted by {p.postedBy})</span>}
        {p.replyTo && <span className="muted"> replied</span>}
      </p>
      {context && p.replyTo && <p className="forum-context"><span className="sr-only">In reply to: </span>{p.replyTo.text ?? "A post that is no longer showing."}</p>}
      {(p.title || p.card) && <PostTitle p={{ title: p.title, feature: p.card?.feature ?? null, month: p.card?.month ?? null, dog: p.card?.dog ?? null, gift: null, who: p.card?.about?.name ?? null }} />}
      <p className="forum-text">{p.text}</p>
      {(p.author || p.nameless) && <LinkCaution text={p.title ? `${p.title}\n${p.text}` : p.text} staff />}
      <PostGift gift={p.card?.gift ?? null} />
      {p.card?.answer && <p className="notice-plain">{ANSWER[p.card.answer](p.card.about?.name ?? "The person it’s about")}</p>}
      {p.workout && <WorkoutOn w={p.workout} />}
      {p.card?.video && <VideoOn p={p} act={act} />}
      {p.picture && !p.card?.video && (
        <figure className="forum-figure">
          <img className="forum-photo" src={staffPostPhotoUrl(p.id)} alt={p.alt ?? "Photo with no description"} loading="lazy" decoding="async" />
          <figcaption className="hint">{p.alt ? <>Its writer describes it as: {p.alt}</> : "Its writer gave no description."}</figcaption>
        </figure>
      )}
      {(p.heldFor || p.watch || p.reports.length > 0 || p.decided) && (
        <ul className="forum-facts small">
          {p.status === "waiting" && p.heldFor && <li>Waiting because: {HELD[p.heldFor].toLowerCase()}.</li>}
          {p.watch && <li>It matched a watch phrase. That is a prompt to read it closely, not a finding about the person.</li>}
          {p.reports.map((r, i) => <li key={i}>A member reported it: &ldquo;{reportLabel(r.reason)}&rdquo;{r.at ? `, ${etTime(r.at)}` : ""}.</li>)}
          {p.decided && (
            <li>
              {p.decided.action === "hide" ? "Taken down" : "Shown"}{p.decided.by ? ` by ${p.decided.by}` : ""}{p.decided.on ? `, ${etTime(p.decided.on)}` : ""}
              {p.decided.reason ? `: ${HIDE_REASONS.find((h) => h.value === p.decided!.reason)?.label ?? ""}` : ""}.
            </li>
          )}
        </ul>
      )}
      {p.own && <p className="notice-plain">You wrote this as a participant, so another moderator decides on it.</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {decidable && !ask && (
        <div className="search-row">
          {p.status !== "shown" && !unanswered && <button type="button" className="btn-line" disabled={busy} onClick={() => void run("show")}>Show to the space<span className="sr-only">: {p.ref}</span></button>}
          {p.status === "shown" && (flagged || p.reports.length > 0) && <button type="button" className="btn-line" disabled={busy} onClick={() => void run("show")}>Leave it showing<span className="sr-only">: {p.ref}</span></button>}
          {p.status !== "hidden" && <button type="button" className="btn-line" disabled={busy} onClick={() => setAsk(true)}>Take down<span className="sr-only">: {p.ref}</span></button>}
          {children}
        </div>
      )}
      {decidable && ask && (
        <form className="notice-plain" onSubmit={(e: FormEvent) => { e.preventDefault(); if (reason) void run("hide"); }}>
          <WhyDown id={`${id}-why`} what={p.ref} kind="post" value={reason} onChange={setReason} />
          <div className="search-row">
            <button type="submit" className="btn-stop" disabled={busy || !reason}>{busy ? "Saving…" : "Take it down"}</button>
            <button type="button" className="link-btn" onClick={() => { setAsk(false); setErr(null); }}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Where a post about a person stands. Only their own yes shows it. */
const ANSWER: Record<"asked" | "yes" | "no", (name: string) => string> = {
  asked: (name) => `${name} has been asked and hasn’t answered yet. Nobody else in the community sees this until they say yes.`,
  yes: (name) => `${name} said yes to this post. They can take that back at any time.`,
  no: (name) => `${name} said no, or took their yes back. This post can’t be shown.`,
};

/** The video on a post from WCF, and taking it off. */
function VideoOn({ p, act }: { p: StaffPost; act: Act }) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const drop = async () => {
    setBusy(true);
    setErr(null);
    const problem = await act(async () => { await dropPostVideo(p.id); return `The video is off ${p.ref}. Its first picture stays on the post.`; });
    setBusy(false);
    // When it didn't work the video is still on the post, so say so and leave the question open.
    if (problem) setErr(problem); else setAsk(false);
  };
  return (
    <div className="forum-video">
      <MediaTile m={{ key: p.id, kind: "video", caption: p.alt ?? "Video", on: null, picture: staffPostPhotoUrl(p.id), video: staffPostVideoUrl(p.id) }} />
      {err && <p className="error" role="alert">{err}</p>}
      {ask ? (
        <div className="search-row">
          <button type="button" className="btn-stop" disabled={busy} onClick={() => void drop()}>{busy ? "Taking it off…" : "Yes, delete the video"}</button>
          <button type="button" className="link-btn" onClick={() => { setAsk(false); setErr(null); }}>Keep it</button>
        </div>
      ) : <button type="button" className="link-btn" onClick={() => setAsk(true)}>Delete the video<span className="sr-only"> on {p.ref}</span></button>}
    </div>
  );
}

/** A post on the board: the name shows once a moderator asks for it, and the activity log keeps that they did. */
function Writer({ p }: { p: StaffPost }) {
  const [author, setAuthor] = useState<StaffPost["author"] | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (author !== undefined) ref.current?.focus(); }, [author]);
  const look = async () => {
    setBusy(true);
    setErr(null);
    try {
      setAuthor((await getWriter(p.id)).author);
    } catch (e) {
      setErr(forumStaffError(e));
    }
    setBusy(false);
  };
  if (author !== undefined) {
    return <strong ref={ref} tabIndex={-1}>{author ? <>Written by <PersonLink id={author.personId} name={author.name} /></> : "Its writer’s record has been deleted"}</strong>;
  }
  return (
    <>
      <strong>Posted without a name</strong>{" "}
      {!p.own && <button type="button" className="link-btn" disabled={busy} onClick={() => void look()}>{busy ? "Loading…" : "Show who wrote it"}<span className="sr-only">: {p.ref}</span></button>}
      {err && <span className="error" role="alert">{err}</span>}
    </>
  );
}

/** The workout its writer put on it: its name and notes are their words too, so a moderator reads all of it. */
const WorkoutOn = ({ w }: { w: BuiltWorkout }) => (
  <div className="shared-workout">
    <p><strong>Workout: {w.title}</strong></p>
    <DayTable day={asDay(w)} caption={`The workout ${w.title}`} />
  </div>
);

/** The reason for taking a post or a message down. */
function WhyDown({ id, what, kind, value, onChange }: { id: string; what: string; kind: "post" | "message"; value: HideReason | ""; onChange: (r: HideReason | "") => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>Why are you taking {what} down?</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as HideReason | "")}>
        <option value="">Choose a reason</option>
        {HIDE_REASONS.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}
      </select>
      <p className="hint">Staff see the reason. Its writer is told only that WCF took the {kind} down. Taking it down doesn&rsquo;t contact anyone: if you are worried about the person, follow WCF&rsquo;s safety steps as well.</p>
    </div>
  );
}

function Queue({ d, act }: { d: ForumOverview; act: Act }) {
  return (
    <Section id="mc-queue" title="For a moderator to read" count={d.queue.length} hint="Posts that matched a watch phrase, posts that members reported, and any that aren't showing yet. Safety reports and watch-phrase matches come first, then the oldest. Each stays here until a moderator leaves it up or takes it down.">
      {d.queue.length === 0 && <p className="empty">Nothing to read.</p>}
      <ol className="forum-queue">
        {d.queue.map((p) => <li key={p.id}><PostView p={p} act={act} /></li>)}
      </ol>
      {d.own > 0 && <p className="hint">{plural(d.own, "post")} you wrote as a participant {d.own === 1 ? "is" : "are"} left out of this list: another moderator reads {d.own === 1 ? "it" : "them"}.</p>}
    </Section>
  );
}

// ── private messages somebody reported ───────────────────────────────────────

const nameOf = (l: StaffMessageLine) => (l.from ? <PersonLink id={l.from.personId} name={l.from.name} /> : "A member");

function Reported({ messages, act }: { messages: StaffMessage[]; act: Act }) {
  return (
    <Section id="mc-messages" title="Reported private messages" count={messages.length}
      hint={`Two members wrote these to each other, and one of them reported it. You see the reported message and up to ${REPORT_CONTEXT} before it, and nothing else they wrote: members are told this before they send one. Each time these show to you is noted in the activity log.`}>
      {messages.length === 0 && <p className="empty">Nobody has reported a message.</p>}
      <ol className="forum-queue">
        {messages.map((m) => <li key={m.id}><ReportedMessage m={m} act={act} /></li>)}
      </ol>
    </Section>
  );
}

function ReportedMessage({ m, act }: { m: StaffMessage; act: Act }) {
  const [ask, setAsk] = useState(false);
  const [reason, setReason] = useState<HideReason | "">("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  const run = async (action: "leave" | "hide") => {
    setBusy(true);
    setErr(null);
    const problem = await act(async () => {
      await decideMessage(m.id, action, action === "hide" ? (reason as HideReason) : null);
      return action === "hide" ? `${m.ref} taken down. The person it was sent to no longer sees it.` : `${m.ref} left as it is, and its report is closed.`;
    });
    setBusy(false);
    if (problem) setErr(problem);
  };
  return (
    <div className="forum-post">
      <p className="forum-meta">
        <span>{m.ref}</span><span>{etTime(m.at)}</span>
        {m.status !== "shown" && <span className="tag">{STATUS[m.status]}</span>}
        {m.reports.some((r) => r.reason === "safety") && <span className="forum-flag">Read first</span>}
      </p>
      {m.before.length > 0 && (
        <ol className="forum-before" aria-label="The messages before it">
          {m.before.map((l, i) => <li key={i}><strong>{nameOf(l)}</strong> <span className="muted">{etTime(l.at)}{l.status === "removed" ? ", taken back" : l.status === "hidden" ? ", taken down" : ""}</span><p className="forum-text">{l.text}</p>{l.workout && <WorkoutOn w={l.workout} />}</li>)}
        </ol>
      )}
      <p className="forum-by"><strong>{nameOf(m)}</strong><span className="muted"> wrote the reported message</span></p>
      <p className="forum-text">{m.text}</p>
      <LinkCaution text={m.text} staff />
      {m.workout && <WorkoutOn w={m.workout} />}
      <ul className="forum-facts small">
        {m.reports.map((r, i) => <li key={i}>The other person reported it: &ldquo;{reportLabel(r.reason)}&rdquo;{r.at ? `, ${etTime(r.at)}` : ""}.</li>)}
      </ul>
      {err && <p className="error" role="alert">{err}</p>}
      {!ask && (
        <div className="search-row">
          <button type="button" className="btn-line" disabled={busy} onClick={() => void run("leave")}>Leave it as it is<span className="sr-only">: {m.ref}</span></button>
          {m.status === "shown" && <button type="button" className="btn-line" disabled={busy} onClick={() => setAsk(true)}>Take down<span className="sr-only">: {m.ref}</span></button>}
        </div>
      )}
      {ask && (
        <form className="notice-plain" onSubmit={(e: FormEvent) => { e.preventDefault(); if (reason) void run("hide"); }}>
          <WhyDown id={`${id}-why`} what={m.ref} kind="message" value={reason} onChange={setReason} />
          <div className="search-row">
            <button type="submit" className="btn-stop" disabled={busy || !reason}>{busy ? "Saving…" : "Take it down"}</button>
            <button type="button" className="link-btn" onClick={() => { setAsk(false); setErr(null); }}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}

// ── class coaches ────────────────────────────────────────────────────────────

function Coaches({ coaches, act }: { coaches: Coach[]; act: Act }) {
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (p: { id: string; name: string }, on: boolean) => {
    setBusy(true);
    const problem = await act(async () => {
      await setCoach(p.id, on);
      return on ? `${p.name} is a class coach. They show to members once they choose to be open to contact, on their Alumni or Community page.` : `${p.name} is no longer a class coach.`;
    });
    setBusy(false);
    setErr(problem);
    if (!problem) setAdding(false);
  };
  return (
    <Section id="mc-coaches" title="Class coaches" count={coaches.length} hint="Members see a coach first in the list of people open to contact. Naming someone here doesn't list them: each coach switches that on, and members reach them by private message only.">
      {err && <p className="error" role="alert">{err}</p>}
      {coaches.length === 0 && <p className="empty">No coaches yet.</p>}
      <ul className="rows act-end">
        {coaches.map((c) => (
          <li key={c.personId}>
            <strong><PersonLink id={c.personId} name={c.name} /></strong>
            <span className="row-meta">{c.listed ? "Open to contact" : "Hasn’t chosen to be open to contact"}</span>
            <button type="button" className="btn-line rec" disabled={busy} onClick={() => void run({ id: c.personId, name: c.name }, false)}>Take off<span className="sr-only"> {c.name}</span></button>
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="forum-write">
          <PersonFind id="mc-coach-find" label="Find the coach" named="Find a class coach" none="They need to be in a class, or to have finished one.">
            {(p, shown, q) => <><span className="open-who">{shown}<FoundEmail p={p} q={q} /><span className="row-meta">{[whyFound(p), p.place, p.status].filter(Boolean).join(" · ")}</span></span><button type="button" className="btn-line rec" disabled={busy} aria-label={`Make ${p.name} a coach`} onClick={() => void run(p, true)}>Make a coach</button></>}
          </PersonFind>
          <p><button type="button" className="link-btn" onClick={() => setAdding(false)}>Cancel</button></p>
        </div>
      ) : <p><button type="button" className="btn-line" onClick={() => setAdding(true)}>Name a coach</button></p>}
    </Section>
  );
}

// ── topics and groups ────────────────────────────────────────────────────────

const KIND: Record<StaffGroup["kind"], { one: string; many: string; about: string }> = {
  topic: { one: "topic", many: "Topics", about: "A label alumni can put on a post in their space, so others can show just that topic." },
  group: { one: "group", many: "Groups", about: "A space of its own that any of the alumni can join or leave. Only the alumni in it, and WCF staff, can read it." },
};

function Groups({ groups, act }: { groups: StaffGroup[]; act: Act }) {
  return (
    <Section id="mc-groups" title="Topics and groups" hint="For alumni. Closing one hides it from members and keeps everything in it, and you can open it again.">
      {(["topic", "group"] as const).map((kind) => <GroupList key={kind} kind={kind} groups={groups.filter((g) => g.kind === kind)} act={act} />)}
    </Section>
  );
}

function GroupList({ kind, groups, act }: { kind: StaffGroup["kind"]; groups: StaffGroup[]; act: Act }) {
  const [form, setForm] = useState<StaffGroup | "new" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const words = KIND[kind];
  const flip = async (g: StaffGroup) => {
    setBusy(true);
    setErr(await act(async () => {
      await saveGroup({ ...g, active: !g.active });
      return g.active ? `${g.name} is closed. Members no longer see it.` : `${g.name} is open again.`;
    }));
    setBusy(false);
  };
  return (
    <div className="forum-kind">
      <h3 className="sub-h">{words.many}</h3>
      <p className="hint">{words.about}</p>
      {err && <p className="error" role="alert">{err}</p>}
      {groups.length === 0 && <p className="empty">None yet.</p>}
      <ul className="rows act-end">
        {groups.map((g) => (
          <li key={g.id}>
            <strong>{g.name}</strong>
            {!g.active && <span className="tag">Closed</span>}
            <span className="row-meta">{plural(g.posts, "post")}{kind === "group" && `, ${plural(g.members, "member")}`}</span>
            {g.about && <p className="row-note">{g.about}</p>}
            <button type="button" className="btn-line rec" onClick={() => setForm(form !== "new" && form?.id === g.id ? null : g)} aria-expanded={form !== "new" && form?.id === g.id}>Change<span className="sr-only"> {g.name}</span></button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => void flip(g)}>{g.active ? "Close" : "Open again"}<span className="sr-only"> {g.name}</span></button>
            {form !== "new" && form?.id === g.id && <GroupForm kind={kind} g={g} act={act} onClose={() => setForm(null)} />}
          </li>
        ))}
      </ul>
      {form === "new" ? <GroupForm kind={kind} g={null} act={act} onClose={() => setForm(null)} /> : <p><button type="button" className="btn-line" onClick={() => setForm("new")}>Add a {words.one}</button></p>}
    </div>
  );
}

function GroupForm({ kind, g, act, onClose }: { kind: StaffGroup["kind"]; g: StaffGroup | null; act: Act; onClose: () => void }) {
  const id = useId();
  const [name, setName] = useState(g?.name ?? "");
  const [about, setAbout] = useState(g?.about ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const problem = await act(async () => {
      await saveGroup({ id: g?.id ?? null, kind, name: name.trim(), about: about.trim() || null, active: g?.active ?? true });
      return g ? `${name.trim()} saved.` : `${name.trim()} added. Alumni can see it now.`;
    });
    setBusy(false);
    if (problem) setErr(problem); else onClose();
  };
  return (
    <form className="notice-plain row-form forum-group-form" onSubmit={(e) => void save(e)}>
      <div className="field">
        <label htmlFor={`${id}-n`}>Name of the {KIND[kind].one}</label>
        <input id={`${id}-n`} type="text" required maxLength={GROUP_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-a`}>What it&rsquo;s about (optional)</label>
        <input id={`${id}-a`} type="text" maxLength={ABOUT_MAX} value={about} onChange={(e) => setAbout(e.target.value)} />
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="search-row">
        <button type="submit" className="btn-line" disabled={busy || !name.trim()}>{busy ? "Saving…" : g ? "Save" : `Add the ${KIND[kind].one}`}</button>
        <button type="button" className="link-btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

// ── the spaces ───────────────────────────────────────────────────────────────

const keyOf = (s: SpaceKey) => `${s.kind}:${s.cohortId ?? s.groupId ?? ""}`;

function Spaces({ spaces, topics, act }: { spaces: StaffSpace[]; topics: StaffGroup[]; act: Act }) {
  const [open, setOpen] = useState<SpaceKey | null>(null);
  return (
    <Section id="mc-spaces" title="Spaces" count={spaces.length} hint="Open a space to read everything in it, whatever its status, and to post as WCF. Only WCF writes in From WCF (a spotlight, something someone earned, news) and The standard (how a dog should do each thing). Members see those two once something is in them.">
      {spaces.length === 0 && <p className="empty">No spaces yet. A class gets its space when it is set up in Salesforce.</p>}
      <table className="dtable">
        <thead><tr><th scope="col">Space</th><th scope="col">Posts</th><th scope="col">Last post</th><th scope="col"><span className="sr-only">Open</span></th></tr></thead>
        <tbody>
          {spaces.map((s) => {
            const on = open !== null && keyOf(open) === keyOf(s);
            return (
              <tr key={keyOf(s)}>
                <th scope="row" data-label="Space">{spaceName(s)}</th>
                <td data-label="Posts">{s.posts}</td>
                <td data-label="Last post">{s.lastPostOn ? etTime(s.lastPostOn) : <span className="muted">None yet</span>}</td>
                <td data-label="Open">
                  <button type="button" className="link-btn" aria-expanded={on} onClick={() => setOpen(on ? null : { kind: s.kind, cohortId: s.cohortId, groupId: s.groupId })}>
                    {on ? "Close" : "Open"}<span className="sr-only"> {spaceName(s)}</span>
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {open && <SpaceView key={keyOf(open)} space={open} topics={open.kind === "graduates" ? topics : []} act={act} />}
    </Section>
  );
}

function SpaceView({ space, topics, act }: { space: SpaceKey; topics: StaffGroup[]; act: Act }) {
  const [d, setD] = useState<StaffSpaceData | null>(null);
  const [threads, setThreads] = useState<StaffThread[]>([]);
  const [more, setMore] = useState<StaffCursor | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headRef = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async (before: StaffCursor | null) => {
    setBusy(true);
    try {
      const next = await getForumSpace(space, before);
      setD(next);
      setThreads((old) => (before ? [...old, ...next.threads.filter((t) => !old.some((o) => o.id === t.id))] : next.threads));
      setMore(next.more);
      setErr(null);
    } catch (e) {
      setErr(forumStaffError(e));
    } finally {
      setBusy(false);
    }
  }, [space]);
  useEffect(() => { void load(null); }, [load]);
  useEffect(() => { if (d) headRef.current?.focus(); /* once, when the space first shows */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d === null]);
  // After any change here, read the space again from the top so every status is current.
  const here: Act = async (work) => {
    const problem = await act(work);
    await load(null);
    return problem;
  };
  const name = d ? spaceName(d.space) : "";
  return (
    <div className="forum-space">
      {!d && !err && <p className="empty">Loading…</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {d && (
        <>
          <h3 ref={headRef} tabIndex={-1}>{name}</h3>
          <WcfPostForm space={space} name={name} topics={topics} send={(p, onProgress, signal) => here(async () => {
              await postAsWcf(space, p, onProgress, signal);
              return p.extras.about ? "Sent to the person it’s about. It shows to members once they say yes." : `Posted to ${name} as Warriors Choice Foundation.`;
            })} />
          {threads.length === 0 && <p className="empty">Nothing has been posted here yet.</p>}
          <ol className="forum-threads">
            {threads.map((t) => (
              <li key={t.id}>
                <article className="forum-thread" aria-label={`Thread ${t.ref}`}>
                  <PostView p={t} act={here} context={false} />
                  {answerable(t) && <ReplyBox to={t} act={here} />}
                  <Answers rows={branches(t.replies, (r) => r.id, (r) => r.replyTo?.id ?? null)} level={1} act={here} open={answerable(t)} />
                </article>
              </li>
            ))}
          </ol>
          {more && <p><button type="button" className="btn-line" disabled={busy} onClick={() => void load(more)}>{busy ? "Loading…" : "Show older posts"}</button></p>}
        </>
      )}
    </div>
  );
}

/** WCF can answer a post, or a reply under one, while it shows. */
const answerable = (p: StaffPost): boolean => p.status === "shown" && !isWcfOnly(p.kind) && !p.card?.answer;

/** Replies as members see them, each under what it answers. */
function Answers({ rows, level, act, open }: { rows: Branch<StaffPost>[]; level: number; act: Act; open: boolean }) {
  if (rows.length === 0) return null;
  return (
    <ol className={level > 3 ? "forum-replies is-flat" : level === 3 ? "forum-replies is-deep" : "forum-replies"} aria-label={level === 1 ? "Replies" : "Answers to this reply"}>
      {rows.map((b) => (
        <li key={b.reply.id}>
          <PostView p={b.reply} act={act} context={false} />
          {open && answerable(b.reply) && <ReplyBox to={b.reply} act={act} />}
          <Answers rows={b.answers} level={level + 1} act={act} open={open} />
        </li>
      ))}
    </ol>
  );
}

function ReplyBox({ to, act }: { to: StaffPost; act: Act }) {
  const [on, setOn] = useState(false);
  if (!on) return <p className="forum-actions"><button type="button" className="link-btn" onClick={() => setOn(true)}>Reply as WCF<span className="sr-only"> to {to.ref}</span></button></p>;
  return <Say label={`Reply to ${to.ref} as WCF`} max={REPLY_MAX} button="Reply as WCF" send={(text) => act(async () => { await replyAsWcf(to.id, text); return `Replied to ${to.ref} as Warriors Choice Foundation.`; })} onClose={() => setOn(false)} />;
}

/** A box for WCF's own words. Members see them as "Warriors Choice Foundation", never a staff name. */
function Say({ label, max, button, send, onClose }: { label: string; max: number; button: string; send: (text: string) => Promise<string | null>; onClose?: () => void }) {
  const id = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const left = max - text.trim().length;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || left < 0) return;
    setBusy(true);
    setErr(null);
    const problem = await send(text);
    setBusy(false);
    if (problem) return setErr(problem);
    setText("");
    onClose?.();
  };
  return (
    <form className="forum-write" onSubmit={(e) => void submit(e)}>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea id={id} rows={3} value={text} aria-describedby={`${id}-n`} onChange={(e) => setText(e.target.value)} />
        <p className="hint" id={`${id}-n`}>
          {left >= 0 ? `${left.toLocaleString("en-US")} characters left.` : `${(-left).toLocaleString("en-US")} characters too long.`} Members see &ldquo;Warriors Choice Foundation&rdquo;, not your name. It shows right away.
        </p>
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      <div className="search-row">
        <button type="submit" className="btn-line" disabled={busy || !text.trim() || left < 0}>{busy ? "Sending…" : button}</button>
        {onClose && <button type="button" className="link-btn" onClick={onClose}>Cancel</button>}
      </div>
    </form>
  );
}

// ── settings ─────────────────────────────────────────────────────────────────

const SWITCHES: { key: (typeof SETTING_FLAGS)[number]; label: string; hint: string }[] = [
  { key: "open", label: "The community is open to members", hint: "Off: members see “The community isn’t open yet” and nothing else. It can only be on while someone holds the Community moderator role." },
  { key: "posting", label: "Members can post and reply", hint: "Off: members can read but not post. Use it when nobody can read new posts for a while." },
  { key: "reviewFirst", label: "A moderator reads every post before it shows", hint: "On: every post and reply waits on this page until a moderator shows it. Off: posts show right away, except the ones the next switch holds." },
  { key: "holdWatched", label: "Hold a post that matches a watch phrase", hint: "On: the post waits for a moderator even when other posts show right away, and comes first in the list. Off: it shows right away like any other post, and is first on the list here until a moderator leaves it up or takes it down." },
  { key: "supportNote", label: "Show the support note after a post that matches a watch phrase", hint: "Its writer sees a short note with 988 press 1, text 838255 and 911, and how to ask WCF for a call. The note never says why it showed, and promises nothing. It shows after a private message the same way." },
  { key: "messages", label: "Classmates, and alumni, can send each other private messages", hint: "Each person reads how messages work and turns them on first. No moderator sees a message unless one of the two people reports it, so watch phrases never bring one here. Off: nobody can read or write messages, and nothing is deleted." },
  { key: "photos", label: "A post can carry a photo", hint: "Off: no new photos. The ones already posted still show." },
  { key: "reviewPhotos", label: "A moderator sees every photo before it shows", hint: "On: a post with a photo waits on this page even when other posts show right away. Off: it shows right away. Watch phrases can’t read what is in a photo, only its description." },
  { key: "emailNotices", label: "Email members when something is new for them", hint: "At most one until they have been back, between 9 AM and 8 PM Eastern. It says only that something is new in their WCF account. Each member can switch it off on their Community page." },
  { key: "board", label: "Members can post without their name", hint: "On: everyone in a class and all alumni share one more space, No names. Other members see the words and the day, never who wrote them. Moderators can show who wrote a post, and each look is noted in the activity log. Every other setting here applies to it too. Off: members don’t see the space, and nothing in it is deleted." },
];

function SettingsRead({ s }: { s: ForumSettings }) {
  return (
    <Section id="mc-settings" title="Settings" hint="Only a super admin changes these.">
      <ul className="forum-facts">
        {SWITCHES.map((x) => <li key={x.key}>{x.label}: <strong>{yesNo(s[x.key])}</strong></li>)}
        <li>Reports from different members before a showing post waits again: <strong>{s.reportsToHide === 0 ? "reports never hide a post" : s.reportsToHide}</strong></li>
        <li>Watch phrases: <strong>{s.watchPhrases.length}</strong></li>
      </ul>
    </Section>
  );
}

function SettingsForm({ d, onSaved }: { d: ForumOverview; onSaved: (next: ForumOverview) => void }) {
  const [s, setS] = useState<ForumSettings>(d.settings);
  const [phrases, setPhrases] = useState(d.settings.watchPhrases.join("\n"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  const none = d.moderators.length === 0;
  const lines = phrases.split("\n").map((l) => l.trim()).filter(Boolean);
  const bad = lines.filter((l) => !cleanPhrase(l));
  const cleaned = [...new Set(lines.map((l) => cleanPhrase(l)).filter((l): l is string => l !== null))];
  const tooMany = cleaned.length > PHRASES_MAX;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (bad.length || tooMany) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await saveForumSettings({ ...s, watchPhrases: cleaned });
      onSaved(r.data);
    } catch (x) {
      setErr(forumStaffError(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id="mc-settings" title="Settings" hint="Only a super admin changes these. They take effect as soon as you save.">
      {d.builtIn && (
        <p className="notice-plain">
          These are the built-in settings: closed, and once open, posts show right away. Who moderates, and how a worrying post is handled, are WCF&rsquo;s decisions. Set them here once they are made, before the community opens.
        </p>
      )}
      <form className="forum-settings" onSubmit={(e) => void save(e)}>
        {SWITCHES.map((x) => {
          const locked = x.key === "open" && none && !s.open;
          return (
            <label key={x.key} className="check" htmlFor={`${id}-${x.key}`}>
              <input id={`${id}-${x.key}`} type="checkbox" checked={s[x.key]} disabled={locked} aria-describedby={`${id}-${x.key}-h`} onChange={(e) => setS({ ...s, [x.key]: e.target.checked })} />
              <span><strong>{x.label}</strong><span className="hint check-hint" id={`${id}-${x.key}-h`}>{x.hint}{locked ? " Nobody holds the role now, so this stays off." : ""}</span></span>
            </label>
          );
        })}
        <div className="field">
          <label htmlFor={`${id}-n`}>Reports before a showing post waits for a moderator again</label>
          <select id={`${id}-n`} value={s.reportsToHide} aria-describedby={`${id}-n-h`} onChange={(e) => setS({ ...s, reportsToHide: Number(e.target.value) })}>
            <option value={0}>Reports never hide a post</option>
            {Array.from({ length: REPORTS_TO_HIDE_MAX }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? "1 report" : `${n} reports from different members`}</option>)}
          </select>
          <p className="hint" id={`${id}-n-h`}>Every report shows in the waiting list either way. This only decides whether the post stops showing to members until a moderator has read it.</p>
        </div>
        <div className="field">
          <label htmlFor={`${id}-p`}>Watch phrases, one on each line</label>
          <textarea id={`${id}-p`} rows={8} value={phrases} spellCheck={false} aria-describedby={`${id}-p-h`} onChange={(e) => setPhrases(e.target.value)} />
          <p className="hint" id={`${id}-p-h`}>
            {plural(cleaned.length, "phrase")} (up to {PHRASES_MAX}). Capitals and punctuation don&rsquo;t matter, and only whole words count. A match only puts the post in front of a moderator sooner: it
            is not a finding about the person, it misses plenty, and it doesn&rsquo;t replace reading the posts. Members never see this list.
          </p>
          {bad.length > 0 && <p className="error" role="alert">Each phrase needs 2 to 80 letters or numbers. Fix: {bad.slice(0, 3).map((b) => `“${b.slice(0, 40)}”`).join(", ")}{bad.length > 3 ? " and more" : ""}.</p>}
          {tooMany && <p className="error" role="alert">That is more than {PHRASES_MAX} phrases.</p>}
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <p><button type="submit" className="btn-red" disabled={busy || bad.length > 0 || tooMany}>{busy ? "Saving…" : "Save settings"}</button></p>
      </form>
    </Section>
  );
}
