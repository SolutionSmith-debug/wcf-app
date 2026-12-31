// The staff calls for setting up a class (worker/class-setup.ts), and what to say when one doesn't work.
import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { ClassAbout, ClassSetup, ClassTimes, SetupProblem } from "./class-setup";

async function call(path: string, body?: unknown): Promise<ClassSetup> {
  try {
    return await send<ClassSetup>(`/api/class-setup${path}`, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
/** The class a change is for, as this page showed it. */
interface Shown { id: string; stamp: string }
const as = (c: Shown) => ({ cohort: c.id, stamp: c.stamp });

export const setupApi = {
  board: (id: string | null) => call(id ? `?id=${encodeURIComponent(id)}` : ""),
  create: (v: ClassAbout & ClassTimes) => call("/create", v),
  details: (c: Shown, v: ClassAbout) => call("/details", { ...as(c), ...v }),
  /** tell: they know this emails everyone in the class. */
  schedule: (c: Shown, v: ClassTimes, tell: boolean) => call("/schedule", { ...as(c), ...v, tell }),
  quiet: (c: Shown) => call("/quiet", { cohort: c.id }),
  seats: (c: Shown, offer: boolean) => call("/seats", { ...as(c), offer }),
  emails: (c: Shown, on: boolean) => call("/emails", { ...as(c), on }),
  start: (c: Shown) => call("/start", as(c)),
  remove: (c: Shown) => call("/remove", as(c)),
};

export const SETUP_PROBLEM: Record<SetupProblem, string> = {
  bad_name: "Give the class a name of 3 to 60 letters and numbers. Spaces, commas, dashes and brackets are fine too.",
  bad_seats: "Type how many seats the class has, from 1 to 60.",
  bad_time: "Pick a start time between 6:00 AM and 10:55 PM, on a five-minute mark.",
  bad_length: "Pick a length between 30 minutes and 8 hours that ends by midnight.",
  bad_dates: "Pick a date for each of the seven classes.",
  past_date: "One of the dates has already gone by. Pick a later one.",
  date_order: "Each class has to be on a later date than the one before it.",
  weekday: "All seven classes have to be on the same day of the week, because Zoom sets them up as one weekly meeting. Once Zoom is set up, a single class can move to another day.",
  too_long: "The seven classes have to fit inside six months.",
};

export function setupErrorText(e: unknown): string {
  const code = e instanceof ApiError ? e.code : "";
  if (Object.hasOwn(SETUP_PROBLEM, code)) return SETUP_PROBLEM[code as SetupProblem];
  switch (code) {
    case "changed": return "Someone changed this class since you opened it, so nothing was saved. Refresh the page and try again.";
    case "name_taken": return "Another class already has that name. Zoom finds a class by its name, so give this one its own.";
    case "seats_taken": return "More people than that already have a place. Take someone out on Next class first, or pick a higher number.";
    case "needs_teacher": return "Name a teacher first. Class emails can’t be on without one.";
    case "tell_people": return "People joined this class since you opened the page. Refresh it, so you can see who gets the new schedule.";
    case "no_notice": return "That email has already gone out, or it was already stopped.";
    case "started": return "This class has already started, so that can’t change now.";
    case "not_ready": return "The class needs all seven dates, a start time and a length first, and its dates can’t have gone by.";
    case "not_yet": return "The class can be started from its first class day.";
    case "in_use": return "This class can’t be taken away: someone has had a place in it, it has Zoom or emails on, or a colleague made it.";
    case "class_over": return "This class is finished, so it can’t be changed here.";
    case "begun": return "Classes that already took place keep their dates, and the time and length stay as they are once the class has begun.";
    case "forbidden": return "This page is for staff who plan classes (the \"Class planning\" role). A super admin can give it to you on Staff access.";
    case "not_found": return "That isn’t there any more, or you don’t have access to it in Salesforce.";
    default: return errorText(e);
  }
}
