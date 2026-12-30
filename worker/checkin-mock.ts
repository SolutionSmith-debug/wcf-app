// Sample check-in for localhost with DEV_MOCK=1. Every word here is made up: the real questionnaires are
// licensed and their wording lives only in Salesforce. Nothing is kept: every visit starts a fresh intake,
// so several people (or the accessibility check's parallel passes) can look at it side by side.

import { BASELINE, SCALES, type CheckinSave } from "../src/lib/checkin";

const PART = ["A", "B", "C", "D", "E", "F", "G"];

export function mockCheckin(contactId: string): Record<string, unknown> {
  return {
    contactId, state: "open", wave: BASELINE, due: null, intake: true,
    sections: SCALES.map((x, i) => ({
      key: x.key,
      title: `Sample part ${PART[i]}`,
      about: `Made-up wording for looking at the page. The real part ${PART[i]} comes from Salesforce.`,
      ask: "How much does each sample statement fit you lately?",
      choices: Array.from({ length: x.high - x.low + 1 }, (_, k) => ({ value: x.low + k, label: `Sample choice ${k + 1}` })),
      items: Array.from({ length: x.items }, (_, k) => `Sample statement ${k + 1} in part ${PART[i]}.`),
    })),
    consent: {
      title: "Sample disclosure",
      paragraphs: ["This is made-up wording so the page can be looked at.", "The real disclosure comes from Salesforce."],
      agree: "I have read the sample disclosure.",
      researchTitle: "Sample research question",
      research: ["Made-up wording about research use."],
      researchYes: "Yes, sample.",
      researchNo: "No, sample.",
      veteran: "Sample: are you a veteran or first responder?",
      branch: "Sample: which branch or service?",
      phone: "Sample phone number",
      privacy: null,
      branches: ["Sample Branch One", "Sample Branch Two", "Sample Service"],
      needPhone: true,
    },
    draft: null,
  };
}

export function mockSaveCheckin(contactId: string, kind: "draft" | "submit", v: CheckinSave): Record<string, unknown> {
  // A made-up rule, to look at the support words: the last choice on every question of part G. The real rule is in Salesforce.
  const support = v.answers.gad7.every((a) => a === 3);
  return { contactId, ok: true, state: kind === "submit" ? "received" : "open", support };
}

/** Past check-ins for looking at the page. The letters, the numbers and the "lessons" are all invented, about a hike. */
export function mockPast(contactId: string): Record<string, unknown> {
  // The second sample member is new: nothing handed in yet.
  if (contactId.endsWith("2")) return { contactId, letters: [], lessons: mockLessons() };
  const letter = (day: string, resilience: string, wellBeing: string) => [
    "Hello Sample,", "", `Thank you for filling in your check-in on ${day}. This is made-up wording so the page can be looked at.`, "",
    "**Resilience**", resilience, "", "**Well-Being**", "", wellBeing, "", "**Emotional Regulation**", "Sample words about this area. The real letter comes from Salesforce.", "",
    "**What happens next**", "Sample words about the days after this check-in.",
  ].join("\n");
  return {
    contactId,
    letters: [
      { wave: "30-Day", on: "2026-12-30", text: letter("December 30", "Your sample number is **12 out of 20**. It was 9 when you started.", "Your sample number is 60 out of 100. It was 44 when you started.") },
      { wave: "Course Completion", on: "2026-11-30", text: null },
      { wave: "Baseline", on: "2026-10-01", text: letter("October 1", "Your sample number is **9 out of 20**.", "Your sample number is 44 out of 100.") },
    ],
    lessons: mockLessons(),
  };
}
/** They stand in the sample workbook too (workbook-sample.ts), as the real ones do. */
export const mockLessons = () => [
  { key: "pack-light", title: "Pack light", week: "1", areas: "Resilience, Coping Stability", body: "A made-up lesson about a hike.\nThe real ones come from Salesforce.\n\n## Try it\n\nBefore you set out:\n\n- Lay everything on the floor.\n- Put back what you won't use." },
  { key: "read-the-map", title: "Read the map", week: "4", areas: "Well-Being, PTSD Symptoms", body: "Another made-up lesson. Look at the whole route first, then only at the next turn." },
  { key: "rest-stops", title: "Plan your rest stops", week: "5", areas: "Emotional Regulation, Resilience", body: "A made-up lesson about stopping before you are tired." },
];
