// Made-up alerts and settings for DEV_MOCK=1 on localhost only. Every person, address and record here is fictional.

import type { AlertKind, AlertSave, AlertSettingRow, ReportKey, ReportSettingRow } from "../src/lib/alerts";
import type { TrackKey } from "../src/lib/tracks";

const ymd = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);
const at = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600000).toISOString().replace(/\.\d{3}Z$/, "Z");

type Raw = { kind: AlertKind; area: string; title: string; id: string; person: string | null; name: string; detail: string | null; link: string | null; hoursAgo: number };
const RAW: Raw[] = [
  { kind: "call_request", area: "Resiliency", title: "Asked for a call", id: "a0XSAMPLE000010", person: "003SAMPLE0000002", name: "Dana Whitfield", detail: "Pending Outreach", link: null, hoursAgo: 1 },
  { kind: "interest", area: "Resiliency", title: "New interest form", id: "003SAMPLE0000004", person: "003SAMPLE0000004", name: "Alicia Moreno", detail: null, link: null, hoursAgo: 20 },
  { kind: "dog_app", area: "Service dog", title: "New service dog application", id: "a0ZSAMPLE000001", person: "003SAMPLE0000003", name: "Marcus Bell", detail: "Application Submitted", link: "/service-dog/application/a0ZSAMPLE000001", hoursAgo: 26 },
  { kind: "inquiry", area: "Community", title: "Website inquiry", id: "a0XSAMPLE000031", person: null, name: "Pat Lindqvist", detail: null, link: "/summary/community", hoursAgo: 30 },
  { kind: "lapsed", area: "Resiliency", title: "Check-in not done", id: "a0XSAMPLE000041", person: "003SAMPLE0000001", name: "Jordan Reyes", detail: "30-Day check-in", link: null, hoursAgo: 50 },
  { kind: "upload", area: "Service dog", title: "Handler upload", id: "a0XSAMPLE000051", person: "003SAMPLE0000005", name: "Tom Okafor", detail: "receipt", link: "/service-dog/uploads", hoursAgo: 52 },
  { kind: "partner", area: "Community", title: "Partnership inquiry", id: "a0XSAMPLE000006", person: "003SAMPLE0000006", name: "Riverside VFW Post", detail: null, link: null, hoursAgo: 75 },
  { kind: "form_error", area: "Systems", title: "Form problem", id: "a0XSAMPLE000061", person: null, name: "Service dog application", detail: "Open", link: "/systems", hoursAgo: 98 },
  { kind: "intake", area: "Resiliency", title: "Intake done", id: "a0XSAMPLE000071", person: "003SAMPLE0000001", name: "Jordan Reyes", detail: null, link: null, hoursAgo: 120 },
];

const done = new Set<string>();
const keyOf = (r: Raw) => `${r.kind}:${r.id}:${ymd(Math.floor(r.hoursAgo / 24))}`;

const AREA: Record<TrackKey, string> = { resiliency: "Resiliency", facilitator: "None", k9: "Service dog", community: "Community" };

export function mockAlerts(track: TrackKey | null = null) {
  // Sample data only: once every sample alert is done, they all come back, so there is always something to try.
  if (RAW.every((r) => done.has(keyOf(r)))) done.clear();
  const raw = RAW.filter((r) => !track || r.area === AREA[track]);
  const all = raw.map((r) => ({
    key: keyOf(r), kind: r.kind, area: r.area, title: r.title, name: r.name, detail: r.detail, personId: r.person,
    link: r.link ?? (r.person ? `/person/${r.person}` : null), on: ymd(Math.floor(r.hoursAgo / 24)), at: at(r.hoursAgo),
  }));
  const open = all.filter((a) => !done.has(a.key));
  return {
    asOf: at(0), days: 14, count: open.length, done: all.length - open.length, items: open,
    kinds: [...new Map(raw.map((r) => [r.kind, { key: r.kind, label: r.title, area: r.area }])).values()],
    superAdmin: !track,
  };
}

export function mockMarkAlerts(keys: string[], isDone: boolean): number {
  for (const k of keys) (isDone ? done.add(k) : done.delete(k));
  return done.size;
}

// ── settings ────────────────────────────────────────────────────────────────

