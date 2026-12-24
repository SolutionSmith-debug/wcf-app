import { useEffect, useId, useState } from "react";
import type { HandlerInfo } from "../lib/handler";
import { minutesText, recentSkills, type PracticeLog } from "../lib/practice";
import { todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { QUICK_MINUTES, practiceError } from "./PracticePage";
import { Message, useAction, useMemberRead } from "./parts";

/** How many skills show before "More skills": the ones they worked on last. */
const FIRST_SKILLS = 4;

/** "Today with Ranger" on My steps: minutes, skills, Log practice. A note or another day is on the Practice log page. */
export function QuickPractice({ info, onEnd }: { info: HandlerInfo; onEnd: (why: string) => void }) {
  const { dogs } = info;
  const r = useMemberRead(memberApi.practice, onEnd);
  const [log, setLog] = useState<PracticeLog | null>(null);
  useEffect(() => { if (r.data) setLog(r.data); }, [r.data]);
  const [dog, setDog] = useState(dogs[0]?.ref ?? "");
  const [minutes, setMinutes] = useState<number | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const a = useAction(practiceError);
  const dogId = useId(), minId = useId(), skillId = useId();
  if (dogs.length === 0) return null;

  const today = todayEt();
  const name = dogs.length === 1 ? dogs[0].name : "your dogs";
  const done = log?.sessions.filter((s) => s.date === today).reduce((n, s) => n + s.minutes, 0) ?? 0;
  const skills = log?.skills ?? [];
  const first = recentSkills(skills, log?.sessions ?? [], FIRST_SKILLS);
  const shown = all || skills.length <= FIRST_SKILLS + 1 ? skills : skills.filter((k) => first.includes(k));
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  const save = () => {
    if (minutes === null) return a.setMsg({ ok: false, text: "Pick how many minutes you practiced." });
    if (!picked.length) return a.setMsg({ ok: false, text: "Pick at least one skill you worked on." });
    void a.run(async () => {
      const { session } = await memberApi.logPractice({ dog, date: today, minutes, skills: skills.filter((k) => picked.includes(k)), note: "" });
      setLog((l) => (l ? { ...l, sessions: [session, ...l.sessions] } : l));
      setMinutes(null);
      setPicked([]);
      setAll(false);
    }, `Logged ${minutesText(minutes)}. Nice work!`);
  };

  return (
    <section className="panel today-dog" aria-labelledby="dog-h">
      <div className="panel-head">
        <h2 id="dog-h">Today with {name}</h2>
        {done > 0 && <span className="progress">Logged today: {minutesText(done)}</span>}
      </div>
      {!log && !r.problem && <p className="empty">Loading…</p>}
      {!log && r.problem && <p className="error" role="alert">We can&rsquo;t open your practice log right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {log && (
        <>
          {dogs.length > 1 && (
            <div className="field">
              <label htmlFor={dogId}>Which dog</label>
              <select id={dogId} value={dog} onChange={(e) => setDog(e.target.value)}>
                {dogs.map((d) => <option key={d.ref} value={d.ref}>{d.name}</option>)}
              </select>
            </div>
          )}
          <p className="pick-label" id={minId}>Minutes</p>
          <div className="quick" role="group" aria-labelledby={minId}>
            {QUICK_MINUTES.map((m) => (
              <button key={m} type="button" className="chip" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m}<span className="sr-only"> minutes</span></button>
            ))}
          </div>
          <p className="pick-label" id={skillId}>What you worked on</p>
          <div className="pick-skills" role="group" aria-labelledby={skillId}>
            {shown.map((k) => <button key={k} type="button" className="chip" aria-pressed={picked.includes(k)} onClick={() => toggle(k)}>{k}</button>)}
            {shown.length < skills.length && <button type="button" className="link-btn" onClick={() => setAll(true)}>More skills</button>}
          </div>
          <button type="button" className="btn-red block" disabled={a.busy} onClick={save}>{a.busy ? "Saving…" : "Log practice"}</button>
          <Message msg={a.msg} />
        </>
      )}
      <ul className="link-line">
        <li><a href="/member/practice" onClick={onLink}>Practice log</a></li>
        {info.mediaOpen !== false && <li><a href="/member/dog#train-h" onClick={onLink}>Send a photo or video</a></li>}
        <li><a href="/member/dog#receipt-h" onClick={onLink}>Add a receipt or record</a></li>
      </ul>
    </section>
  );
}
