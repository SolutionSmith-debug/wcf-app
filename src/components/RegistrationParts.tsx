import { shortDate } from "../lib/format";
import { REG_MAX as MAX, REG_PLACES, REVIEWS, STANDINGS, daysLeft, isLate, standingLabel, type Registration, type Standing } from "../lib/registrations";
import type { StateLink } from "../lib/reg-links";
import type { Field } from "./OpForm";

/** The pieces the list of state registrations and one place's page share. */
export const REG_NEW: Field[] = [{ name: "place", label: "Place", kind: "select", options: REG_PLACES.map(([value, label]) => ({ value, label })), required: true }];
export const REG_FIELDS: Field[] = [
  { name: "standing", label: "Standing", kind: "select", options: STANDINGS, required: true },
  { name: "due", label: "Due or expires", kind: "date", hint: "Super admins are reminded from 60 days before." },
  { name: "next", label: "Next step", kind: "text", max: MAX.next },
  { name: "number", label: "Registration number", kind: "text", max: MAX.number },
  { name: "fee", label: "Fee", kind: "text", max: MAX.fee, hint: "$25, or $15 plus $100 if late." },
  { name: "how", label: "How it is filed", kind: "text", max: MAX.how, hint: "Online, by mail or by email, and when it opens." },
  { name: "signers", label: "Who signs", kind: "text", max: MAX.signers, hint: "Two officers. One officer, with a notary." },
  { name: "review", label: "CPA review or audit", kind: "select", options: REVIEWS },
  { name: "notes", label: "Notes", kind: "area", max: MAX.notes, rows: 5, hint: "What was checked, and where. Never a user name or password." },
];

export const StandingTag = ({ s }: { s: Standing }) => <span className={s === "fix" ? "tag tag-miss" : "tag"}>{standingLabel(s)}</span>;

export function DueCell({ r, today }: { r: Registration; today: string }) {
  if (!r.due) return <span className="muted">No date</span>;
  // Filed and waiting: the date it was filed for isn't late any more.
  const settled = r.standing === "off" || (r.standing === "waiting" && r.remind !== "due");
  return (
    <>
      <span className="reg-day">{shortDate(r.due)}</span>
      {!settled && (isLate(r, today) ? <span className="tag-overdue">{daysLeft(r.due, today)}</span> : <span className="reg-sub">{daysLeft(r.due, today)}</span>)}
    </>
  );
}

/** A state's own pages. */
export const StateLinks = ({ links, place }: { links: StateLink[]; place: string }) => (
  <ul className="reg-links">
    {links.map((l) => <li key={l.label}><a className="go" href={l.href} target="_blank" rel="noopener noreferrer">{l.label}<span className="sr-only"> ({place}, opens in a new tab)</span></a></li>)}
  </ul>
);
