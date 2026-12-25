import "../styles/buddies.css";
import { useEffect, useRef, useState } from "react";
import { SPEAK_SECONDS, WRITE_MINUTES, briefOrder, clock } from "../lib/buddies";
import { buddiesApi, buddiesErrorText } from "../lib/buddies-api";
import { navigate } from "../lib/router";
import { useData } from "../lib/useData";
import { Filter } from "../components/Filter";
import { Section } from "../components/Section";

interface One { id: string; name: string }

/** As classmates know each other: this page may be on the shared screen. */
const short = (name: string): string => { const w = name.trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0]; };

/** A clock that counts down. It goes by the time of day, so it stays right when the browser slows a page in the background. */
function useCountdown(from: number) {
  const [left, setLeft] = useState(from), [ends, setEnds] = useState<number | null>(null);
  useEffect(() => { setLeft(from); setEnds(null); }, [from]);
  useEffect(() => {
    if (ends === null) return;
    const t = window.setInterval(() => {
      const s = Math.max(0, Math.ceil((ends - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setEnds(null);
    }, 200);
    return () => window.clearInterval(t);
  }, [ends]);
  return {
    left, running: ends !== null,
    start: () => setEnds(Date.now() + left * 1000), pause: () => setEnds(null),
    reset: (go = false) => { setLeft(from); setEnds(go ? Date.now() + from * 1000 : null); },
  };
}

/**
 * The timed Mission Brief (Seth and A.J., Dec 24 2026), the same in every week of the class: a few minutes to write a plan, then
 * everyone has 30 seconds to say it, the people who didn't offer first. A clock and a running order: nothing here is saved.
 */
export function MissionBriefPage({ cohort, week }: { cohort: string; week: number }) {
  const { data: d, err, reload } = useData(() => buddiesApi.list(cohort), cohort, { text: buddiesErrorText });
  const [offered, setOffered] = useState<ReadonlySet<string>>(new Set()), [away, setAway] = useState<ReadonlySet<string>>(new Set());
  const [order, setOrder] = useState<One[] | null>(null);
  const flip = (was: ReadonlySet<string>, id: string): ReadonlySet<string> => { const s = new Set(was); if (!s.delete(id)) s.add(id); return s; };
  const people: One[] = d?.people.map((p) => ({ id: p.id, name: short(p.name) })) ?? [];
  const here = people.filter((p) => !away.has(p.id)).length;
  return (
    <>
      <div className="page-head">
        <h1>Mission Brief</h1>
        <p className="fresh">Week {week}{d ? `, ${d.cohort.name}` : ""}. A clock and an order for class. Nothing here is saved.</p>
      </div>
      <Filter label="Week">
        {[1, 2, 3, 4, 5, 6, 7].map((w) => <button key={w} type="button" className="chip" aria-pressed={w === week} onClick={() => navigate(`/resiliency/brief?cohort=${encodeURIComponent(cohort)}&week=${w}`)}>{w}</button>)}
      </Filter>
      <Write week={week} />
      <Section id="offers" title="Who wants to share?" hint="Ask the class, and mark who offers. The people who don't offer go first.">
        {!d && !err && <p className="empty">Loading…</p>}
        {err && <p className="error" role="alert">{err} <button type="button" className="link-btn" onClick={reload}>Try again</button></p>}
        {d && !people.length && <p className="empty">Nobody is enrolled in this class yet.</p>}
        {people.length > 0 && (
          <>
            <ul className="rows bud-offers">
              {people.map((p) => (
                <li key={p.id}>
                  <strong>{p.name}</strong>
                  <span className="bud-chips">
                    <button type="button" className="chip" aria-pressed={offered.has(p.id)} disabled={away.has(p.id)} onClick={() => setOffered(flip(offered, p.id))}>Offered<span className="sr-only"> to go: {p.name}</span></button>
                    <button type="button" className="chip" aria-pressed={away.has(p.id)} onClick={() => setAway(flip(away, p.id))}>Not here<span className="sr-only">: {p.name}</span></button>
                  </span>
                </li>
              ))}
            </ul>
            <p className="form-actions"><button type="button" className={order ? "btn-line" : "btn-red"} disabled={here === 0} onClick={() => setOrder(briefOrder(people, offered, away))}>{order ? "Set a new order" : "Set the order"}</button></p>
          </>
        )}
      </Section>
      {order && <Speak key={order.map((p) => p.id).join()} order={order} />}
    </>
  );
}

function Write({ week }: { week: number }) {
  const [min, setMin] = useState<number>(3), t = useCountdown(min * 60);
  return (
    <Section id="write" title="Write the plan" hint={`Ask everyone to open the Mission Brief in their Week ${week} workbook and write their plan.`}>
      <Filter label="Minutes">
        {WRITE_MINUTES.map((m) => <button key={m} type="button" className="chip" aria-pressed={m === min} onClick={() => setMin(m)}>{m}</button>)}
      </Filter>
      <Clock t={t} done="Time's up. Pens down." />
    </Section>
  );
}

function Clock({ t, done }: { t: ReturnType<typeof useCountdown>; done: string }) {
  const over = t.left === 0;
  return (
    <>
      <p className={over ? "bud-clock over" : "bud-clock"} role="timer">{clock(t.left)}</p>
      <p role="status" className="bud-over">{over ? done : ""}</p>
      <p className="form-actions">
        {!over && <button type="button" className={t.running ? "btn-line" : "btn-red"} onClick={t.running ? t.pause : t.start}>{t.running ? "Pause" : "Start"}</button>}
        <button type="button" className="btn-line" onClick={() => t.reset()}>Start over</button>
      </p>
    </>
  );
}

function Speak({ order }: { order: One[] }) {
  const [at, setAt] = useState(0), t = useCountdown(SPEAK_SECONDS), head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus({ preventScroll: true }); head.current?.scrollIntoView({ block: "nearest" }); }, [at]);
  const go = (to: number) => { setAt(to); t.reset(); };
  const now = order[at], next = order[at + 1];
  return (
    <section className="panel run-tonight" aria-labelledby="speak">
      {now ? (
        <>
          <p className="run-when">{at + 1} of {order.length}, {SPEAK_SECONDS} seconds each</p>
          <h2 id="speak" ref={head} tabIndex={-1}>{now.name}</h2>
          <Clock t={t} done="That's 30 seconds." />
          <p>{next ? <>Next: <strong>{next.name}</strong></> : "This is the last one."}</p>
          <p className="form-actions">
            <button type="button" className="btn-line" disabled={at === 0} onClick={() => go(at - 1)}>Back one</button>
            <button type="button" className="btn-line" onClick={() => go(at + 1)}>{next ? "Next person" : "Finish"}</button>
          </p>
        </>
      ) : (
        <>
          <h2 id="speak" ref={head} tabIndex={-1}>Everyone has briefed</h2>
          <p>{order.length} {order.length === 1 ? "person" : "people"} shared their plan.</p>
          <p className="form-actions"><button type="button" className="btn-line" onClick={() => go(0)}>Go through them again</button></p>
        </>
      )}
    </section>
  );
}
