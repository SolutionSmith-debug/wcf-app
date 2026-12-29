import { useEffect, useId, useState } from "react";
import { Icon } from "../components/Icon";
import { DogHead } from "../components/DogHead";
import type { HandlerInfo } from "../lib/handler";
import { minutesText, missingProblem, pickedProblem, type PracticeLog } from "../lib/practice";
import { todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { QUICK_MINUTES, practiceError } from "./PracticePage";
import { EarlierNotes, NoteField } from "./PracticeNotes";
import { NO_WHERE, WhereFields } from "./PracticeWhere";
import { Message, useAction, useMemberRead } from "./parts";
import { SkillPills } from "./SkillPills";

/** How many skills show before "More skills": the ones they worked on last. */
const FIRST_SKILLS = 4;

/**
 * "Today with Ranger" on My steps: minutes and skills. Once a skill is picked, the place and the note every practice needs open here too,
 * so the panel stays short until then. Another day is on the Training log page.
 */
export function QuickPractice({ info, onEnd }: { info: HandlerInfo; onEnd: (why: string) => void }) {
  const { dogs } = info;
  const r = useMemberRead(memberApi.practice, onEnd);
  const [log, setLog] = useState<PracticeLog | null>(null);
  useEffect(() => { if (r.data) setLog(r.data); }, [r.data]);
  const [dog, setDog] = useState(dogs[0]?.ref ?? "");
  const [minutes, setMinutes] = useState<number | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [where, setWhere] = useState(NO_WHERE);
  const [note, setNote] = useState("");
  const a = useAction(practiceError);
  const dogId = useId(), minId = useId(), skillId = useId();
  if (dogs.length === 0) return null;

  const today = todayEt();
  const one = dogs.find((d) => d.ref === dog)?.name ?? "your dog";
  const name = dogs.length === 1 ? dogs[0].name : "your dogs";
  const done = log?.sessions.filter((s) => s.date === today).reduce((n, s) => n + s.minutes, 0) ?? 0;
  const skills = log?.skills ?? [];

  const save = () => {
    if (minutes === null) return a.setMsg({ ok: false, text: "Pick how many minutes you trained." });
    const wrong = pickedProblem(picked);
    if (wrong) return a.setMsg({ ok: false, text: wrong });
    const missing = missingProblem({ place: !!where.got, note, dog: one });
    if (missing || !where.got) return a.setMsg({ ok: false, text: missing ?? "" });
    const { token } = where.got;
    void a.run(async () => {
      const { session } = await memberApi.logPractice({ dog, date: today, minutes, skills: skills.filter((k) => picked.includes(k)), note, where: token, placeName: where.name });
      setLog((l) => (l ? { ...l, sessions: [session, ...l.sessions] } : l));
      setMinutes(null);
      setPicked([]);
      setWhere(NO_WHERE);
      setNote("");
    }, `Logged ${minutesText(minutes)}. Nice work!`);
  };

  return (
    <section className="panel today-dog" aria-labelledby="dog-h">
      <div className="panel-head">
        <h2 id="dog-h">Today with {name}</h2>
        {done > 0 && <span className="progress">Logged today: {minutesText(done)}</span>}
      </div>
      {!log && !r.problem && <p className="empty">Loading…</p>}
      {!log && r.problem && <p className="error" role="alert">We can&rsquo;t open your training log right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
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
              <button key={m} type="button" className="chip" aria-pressed={minutes === m} onClick={() => { a.setMsg(null); setMinutes(m); }}>{m}<span className="sr-only"> minutes</span></button>
            ))}
          </div>
          <p className="pick-label" id={skillId}>What you worked on</p>
          <SkillPills key={log.sessions.length} skills={skills} sessions={log.sessions} first={FIRST_SKILLS} picked={picked} onChange={(p) => { a.setMsg(null); setPicked(p); }} labelledBy={skillId} />
          {picked.length > 0 && (
            <div className="stack">
              <EarlierNotes sessions={log.sessions} dog={one} picked={picked} />
              <WhereFields date={today} form={where} onChange={setWhere} />
              <NoteField dog={one} note={note} onChange={setNote} />
            </div>
          )}
          <button type="button" className="btn-red block" disabled={a.busy} onClick={save}><Icon name="malinois" />{a.busy ? "Saving…" : "Log training"}</button>
          <Message msg={a.msg} near />
        </>
      )}
      <ul className="dog-btns">
        <li><a className="dog-btn" href="/member/practice" onClick={onLink}><DogHead />Training log</a></li>
        {info.mediaOpen !== false && <li><a className="dog-btn" href="/member/dog#train-h" onClick={onLink}><DogHead />Send a photo or video</a></li>}
        <li><a className="dog-btn" href="/member/dog#receipt-h" onClick={onLink}><DogHead />Add a receipt or record</a></li>
      </ul>
    </section>
  );
}
