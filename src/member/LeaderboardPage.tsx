import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useFirst } from "../components/FirstRows";
import { Icon } from "../components/Icon";
import { Careful } from "../components/LiftViews";
import { ApiError } from "../lib/api";
import { todayEt } from "../lib/format";
import {
  BACK_REASONS, EVENT_GROUPS, LEADER_BACK_DAYS, LEADER_EVENTS, LEADER_LISTS, LEADER_REFUSALS, LEADER_TERMS, PROOF_VIDEO_BYTES, SHOW_FULL, TEST_NOTE, backReason, clock, eventOf, isLeaderRefusal, markOk, markText, resultsHref, resultsOf, sendHref,
  type LeaderBoard, type LeaderEvent, type LeaderList, type LeaderRow, type MemberLeaders, type MyResult, type ResultInput,
} from "../lib/leaderboard";
import { cleanVideo } from "../lib/mp4";
import { onLink, restate } from "../lib/router";
import { MY_PHOTO_URL, leaderVideoUrl, memberApi, memberError, peerPhotoUrl } from "./api";
import { Avatar, Check, Message, OutLink, Wrong, fullDate, longDay, useAction, useMemberRead, wrongProps } from "./parts";
import { wholeJpeg } from "./photo-crop";
import { guessType } from "./upload";

const MB = PROOF_VIDEO_BYTES / 1024 / 1024;
const VIDEO_NO = "That video can't be used. Choose an MP4 or MOV video. On an iPhone, Settings, Camera, Formats, Most Compatible records one that works.";
const VIDEO_BIG = `That video is over ${MB} MB. Trim it to the lift or the finish, and try again.`;

function leaderError(e: unknown): string {
  if (e instanceof DOMException && e.name === "AbortError") return "Stopped. Nothing was sent.";
  if (e instanceof ApiError) {
    if (isLeaderRefusal(e.code)) return LEADER_REFUSALS[e.code];
    if (e.code === "bad_details") return `Check your result and the day. It has to be from the last ${LEADER_BACK_DAYS} days.`;
    if (e.code === "changed") return "The words above the button just changed. Reload the page and read them first.";
    if (e.code === "bad_video") return VIDEO_NO;
    if (e.code === "video_too_big") return VIDEO_BIG;
    if (e.code === "show_full") return SHOW_FULL;
    if (e.code === "bad_file") return "That picture can't be used. Choose a JPG or PNG photo.";
    if (e.code === "storage_full") return "Proof can't be sent right now. WCF knows and is working on it. Try again another day.";
  }
  return memberError(e);
}

type Read = ReturnType<typeof useMemberRead<MemberLeaders>>;

/**
 * One leaderboard for every member, in a program or not (Seth, Dec 24 2026). Nothing shows to anyone else until WCF has seen the proof and approved it. It never reads the workout log.
 * who: one person's results page instead (Seth and A.J., Dec 24 2026), with the videos they chose to show.
 * send: the page to send a result for that event (Seth, Dec 31 2026). All three share one read, and the exercise and list last picked.
 */
export function LeaderboardPage({ tabs, who, send, onEnd }: { tabs: ReactNode; who?: string; send?: string; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.leaders, onEnd);
  const [key, setKey] = useState(eventOf(send)?.key ?? LEADER_EVENTS[0]!.key), [list, setList] = useState<LeaderList | null>(null);
  useEffect(() => { if (eventOf(send)) setKey(send!); }, [send]);
  // WCF may have approved a result since the last page here opened, so the board and the send page read again. Not a results page: a video may be playing there.
  const page = who !== undefined ? "results" : send !== undefined ? "send" : "board", before = useRef(page), again = r.retry;
  useEffect(() => {
    if (before.current !== page && page !== "results") again();
    before.current = page;
  }, [page]);
  if (who !== undefined) return <Results key={who} who={who} r={r} />;
  if (send !== undefined) return <SendPage e={eventOf(send) ?? eventOf(key)!} list={list} r={r} />;
  return <>{tabs}<Leaders e={eventOf(key)!} list={list} onEvent={setKey} onList={setList} r={r} /></>;
}

