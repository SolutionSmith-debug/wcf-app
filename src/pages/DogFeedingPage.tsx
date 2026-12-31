import { useState } from "react";
import { StaffLook } from "../components/feeding/FeedingLook";
import { FeedingTracker } from "../components/feeding/FeedingTracker";
import { feedingError } from "../components/feeding/fields";
import { Filter } from "../components/Filter";
import { LoadError } from "../components/LoadError";
import { PersonLink } from "../components/Section";
import { api, errorText } from "../lib/api";
import { shortDate } from "../lib/format";
import { bookSums, type FeedingTab, type StaffFeeding } from "../lib/feeding";
import { useData } from "../lib/useData";

/** One dog's feeding tracker for staff: WCF's own, which they fill in, and what each handler kept, to read and to answer. */
export function DogFeedingPage({ id, tab }: { id: string; tab: FeedingTab }) {
  const { data, err, retry } = useData(() => api.dogFeeding(id), `dog-feeding-${id}`);
  const [changed, setChanged] = useState<StaffFeeding | null>(null), [picked, setPicked] = useState<number | null>(null), [busy, setBusy] = useState(false), [looked, setLooked] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const d = changed ?? data;
  if (err) return <><h1>Feeding tracker</h1><LoadError err={err} retry={retry} /></>;
  if (!d) return <><h1>Feeding tracker</h1><p className="empty">Loading…</p></>;
  // Opens on whoever asked WCF to look, then on the handler who has the dog now unless WCF keeps its own. -1 is WCF's.
  const now = d.handlers.findIndex((h) => h.now), asked = d.handlers.findIndex((h) => h.now && h.review.askedOn), at = picked ?? (asked >= 0 ? asked : d.wcf.plan || d.wcf.days.length || now < 0 ? -1 : now), h = d.handlers[at], book = h ?? d.wcf;
  const run = async (change: () => Promise<StaffFeeding>, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const next = await change();
      setPicked(at);
      setChanged(next);
      setMsg({ ok: true, text: done });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: feedingError(errorText)(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const pick = (n: number) => { setMsg(null); setPicked(n); }, words = msg && <p className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>;
  return (
    <>
      <h1>{d.name}&rsquo;s feeding</h1>
      {d.handlers.length > 0 && (
        <Filter label="Kept by" wrap>
          <button type="button" className="chip" aria-pressed={!h} onClick={() => pick(-1)}>WCF</button>
          {d.handlers.map((x, i) => <button key={x.personId} type="button" className="chip" aria-pressed={x === h} onClick={() => pick(i)}>{x.name}{x.now ? "" : " (earlier)"}</button>)}
        </Filter>
      )}
      {h ? <p className="lede-sub">Kept by <PersonLink id={h.personId} name={h.name} />. You can read it and answer it, not change it.{h.days[0] && ` Last day logged: ${shortDate(h.days[0].day)}.`}</p>
        : <p className="lede-sub">WCF&rsquo;s own, for a dog in its care. Handlers don&rsquo;t see it.</p>}
      {msg?.ok && words}
      <FeedingTracker key={at} name={d.name} book={book} foods={d.foods} tab={tab} base={`/service-dog/dogs/${id}/feeding`} staff record={h ? null : `/api/dogs/${id}/feeding/record`}
        edit={h || !d.mayChange ? null : { busy, said: msg && !msg.ok ? words : null, save: (what, body, done) => run(() => api.changeDogFeeding(id, what, body), done) }}
        look={<StaffLook book={book} sums={bookSums(book, d.foods)} whose={h?.name ?? null} own={h?.own ?? false} busy={busy} said={looked && msg && !msg.ok ? words : null}
          save={!d.mayChange || (h && !h.now) ? null : (a) => { setLooked(true); return run(() => api.reviewFeeding(id, h?.personId ?? null, book.copy, a), "Saved."); }} />} />
    </>
  );
}
