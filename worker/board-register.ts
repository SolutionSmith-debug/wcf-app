// The standard governance register from WCF leadership's Dec 21 2026 review (Question 10 supplement, "Director execution
// register"): fifteen director forms and five supplementary forms. These are drafts, nothing adopted: the Secretary
// loads them as Draft rows, and a form can be issued to seats only after a verified board disposition adopts it.
// Titles and frequencies are as written there; who each applies to is a starting point the Secretary can change.

import type { APPLIES_TO, DOC_KINDS } from "./board-types";

export interface RegisterSeed {
  code: string;
  title: string;
  kind: (typeof DOC_KINDS)[number];
  frequency: string;
  appliesTo: (typeof APPLIES_TO)[number];
  ownerRole: string;
}

const d = (code: string, title: string, frequency: string): RegisterSeed => ({ code, title, kind: "Director form", frequency, appliesTo: "Voting directors", ownerRole: "Secretary" });
const s = (code: string, title: string, frequency: string, appliesTo: RegisterSeed["appliesTo"]): RegisterSeed =>
  ({ code, title, kind: "Supplementary form", frequency, appliesTo, ownerRole: "Secretary" });

export const STANDARD_REGISTER: RegisterSeed[] = [
  d("D01", "Board Service and Acceptance Agreement", "Appointment / renewal"),
  d("D02", "Fiduciary Duties and Governance Acknowledgment", "Annual"),
  d("D03", "Conflict of Interest Disclosure", "Annual / on change"),
  d("D04", "Board Independence and Financial Interest Disclosure", "Annual / on change"),
  d("D05", "Confidentiality and Non-Disclosure Agreement", "Appointment / material change"),
  d("D06", "Code of Ethics and Professional Conduct", "Annual"),
  d("D07", "Intellectual Property and Organizational Asset Agreement", "Appointment / material change"),
  d("D08", "Board Participation and Performance Agreement", "Annual"),
  d("D09", "Data Protection, Cybersecurity and AI Agreement", "Annual"),
  d("D10", "Whistleblower and Non-Retaliation Acknowledgment", "Annual"),
  d("D11", "Document Retention and Records Management Acknowledgment", "Annual"),
  d("D12", "Financial Oversight and Accountability Certification", "Annual"),
  d("D13", "Public Representation and Brand Protection Agreement", "Appointment / material change"),
  d("D14", "Indemnification and Insurance Acknowledgment", "Appointment / annual review"),
  d("D15", "Annual Governance Compliance Certification", "Annual"),
  s("S01", "Event Fundraising Commitment", "Event / campaign cycle", "Event fundraising"),
  s("S02", "Non-Voting Trustee / Strategic Advisor Agreement", "Appointment / renewal", "Trustees and advisors"),
  s("S03", "Corporate Officer Appointment and Authority Agreement", "Appointment / change", "Officers"),
  s("S04", "Formal Board Action Record / Written Consent", "Each authorized action", "Each formal action"),
  s("S05", "Director / Trustee Separation and Offboarding", "Separation", "Separation"),
];