/** What stands in for a page that has nothing to show yet. */
const NotYet = ({ r }: { r: Read }) => (r.problem === "off" ? <p className="notice-plain">This page isn&rsquo;t open yet.</p>
  : r.problem ? <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p> : <p className="empty">Loading…</p>);

/** What to be on the leaderboard for. */
function EventPick({ label, value, onPick }: { label: string; value: string; onPick: (key: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(x) => onPick(x.target.value)}>
        {EVENT_GROUPS.map((g) => <optgroup key={g} label={g}>{LEADER_EVENTS.filter((x) => x.group === g).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</optgroup>)}
      </select>
    </div>
  );
}

/** What just happened, and the page moves to it. */
function Said({ text }: { text: string | null }) {
  const box = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (text) box.current?.focus(); }, [text]);
  return text ? <p ref={box} tabIndex={-1} className="notice-ok" role="status">{text}</p> : null;
}

function Results({ who, r }: { who: string; r: Read }) {
  const all = r.data ? resultsOf(r.data.boards, who) : [], p = all[0];
  if (!r.data) return <><h1>Results</h1><NotYet r={r} /></>;
  if (!p) return <><h1>No results here</h1><p>This person has nothing on the leaderboard right now.</p></>;
  return (
    <>
      <div className="lead-person">
        <Avatar name={p.name} src={p.me ? MY_PHOTO_URL : p.photo && peerPhotoUrl(p.photo)} />
        <h1>{p.me ? "Your results" : `${p.name}’s results`}</h1>
      </div>
      <p className="lede-sub">{p.me ? "This is your page as other members see it." : "Results on the leaderboard. WCF checked proof of every one."}</p>
      <ul className="lead-results">{all.map((x) => <Shown key={x.event} x={x} />)}</ul>
    </>
  );
}

/** One result on that page. Nothing of the video loads until someone presses the button. */
function Shown({ x }: { x: LeaderRow & { event: string; list: LeaderList } }) {
  const [open, setOpen] = useState(false), [broken, setBroken] = useState(false), e = eventOf(x.event)!;
  return (
    <li className="panel">
      <h2>{e.label}</h2>
      <p className="lead-big">{markText(e, x.mark)}</p>
      <p className="sent-meta">Place {x.place}, {x.list.toLowerCase()} · {longDay(x.date)}</p>
      {x.video && !open && <button type="button" className="btn-line" onClick={() => setOpen(true)}>Watch the video<span className="sr-only">: {e.label}</span></button>}
      {x.video && open && (broken ? <p className="error" role="alert">This video won&rsquo;t play here. {x.name} may have just stopped showing it.</p>
        : <video className="lead-proof" src={leaderVideoUrl(x.video)} controls autoPlay playsInline aria-label={`${x.name}, ${e.label}, ${markText(e, x.mark)}`} onError={() => setBroken(true)} />)}
    </li>
  );
}

function Leaders({ e, list, onEvent, onList, r }: { e: LeaderEvent; list: LeaderList | null; onEvent: (key: string) => void; onList: (l: LeaderList) => void; r: Read }) {
  const d = r.data, [said, setSaid] = useState<string | null>(null);
  if (!d) return <NotYet r={r} />;
  // The list they are on themselves comes first; before that, whichever they last picked.
  const on = list ?? d.mine[0]?.list ?? "Women";
  const mine = <Mine d={d} onDone={(text) => { setSaid(text); r.retry(); }} />;
  if (!d.open) return <><p className="notice-plain">{LEADER_REFUSALS.no_board}</p><Said text={said} />{d.mine.length > 0 && mine}</>;
  return (
    <>
      <p className="lede-sub">Best results from WCF members. Everyone with a WCF account can see them. WCF checks proof of every one before it goes up. Open a name to see all of that person&rsquo;s results.</p>
      <Said text={said} />
      <p><a className="btn-red" href={sendHref(e.key)} onClick={onLink}><Icon name="bars" />Send your result<span className="sr-only">: {e.label}</span></a></p>
      <div className="lead-pick">
        <EventPick label="Leaderboard" value={e.key} onPick={(k) => { onEvent(k); setSaid(null); }} />
        <div className="quick" role="group" aria-label="Which list">
          {LEADER_LISTS.map((l) => <button key={l} type="button" className="chip" aria-pressed={l === on} onClick={() => onList(l)}>{l}</button>)}
        </div>
      </div>
      <Board key={`${e.key}${on}`} e={e} list={on} board={d.boards.find((b) => b.event === e.key && b.list === on)} />
      <Rules e={e} />
      {mine}
    </>
  );
}

