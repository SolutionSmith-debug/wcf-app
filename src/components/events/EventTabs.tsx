import { useEffect, useState } from "react";
import { eventPhotoUrl, planApi } from "../../lib/event-plan-api";
import type { EventKind } from "../../lib/member-events";
import { initials } from "../../lib/photo";
import { onLink } from "../../lib/router";
import "../../styles/events.css";
import "../../styles/event-plan.css";

export type EventTab = "plan" | "tables" | "signups" | "door" | "costs";

/** One event, whichever page it's open on: its plan, tables, sign-ups, door, and costs with how it went. */
export function EventTabs({ id, kind, at }: { id: string; kind: EventKind; at: EventTab }) {
  const tabs: [EventTab, string, string][] = [
    ["plan", "Plan", `/events/${id}`], ["tables", "Tables", `/events/${id}/tables`], ["signups", "Sign-ups", `/event-signups/${id}`],
    // A volunteer event's own check-in keeps hours and reads passes; a dinner only needs who is here.
    ["door", "Check-in", kind === "volunteer" ? `/check-in/${id}` : `/events/${id}/door`], ["costs", "Costs and results", `/events/${id}/costs`],
  ];
  return (
    <nav className="vtabs" aria-label="This event">
      {tabs.map(([k, label, href]) => <a key={k} href={href} onClick={onLink} aria-current={k === at ? "page" : undefined}>{label}</a>)}
    </nav>
  );
}

/** The people on this event's list who have a profile photo. Empty while it loads, or if photos can't be reached. */
export function useEventPhotos(event: string): Set<string> {
  const [who, setWho] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    planApi.photos(event).then((r) => live && setWho(new Set(r.people))).catch(() => undefined);
    return () => { live = false; };
  }, [event]);
  return who;
}

/** Their photo, or their initials. Empty alt text: the name is always beside it. row = 56 pixels; door = big, after a scan. */
export function Face({ eventId, personId, name, has, size = "row" }: { eventId: string; personId: string | null; name: string; has: boolean; size?: "row" | "door" }) {
  const [broken, setBroken] = useState(false);
  if (!personId || !has || broken) return <span className={`avatar avatar-none face-${size}`} aria-hidden="true">{initials(name)}</span>;
  const px = size === "door" ? 160 : 56;
  return <img className={`avatar face-${size}`} src={eventPhotoUrl(eventId, personId)} alt="" width={px} height={px} loading="lazy" decoding="async" onError={() => setBroken(true)} />;
}
