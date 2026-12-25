// Website events (warriorschoice.org): the shapes and limits shared by the staff page and the Worker
// (worker/website-events.ts, worker/website-events-routes.ts). Seth, Dec 21 2026: post, take down and archive
// the website's events from the dashboard.
//
// The website keeps three lists, each a block in WordPress:
//   upcoming  shown on the home page and /events/ (the site hides an event by itself once its day has passed)
//   past      shown on /previous-events/
//   held      a private block nobody outside WordPress sees: events taken down, or saved without posting
// Volunteer events also have a Salesforce sign-up campaign; its link is the event's button.

export type EventList = "upcoming" | "past" | "held";
export const EVENT_LISTS: readonly EventList[] = ["upcoming", "past", "held"];

export interface SiteEvent {
  /** The app's own handle for the event, kept in the website list as wcfId. */
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  /** As visitors read it: "1PM - 4PM", "Thanksgiving Day, 12PM - 4PM". */
  time: string;
  title: string;
  description: string;
  /** "Location to be announced" is fine. */
  place: string;
  /** The card's picture, from the website's media library. */
  image: string;
  /** Google Maps, shown in the event's details. Empty for none. */
  mapUrl: string;
  /** Where the button goes. */
  link: string;
  buttonText: string;
  /** The Salesforce sign-up campaign, when the button is the website's volunteer sign-up for it. */
  campaignId: string | null;
}

/** A Salesforce volunteer sign-up campaign (record type Volunteers Campaign). */
export interface SignupCampaign {
  id: string;
  name: string;
  startDate: string | null;
  active: boolean;
}

export interface WebsiteEventsData {
  /** off: not set up yet. test: changes go to private test lists only. live: changes show on the website. */
  mode: "off" | "test" | "live";
  /** The website's address, for links (https://...). Null when not set up. */
  site: string | null;
  /** Salesforce says this person may post events (permission set WCF Website Events). */
  canManage: boolean;
  /** Send back with every change, so a change made elsewhere since this was read is never overwritten. */
  version: string;
  lists: Record<EventList, SiteEvent[]>;
  /** Open (and recent) volunteer sign-up campaigns, to pick from. available false: Salesforce didn't share them. */
  campaigns: { available: boolean; rows: SignupCampaign[] };
  /** Today in Eastern time (YYYY-MM-DD): an upcoming event before this has ended and is hidden from visitors. */
  today: string;
  /** After a change: whether the website's page cache was cleared (false: visitors may see the old list for a while). */
  flushed?: boolean;
}

/** A picture already on the website, to use on an event card. */
export interface SiteImage {
  id: number;
  url: string;
  /** A smaller copy for choosing. */
  thumb: string;
  alt: string;
}

/** What staff send to add or change an event. */
export interface EventInput {
  date: string;
  time: string;
  title: string;
  description: string;
  place: string;
  image: string;
  /** An address for the map; it replaces mapUrl when given. */
  mapAddress: string;
  /** The current map, kept when no new address is given. Empty for none. */
  mapUrl: string;
  /** signup: the website's volunteer sign-up for a Salesforce campaign. link: any https web address. */
  button: "signup" | "link";
  link: string;
  buttonText: string;
  /** For a sign-up button: an existing campaign, or a new one with this name. */
  campaign: { kind: "existing"; id: string } | { kind: "new"; name: string } | null;
}

export const EVENT_LIMITS = {
  title: 120,
  time: 100,
  place: 160,
  description: 1500,
  buttonText: 30,
  url: 1000,
  mapAddress: 200,
  campaignName: 80,
  /** Per list. */
  events: 100,
  pastEvents: 300,
  /** Pictures sent from the app (bytes). */
  imageBytes: 5_000_000,
} as const;

export const SIGNUP_BUTTON = "Volunteer Sign Up";
export const LINK_BUTTON = "Learn More";

/** A campaign name like the ones staff already use: "Operation Resilient Pantry - 3/24/27". */
export function campaignNameFor(title: string, date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const when = m ? `${Number(m[2])}/${Number(m[3])}/${m[1].slice(2)}` : "";
  const t = title.trim().replace(/\s+/g, " ");
  return (when ? `${t.slice(0, EVENT_LIMITS.campaignName - when.length - 3)} - ${when}` : t.slice(0, EVENT_LIMITS.campaignName)).trim();
}

/**
 * The Google Maps address the website shows for a place, with no key needed. An apostrophe ("St. Mary's Hall") is
 * spelled out like every other mark: no link the app writes to the website holds one, and with one in it the app
 * wouldn't know its own map again.
 */
export function mapUrlFor(address: string): string {
  return `https://www.google.com/maps?q=${encodeURIComponent(address.trim()).replace(/'/g, "%27")}&output=embed`;
}
