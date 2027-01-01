import type { TimelineEvent, TimelinePage } from "./tools-types";
import { offered, type MyTrack } from "./tracks";

/** Each page a line can open: its address, and the menu page that decides whether this person has it. */
const PAGE: Record<TimelinePage, { route: string; at: (id: string) => string }> = {
  dog: { route: "dogs", at: (id) => `/service-dog/dogs/${id}` },
  application: { route: "k9", at: (id) => `/service-dog/application/${id}` },
  session: { route: "trainingSessions", at: (id) => `/training/one-on-one/${id}` },
  event: { route: "eventSignups", at: (id) => `/event-signups/${id}` },
};

/** Where a line on someone's timeline leads, or null where it has no page or this staff member doesn't have that page. */
export function timelineHref(e: Pick<TimelineEvent, "cohortId" | "opens">, me: MyTrack): string | null {
  if (e.cohortId) return offered(me, "resiliency") ? `/resiliency?cohort=${encodeURIComponent(e.cohortId)}` : null;
  const p = e.opens && PAGE[e.opens.page];
  return p && offered(me, p.route) ? p.at(encodeURIComponent(e.opens!.id)) : null;
}
