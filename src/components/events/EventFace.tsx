import "../../styles/event-cards.css";
import { useState, type ReactNode } from "react";
import { longDay, todayEt } from "../../lib/format";
import { howSoon, type EventKind, type MemberEvent } from "../../lib/member-events";
import { Icon } from "../Icon";

// How a WCF event looks to people with an account (Seth, Dec 23 2026: "the events should have a little bit more pop, a
// little bit more information"). The member pages (src/member/Events.tsx) add the buttons; staff see the same card while
// they write it (src/pages/AppEventsPage.tsx).

/** What people read about an event: everything but the parts that belong to one member. */
export type EventWords = Pick<MemberEvent, "kind" | "name" | "start" | "end" | "time" | "place" | "address" | "cost" | "who" | "bring" | "know" | "details" | "image">;

const KIND: Record<EventKind, string> = { volunteer: "Volunteer", event: "Event", fundraiser: "Fundraiser" };

const part = (ymd: string, o: Intl.DateTimeFormatOptions) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
const lastDay = (e: Pick<EventWords, "start" | "end">) => (e.start && e.end && e.end > e.start ? e.end : null);

/** "Saturday, January 9", or "Saturday, January 9 to Sunday, January 10", with the time when staff gave one. */
export function when(e: Pick<EventWords, "start" | "end" | "time">): string {
  if (!e.start) return "Date to be confirmed";
  const last = lastDay(e), days = last ? `${longDay(e.start)} to ${longDay(last)}` : longDay(e.start);
  // "4 PM" stays in one piece at the end of a line.
  return e.time ? `${days}, ${e.time.replace(/(\d) (?=[ap]\.?m\b)/gi, "$1\u00A0")}` : days;
}

/** The day as a calendar page. Decoration: the date is always in words beside it. */
export function DateTile({ e }: { e: Pick<EventWords, "start" | "end"> }) {
  if (!e.start) return null;
  const last = lastDay(e);
  return (
    <span className="evt-date" aria-hidden="true">
      <span>{part(e.start, { month: "short" })}</span>
      <b>{part(e.start, { day: "numeric" })}</b>
      <span>{last ? `to ${part(last, { month: "short", day: "numeric" })}` : part(e.start, { weekday: "short" })}</span>
    </span>
  );
}

/**
 * The event's picture with its day on it. Without a picture (or when it has been taken off the website) the day itself is
 * the picture: a WCF poster, its color by the kind of event. Empty alt: everything a person needs is in the words.
 */
export function EventPicture({ e }: { e: EventWords }) {
  // The address of the picture that failed, not just "failed": staff may be trying another one.
  const [broken, setBroken] = useState<string | null>(null);
  if (e.image && e.image !== broken) return (
    <div className="evt-pic">
      <img src={e.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(e.image)} />
      <DateTile e={e} />
    </div>
  );
  const last = lastDay(e);
  return (
    <div className="evt-pic evt-poster" data-kind={e.kind} aria-hidden="true">
      {e.start && (
        <span className="evt-poster-day">
          <span>{part(e.start, { month: "long" })}</span>
          <b>{part(e.start, { day: "numeric" })}</b>
          <span>{last ? `to ${part(last, { month: "long", day: "numeric" })}` : part(e.start, { weekday: "long" })}</span>
        </span>
      )}
    </div>
  );
}

/** What kind of event it is, and how soon. */
export function EventTags({ e }: { e: EventWords }) {
  const soon = howSoon(e.start, e.end, todayEt());
  return <p className="evt-tags"><span className="tag">{KIND[e.kind]}</span>{soon && <span className="evt-soon">{soon}</span>}</p>;
}

/** When, where and what it costs, each on its line. A line staff left empty isn't there. */
export function EventFacts({ e }: { e: EventWords }) {
  return (
    <ul className="evt-facts">
      <li><Icon name="calendar" size={18} /><span>{when(e)}</span></li>
      {e.place && <li><Icon name="pin" size={18} /><span>{e.place}</span></li>}
      {e.cost && <li><Icon name="ticket" size={18} /><span><span className="sr-only">Cost: </span>{e.cost}</span></li>}
    </ul>
  );
}

/** One event's card: picture, kind, name, facts and the first lines of the details. children: what to press. */
export function EventCardFace({ e, children }: { e: EventWords; children?: ReactNode }) {
  return (
    <>
      <EventPicture e={e} />
      <div className="event-words">
        <EventTags e={e} />
        <h3 className="event-name">{e.name}</h3>
        <EventFacts e={e} />
        {e.details && <p className="event-details">{e.details}</p>}
        {children}
      </div>
    </>
  );
}
