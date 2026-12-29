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
