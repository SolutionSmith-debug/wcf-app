import "../styles/member-home.css";
import { useEffect, useId, useRef, useState } from "react";
import { LEVEL_STEP, PROFICIENT, commandHref, hasLevel, type CommandLevel, type PracticeDog } from "../lib/practice";
import { onLink } from "../lib/router";
import { memberApi, memberError } from "./api";

/** The slider saves this long after it stops moving. */
const SAVE_AFTER_MS = 600;

/**
 * How often the dog does a command when asked, on a slider that saves by itself. The Proficient box ticks at 100: it follows
 * the slider, so there is one thing to set, not two that could disagree.
 */
export function LevelSlider({ dog, skill, onSaved }: { dog: PracticeDog; skill: string; onSaved: (level: CommandLevel) => void }) {
  const saved = dog.levels[skill]?.percent ?? null;
  const [value, setValue] = useState<number | null>(saved);
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const waiting = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const busy = useRef(false);
  const now = useRef(saved);
  const sliderId = useId();

  // Set on the command's own page while the log stays behind it.
  useEffect(() => { now.current = saved; if (waiting.current === null && !busy.current) setValue(saved); }, [saved]);

  // One save at a time, always ending on where the slider was left.
  const save = async () => {
    clearTimeout(timer.current);
    if (busy.current) return;
    busy.current = true;
    try {
      while (waiting.current !== null) {
        const percent: number = waiting.current;
        waiting.current = null;
        const { level } = await memberApi.setLevel({ dog: dog.ref, skill, percent });
        now.current = level.percent;
        onSaved(level);
        if (waiting.current === null) setState({ ok: true, text: "Saved" });
      }
    } catch (e) {
      waiting.current = null;
      // Never leave a number on screen that WCF doesn't have.
      setValue(now.current);
      setState({ ok: false, text: `Not saved. ${memberError(e)}` });
    } finally {
      busy.current = false;
    }
  };
  const move = (percent: number) => {
    setValue(percent);
    setState(null);
    waiting.current = percent;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
  };
  // Leaving the page right after a change still saves it.
  const last = useRef(save);
  last.current = save;
  useEffect(() => () => { if (waiting.current !== null) void last.current(); }, []);

  const done = value === PROFICIENT;
  return (
    <div className="cmd-level">
      <label className="sr-only" htmlFor={sliderId}>How often {dog.name} does {skill} when asked</label>
      <input id={sliderId} type="range" min={0} max={PROFICIENT} step={LEVEL_STEP} value={value ?? 0}
        aria-valuetext={value === null ? "Not set yet" : done ? "100 percent, proficient" : `${value} percent`} onChange={(e) => move(Number(e.target.value))} />
      <span className="cmd-pct" aria-hidden="true">{value === null ? "Not set" : `${value}%`}</span>
      <span className="cmd-prof" data-on={done || undefined} aria-hidden="true">
        <svg viewBox="0 0 20 20" width="20" height="20"><rect x="1" y="1" width="18" height="18" rx="2" />{done && <path d="M5 10.5l3.5 3.5L15 6.5" />}</svg>
        Proficient
      </span>
      <span className={state?.ok === false ? "cmd-saved error" : "cmd-saved"} role="status">{state?.text}</span>
    </div>
  );
}

/** One command on the Practice log: a box for "we practiced this", its name (which opens its lesson), and the slider. */
export function CommandRow({ dog, skill, picked, onPick, onSaved }: {
  dog: PracticeDog; skill: string; picked: boolean; onPick: (on: boolean) => void; onSaved: (level: CommandLevel) => void;
}) {
  return (
    <li>
      <label className="cmd-check">
        <input type="checkbox" checked={picked} onChange={(e) => onPick(e.target.checked)} />
        <span className="sr-only">Practiced {skill}</span>
      </label>
      <a className="go cmd-name" href={commandHref(skill)} onClick={onLink}>{skill}</a>
      {hasLevel(skill) && <LevelSlider key={dog.ref} dog={dog} skill={skill} onSaved={onSaved} />}
    </li>
  );
}