/** One result for one event: what counts, then the form. One that already waits for WCF stands in the form's place, because only one can. */
function SendPage({ e, list, r }: { e: LeaderEvent; list: LeaderList | null; r: Read }) {
  const d = r.data, [said, setSaid] = useState<string | null>(null), [sent, setSent] = useState(false);
  const top = <><h1>Send your result</h1><p className="lede-sub">For the WCF leaderboard. WCF staff look at your proof first, and nothing goes up until they approve it.</p></>;
  if (!d) return <>{top}<NotYet r={r} /></>;
  if (!d.open) return <><h1>Send your result</h1><p className="notice-plain">{LEADER_REFUSALS.no_board}</p></>;
  const own = d.mine.filter((m) => m.event === e.key), waits = own.find((m) => m.state === "waiting"), up = own.find((m) => m.state === "posted"), back = backReason(own);
  const say = (text: string, isSent: boolean) => { setSaid(text); setSent(isSent); r.retry(); };
  return (
    <>
      {top}
      <Said text={said} />
      <div className="lead-pick"><EventPick label="What did you do?" value={e.key} onPick={(k) => { setSaid(null); setSent(false); restate(sendHref(k)); }} /></div>
      {waits ? (
        <section className="panel" aria-labelledby="waits-h">
          <div className="panel-head"><h2 id="waits-h">Waiting for WCF</h2></div>
          <p>Only one result can wait for each of these. To send a different one now, remove this one first.</p>
          <ul className="sent"><Own m={waits} onDone={(text) => say(text, false)} /></ul>
          <p><a className="go" href="/member/fitness/leaderboard" onClick={onLink}>See the leaderboard</a></p>
        </section>
      ) : !sent && (
        <>
          <Rules e={e} />
          {up && <p className="notice-plain"><strong>On the leaderboard now:</strong> {markText(e, up.mark)}, {up.list.toLowerCase()}. Send one that beats it, and it takes that one&rsquo;s place once WCF approves it.</p>}
          {back && <p className="notice-plain"><strong>About your last one:</strong> {BACK_REASONS[back]}</p>}
          <SendForm key={e.key} e={e} list={list ?? d.mine[0]?.list ?? null} onSent={() => say("Sent. WCF will look at your proof. Once they approve it, your result goes on the leaderboard.", true)} onWaiting={r.retry} />
        </>
      )}
    </>
  );
}

function Board({ e, list, board }: { e: LeaderEvent; list: LeaderList; board: LeaderBoard | undefined }) {
  const rows = board?.rows ?? [], { shown, more } = useFirst(rows, "results");
  return (
    <section className="fit-card lead-card" aria-labelledby="lead-h">
      <div className="fit-face">
        {rows[0] && <p className="fit-num"><b>{e.measure === "time" ? clock(rows[0].mark) : rows[0].mark.toLocaleString("en-US")}</b>{e.measure === "time" ? "best time" : e.measure === "pounds" ? "pounds" : "points"}</p>}
        <div className="fit-name">
          <h2 className="fit-title" id="lead-h">{e.label}</h2>
          <p>{e.measure === "pounds" ? `One-rep max, ${list.toLowerCase()}` : list}</p>
        </div>
      </div>
      <div className="fit-body">
        {rows.length === 0 ? <p>No one is on this list yet. Yours could be the first.</p> : <ol className="lead-list">{shown.map((r, i) => <Place key={i} e={e} r={r} />)}</ol>}
        {more}
      </div>
    </section>
  );
}

