import { useEffect } from "react";
import { CONTACT_EMAIL } from "../legal/links";
import "../styles/member-home.css";
import { memberApi } from "./api";
import { CallMe } from "./CallMe";
import { longDay, useMemberRead } from "./parts";

const dayOf = (iso: string) => longDay(new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" }));

/**
 * "Messages from WCF" (Seth, Dec 23 2026): what staff wrote to this person, newest first. Everyone with an account has it, but it isn't a
 * menu line: a new message is the first thing to do on their first page. One way. It says how to answer, and never who wrote it.
 * program: "Ask WCF to call you" is for people in a program.
 */
export function FromWcfPage({ onEnd, program }: { onEnd: (why: string) => void; program: boolean }) {
  const { data, problem, retry } = useMemberRead(memberApi.fromWcf, onEnd);
  const newest = data?.messages[0]?.on, unread = data?.unread ?? 0;
  // Seen up to the newest one shown here. If that doesn't save, it stays new and nothing is lost.
  useEffect(() => { if (newest && unread > 0) memberApi.fromWcfRead(newest).catch(() => undefined); }, [newest, unread]);
  return (
    <>
      <h1>Messages from WCF</h1>
      {!data && !problem && <p className="empty">Loading…</p>}
      {problem && <p className="error" role="alert">We can&rsquo;t show your messages right now. <button type="button" className="link-btn" onClick={retry}>Try again</button></p>}
      {data && data.messages.length === 0 && <p className="notice-plain">There are no messages yet.</p>}
      {data && data.messages.length > 0 && (
        <ul className="from-wcf">
          {data.messages.map((m, n) => (
            <li key={`${m.on}-${n}`} className="panel">
              <p className="from-wcf-day">{dayOf(m.on)}{!m.seen && <> <span className="tag">New</span></>}</p>
              <p className="from-wcf-text">{m.text}</p>
            </li>
          ))}
        </ul>
      )}
      {data && data.missing > 0 && <p className="hint">These are the newest {data.messages.length}. {data.missing.toLocaleString("en-US")} older {data.missing === 1 ? "one isn\u2019t" : "ones aren\u2019t"} listed here. WCF still has {data.missing === 1 ? "it" : "them"}.</p>}
      <section className="panel" aria-labelledby="answer-h">
        <div className="panel-head"><h2 id="answer-h">To answer WCF</h2></div>
        <p>You can&rsquo;t write back on this page. Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>{program ? ", or ask WCF to call you below." : "."}</p>
        <p className="hint">In an emergency, call 911. For the Veterans Crisis Line, call 988 and press 1, or text 838255.</p>
      </section>
      {program && <CallMe onEnd={onEnd} folded />}
    </>
  );
}
