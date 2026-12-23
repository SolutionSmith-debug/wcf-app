import "../styles/donor-pages.css";
import { useState, type ReactNode } from "react";
import { money, todayEt } from "../lib/format";
import { CARE_STAGES, dogLine, type ListingWords } from "../lib/donor-pages";

const day = (ymd: string, weekday = false) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...(weekday ? { weekday: "long" } : {}), month: "long", day: "numeric", year: "numeric" });

/** The words under a listing's name: which dog it is, or when the event is. */
function about(l: ListingWords): string {
  if (l.dog) return [dogLine(l.dog, todayEt()), l.dog.stage && CARE_STAGES[l.dog.stage]].filter(Boolean).join(", ");
  if (!l.event?.start) return "";
  return l.event.end && l.event.end !== l.event.start ? `${day(l.event.start, true)} to ${day(l.event.end, true)}` : day(l.event.start, true);
}

/** How far along the goal is: a bar, and the same thing in words. */
function Given({ l }: { l: ListingWords }) {
  if (l.goal === null) return l.raised > 0 ? <p className="sp-given"><strong>{money(l.raised)}</strong> given so far</p> : null;
  const full = l.raised >= l.goal;
  return (
    <div className="sp-given">
      <span className="sp-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, (l.raised / l.goal) * 100)}%` }} /></span>
      <p><strong>{money(l.raised)}</strong> given of {money(l.goal)}{full && ". Fully sponsored, thank you."}</p>
    </div>
  );
}

/**
 * One dog, event or item to sponsor. Donors read it at /member/sponsor; staff see the same card before they open it.
 * It never says who gave, how many people did, or who a dog may go to. photo: its address, if it has one.
 * mine: what this donor gave. children: the way to give.
 */
export function SponsorCard({ l, photo, mine = 0, children }: { l: ListingWords; photo: string | null; mine?: number; children?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  const line = about(l);
  const line1 = line ? line[0].toUpperCase() + line.slice(1) : "";
  return (
    <article className="sp-card" aria-label={l.title}>
      {photo && !broken && <img src={photo} alt={l.kind === "Dog" ? `${l.title}, the dog` : ""} width="480" height="480" loading="lazy" decoding="async" onError={() => setBroken(true)} />}
      <div className="sp-words">
        <h3 className="sp-title">{l.title}</h3>
        {line1 && <p className="sp-about">{line1}</p>}
        {mine > 0 && <p className="sp-mine"><span aria-hidden="true">✓ </span>You&rsquo;ve given {money(mine)}. Thank you.</p>}
        {l.news && <div className="sp-news"><p className="sp-label">News{l.newsOn && `, ${day(l.newsOn)}`}</p><p className="sp-prose">{l.news}</p></div>}
        {l.story && <p className="sp-prose">{l.story}</p>}
        <dl className="sp-facts">
          {l.purpose && <div><dt>Your gift pays for</dt><dd>{l.purpose}</dd></div>}
          {l.fallback && <div><dt>If plans change</dt><dd>{l.fallback}</dd></div>}
          {l.ends && <div><dt>Open until</dt><dd>{day(l.ends)}</dd></div>}
        </dl>
        <Given l={l} />
        {children}
      </div>
    </article>
  );
}
