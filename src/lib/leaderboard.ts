// The leaderboard on the Fitness page (Seth, Dec 24 2026: "our leaderboard are visible to everyone". First asked for as "for the graduates, we should do a 1 rep max and
// leaderboard for squat, bench, deadlift, and time to run. Valid proof must be submitted to the Warriors Choice team
// before"; then "timed 880 and timed 1 mile and 3 mile", and "the MURF workout and the PFT or CFT from the Marine Corps, the
// AFT for the Army … or the other branches"). Used by the page, the Worker and the tests; WCF_Leaderboard holds the same
// list of events, and a test compares the two.
//
// Cleans, the clean and press, the clean and jerk and the snatch, and showing the video with a result (Seth and A.J., Dec 24 2026). A
// member picks that each time they send one, and can stop at any time. Without it, only staff ever see the proof.
//
// The rest of Fitness keeps no rankings: this is the one place. A workout log never feeds it.

export type Measure = "pounds" | "time" | "points";
export type EventGroup = "Lifts" | "Runs" | "Murph" | "Military fitness tests";
export interface LeaderEvent {
  key: string;
  label: string;
  group: EventGroup;
  /** time is kept in seconds. The lowest time wins; for the others, the highest number. */
  measure: Measure;
  least: number;
  most: number;
  /** A lift has to be seen. A run or a test can also be shown by a picture of the watch, the app or the score sheet. */
  proof: "video" | "either";
  /** What counts, and what the proof has to show. */
  rules: string[];
  /** Lifts: how to try one without getting hurt. */
  safe?: string;
  /** Whose test it is, and when WCF's app last checked it. */
  source?: { name: string; url: string; checked: string };
}

const LIFT = "Film the whole lift from the side: the plates, the start and the finish.";
const RUN = "Show the distance and the time together: a photo of your watch or treadmill, or a picture of your running app.";
const SHEET = "Send a photo of your score sheet or your official record, with the test, the date and the total.";
const RACKED = "Warm up, set the safety bars, and have a spotter for squat and bench. If you've never tested a one-rep max, work with a coach first.";
const FAST = "Learn this one from a coach before you go heavy. Warm up, use bumper plates on a clear floor, and never have a spotter: if you miss, let go and step away from the bar.";
const lift = (key: string, label: string, rule: string, safe = RACKED): LeaderEvent =>
  ({ key, label, group: "Lifts", measure: "pounds", least: 1, most: 1500, proof: "video", rules: ["One rep, in pounds, with the bar counted.", rule, LIFT], safe });
const run = (key: string, label: string, least: number, most: number, rule: string): LeaderEvent => ({ key, label, group: "Runs", measure: "time", least, most, proof: "either", rules: [rule, RUN] });
const murph = (key: string, label: string, vest: string): LeaderEvent => ({
  key, label, group: "Murph", measure: "time", least: 1080, most: 14_400, proof: "either",
  rules: ["For time: run 1 mile, then 100 pull-ups, 200 push-ups and 300 air squats, then run 1 mile. Split the middle up any way you like.", vest, "Send a video of the finish with the clock, or a photo of the clock and your running app."],
  source: { name: "CrossFit", url: "https://www.crossfit.com/benchmark/murph", checked: "2026-12-24" },
});
const test = (key: string, label: string, most: number, rule: string, name: string, url: string): LeaderEvent =>
  ({ key, label, group: "Military fitness tests", measure: "points", least: 1, most, proof: "either", rules: [rule, SHEET], source: { name, url, checked: "2026-12-24" } });

