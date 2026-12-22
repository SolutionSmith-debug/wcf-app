// Sample website and sign-up campaigns for local work (DEV_MOCK=1 on localhost only). Every event, place and
// campaign here is made up. Nothing leaves the Worker.

import { campaignNameFor, type EventList, type SignupCampaign, type SiteImage } from "../src/lib/website-events";
import { SalesforceError } from "./salesforce";
import type { Signups, Site } from "./website-events-routes";

const SITE = "https://sample.warriorschoice.example";
const IMG = `${SITE}/wp-content/uploads/2026/01`;

/** Today plus n days, as YYYY-MM-DD. */
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

function sampleBlocks(): Record<EventList, string> {
  const upcoming = `<!-- Sample events block -->
<div class="events-slider-wrapper"><div id="events-container"></div></div>
<script>
  window.onload = function () {
    const DISPLAY_TIMEZONE = "America/New_York";
    const allEvents = [
      {
        date: "${day(-2)}",
        time: "9AM - 12PM",
        title: "Sample Beach Clean-Up",
        description: "A made-up morning event that has already happened. Click the link below to volunteer.",
        ticketLink: "${SITE}/volunteer-sign-up/?wcf_event=701SAMPLE000001AAA",
        promoImageUrl: "${IMG}/sample-beach.jpg",
        googleMapsEmbedUrl: "",
        locationName: "Sample Beach Park",
        buttonText: "Volunteer Sign Up",
      },
      {
        date: "${day(20)}",
        time: "12PM - 3PM",
        title: "Sample Food Pantry",
        description: "Sample pantry day for veterans, first responders & families. Click the link below to volunteer.",
        ticketLink: "${SITE}/volunteer-sign-up/?wcf_event=701SAMPLE000002AAA",
        promoImageUrl: "${IMG}/sample-pantry.png",
        googleMapsEmbedUrl: "https://www.google.com/maps?q=Sample%20Hall&output=embed",
        locationName: "Sample Community Hall",
        buttonText: "Volunteer Sign Up",
      },
      {
        date: '${day(60)}',
        time: '6PM Start',
        title: 'Sample Benefit Dinner',
        description: 'A made-up ticketed dinner.', // tickets sold elsewhere
        ticketLink: 'https://tickets.example.org/sample-dinner',
        promoImageUrl: '${IMG}/sample-dinner.jpg',
        googleMapsEmbedUrl: '',
        locationName: 'Sample Ballroom',
        buttonText: 'Learn More'
      },
    ].filter(function(e){try{return new Date(e.date+"T23:59:59")>=new Date();}catch(_){return true;}});
  };
</script>`;
  const past = `<div class="events-slider-wrapper"><div id="events-container"></div></div>
<script>
  window.onload = function() {
    const allEvents = [
      { date: '${day(-200)}', time: '1PM Start', title: 'Sample Golf Day', description: 'A made-up golf day.',
        ticketLink: '#', promoImageUrl: '${IMG}/sample-golf.jpg', googleMapsEmbedUrl: '', locationName: 'Sample Links', buttonText: 'Learn More' },
    ];
    allEvents.sort((a, b) => new Date(b.date) - new Date(a.date));
  };
</script>`;
  const held = `<!-- WCF app: website events held back (taken down, or saved without posting). Private; edited by the staff app. -->
<script>const heldEvents = /*wcf-events*/[]/*/wcf-events*/;</script>`;
  return { upcoming, past, held };
}

let blocks: Record<EventList, string> | null = null;
const images: SiteImage[] = ["sample-beach.jpg", "sample-pantry.png", "sample-dinner.jpg", "sample-golf.jpg"].map((f, n) => ({
  id: 9000 + n, url: `${IMG}/${f}`, thumb: `${IMG}/${f}`, alt: `Sample picture ${n + 1}`,
}));
let campaigns: SignupCampaign[] = [
  { id: "701SAMPLE000001AAA", name: campaignNameFor("Sample Beach Clean-Up", day(-2)), startDate: day(-2), active: true },
  { id: "701SAMPLE000002AAA", name: campaignNameFor("Sample Food Pantry", day(20)), startDate: day(20), active: true },
  { id: "701SAMPLE000003AAA", name: campaignNameFor("Sample Park Day", day(40)), startDate: day(40), active: true },
];
let made = 3;

export function mockSite(): Site {
  return {
    site: SITE,
    mode: "test",
    async read() {
      blocks ??= sampleBlocks();
      return { ...blocks };
    },
    async write(list, before, raw) {
      blocks ??= sampleBlocks();
      if (blocks[list] !== before) throw new Error("sample block changed");
      blocks[list] = raw;
    },
    async flush() {
      return true;
    },
    async images() {
      return [...images].reverse();
    },
    async upload(_bytes, type, name, alt) {
      const img = { id: 9000 + images.length, url: `${IMG}/${name}`, thumb: `${IMG}/${name}`, alt: alt || (type === "image/png" ? "Sample PNG" : "Sample photo") };
      images.push(img);
      return img;
    },
  };
}

export function mockSignups(): Signups {
  const find = (id: string) => {
    const c = campaigns.find((x) => x.id === id);
    if (!c) throw new SalesforceError("not_found", "no such sample campaign");
    return c;
  };
  return {
    async overview() {
      return { canManage: true, available: true, rows: campaigns.map((c) => ({ ...c })) };
    },
    async access() {
      return true;
    },
    async get(id) {
      return { ...find(id) };
    },
    async create(name, date, _description, active) {
      made++;
      const c = { id: `701SAMPLE${String(made).padStart(6, "0")}AAA`, name, startDate: date, active };
      campaigns = [...campaigns, c];
      return { ...c };
    },
    async setActive(id, active) {
      const c = find(id);
      c.active = active;
      return { ...c };
    },
  };
}

/** For tests: start again from the sample lists. */
export function resetMockSite(): void {
  blocks = null;
}
