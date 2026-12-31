/**
 * WCF's area marks (Seth, Dec 24 2026: "integrate some dumbbell icons", "the outline of a Malinois facing directly forward with
 * its ears up for the dog side of things", "we should brand other pages as well"). One line drawing for each kind of page, in a
 * 24 by 24 box: beside its name in the menu, in the cut-corner tile at its title (titleMark, which the frames put on the page), and on buttons (Icon).
 */
export const MARKS = {
  malinois: "M12 6.6 9.7 6.4 6 1.5C4.3 4 3.9 7 4.6 9.8c-.5 1.8-.3 3.2.6 4.6l2.1 1.8 1.6 4.6 1.7 1.7h2.8l1.7-1.7 1.6-4.6 2.1-1.8c.9-1.4 1.1-2.8.6-4.6.7-2.8.3-5.8-1.4-8.3l-3.7 4.9zM8.8 12h.01M15.2 12h.01M11.4 18.2h1.2",
  dumbbell: "M8 12h8M5 7h3v10H5zM16 7h3v10h-3zM2 10v4M22 10v4",
  home: "M3 11.5 12 3l9 8.5M5.5 9.5V21h13V9.5",
  bell: "M5 17h14l-2-3v-4a5 5 0 0 0-10 0v4zM10 20.5h4M12 5V3",
  page: "M5 3h9l5 5v13H5zM14 3v5h5M8.5 13h7M8.5 17h7",
  clock: "M12 3a9 9 0 1 0 .01 0zM12 7.5V12l3.5 2.5",
  /** Resiliency: a flag on the top. */
  peak: "M2.5 20 9 8l4 7 2.5-4 6 9zM9 8V3l4.5 1.8L9 6.5",
  people: "M9 4.5a3.5 3.5 0 1 0 .01 0zM2.5 20.5c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.8c2 .8 3 2.7 3 5.7",
  chat: "M3 4h18v12H11l-5 4.5V16H3zM8 10h.01M12 10h.01M16 10h.01",
  calendar: "M4 5.5h16V20H4zM4 10h16M8 3v4M16 3v4",
  heart: "M12 20.5 3.5 12V7L7 4h2l3 3 3-3h2l3.5 3v5z",
  bars: "M3 21h18M6 21v-7M12 21V4M18 21V10",
  bag: "M4 8h16l-1 13H5zM8.5 11V6.5a3.5 3.5 0 0 1 7 0V11",
  columns: "M3 9l9-6 9 6zM5 21h14M7 12v6M12 12v6M17 12v6",
  /** The roadmap: a road with its middle line. */
  road: "M4.5 21 9 3M19.5 21 15 3M12 3.5v3M12 10v3.5M12 17.5V21",
  key: "M8 11.5a4.5 4.5 0 1 0 .01 0zM11.5 12.5 20 4M16.5 7.5l3 3",
  help: "M12 3a9 9 0 1 0 .01 0zM12 7.5v9M7.5 12h9",
  person: "M12 3.5a4 4 0 1 0 .01 0zM4 21c0-5 3.5-7 8-7s8 2 8 7",
  camera: "M3 7h4.5L9 4h6l1.5 3H21v13H3zM12 10a3.3 3.3 0 1 0 .01 0z",
  clipboard: "M8 5H5v16h14V5h-3M8 3h8v4H8zM8.5 14l2.5 2.5 4.5-5",
} as const;
export type MarkName = keyof typeof MARKS;

/** The groups of both menus. */
const GROUP: Record<string, MarkName> = {
  programs: "people", dogs: "malinois", community: "chat", money: "bars", org: "columns",
  dog: "malinois", resiliency: "peak", events: "calendar", giving: "heart", help: "help",
};
export const groupMark = (id: string): MarkName | undefined => GROUP[id];

