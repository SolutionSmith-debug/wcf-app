import { useEffect, useState } from "react";
import { FeedingTracker } from "../components/feeding/FeedingTracker";
import { feedingError } from "../components/feeding/fields";
import { Filter } from "../components/Filter";
import { CONTACT_EMAIL } from "../legal/links";
import { FEEDING_READ_BY, type FeedingTab, type MemberFeeding } from "../lib/feeding";
import type { HandlerInfo } from "../lib/handler";
import { onLink } from "../lib/router";
import { memberApi, memberError } from "./api";
import { Message, useMemberRead } from "./parts";

const HREF = "/member/dog-feeding";

/** "Feeding tracker", reached from My dog and Dog food: each dog's plan, daily log, 30-day review, and what the food costs. */
export function DogFeedingPage({ info, tab, onEnd }: { info: HandlerInfo | null; tab: FeedingTab; onEnd: (why: string) => void }) {
  return (
    <>
      <h1>Feeding tracker</h1>
      {!info ? <p className="empty">Loading…</p> : info.handler ? <Loaded tab={tab} book={info.handbook === true} onEnd={onEnd} />
        : <p className="notice-plain">This page is for service dog handlers. It opens once your dog is placed with you. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>}
    </>
  );
}

function Loaded({ tab, book, onEnd }: { tab: FeedingTab; book: boolean; onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.dogFeeding, onEnd);
  const [d, setD] = useState<MemberFeeding | null>(null), [at, setAt] = useState(0), [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (r.data) setD(r.data); }, [r.data]);
  useEffect(() => setMsg(null), [tab]);
  const dog = d?.dogs[at] ?? d?.dogs[0];
  const said = <Message msg={msg} near />;
  return (
    <>
      <p className="lede-sub">{FEEDING_READ_BY}</p>
      {book && <p><a className="go" href="/member/dog-food" onClick={onLink}>WCF&rsquo;s nutrition handbook</a></p>}
      {r.problem && !d && <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {!d && !r.problem && <p className="empty">Loading…</p>}
      {d && !dog && <p className="empty">No dog is placed with you right now.</p>}
      {d && d.dogs.length > 1 && (
        <Filter label="Dog" wrap>
          {d.dogs.map((x, i) => <button key={`${x.name}-${i}`} type="button" className="chip" aria-pressed={x === dog} onClick={() => { setMsg(null); setAt(i); }}>{x.name}</button>)}
        </Filter>
      )}
      {msg?.ok && said}
      {dog && (
        <FeedingTracker key={at} name={dog.name} book={dog} tab={tab} base={HREF} edit={{
          busy, said: msg && !msg.ok ? said : null,
          save: async (what, body, done) => {
            setBusy(true);
            setMsg(null);
            try {
              setD(await memberApi.changeFeeding(what, dog.ref, body));
              setMsg({ ok: true, text: done });
              return true;
            } catch (e) {
              setMsg({ ok: false, text: feedingError(memberError)(e) });
              return false;
            } finally {
              setBusy(false);
            }
          },
        }} />
      )}
    </>
  );
}
