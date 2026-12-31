import { useEffect, useState } from "react";
import { FeedbackForm, SentBefore } from "../components/FeedbackForm";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { PageTabs } from "../components/PageTabs";
import { Said } from "../components/Said";
import { PersonLink, Section } from "../components/Section";
import { staffPageName } from "../components/Shell";
import { FEEDBACK_KINDS, STATE_ADMIN, kindInfo, type FeedbackItem, type FeedbackKind, type FeedbackShow, type FeedbackState, type StaffFeedback } from "../lib/feedback";
import { feedbackApi, feedbackError } from "../lib/feedback-api";
import { shortDate } from "../lib/format";
import { readCameFrom, routeAt } from "../lib/router";
import { useData } from "../lib/useData";
import { useMyTrack } from "../lib/my-track";

export type FeedbackTab = "send" | "all";

/**
 * Feedback in the Team Room (Seth, Dec 29 2026: "for all users"): everyone with the staff app sends a bug report, feedback or a
 * suggestion. Any admin has a second tab with what staff and members sent. Salesforce decides who that is (WCF_AppFeedback).
 */
export function FeedbackPage({ tab }: { tab: FeedbackTab }) {
  const { data, err, retry } = useData(feedbackApi.mine, "feedback", { text: feedbackError });
  const [now, setNow] = useState<StaffFeedback | null>(null);
  useEffect(() => { if (data) setNow(data); }, [data]);
  const { track } = useMyTrack();
  const [page] = useState(() => { const came = readCameFrom(); return came ? staffPageName(routeAt(came.from), track) : ""; });
  return (
    <>
      <div className="page-head">
        <h1>Feedback</h1>
        <p className="fresh">{tab === "all" ? "Bug reports, feedback and suggestions from members and staff." : "Tell us when something isn’t working, what you think, or what would make the app better."}</p>
      </div>
      {(tab === "all" || now?.admin) && <PageTabs label="Feedback" tabs={[{ href: "/feedback", label: "Send feedback", on: tab === "send" }, { href: "/feedback?tab=all", label: "What people sent", on: tab === "all" }]} />}
      {tab === "all" ? <Inbox /> : (
        <>
          <FeedbackForm page={page} errorText={feedbackError} send={async (f) => setNow(await feedbackApi.send(f))}
            note="Admins read what you send, with your name. Private details about someone WCF serves belong on that person’s page, not here. A bug report also says what kind of computer or phone you’re on." />
          {now ? <SentBefore data={now} /> : err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}
        </>
      )}
    </>
  );
}

const SHOWS: { key: FeedbackShow; label: string }[] = [{ key: "open", label: "Open" }, { key: "closed", label: "Closed" }];
/** What an admin can do with one, by where it stands. */
const MOVES: Record<FeedbackState, { to: FeedbackState; label: string; said: string }[]> = {
  new: [{ to: "working", label: "Working on it", said: "Marked as being worked on." }, { to: "closed", label: "Close it", said: "Closed. It’s in the Closed list now." }],
  working: [{ to: "closed", label: "Close it", said: "Closed. It’s in the Closed list now." }, { to: "new", label: "Put it back to new", said: "Back to new." }],
  closed: [{ to: "new", label: "Open it again", said: "Open again. It’s in the Open list now." }],
};

function Inbox() {
  const [show, setShow] = useState<FeedbackShow>("open");
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  const { data, err, retry } = useData(() => feedbackApi.all(show), `feedback-${show}`, { text: feedbackError });
  const [moved, setMoved] = useState<Record<string, FeedbackItem>>({});
  useEffect(() => setMoved({}), [data]);
  const [said, setSaid] = useState<string | null>(null);
  const here = (data?.items ?? []).map((i) => moved[i.id] ?? i).filter((i) => (i.state === "closed") === (show === "closed"));
  const rows = kind ? here.filter((i) => i.kind === kind) : here;
  return (
    <>
      <Filter label="Show">
        {SHOWS.map((s) => <button key={s.key} type="button" className="chip" aria-pressed={show === s.key} onClick={() => { setSaid(null); setShow(s.key); }}>{s.label}</button>)}
      </Filter>
      <Filter label="Kind">
        <button type="button" className="chip" aria-pressed={kind === null} onClick={() => setKind(null)}>All</button>
        {FEEDBACK_KINDS.map((k) => <button key={k.key} type="button" className="chip" aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>{k.many}</button>)}
      </Filter>
      <Said text={said} />
      {err ? <LoadError err={err} retry={retry} /> : !data ? <p className="empty">Loading…</p> : (
        <Section id="sent" title={show === "open" ? "Open" : "Closed"} count={rows.length + (kind ? 0 : data.more)} hint="The person who sent it sees only whether it was sent, is being worked on, or is closed. They never see who is on it.">
          {rows.length === 0 ? <p className="empty">{show === "open" ? "Nothing is waiting." : "Nothing here yet."}</p> : (
            <FirstRows key={`${show}-${kind}`} rows={rows} what="of them">
              {(shown) => <ul className="sent fb-list">{shown.map((i) => <Item key={i.id} i={i} onMoved={(n, text) => { setMoved((m) => ({ ...m, [n.id]: n })); setSaid(text); }} />)}</ul>}
            </FirstRows>
          )}
          {data.more > 0 && <p className="hint">{data.more.toLocaleString("en-US")} older {data.more === 1 ? "one isn’t" : "ones aren’t"} listed{show === "open" ? ": they show here as you close these" : ""}.</p>}
        </Section>
      )}
    </>
  );
}

function Item({ i, onMoved }: { i: FeedbackItem; onMoved: (now: FeedbackItem, text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const move = async (to: FeedbackState, said: string) => {
    if (busy) return;
    setBusy(true);
    setBad(null);
    try { onMoved(await feedbackApi.move(i.id, i.state, to), said); } catch (e) { setBad(feedbackError(e)); } finally { setBusy(false); }
  };
  const what = `${kindInfo(i.kind).one.toLowerCase()}, ${shortDate(i.on)}`;
  return (
    <li>
      <p className="sent-head"><strong>{kindInfo(i.kind).one}</strong> <span className={i.state === "new" ? "tag tag-miss" : "tag"}>{STATE_ADMIN[i.state]}</span></p>
      <p className="sent-meta">
        {i.member ? <PersonLink id={i.personId} name={i.person ?? "A member whose record is gone"} /> : <>{i.by ?? "Someone on staff"} (staff)</>}
        {` · ${shortDate(i.on)}`}{i.about && ` · ${i.about}`}{i.device && ` · ${i.device}`}
      </p>
      <p className="fb-text">{i.text}</p>
      <LinkCaution text={`${i.about ?? ""} ${i.text}`} staff />
      {i.changedBy && i.changedOn && <p className="hint">{i.state === "closed" ? "Closed" : i.state === "working" ? "Taken on" : "Opened again"} by {i.changedBy}, {shortDate(i.changedOn)}.</p>}
      <div className="row-actions">
        {MOVES[i.state].map((m) => <button key={m.to} type="button" className="btn-line" disabled={busy} onClick={() => void move(m.to, m.said)}>{m.label}<span className="sr-only">: {what}</span></button>)}
      </div>
      {bad && <p className="error" role="alert">{bad}</p>}
    </li>
  );
}