export const LEADER_EVENTS: readonly LeaderEvent[] = [
  lift("squat", "Squat", "Go down until your hips are level with your knees or lower, then stand all the way up."),
  lift("bench", "Bench press", "Lower the bar to your chest, then press until your arms are straight. Nobody else touches the bar."),
  lift("deadlift", "Deadlift", "Pull from the floor until you stand straight with your shoulders back."),
  lift("clean", "Clean", "Bring the bar from the floor to the front of your shoulders in one pull, then stand up straight. Catch it high or in a squat: both count.", FAST),
  lift("cleanpress", "Clean and press", "Clean the bar to your shoulders and stand still. Then press it overhead until your arms are straight, without bending your knees to help.", FAST),
  lift("cleanjerk", "Clean and jerk", "Clean the bar to your shoulders and stand up. Then drive it overhead with your legs, and finish with straight arms, your feet in line and the bar still.", FAST),
  lift("snatch", "Snatch", "Bring the bar from the floor to overhead in one move, with straight arms. Stand up and hold it still.", FAST),
  run("run880", "880-yard run", 100, 1800, "880 yards is half a mile, just over two laps of a standard track."),
  run("run1", "1-mile run", 220, 3600, "One mile on foot, outdoors or on a treadmill."),
  run("run3", "3-mile run", 720, 7200, "Three miles on foot, outdoors or on a treadmill."),
  murph("murph", "Murph", "This list is for Murph without a vest."),
  murph("murphvest", "Murph with a vest", "Wear the vest the whole way: 20 pounds for men, 14 pounds for women."),
  test("usmcpft", "Marine Corps PFT", 300, "Pull-ups or push-ups, plank and a 3-mile run. The most is 300.", "Marine Corps, MARADMIN 084/17", "https://www.marines.mil/News/Messages/Messages-Display/Article/1082724/change-to-composite-score-point-scale-and-classification-scores-for-cft-and-pft/"),
  test("usmccft", "Marine Corps CFT", 300, "880-yard run, ammo can lifts and maneuver under fire. The most is 300.", "Marine Corps, MARADMIN 084/17", "https://www.marines.mil/News/Messages/Messages-Display/Article/1082724/change-to-composite-score-point-scale-and-classification-scores-for-cft-and-pft/"),
  test("aft", "Army AFT", 500, "Deadlift, hand-release push-ups, sprint-drag-carry, plank and a 2-mile run. The most is 500.", "U.S. Army, Army Fitness Test", "https://www.army.mil/aft/"),
  test("prt", "Navy PRT", 100, "Push-ups, forearm plank and a 1.5-mile run. This list uses the average of the three: add your scores, divide by 3 and drop any fraction.", "Military OneSource, Navy Physical Readiness Test", "https://militaryonesource.mil/military-basics/new-to-the-military/navy-physical-readiness-test"),
  test("pfra", "Air Force PFRA", 100, "Cardio, body composition, strength and core. Drop any fraction. The most is 100.", "U.S. Air Force, AFMAN 36-2905, March 2026", "https://static.e-publishing.af.mil/production/1/af_a1/publication/afman36-2905/dafman36-2905.pdf"),
  test("hpa", "Space Force HPA", 80, "Cardio, strength and core. Drop any fraction. The most is 80.", "U.S. Space Force, SPFMAN 36-2905, September 2025", "https://static.e-publishing.af.mil/production/1/sf_s1/publication/spfman36-2905/spfman36-2905.pdf"),
  test("uscgpft", "Coast Guard PFT", 300, "Push-ups, forearm plank and a 1.5-mile run. The most is 300.", "U.S. Coast Guard, COMDTINST 6100.1, June 2026", "https://media.defense.gov/2026/Jun/16/2003949424/-1/-1/0/CI_6100_1.PDF"),
];
export const EVENT_GROUPS: readonly EventGroup[] = ["Lifts", "Runs", "Murph", "Military fitness tests"];
/** Said wherever a service's test is: nobody should take this for a record of service. */
export const TEST_NOTE = "This is for fitness and fun. It isn't an official score, and WCF isn't part of any service's testing.";
export const eventOf = (key: unknown): LeaderEvent | undefined => LEADER_EVENTS.find((e) => e.key === key);

/** Where a member sends a result for one event: a page of its own (Seth, Dec 31 2026: "Submit leaderboard workouts"), so a workout can open it too. */
export const sendHref = (event: string): string => `/member/fitness/leaderboard/send/${event}`;
/** The event in such an address. The page itself says which events there are. */
export const SEND_PATH = /^\/member\/fitness\/leaderboard\/send\/([a-z0-9]{2,20})$/;
/** The event a WCF workout or exercise page is about, by its exact name. WCF's exercise page for the squat is called Back squat. */
export const eventNamed = (title: string): LeaderEvent | undefined => {
  const t = title.trim().toLowerCase();
  return LEADER_EVENTS.find((e) => (e.key === "squat" ? "back squat" : e.label.toLowerCase()) === t);
};

/** Two lists for each event. The member picks the one they go on. */
export const LEADER_LISTS = ["Women", "Men"] as const;
export type LeaderList = (typeof LEADER_LISTS)[number];
export type LeaderState = "waiting" | "posted" | "back";

/** A result has to be from the last this many days. */
export const LEADER_BACK_DAYS = 90;
export const PROOF_VIDEO_BYTES = 100 * 1024 * 1024;
/** Videos kept to show with results never take more than this of the app's free storage. */
export const SHOWN_VIDEO_BYTES = 3e9;

/** Why WCF didn't post a result, or took it off. The member reads these words. */
export const BACK_REASONS = {
  unclear: "We couldn't see enough in the proof. Try a clearer video or picture.",
  whole: "The proof doesn't show all of it, from start to finish.",
  number: "The number in the proof doesn't match the one you sent.",
  rules: "It didn't meet the rules for this one. Read them and try again.",
  private: "The proof shows someone else or private details. Send it again without them.",
  off: "WCF took this off the leaderboard. Ask us if you have a question.",
} as const;
export type BackReason = keyof typeof BACK_REASONS;
export const isBackReason = (x: unknown): x is BackReason => typeof x === "string" && Object.hasOwn(BACK_REASONS, x);

