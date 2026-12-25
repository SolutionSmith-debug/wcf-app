import "../styles/donor-pages.css";
import { useState, type ReactNode } from "react";
import { money, todayEt } from "../lib/format";
import { CARE_STAGES, dogLine, openUntil, progress, type ListingWords, type ShownMedia } from "../lib/donor-pages";
import { SponsorGallery } from "./SponsorGallery";

/** Where one listing is on the Sponsor page. */
export const cardId = (code: string) => `sp-${code}`;
export const day = (ymd: string, weekday = false) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...(weekday ? { weekday: "long" } : {}), month: "long", day: "numeric", year: "numeric" });

/** The words under a listing's name: which dog it is, or when the event is. */
function about(l: ListingWords): string {
  if (l.dog) return [dogLine(l.dog, todayEt()), l.dog.stage && CARE_STAGES[l.dog.stage]].filter(Boolean).join(", ");
  if (!l.event?.start) return "";
  return l.event.end && l.event.end !== l.event.start ? `${day(l.event.start, true)} to ${day(l.event.end, true)}` : day(l.event.start, true);
}

/** How far along the goal is, in a few words: "50% there, $3,000 to go". */
export function goalWords(l: Pick<ListingWords, "goal" | "raised">): string {
  const p = progress(l);
  return !p ? "" : p.left === 0 ? "Fully sponsored" : p.percent === 0 ? `${money(p.left)} to go` : `${p.percent}% there, ${money(p.left)} to go`;
}
export const GoalBar = ({ l }: { l: Pick<ListingWords, "goal" | "raised"> }) =>
  l.goal ? <span className="sp-bar" aria-hidden="true">{l.raised > 0 && <i style={{ width: `${Math.min(100, (l.raised / l.goal) * 100)}%` }} />}</span> : null;

/** How far along the goal is: a bar, and the same thing in words. */
function Given({ l, closed }: { l: ListingWords; closed: boolean }) {
  if (l.goal === null || closed) return l.raised > 0 ? <p className="sp-given"><strong>{money(l.raised)}</strong> given{!closed && " so far"}</p> : null;
  const full = l.raised >= l.goal;
  return (
    <div className="sp-given">
      <p className="sp-goal"><b>{goalWords(l)}</b>{full && ", thank you"}</p>
      <GoalBar l={l} />
      <p>{money(l.raised)} given of {money(l.goal)}</p>
    </div>
  );
}

/**
 * One dog, program, event or item to sponsor. Donors read it at /member/sponsor; staff see the same card before they open it.
 * It never says who gave, how many people did, or who a dog may go to. photo: its address, if it has one.
 * media: photos and videos of what the gifts pay for.
 * closed: no goal is shown, since nobody can give to it. mine: what this donor gave. children: the way to give.
 */
export function SponsorCard({ l, photo, media, mine = 0, closed = false, children }: { l: ListingWords; photo: string | null; media: ShownMedia[]; mine?: number; closed?: boolean; children?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  const line = about(l);
  const line1 = line ? line[0].toUpperCase() + line.slice(1) : "";
  const until = openUntil(l, closed);
  return (
    <article className="sp-card" id={cardId(l.code)} tabIndex={-1} aria-label={l.title}>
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
          {until && <div><dt>Open until</dt><dd>{day(until)}</dd></div>}
        </dl>
        <Given l={l} closed={closed} />
        {children}
      </div>
      <SponsorGallery title={l.title} media={media} />
    </article>
  );
}