const Place = ({ e, r }: { e: LeaderEvent; r: LeaderRow }) => (
  <li className={r.me ? "me" : undefined}>
    <b className="lead-place"><span className="sr-only">Place </span>{r.place}</b>
    <Avatar name={r.name} src={r.me ? MY_PHOTO_URL : r.photo && peerPhotoUrl(r.photo)} />
    <span className="lead-who"><a className="link-btn plink" href={resultsHref(r.who)} onClick={onLink}>{r.name}{r.me && " (you)"}</a><span className="row-meta">{fullDate(r.date)}{r.video && " · With video"}</span></span>
    <b className="lead-mark">{markText(e, r.mark)}</b>
  </li>
);

function Rules({ e }: { e: LeaderEvent }) {
  return (
    <section className="panel" aria-labelledby="rules-h">
      <div className="panel-head"><h2 id="rules-h">What counts</h2></div>
      <ul className="plain-list">{e.rules.map((x) => <li key={x}>{x}</li>)}</ul>
      {e.source && <p className="hint">{e.group === "Military fitness tests" && `${TEST_NOTE} `}From <OutLink href={e.source.url}>{e.source.name}</OutLink>, checked {fullDate(e.source.checked)}.</p>}
      {e.safe && <p><strong>Lift safely:</strong> {e.safe}</p>}
      <Careful />
    </section>
  );
}

type Proof = { kind: "photo"; jpeg: string; preview: string } | { kind: "video"; video: Blob; type: string; name: string };
/** The proof as it will be sent, with where it was taken left out, or why it can't be. */
async function ready(f: File, e: LeaderEvent): Promise<Proof | string> {
  const type = guessType(f);
  if (!type.startsWith("video/")) {
    if (e.proof === "video") return "A lift needs a video. Choose one that shows the whole lift.";
    const r = await wholeJpeg(f);
    if (r === "too_thin") return "That picture is too long and thin. Crop it to the part with the result.";
    return typeof r === "string" ? "That picture can't be used on this device. Choose a JPG or PNG photo." : { kind: "photo", jpeg: r.base64, preview: r.preview };
  }
  if (f.size > PROOF_VIDEO_BYTES) return VIDEO_BIG;
  const video = type === "video/mp4" || type === "video/quicktime" ? await cleanVideo(f) : null;
  return video ? { kind: "video", video, type, name: f.name } : VIDEO_NO;
}

