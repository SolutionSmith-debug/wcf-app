// Which module a handler does next, and where they stand in it, in the same words on Training and My steps.
// No browser or Worker globals here.

import type { TrainingCard } from "./training-types";

/** Passed, and only the acknowledgment is left. */
export const signLeft = (m: TrainingCard): boolean => m.passed && m.ackNeeded && !m.ackSigned && m.state !== "locked";

/** The first module they can work on now; without one, the first that is waiting (for its next try, or for a trainer's marking). */
export function nextModule(modules: TrainingCard[]): TrainingCard | null {
  return modules.find((m) => m.state === "open" && !m.retakeAt) ?? modules.find((m) => m.state === "open" || m.state === "waiting") ?? null;
}

/** Something to do in it today: not while the next try or a trainer's marking is awaited. */
export const canDoNow = (m: TrainingCard): boolean => m.state === "open" && !m.retakeAt;
