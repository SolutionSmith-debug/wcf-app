import { ApiError } from "../lib/api";
import { BUILT_MAX } from "../lib/member-workouts";
import { memberError } from "./api";

/** What to tell a member about a workout they are building, or a copy they are saving. */
export function workoutError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "same_name") return "You already have a workout with this name. Give this one another name.";
    if (e.code === "full") return `You have ${BUILT_MAX.saved} workouts, the most this page holds. Delete one first.`;
    if (e.code === "bad_details") return "We couldn't save that. Check each exercise: a name, how many sets, and the reps.";
    if (e.code === "not_found") return "This workout isn't here any more. Reload the page.";
  }
  return memberError(e);
}
/** The same for one of WCF's among their own (MyPlans.tsx). */
export const planError = (e: unknown): string =>
  e instanceof ApiError && e.code === "not_found" ? "WCF no longer shows this one, so nothing changed. Reload the page." : memberError(e);
