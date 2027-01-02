import "../styles/forum.css";
import "../styles/social.css";
import { useId, useState, type FormEvent } from "react";
import { Adder } from "../components/events/PlanParts";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { OpForm, type Field } from "../components/OpForm";
import { FoundEmail, PersonFind, whyFound } from "../components/PersonFind";
import { Said } from "../components/Said";
import { PersonLink, Section } from "../components/Section";
import { ApiError } from "../lib/api";
import { dueDate, shortDate, timeOfDay, titleClass, todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import {
  SOCIAL_MAX as MAX, SOCIAL_OUTCOMES, SOCIAL_TOPICS, answerTooLong, isSocialTopic, outcomeLabel, platformLabel, topicGoesTo, topicLabel,
  type SocialChat, type SocialMessage, type SocialOutcome, type SocialSaved, type SocialTopic,
} from "../lib/social";
import { socialApi, socialError, type SocialLog } from "../lib/social-api";
import { useData } from "../lib/useData";
import { nameThere } from "./SocialPage";

const when = (iso: string): string => `${shortDate(iso)}, ${timeOfDay(iso)}`;
/** What a change answers, and what to say about it. gone: what to say when it became someone else's. */
type Saved = (x: SocialSaved, words: string, gone?: string) => void;
interface PartProps { c: SocialChat; saved: Saved }

/** One person's messages: read them, answer, sort them to the right people, and close it with how it ended. */
export function SocialChatPage({ id }: { id: string }) {
  const { data, err, retry } = useData(() => socialApi.chat(id), id, { text: socialError });
  const [now, setNow] = useState<SocialChat | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const saved: Saved = (x, words, left = "It’s with someone else now.") => { if (x.chat) { setNow(x.chat); setSaid(words); } else setGone(left); };
  if (gone) return <><h1>Social message</h1><Said text={gone} /><p><a className="go" href="/social" onClick={onLink}>Back to Social messages</a></p></>;
  const c = now ?? data;
  if (!c) return <><h1>Social message</h1>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;
  const name = nameThere(c);
  return (
    <>
      <div className="page-head">
        <h1 className={titleClass(name)}>{name}</h1>
        <p className="fresh">{platformLabel(c.platform)}. {c.name ? "This is what they go by there. It isn’t proof of who they are." : `${platformLabel(c.platform)} didn’t give a name.`}</p>
      </div>
      <Said text={said} />
      {c.urgent && <Urgent c={c} saved={saved} />}
      <Section id="messages" title="Messages">
        <Facts c={c} />
        {c.older && <p className="hint">Only the newest messages are here. Older ones are in Salesforce.</p>}
        <ul className="msg-thread" aria-label={`Messages with ${name}, oldest first`}>{c.messages.map((m) => <Message key={m.id} m={m} c={c} />)}</ul>
        <Answer c={c} saved={saved} />
      </Section>
      <Section id="sort" title="Sort it">
        <Topic c={c} saved={saved} />
        <Person c={c} saved={saved} />
        <Ending c={c} saved={saved} />
      </Section>
    </>
  );
}

function Facts({ c }: { c: SocialChat }) {
  const facts: [string, string][] = [
    ["About", topicLabel(c.topic)],
    ...(c.closedOn ? [["Closed", `${shortDate(c.closedOn)}${c.closedBy ? ` by ${c.closedBy}` : ""}: ${outcomeLabel(c.outcome).toLowerCase()}`] as [string, string]] : []),
    ...(c.since && !c.closedOn ? [["Waiting since", when(c.since)] as [string, string]] : []),
    ...(c.due && !c.closedOn ? [["Answer due", c.urgent ? "Now" : `${dueDate(c.due)}${c.late ? " (late)" : ""}`] as [string, string]] : []),
    ...(c.reachBy ? [["Also reach them at", c.reachBy] as [string, string]] : []),
    ...(c.reachBy ? [["They agreed to that", c.reachOkOn ? when(c.reachOkOn) : "Not yet"] as [string, string]] : []),
    ...(c.source ? [["Came from", c.source] as [string, string]] : []),
  ];
  return (
    <>
      <dl className="facts dates soc-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {c.stopped && <p className="notice-plain">They asked for no automatic messages, so the menu stays quiet. Answer only what they ask.</p>}
      {c.clearedOn && !c.urgent && <p className="hint">Their words matched the watch list. {c.clearedBy ?? "A safety responder"} looked after it on {when(c.clearedOn)}.</p>}
    </>
  );
}

function Message({ m, c }: { m: SocialMessage; c: SocialChat }) {
  const theirs = m.way === "in";
  const who = theirs ? nameThere(c) : m.way === "auto" ? "Automatic answer" : m.way === "meta" ? "WCF, in Meta Business Suite" : `${m.by ?? "WCF"}, for WCF`;
  const state = m.state === "failed" ? "It didn’t go out" : m.state === "sending" ? "Not known if it went out" : null;
  return (
    <li className={theirs ? undefined : "mine"}>
      <div className={m.way === "auto" ? "msg is-auto" : "msg"}>
        <p className="row-meta"><strong>{who}</strong> · {when(m.at)}</p>
        {m.state === "gone" ? <p className="msg-text muted">{theirs ? "Taken back, or taken off after a year." : "Taken off after a year."}</p> : m.text && <p className="msg-text">{m.text}</p>}
        {m.files > 0 && m.state !== "gone" && <p className="row-meta">{m.files === 1 ? "1 photo or file" : `${m.files} photos or files`}, kept on {platformLabel(c.platform)} only.</p>}
        {state && <p className="row-meta soc-state">{state}</p>}
        {theirs && <LinkCaution text={m.text} staff />}
      </div>
    </li>
  );
}

/** Someone who may need help now. Only a safety responder can say it was looked after. */
function Urgent({ c, saved }: PartProps) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const clear = () => {
    setBusy(true);
    setErr(null);
    socialApi.clear(c.id).then((x) => saved(x, "Marked as looked after. It stays open until someone answers and closes it.")).catch((e: unknown) => { setErr(socialError(e)); setBusy(false); });
  };
  return (
    <section className="error" role="alert" aria-labelledby="urgent-h">
      <h2 id="urgent-h">May need help now</h2>
      <p>Their words match the watch list. The app answers with the crisis lines by itself: check below that they went out. Then read what the person wrote and answer them yourself. If someone is in danger right now, call 911.</p>
      {c.safety && <p><button type="button" className="btn-line" disabled={busy} onClick={clear}>I&rsquo;ve looked after this</button></p>}
      {err && <p role="alert">{err}</p>}
    </section>
  );
}

