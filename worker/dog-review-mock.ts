// Sample data for the application review page (localhost only). Every person, answer and letter here is made up.

import type { AnswerRow, DogHealth, DogReview, NewContact, ReferenceContact, ReviewFile, ReviewReference } from "../src/lib/dog-review";
import { mockK9 } from "./mock";

const day = (back: number) => new Date(Date.now() - back * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const row = (label: string, value: string, kind: AnswerRow["kind"] = "text"): AnswerRow => ({ label, value, kind });
const file = (n: number, title: string, type: string, size: number): ReviewFile => ({ id: `069SAMPLE00000${n}`, title, type, size, url: null });
const added = new Map<string, ReferenceContact[]>();
export const resetDogReviewMock = () => added.clear();

const FILES = [
  file(1, "DD-214 or Proof of Service", "PDF", 412_000), file(2, "High-Resolution Photo", "JPG", 1_840_000), file(3, "Essay", "DOCX", 38_000),
  file(4, "Reference 1 letter", "PDF", 96_000), file(5, "Reference 2 letter", "PDF", 88_000), file(6, "Reference 3 letter", "PDF", 91_000),
];
const HEALTH_FILES = [file(7, "VA Benefits and Service Summary Letter", "PDF", 184_000), file(8, "Provider's Letter", "PDF", 72_000)];
const PEOPLE = [
  { name: "Sample Friend", relationship: "Friend", phone: "(555) 010-0151", email: "friend@example.com", years: "12", last: "Last week" },
  { name: "Sample Coworker", relationship: "Coworker", phone: "(555) 010-0152", email: "coworker@example.com", years: "9", last: "November" },
  { name: "Sample Sister", relationship: "Sister", phone: "(555) 010-0153", email: "sister@example.com", years: "35", last: "Yesterday" },
];

export function mockDogReview(id: string): DogReview | null {
  const a = mockK9().open.find((x) => x.id === id);
  if (!a) return null;
  const n = Number(id.slice(-1));
  const started: Record<number, ReferenceContact[]> = n === 1 ? {
    0: [{ id: `a1ZSAMPLE000${n}02`, on: day(1), method: "Phone", outcome: "Confirmed", note: "Sample note: happy to help, wrote the letter in October.", by: "Sample Staff" },
      { id: `a1ZSAMPLE000${n}01`, on: day(4), method: "Phone", outcome: "Waiting to hear back", note: null, by: "Sample Staff" }],
    1: [{ id: `a1ZSAMPLE000${n}03`, on: day(1), method: "Email", outcome: "Waiting to hear back", note: null, by: "Sample Staff" }],
  } : {};
  const references: ReviewReference[] = PEOPLE.map((p, k) => {
    const rid = `a2ZSAMPLE0000${n}${k + 1}`;
    const log = [...(added.get(rid) ?? []), ...(started[k] ?? [])].sort((x, y) => y.on.localeCompare(x.on));
    return { id: rid, ...p, status: log[0]?.outcome ?? null, log, letter: FILES[3 + k] };
  });
  return {
    asOf: new Date().toISOString(), id: a.id, ref: a.ref, personId: a.personId, name: a.name, stage: a.stage, submittedOn: a.submittedOn, feePaid: a.feePaid, feeWaived: a.feeWaived,
    sections: [
      { title: "Applicant & Contact Information", rows: [row("Phone", "(555) 010-0140", "tel"), row("Email", "applicant@example.com", "email"), row("Date of birth", "1985-04-12", "date")] },
      { title: "Your Service", rows: [row("Unit or community", "Sample unit"), row("Service status", "Retired"), row("Deployments: where and when", "Sample answer.\nTwo made-up deployments.")] },
      { title: "Your Home", rows: [row("Housing type", "House"), row("Is your yard fenced?", "Yes")] },
      { title: "Daily Care and Commitment", rows: [row("Describe your daily plan for caring for the dog.", "Sample answer: a walk before work, training at lunch, a longer walk in the evening.")] },
    ],
    dogs: [{ name: "Sample Rex", breed: "Lab mix", age: "4", weight: "60", temperament: "Calm with visitors." }],
    healthAvailable: true, referencesAvailable: true, references, logAvailable: true, canLog: true, files: FILES, healthFiles: HEALTH_FILES.length,
  };
}

export function mockDogHealth(id: string): DogHealth | null {
  if (!mockK9().open.some((x) => x.id === id)) return null;
  return { id, files: HEALTH_FILES, sections: [{ title: "Your Health and Disability", rows: [row("Sample health question", "Sample health answer, not a real person's."), row("Sample question with choices", "First choice; Second choice")] }] };
}

export function mockDogContact(referenceId: string, e: NewContact): DogReview | null {
  const review = mockK9().open.map((a) => mockDogReview(a.id)).find((r) => r?.references.some((x) => x.id === referenceId));
  if (!review) return null;
  const mine = added.get(referenceId) ?? [];
  added.set(referenceId, [{ id: `a1ZSAMPLE9${String(added.size * 100 + mine.length).padStart(5, "0")}`, on: e.on, method: e.method, outcome: e.outcome, note: e.note || null, by: "Sample Staff" }, ...mine]);
  return mockDogReview(review.id);
}
