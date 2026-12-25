import { useEffect, useState } from "react";
import { eventPhotoUrl, largeApi, planApi } from "../../lib/event-plan-api";
import type { EventKind } from "../../lib/member-events";
import { initials } from "../../lib/photo";
import { onLink } from "../../lib/router";
import "../../styles/events.css";
import "../../styles/event-plan.css";

export type EventTab = "signups" | "door" | "costs";

/** One event, whichever page it's open on: its sign-ups, its door, and its costs with how it went. */
export function EventTabs({ id, kind, at }: { id: string; kind: EventKind; at: EventTab }) {
  const large = usePartOf().get(id);
  const tabs: [EventTab, string, string][] = [
    ["signups", "Sign-ups", `/event-signups/${id}`],
    // A volunteer event's own check-in keeps hours and reads passes; a dinner only needs who is here.
    ["door", "Check-in", kind === "volunteer" ? `/check-in/${id}` : `/events/${id}/door`], ["costs", "Costs and results", `/events/${id}/costs`],
  ];
  return (
    <>
      {large && <p className="le-part">Part of <a className="link-btn" href={`/large-events/${large.id}`} onClick={onLink}>{large.name}</a>, with its plan and tables.</p>}
      <nav className="vtabs" aria-label="This event">
        {tabs.map(([k, label, href]) => <a key={k} href={href} onClick={onLink} aria-current={k === at ? "page" : undefined}>{label}</a>)}
      </nav>
    </>
  );
}

/** Which large event each event is part of. Empty while it loads, or if that can't be read. */
export function usePartOf(): Map<string, { id: string; name: string }> {
  const [of, setOf] = useState<Map<string, { id: string; name: string }>>(new Map());
  useEffect(() => {
    let live = true;
    largeApi.list().then((d) => {
      const names = new Map(d.items.map((x) => [x.id, x.name]));
      if (live) setOf(new Map(d.inOne.flatMap(({ eventId, largeId }) => { const name = names.get(largeId); return name ? [[eventId, { id: largeId, name }] as const] : []; })));
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return of;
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
