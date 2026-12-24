import { useState } from "react";
import { recentSkills } from "../lib/practice";

/** The skills to pick from when logging practice: the ones worked on last, and "More skills" for the rest. Once one of the rest is picked it stays in view. */
export function SkillPills({ skills, sessions, first, picked, onChange, labelledBy }: {
  skills: string[]; sessions: { skills: string[] }[]; first: number; picked: string[]; onChange: (picked: string[]) => void; labelledBy: string;
}) {
  const [all, setAll] = useState(false);
  const top = recentSkills(skills, sessions, first);
  const shown = all || skills.length <= first + 1 ? skills : skills.filter((k) => top.includes(k) || picked.includes(k));
  const toggle = (k: string) => onChange(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);
  return (
    <div className="pick-skills" role="group" aria-labelledby={labelledBy}>
      {shown.map((k) => <button key={k} type="button" className="chip" aria-pressed={picked.includes(k)} onClick={() => toggle(k)}>{k}</button>)}
      {shown.length < skills.length && <button type="button" className="link-btn" onClick={() => setAll(true)}>More skills</button>}
    </div>
  );
}