const BOOK = [
  { key: "admin", name: "WCF Admin", email: "admin@example.org" },
  { key: "info", name: "WCF Info", email: "info@example.org" },
  { key: "coordinator", name: "Sample Coordinator", email: "coordinator@example.org" },
  { key: "trainer", name: "Sample Trainer", email: "trainer@example.org" },
  { key: "community", name: "Sample Community Lead", email: "community@example.org" },
];
const STAFF = [
  { id: "005SAMPLE000000002", name: "Sample Coordinator" },
  { id: "005SAMPLE000000001", name: "Sample Staff" },
  { id: "005SAMPLE000000003", name: "Sample Trainer" },
];

const KINDS: [AlertKind, string, string, string, "" | "responder" | "admin", "urgent" | "systems" | null, boolean][] = [
  ["interest", "Resiliency", "New interest form", "Someone sent the Resiliency interest form.", "", null, true],
  ["intake", "Resiliency", "Intake done", "Someone finished their Resiliency intake check-in.", "", null, true],
  ["high_risk", "Resiliency", "High-risk result", "A check-in came back high-risk. Only safety responders ever get it, without the reason or any score.", "responder", "urgent", true],
  ["call_request", "Resiliency", "Asked for a call", "A member pressed \"Ask WCF to call me\" in the app.", "", "urgent", true],
  ["lapsed", "Resiliency", "Check-in not done", "A participant's check-in reminders ran out without a reply.", "", null, true],
  ["removal", "Resiliency", "Removed or reinstated", "Someone was removed from the Resiliency program, or reinstated.", "", null, true],
  ["dog_app", "Service dog", "New service dog application", "Someone sent a service dog application.", "", null, true],
  ["dog_checkin", "Service dog", "Dog check-in returned", "A handler sent a dog behavior check-in.", "", null, true],
  ["upload", "Service dog", "Handler upload", "A dog handler sent a photo, video, receipt or dog record nobody has opened yet.", "", null, true],
  ["quiz", "Service dog", "Quiz answer to mark", "A handler's quiz has written answers waiting for a trainer.", "", null, true],
  ["inquiry", "Community", "Website inquiry", "Someone wrote to WCF through the website's Contact Us form.", "", null, true],
  ["partner", "Community", "Partnership inquiry", "An organization asked about partnering with WCF.", "", null, true],
  ["volunteer", "Community", "Volunteer application", "Someone asked to volunteer.", "", null, true],
  ["event_signup", "Community", "Event sign-up", "Someone signed up for a WCF event.", "", null, true],
  ["community_post", "Community", "Community post to read", "A post matched a watch phrase or was reported, or a private message was reported. Google Chat only.", "", "urgent", false],
  ["form_error", "Systems", "Form problem", "A website form could not save to Salesforce.", "", null, true],
  ["job_failed", "Systems", "Scheduled job failed", "An automatic Salesforce job failed. Salesforce admins only.", "admin", null, true],
  ["system_watch", "Systems", "Systems check", "The hourly systems check found something wrong. Google Chat only.", "admin", "systems", false],
];

const RES = [["intake", "Interest and intake"], ["current", "Current and next cohort"], ["past", "Finished cohorts"], ["recorded", "Outreach recorded"], ["history", "Outreach in the last 30 days"]];
const DOG = [["form_errors", "Form errors"], ["new_apps", "New applications"], ["waiting", "Waiting for outreach"], ["open", "Open applications"], ["not_res", "Applicants who have not finished Resiliency"], ["recorded", "Outreach recorded"], ["history", "Earlier outreach in the last 30 days"], ["stages", "All applications by stage"], ["dog_checkins", "Dog behavior check-ins"]];
const CR = [["received", "New arrivals"], ["waiting", "Waiting for follow-up"], ["updated", "Updated (counts)"], ["contacted", "Contacted, follow-up still open"], ["gifts", "Website donations"], ["events", "Event sign-ups"]];
const REPORTS: [ReportKey, string, string, boolean, boolean, string[], string[][]][] = [
  ["res.daily", "Resiliency daily summary", "Every morning about 7:50 AM ET; skipped when nothing is new", true, true, ["coordinator", "admin", "info"], RES],
  ["res.weekly", "Resiliency weekly report", "Mondays about 8:50 AM ET", false, true, ["coordinator", "admin"], RES],
  ["dog.daily", "Service dog daily summary", "Every morning at 7 AM ET; skipped when nothing happened", true, true, ["trainer", "admin", "info"], DOG],
  ["dog.weekly", "Service dog weekly summary", "Mondays at 7 AM ET", false, true, ["trainer", "coordinator", "admin"], DOG],
  ["cr.daily", "Community relations daily summary", "Every morning at 7 AM ET; skipped when nothing is waiting or new", true, true, ["community", "info", "admin"], CR],
  ["cr.weekly", "Community relations weekly summary", "Mondays at 7 AM ET", false, true, ["community", "admin"], [...CR, ["skills", "Volunteers by skill"]]],
  ["cr.alert", "New inquiry or volunteer email", "As each one arrives", false, false, ["community", "info"], []],
];