type Part = "mark" | "list" | "date" | "proof" | "agree";
/** list: the one to start on, when we know it. onWaiting: Salesforce has one waiting already, perhaps from a press whose answer was lost. */
function SendForm({ e, list, onSent, onWaiting }: { e: LeaderEvent; list: LeaderList | null; onSent: () => void; onWaiting: () => void }) {
  const [on, setOn] = useState<LeaderList | null>(list), [date, setDate] = useState(todayEt());
  const [whole, setWhole] = useState(""), [seconds, setSeconds] = useState("");
  const [proof, setProof] = useState<Proof | null>(null), [opening, setOpening] = useState(false);
  const [agree, setAgree] = useState(false), [show, setShow] = useState(false), [sent, setSent] = useState(0);
  const a = useAction(leaderError), id = useId(), f = (n: string) => `${id}-${n}`;
  const stop = useRef<AbortController | null>(null), latest = useRef(0);
  useEffect(() => () => stop.current?.abort(), []);
  // Everything wrong with the form shows at once, each beside its box, and the page moves to the first one.
  const [wrong, setWrong] = useState<Partial<Record<Part, string>>>({}), form = useRef<HTMLFormElement>(null), move = useRef(false);
  useEffect(() => {
    if (move.current) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    move.current = false;
  }, [wrong]);
  const fixed = (p: Part) => setWrong(({ [p]: _, ...rest }) => rest);
  const time = e.measure === "time";
  const first = new Date(Date.parse(`${todayEt()}T12:00:00Z`) - LEADER_BACK_DAYS * 86_400_000).toISOString().slice(0, 10);

  const choose = async (x: File | undefined) => {
    const mine = ++latest.current;
    setProof(null);
    fixed("proof");
    if (!x) return setOpening(false);
    setOpening(true);
    const r = await ready(x, e).catch(() => "That file can't be used. Choose another one.");
    if (mine !== latest.current) return;
    setOpening(false);
    if (typeof r === "string") setWrong((w) => ({ ...w, proof: r }));
    else setProof(r);
  };
  const submit = (x: FormEvent) => {
    x.preventDefault();
    const digits = (s: string) => /^\d{1,4}$/.test(s.trim()), no: typeof wrong = {};
    const mark = time ? Number(whole) * 60 + Number(seconds) : Number(whole);
    if (!digits(whole) || (time && (!/^\d{1,2}$/.test(seconds.trim()) || Number(seconds) > 59))) no.mark = time ? "Type your minutes, and your seconds from 0 to 59." : "Type your result as a whole number.";
    else if (!markOk(e, mark)) no.mark = `Check your result. This list takes ${markText(e, e.least)} to ${markText(e, e.most)}.`;
    if (!on) no.list = "Pick the list to go on.";
    if (!date || date < first || date > todayEt()) no.date = `Pick a day in the last ${LEADER_BACK_DAYS} days.`;
    if (!proof) no.proof = wrong.proof ?? (opening ? "Your file is still getting ready. Wait a moment, then send." : e.proof === "video" ? "Choose a video of your lift." : "Choose a photo or video as proof.");
    if (!agree) no.agree = "Check the box to agree before you send.";
    a.setMsg(null);
    move.current = true;
    setWrong(no);
    if (!on || !proof || Object.keys(no).length) return;
    const v: ResultInput = { event: e.key, list: on, mark, date, show: show && proof.kind === "video", version: LEADER_TERMS.version };
    setSent(0);
    stop.current = new AbortController();
    const signal = stop.current.signal;
    void a.run(async () => {
      try {
        if (proof.kind === "photo") await memberApi.sendPhotoProof(v, proof.jpeg);
        else await memberApi.sendVideoProof(v, proof.video, proof.type, (n, all) => setSent(Math.floor((n / all) * 100)), signal);
      } catch (x) {
        if (x instanceof ApiError && x.code === "waiting") onWaiting();
        throw x;
      }
      onSent();
    });
  };
  const number = (n: string, label: string, value: string, set: (s: string) => void) => (
    <div><label htmlFor={f(n)}>{label}</label><input id={f(n)} aria-invalid={wrong.mark ? true : undefined} aria-describedby={wrong.mark ? `${f("m")}-e` : undefined} type="text" inputMode="numeric" autoComplete="off" className="short" maxLength={4} value={value} onChange={(x) => { set(x.target.value); fixed("mark"); }} /></div>
  );
  return (
    <section className="panel" aria-labelledby={f("h")}>
      <div className="panel-head"><h2 id={f("h")}>Your {e.label} result</h2></div>
      <form ref={form} className="stack" noValidate onSubmit={submit}>
        <Wrong id={f("m")} text={wrong.mark} />
        <div className="lead-result field">
          {time ? <>{number("w", "Minutes", whole, setWhole)}{number("s", "Seconds", seconds, setSeconds)}</> : number("w", e.measure === "pounds" ? "Pounds" : "Points", whole, setWhole)}
        </div>
        <fieldset className="field">
          <legend>List to go on</legend>
          <Wrong id={f("l")} text={wrong.list} />
          <div className="radios">{LEADER_LISTS.map((l) => <label key={l} className={l === on ? "on" : undefined}><input type="radio" name={f("l")} {...wrongProps(f("l"), wrong.list)} checked={l === on} onChange={() => { setOn(l); fixed("list"); }} />{l}</label>)}</div>
        </fieldset>
        <div className="field">
          <label htmlFor={f("d")}>Day you did it</label>
          <p className="hint" id={f("dh")}>Up to {LEADER_BACK_DAYS} days back.</p>
          <Wrong id={f("d")} text={wrong.date} />
          <input id={f("d")} type="date" min={first} max={todayEt()} {...wrongProps(f("d"), wrong.date, f("dh"))} value={date} onChange={(x) => { setDate(x.target.value); fixed("date"); }} />
        </div>
        <div className="field">
          <label htmlFor={f("p")}>{e.proof === "video" ? "Video of the lift" : "Photo or video"}</label>
          <p className="hint" id={f("ph")}>
            {e.group === "Military fitness tests" ? "Cover your ID number, date of birth and unit first. " : e.proof === "either" ? "If it's a picture of your running app, crop out the map. " : ""}
            Videos: MP4 or MOV, up to {MB} MB. The hidden details of where it was taken are left out before it&rsquo;s sent.
          </p>
          <Wrong id={f("p")} text={wrong.proof} alert />
          <input id={f("p")} type="file" accept={e.proof === "video" ? "video/mp4,video/quicktime" : "image/*,video/mp4,video/quicktime"} {...wrongProps(f("p"), wrong.proof, f("ph"))} disabled={a.busy} onChange={(x) => void choose(x.target.files?.[0])} />
          {opening && <p role="status">Getting it ready…</p>}
          {proof?.kind === "photo" && <img className="lead-proof" src={proof.preview} alt="The photo you chose" />}
          {proof?.kind === "video" && <p className="hint" role="status">Ready to send.</p>}
        </div>
        <div>
          <p className="fit-label">Before you send</p>
          <ul className="plain-list">{LEADER_TERMS.points.map((x) => <li key={x}>{x}</li>)}</ul>
          {proof?.kind === "video" && <Check checked={show} onChange={setShow}>Show my video with my result. Everyone with a WCF account can watch it. (You choose.)</Check>}
          <Check checked={agree} wrong={wrong.agree} onChange={(v) => { setAgree(v); fixed("agree"); }}>I agree, and this result is mine.</Check>
        </div>
        {a.busy && proof?.kind === "video" && <p><progress max={100} value={sent} aria-label="Sending the video" /> {sent < 100 ? `${sent}% sent` : "Checking it…"} <button type="button" className="link-btn" onClick={() => stop.current?.abort()}>Stop</button></p>}
        <Message near msg={a.msg} />
        <button type="submit" className="btn-red" disabled={a.busy || opening}>{a.busy ? "Sending…" : "Send to WCF"}</button>
      </form>
    </section>
  );
}