const LOG: Field[] = [
  { name: "way", label: "Who said it", kind: "select", options: [{ value: "in", label: "They wrote it" }, { value: "staff", label: "WCF answered" }], required: true },
  { name: "text", label: "What was said", kind: "area", max: MAX.body, required: true },
  { name: "on", label: "Day", kind: "date", required: true },
];

function Answer({ c, saved }: PartProps) {
  const where = platformLabel(c.platform);
  const elsewhere = (
    <Adder label={c.platform === "linkedin" ? "Add what was said on LinkedIn" : "Add something said another way"}>
      {(close) => <OpForm fields={LOG} initial={{ way: "staff", on: todayEt() }} submit="Add it" red={c.answer === "hand"} text={socialError}
        run={(b) => socialApi.log(c.id, b as unknown as SocialLog)} onDone={(x) => { close(); saved(x, "Added."); }} />}
    </Adder>
  );
  if (c.closedOn) return <p className="notice-plain">This one is closed. To answer, open it again below. A new message from them opens it by itself.</p>;
  if (c.answer === "hand") return <><p className="notice-plain">Answer them on LinkedIn, then add what you said here. That is what takes it off the waiting list.</p>{elsewhere}</>;
  if (c.answer === "over") {
    return (
      <>
        <p className="notice-plain">{where} only lets WCF answer for a short time after someone&rsquo;s last message, and that time is over. They have to write again first.
          {c.reachBy && c.reachOkOn ? ` They agreed to hear from WCF at ${c.reachBy}. Reach them there, then add it here.` : ""}</p>
        {elsewhere}
      </>
    );
  }
  return <><Write c={c} saved={saved} />{elsewhere}</>;
}

function Write({ c, saved }: PartProps) {
  const id = useId(), where = platformLabel(c.platform);
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const long = answerTooLong(c.platform, text.trim());
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!text.trim() || long) { setErr(text.trim() ? "That’s longer than one message can be. Shorten it, or send it in two." : "Write an answer first."); return; }
    setBusy(true);
    setErr(null);
    try { const x = await socialApi.answer(c.id, text.trim()); setText(""); saved(x, `Sent on ${where}.`); } catch (x) { setErr(socialError(x)); } finally { setBusy(false); }
  };
  return (
    <form className="soc-write" onSubmit={(e) => void send(e)} noValidate>
      <div className="field">
        <label htmlFor={id}>Your answer</label>
        <p className="hint" id={`${id}-h`}>They read it on {where}, from Warriors Choice Foundation. Your name isn&rsquo;t on it. Never ask for health details, records or account numbers here.{c.answer === "person" && " It has been more than a day since they wrote, so this can only answer what they asked."}</p>
        <textarea id={id} rows={3} value={text} maxLength={MAX.answer} aria-describedby={`${id}-h`} onChange={(e) => { setText(e.target.value); setErr(null); }} />
      </div>
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Sending…" : `Send on ${where}`}</button>
        {(long || text.length > MAX.answer - 200) && <span className="hint">{long ? "Too long for one message." : `${MAX.answer - text.length} characters left.`}</span>}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </form>
  );
}

