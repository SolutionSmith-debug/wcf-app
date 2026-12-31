import { onLink, type BoardTab } from "../lib/router";
import { PageTabs } from "./PageTabs";
import { etInput, fromEtInput, addDays } from "../lib/format";
import type { BoardRoles } from "../lib/board-types";

/** The board's pages, for whoever holds a board role. runs: the Secretary or the Chair. */
export function BoardTabs({ here, runs }: { here: BoardTab | "reviews"; runs: boolean }) {
  const tab = (key: BoardTab | "reviews", label: string) => ({ href: key === "meetings" ? "/board" : key === "reviews" ? "/board/reviews" : `/board?tab=${key}`, label, on: here === key });
  return <PageTabs label="Board" tabs={[tab("meetings", "Meetings"), tab("items", "Review items"), ...(runs ? [tab("chat", "Chat"), tab("members", "Members")] : []), tab("reviews", "7-day reviews")]} />;
}

/** The template's rules, shown wherever directors' review happens. */
export function BoardRules() {
  return (
    <div className="notice board-rules" role="note" aria-label="How board review works">
      <p><strong>Review is not authorization.</strong> Notes and read receipts are not votes, and no response is not consent.
        The board acts only at a verified meeting or by verified written action; the Secretary records that afterward.</p>
    </div>
  );
}

export function roleWords(r: BoardRoles): string {
  const w: string[] = [];
  if (r.secretary) w.push("Secretary");
  if (r.chair) w.push("Chair");
  if (r.responder) w.push("staff contact");
  if (r.director) w.push(r.seatName ? `director (${r.seatName})` : "director");
  return w.join(", ");
}

/** Links between the board pages, for those who can open them. */
export function BoardNav({ roles, here }: { roles: BoardRoles; here: "board" | "roster" | "register" | "cycle" }) {
  const privy = roles.secretary || roles.chair;
  return (
    <nav className="top-links board-nav" aria-label="Board pages">
      {here !== "board" && <a className="go" href="/board/reviews" onClick={onLink}>All reviews</a>}
      {privy && here !== "roster" && <a className="go" href="/board/roster" onClick={onLink}>Roster</a>}
      {privy && here !== "register" && <a className="go" href="/board/register" onClick={onLink}>Governance register</a>}
    </nav>
  );
}

/**
 * The 7-day cadence: day 1 opens, day 4 questions due, day 5 one set of answers, day 7 closes. Any date left empty is
 * filled from the opening time, same time of day in Eastern time.
 */
export function withCadence(b: Record<string, unknown>): Record<string, unknown> {
  const opens = typeof b.opensAt === "string" ? etInput(b.opensAt) : "";
  if (!opens) return b;
  const at = (n: number) => fromEtInput(`${addDays(opens.slice(0, 10), n)}${opens.slice(10)}`);
  return { ...b, questionsDue: b.questionsDue ?? at(3), answersDue: b.answersDue ?? at(4), closesAt: b.closesAt ?? at(6) };
}

export const CHECK_LABEL = {
  version: "Version number and date are right",
  title: "Every item's title matches its wording",
  permissions: "Only the verified roster can open it (no share links)",
  links: "Every link and attachment opens",
  legible: "Readable on a phone and when printed",
} as const;