/** Every member page. */
const MEMBER: Record<string, MarkName> = {
  home: "home", board: "columns", fitness: "dumbbell", leaderboard: "bars", apply: "malinois", dog: "malinois", dogHealth: "malinois", dogFood: "malinois", dogFeeding: "malinois", labs: "page", practice: "malinois", training: "malinois", oneOnOne: "malinois", dogLessons: "malinois", dogTag: "malinois",
  class: "peak", workbook: "page", checks: "clipboard", checkin: "clipboard", certificate: "peak", community: "chat", messages: "chat", fromWcf: "chat", graduates: "people",
  events: "calendar", pass: "calendar", volunteer: "heart", outreach: "heart", giving: "heart", sponsor: "heart", impact: "bars", shop: "bag", help: "help", book: "calendar", feedback: "chat", account: "person", photo: "camera",
};
export const memberMark = (page: string): MarkName | undefined => MEMBER[page];

/** Every staff page inside the app's frame, and each program's part of a shared one. A new one needs its mark here: a test checks the menu. */
const STAFF: Record<string, MarkName> = {
  home: "home", teamChat: "chat", social: "chat", socialChat: "chat", calendar: "calendar", feedback: "chat", work: "clipboard", alerts: "bell", alertSettings: "bell", summary: "page", time: "clock",
  people: "people", person: "person", mergePair: "people", merge: "people",
  resiliency: "peak", teams: "peak", nextClass: "peak", classSetup: "peak", classNotes: "peak", classPeople: "people", classPerson: "person", formTime: "clock", runClass: "peak", missionBrief: "clock", classSlides: "peak", classRecords: "clipboard", classRecord: "clipboard", dropoff: "bars", progress: "bars", weeklyChecks: "clipboard", workbook: "chat",
  fitness: "dumbbell", labs: "page", personLabs: "page", k9: "malinois", dogReview: "malinois", handlerUploads: "malinois", handlerPractice: "malinois", training: "malinois", trainingSessions: "malinois", trainingSession: "malinois", dogLessons: "malinois", dogs: "malinois", dog: "malinois", dogFeeding: "malinois", documents: "page",
  dogDropoff: "bars", dogQuestions: "chat", dogDocuments: "page", communityDocuments: "page",
  forum: "chat", volunteers: "heart", outreachVolunteer: "heart", largeEvents: "calendar", largeEvent: "calendar", eventSignups: "calendar", eventSignupsEvent: "calendar", eventSignupsPerson: "calendar",
  eventPlan: "calendar", checkin: "clipboard", checkinEvent: "clipboard", checkinScan: "clipboard", appEvents: "calendar", websiteEvents: "calendar", marketing: "bars",
  development: "heart", giving: "heart", givingDonor: "heart", thankYous: "heart", geography: "bars", donorPages: "heart", sponsorShare: "camera", store: "bag", finance: "bars",
  approvals: "clipboard", board: "columns", boardMeeting: "columns", boardItem: "columns", boardReviews: "columns", boardCycle: "columns", boardRoster: "columns", boardRegister: "columns", systems: "columns", registrations: "page", registration: "page", roadmap: "road", roadmapItem: "road", roadmapWorkbook: "road", staffAccess: "key", agents: "chat", connectAgent: "chat",
};
export const staffMark = (route: string): MarkName | undefined => STAFF[route];

/** What a frame puts on <main>, so the page's title shows its mark ("THE MARK" in app.css). */
export const titleMark = (mark: MarkName | undefined): { "data-mark"?: MarkName; style?: Record<string, string> } =>
  mark ? { "data-mark": mark, style: { "--mark": markTile(mark) } } : {};

/** A mark cut out of a tile with the button's two cut corners, as a mask, so the tile takes any color. */
const markTile = (mark: MarkName): string =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><mask id="m"><path fill="#fff" d="M9 0H40V31L31 40H0V9z"/><path transform="translate(8 8)" fill="none" stroke="#000" stroke-width="2" stroke-linecap="square" d="${MARKS[mark]}"/></mask><path mask="url(#m)" d="M0 0H40V40H0z"/></svg>`)}")`;
