// One dog's training record, for its staff page (Seth, Dec 28 2026). Shared by worker/dog-training.ts and the page. No browser or Worker globals here.

import type { PracticeWhere } from "./training-weather";

export interface DogEvaluation { id: string; kind: string | null; test: string | null; result: string | null; /** What a conditional pass depends on. */ conditions: string | null; on: string | null; until: string | null; url: string | null }
export interface DogCourse { id: string; kind: string | null; earned: string | null; earnedOn: string | null; until: string | null; startedOn: string | null; endedOn: string | null; hours: number | null; url: string | null }
export interface DogModule { n: number; title: string; passedOn: string | null; signedOn: string | null }
export interface DogSession { id: string; on: string; minutes: number; skills: string[]; note: string | null; handlerName: string | null; where: PracticeWhere | null }

/** GET /api/dogs/:id/training. null = this staff member's Salesforce access doesn't include that part. */
export interface DogTraining {
  dogId: string;
  evaluations: DogEvaluation[] | null;
  courses: DogCourse[] | null;
  /** The modules passed by each person who has the dog now. */
  handlers: { personId: string; name: string; modules: DogModule[] }[] | null;
  /** The newest answer for each command, by whoever has or had the dog. The handler's word, never a trainer's. */
  levels: { skill: string; percent: number; on: string; handlerName: string | null }[];
  /** Everything ever logged for this dog. sessions holds the newest of them. */
  logged: { sessions: number; minutes: number; first: string | null; last: string | null };
  sessions: DogSession[];
}
