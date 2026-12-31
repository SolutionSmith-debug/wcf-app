// The journey bar on My steps: where a member is in each program, and what comes next, at a glance.
// Shared by the Worker (which checks the stages Salesforce sends) and the page (which draws the bar).
// No browser or Worker globals here.

/** Resiliency, from Salesforce's own state (WCF_TrackChecklist): interest form in, invited to intake, intake done and waiting for a class, in a class, finished. */
export const RES_STAGES = ["interest", "invited", "waiting", "class", "finished"] as const;
export type ResStage = (typeof RES_STAGES)[number];
/** Service dog, from the four plain steps. A decline reads as "review", the same as the steps (given by phone first). */
export const DOG_STAGES = ["applying", "review", "interview", "decision"] as const;
export type DogStage = (typeof DOG_STAGES)[number];

/** The check-ins 30 and 60 days after the course. */
export const FOLLOW_UP_WAVES = ["30-Day", "60-Day"] as const;
export type FollowUpWave = (typeof FOLLOW_UP_WAVES)[number];
export type FollowUpState = "done" | "open" | "later" | "closed";
export interface FollowUp { wave: FollowUpWave; state: FollowUpState }

/** A handler's training modules: how many there are and how many are done. */
export interface TrainingCount { done: number; total: number }

export type StopState = "done" | "now" | "ahead";
export interface Stop { label: string; state: StopState }
export interface Journey {
  key: "resiliency" | "k9";
  /** Plain words for where they are, or null when every stop is done. */
  now: string | null;
  link: { href: string; text: string } | null;
  stops: Stop[];
}

/** Stops before `at` are done, `at` is now, the rest are ahead. at = stops.length: all done. */
const place = (labels: string[], at: number): Stop[] =>
  labels.map((label, i) => ({ label, state: i < at ? "done" : i === at ? "now" : "ahead" }));

/**
 * Interest, Intake, Class, Graduate, then the 30-day and 60-day check-ins. Graduate is reached when the course is
 * finished (the certificate rule, the same moment the Graduates page opens to them). The last stop shows only when
 * they have those check-ins (classes before Dec 2026 don't). intakeOpen: the intake can be filled in here now, so nobody waits to be invited to it.
 */
export function resiliencyJourney(at: ResStage | null, followUps: FollowUp[], intakeOpen = false): Journey | null {
  if (!at) return null;
  const stage = at === "interest" && intakeOpen ? "invited" : at;
  const base = ["Interest", "Intake", "Class", "Graduate"];
  const withChecks = [...base, "30 & 60 days"];
  switch (stage) {
    case "interest":
      return { key: "resiliency", stops: place(withChecks, 1), now: "Next: WCF invites you to your intake check-in.", link: null };
    case "invited":
      return { key: "resiliency", stops: place(withChecks, 1), now: "Next: your intake check-in.", link: { href: "/member/checkin", text: "Go to your check-in" } };
    case "waiting":
      return { key: "resiliency", stops: place(withChecks, 2), now: "Next: a place in a class. WCF will be in touch before it starts.", link: { href: "/member/class", text: "See what the course covers" } };
    case "class":
      return { key: "resiliency", stops: place(withChecks, 2), now: "Now: your class.", link: { href: "/member/class", text: "See your class" } };
    case "finished": {
      if (followUps.length === 0) return { key: "resiliency", stops: place(base, base.length), now: null, link: { href: "/member/alumni", text: "See other alumni" } };
      const open = followUps.find((f) => f.state === "open");
      if (open) return { key: "resiliency", stops: place(withChecks, 4), now: `Your ${open.wave === "30-Day" ? "30-day" : "60-day"} check-in is open.`, link: { href: "/member/checkin", text: "Fill it in now" } };
      const later = followUps.filter((f) => f.state === "later").map((f) => (f.wave === "30-Day" ? "30-day" : "60-day"));
      if (later.length === 2) return { key: "resiliency", stops: place(withChecks, 4), now: "Next: your 30-day and 60-day check-ins. WCF emails you when each one opens.", link: null };
      if (later.length === 1) return { key: "resiliency", stops: place(withChecks, 4), now: `Next: your ${later[0]} check-in. WCF emails you when it opens.`, link: null };
      return { key: "resiliency", stops: place(withChecks, withChecks.length), now: null, link: { href: "/member/alumni", text: "See other alumni" } };
    }
  }
}

/**
 * Applied, In review, Interview, Decision, and for a handler (matched with a dog) their training. training = null
 * when they aren't a handler, or their modules can't be read (then the bar ends at Decision).
 */
export function dogJourney(stage: DogStage | null, training: TrainingCount | null): Journey | null {
  if (!stage) return null;
  const base = ["Applied", "In review", "Interview", "Decision"];
  const handler = training !== null && training.total > 0;
  const labels = handler ? [...base, "Training"] : base;
  switch (stage) {
    case "applying":
      return { key: "k9", stops: place(labels, 0), now: "Next: send your application.", link: null };
    case "review":
      return { key: "k9", stops: place(labels, 1), now: "Now: WCF is reviewing your application.", link: null };
    case "interview":
      return { key: "k9", stops: place(labels, 2), now: "Now: the interview step. WCF will be in touch about it.", link: null };
    case "decision":
      if (!handler) return { key: "k9", stops: place(labels, labels.length), now: null, link: null };
      if (training.done >= training.total) return { key: "k9", stops: place(labels, labels.length), now: null, link: { href: "/member/training", text: "See your training" } };
      return { key: "k9", stops: place(labels, 4), now: `Now: your training. ${training.done} of ${training.total} modules done.`, link: { href: "/member/training", text: "Go to your training" } };
  }
}