/** What a member agrees to each time they send a result. New words need a new version. */
export const LEADER_TERMS = {
  version: "2026-12-24.3",
  points: [
    "WCF staff look at your proof first. Nothing goes on the leaderboard until they approve it.",
    "Then everyone with a WCF account can see it, volunteers and donors included. Nobody can see it without signing in.",
    "They see your first name, last initial, photo, result, the day you did it and the list you picked.",
    "Only WCF staff see your proof, and it's deleted once they decide, unless you check the box to show your video.",
    "If you do, everyone with a WCF account can play the video from your results page, for as long as the result is up. You can stop showing it any time.",
    "You can take your result off any time.",
  ],
} as const;

/** who: a code for the person, made for this viewer alone: the address of their results page. video: a sealed handle, when they show it. */
export interface LeaderRow { place: number; who: string; name: string; photo: string | null; mark: number; date: string; me: boolean; video: string | null }
export interface LeaderBoard { event: string; list: LeaderList; rows: LeaderRow[] }
export interface MyResult { ref: string; event: string; list: LeaderList; mark: number; date: string; state: LeaderState; shows: boolean; reason: BackReason | null }
/** Why the last result they sent for an event came back, also while an earlier one is up. Null once a later one waits or is posted. own: theirs for that event, newest first, as Salesforce gives them. */
export const backReason = (own: MyResult[]): BackReason | null => (own[0]?.state === "back" ? own[0].reason : null);
/** open = this member sees the leaderboard and can send a result. Everyone does but someone taken out of the program. */
export interface MemberLeaders { open: boolean; boards: LeaderBoard[]; mine: MyResult[] }
/** show: everyone with an account may play the video once the result is approved. */
export interface ResultInput { event: string; list: LeaderList; mark: number; date: string; show: boolean; version: string }

export interface StaffResult { id: string; name: string; personId: string | null; event: string; list: LeaderList; mark: number; date: string; proof: "photo" | "video" | null; shows: boolean; sentOn: string | null }
export interface StaffLeaders { waiting: StaffResult[]; posted: StaffResult[]; own: number }

/** The staff leaderboard, open at one event and one list. An address that names neither, or one that isn't there, opens the first. */
export const staffBoardHref = (event: string, list: LeaderList): string => `/fitness?tab=leaderboard&event=${event}&list=${list.toLowerCase()}`;
export const staffBoardOf = (event: string | null, list: string | null): { e: LeaderEvent; list: LeaderList } =>
  ({ e: eventOf(event) ?? LEADER_EVENTS[0]!, list: LEADER_LISTS.find((l) => l.toLowerCase() === list) ?? LEADER_LISTS[0] });

/** The refusal when the videos already shown fill their share of the storage. */
export const SHOW_FULL = "There's no room to show more videos right now. Uncheck the box to show it, and send it for WCF staff only.";

/** One person's results page. */
export const WHO = /^[0-9a-f]{16}$/;
export const resultsHref = (who: string): string => `/member/fitness/leaderboard/${who}`;
/** One person's posted results, in the events' own order. Empty = nobody with that code has one. */
export const resultsOf = (boards: LeaderBoard[], who: string): (LeaderRow & { event: string; list: LeaderList })[] =>
  boards.flatMap((b) => b.rows.filter((r) => r.who === who).map((r) => ({ ...r, event: b.event, list: b.list })));

const two = (n: number) => String(n).padStart(2, "0");
/** "7:05", "1:02:09". */
export const clock = (s: number): string => (s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`);
export const markText = (e: LeaderEvent, mark: number): string =>
  e.measure === "time" ? clock(mark) : e.measure === "pounds" ? `${mark.toLocaleString("en-US")} lb` : `${mark} ${mark === 1 ? "point" : "points"}`;
export const markOk = (e: LeaderEvent, mark: unknown): mark is number => typeof mark === "number" && Number.isInteger(mark) && mark >= e.least && mark <= e.most;
/** Is a better than b? */
export const beats = (e: LeaderEvent, a: number, b: number): boolean => (e.measure === "time" ? a < b : a > b);

/** Best first. The same result shares a place, and the next one counts everybody above it: 1, 2, 2, 4. */
export function placed<T extends { mark: number; date: string }>(e: LeaderEvent, rows: T[]): (T & { place: number })[] {
  const best = [...rows].sort((a, b) => (a.mark === b.mark ? a.date.localeCompare(b.date) : beats(e, a.mark, b.mark) ? -1 : 1));
  let place = 0;
  return best.map((r, i) => ({ ...r, place: i > 0 && best[i - 1]!.mark === r.mark ? place : (place = i + 1) }));
}

export const LEADER_REFUSALS = {
  waiting: "You already have a result waiting for this one. Take it back first, or wait for WCF.",
  not_better: "Your posted result is already as good as this or better.",
  no_board: "The leaderboard isn't open for your account. Questions? Email WCF.",
} as const;
export type LeaderRefusal = keyof typeof LEADER_REFUSALS;
export const isLeaderRefusal = (x: unknown): x is LeaderRefusal => typeof x === "string" && Object.hasOwn(LEADER_REFUSALS, x);