function Topic({ c, saved }: PartProps) {
  return (
    <div className="soc-part">
      <h3>What it&rsquo;s about</h3>
      <OpForm key={c.topic ?? ""} fields={[{ name: "topic", label: "Topic", kind: "select", options: SOCIAL_TOPICS.map((t) => ({ value: t.key, label: `${t.label} (goes to ${topicGoesTo(t.key)})` })), required: true, hint: "The people who look after that topic get it, and it leaves this list when that isn’t you." }]}
        initial={{ topic: c.topic }} submit="Save the topic" text={socialError}
        run={async (b) => { if (!isSocialTopic(b.topic) || b.topic === c.topic) throw new ApiError(400, "same_topic"); return { x: await socialApi.topic(c.id, c.topic, b.topic), topic: b.topic as SocialTopic }; }}
        onDone={({ x, topic }) => saved(x, `Sorted to ${topicLabel(topic)}.`, `Sorted to ${topicLabel(topic)}. It’s with ${topicGoesTo(topic)} now.`)} />
    </div>
  );
}

/** Staff say who it is, or leave it. The app never decides by a name. */
function Person({ c, saved }: PartProps) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const link = (person: string | null, name: string) => {
    setBusy(true);
    setErr(null);
    socialApi.link(c.id, person).then((x) => saved(x, person ? `Linked to ${name}.` : "No longer linked to anyone.")).catch((e: unknown) => setErr(socialError(e))).finally(() => setBusy(false));
  };
  return (
    <div className="soc-part">
      <h3>Who it is in Salesforce</h3>
      {c.personId ? (
        <p className="row-actions"><PersonLink id={c.personId} name={c.person} /><button type="button" className="btn-line" disabled={busy} onClick={() => link(null, "")}>That isn&rsquo;t them</button></p>
      ) : (
        <>
          <p className="hint">Link them only when you know it&rsquo;s them: they told you, or their email address matches. The same name is not enough. You can also leave this.</p>
          {c.same.length > 0 && (
            <>
              <p>The email address they gave is on {c.same.length === 1 ? "this record" : "these records"}:</p>
              <ul className="soc-same">{c.same.map((p) => <li key={p.id}><PersonLink id={p.id} name={p.name} /><button type="button" className="btn-line" disabled={busy} onClick={() => link(p.id, p.name)}>This is them<span className="sr-only">: {p.name}</span></button></li>)}</ul>
            </>
          )}
          <PersonFind id="soc-find" label="Find them" named="Find who this is in Salesforce" none="Leave it if they aren’t in Salesforce.">
            {(p, shown, q) => <><span className="open-who">{shown}<FoundEmail p={p} q={q} /><span className="row-meta">{[whyFound(p), p.place, p.status].filter(Boolean).join(" · ")}</span></span><button type="button" className="btn-line rec" disabled={busy} aria-label={`This is ${p.name}`} onClick={() => link(p.id, p.name)}>This is them</button></>}
          </PersonFind>
        </>
      )}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}

function Ending({ c, saved }: PartProps) {
  const id = useId();
  const [how, setHow] = useState<SocialOutcome | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const run = (what: Promise<SocialSaved>, words: string) => {
    setBusy(true);
    setErr(null);
    what.then((x) => { setHow(null); saved(x, words); }).catch((e: unknown) => setErr(socialError(e))).finally(() => setBusy(false));
  };
  return (
    <div className="soc-part">
      <h3>{c.closedOn ? "Open it again" : "Close it"}</h3>
      {c.closedOn ? <p><button type="button" className="btn-line" disabled={busy} onClick={() => run(socialApi.again(c.id), "Open again, and waiting for an answer.")}>Open it again</button></p>
        : c.urgent ? <p className="hint">A safety responder has to look after this one first.</p> : (
          <form onSubmit={(e) => { e.preventDefault(); if (how) run(socialApi.close(c.id, how), "Closed. It opens by itself if they write again."); else setErr("Pick how it ended."); }}>
            <fieldset className="field">
              <legend>How did it end?</legend>
              <div className="radios">{SOCIAL_OUTCOMES.map((o) => <label key={o.key}><input type="radio" name={id} checked={how === o.key} onChange={() => { setHow(o.key); setErr(null); }} /><span>{o.label}</span></label>)}</div>
            </fieldset>
            <p className="hint">They aren&rsquo;t told it was closed.</p>
            <p><button type="submit" className="btn-line" disabled={busy}>Close it</button></p>
          </form>
        )}
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