type AlertState = { active: boolean; audience: "everyone" | "chosen"; people: string[]; chat: "urgent" | "systems" | "off" | null; changedOn: string };
type ReportState = { active: boolean; hidden: string[]; recipients: string[]; changedOn: string };
const alertState = new Map<AlertKind, AlertState>();
const reportState = new Map<ReportKey, ReportState>();

const locked = (daily: boolean, summary: boolean) => (!summary ? [] : daily ? ["admin", "info"] : ["admin"]);

export function mockAlertSettings() {
  const alerts: AlertSettingRow[] = KINDS.map(([key, area, label, about, gate, chatDefault, inApp]) => {
    const s = alertState.get(key);
    const chat = !s || s.chat === null ? chatDefault : s.chat === "off" ? null : s.chat;
    return {
      key, area: area as AlertSettingRow["area"], label, about, gate, inApp, locked: key === "high_risk",
      active: key === "high_risk" || !s || s.active, audience: s?.audience ?? "everyone",
      people: (s?.people ?? []).map((id) => ({ id, name: STAFF.find((x) => x.id === id)?.name ?? null, appUser: true })),
      chat: key === "high_risk" && chat !== "urgent" ? null : chat, chatDefault, chatChoices: key === "high_risk" ? ["urgent", "off"] : ["urgent", "systems", "off"],
      changedBy: s ? "Sample Staff" : null, changedOn: s?.changedOn ?? null,
    };
  });
  const reports: ReportSettingRow[] = REPORTS.map(([key, label, schedule, daily, summary, defaults, sections]) => {
    const s = reportState.get(key);
    const lock = locked(daily, summary);
    const keys = [...new Set([...(s?.recipients ?? defaults), ...lock])];
    return {
      key, label, schedule, active: !s || s.active, saved: !!s,
      sections: sections.map(([k, l]) => ({ key: k, label: l, on: !s?.hidden.includes(k) })),
      recipients: keys.flatMap((k) => BOOK.filter((b) => b.key === k).map((b) => ({ ...b, locked: lock.includes(k) }))),
      changedBy: s ? "Sample Staff" : null, changedOn: s?.changedOn ?? null,
    };
  });
  return { asOf: at(0), alerts, reports, staff: STAFF, addressBook: BOOK };
}

/** The same rules as WCF_AlertSettings.save: a refusal code, or the page as it now stands. */
export function mockAlertSave(b: AlertSave): string | ReturnType<typeof mockAlertSettings> {
  const changedOn = at(0);
  if (b.kind === "alert") {
    const k = KINDS.find((x) => x[0] === b.key)!;
    if (b.key === "high_risk") {
      if (!b.active || b.audience !== "everyone" || b.people.length) return "locked";
      if (b.chat === "systems") return "safety_space_only";
    }
    if (!k[6] && (!b.active || b.audience !== "everyone" || b.people.length)) return "chat_only";
    if (b.people.some((p) => !STAFF.some((s) => s.id === p))) return "not_app_user";
    if (b.audience === "chosen" && !b.people.length) return "choose_people";
    alertState.set(b.key, { active: b.active, audience: b.audience, people: b.audience === "chosen" ? b.people : [], chat: b.chat, changedOn });
  } else {
    const r = REPORTS.find((x) => x[0] === b.key)!;
    if (b.hidden.some((h) => !r[6].some(([k]) => k === h))) return "bad_request";
    if (b.recipients.some((t) => !BOOK.some((x) => x.key === t))) return "not_in_address_book";
    if (locked(r[3], r[4]).some((l) => !b.recipients.includes(l))) return "locked";
    if (!b.recipients.length) return "no_recipients";
    reportState.set(b.key, { active: b.active, hidden: b.hidden, recipients: b.recipients, changedOn });
  }
  return mockAlertSettings();
}