const STATE = { waiting: "Waiting for WCF", posted: "On the leaderboard", back: "Not posted" } as const;
function Mine({ d, onDone }: { d: MemberLeaders; onDone: (said: string) => void }) {
  const me = d.boards.flatMap((b) => b.rows).find((r) => r.me);
  return (
    <section className="panel" aria-labelledby="mine-h">
      <div className="panel-head"><h2 id="mine-h">Your results</h2></div>
      {me && <p><a className="go" href={resultsHref(me.who)} onClick={onLink}>See your results page</a></p>}
      {d.mine.length === 0 ? <p>Results you send show here, and only you and WCF staff see them until they&rsquo;re approved.</p> : <ul className="sent">{d.mine.map((m) => <Own key={m.ref} m={m} onDone={onDone} />)}</ul>}
    </section>
  );
}

function Own({ m, onDone }: { m: MyResult; onDone: (said: string) => void }) {
  const [sure, setSure] = useState(false), a = useAction(leaderError), e = eventOf(m.event)!;
  return (
    <li>
      <p className="sent-head"><strong>{e.label}</strong>, {markText(e, m.mark)} <span className="tag">{m.reason === "off" ? "Taken off" : STATE[m.state]}</span></p>
      <p className="sent-meta">{longDay(m.date)} · {m.list}</p>
      {m.reason && <p>{BACK_REASONS[m.reason]}</p>}
      {m.shows && <p>{m.state === "posted" ? "Everyone with a WCF account can watch your video." : "Once it’s approved, everyone with a WCF account can watch your video."}</p>}
      <Message msg={a.msg} />
      <div className="row-actions">
        {m.shows && !sure && <button type="button" className="link-btn" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.hideVideo(m.ref); onDone(m.state === "posted" ? "That video is deleted, and nobody can watch it now. Your result stays." : "Only WCF staff will see that video now. Your result still waits for them."); })}>Stop showing the video<span className="sr-only">: {e.label}</span></button>}
        {!sure ? <button type="button" className="link-btn" onClick={() => setSure(true)}>Remove<span className="sr-only"> {e.label}, {markText(e, m.mark)}</span></button> : (
          <>
            <button type="button" className="btn-stop" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.removeResult(m.ref); onDone("Removed. It's gone from the leaderboard and from WCF's list."); })}>Yes, remove it</button>
            <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep it</button>
          </>
        )}
      </div>
    </li>
  );
}
