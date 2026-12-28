// "Health studies" on the Community page (A.J. and Seth, Dec 28 2026): new studies from PubMed by subject, straight to members, with
// nobody at WCF reading them first. That was Seth's choice, so the page says it plainly, and shows only what PubMed says about each one.

/** The subjects, in the order the page shows them. What each one searches for is in worker/health-studies.ts. */
export const HEALTH_SUBJECTS = [
  { key: "peptides", label: "Peptides" },
  { key: "regenerative", label: "Regenerative health" },
  { key: "longevity", label: "Longevity" },
  { key: "sleep", label: "Sleep and recovery" },
] as const;
export type HealthSubject = (typeof HEALTH_SUBJECTS)[number]["key"];
export const isHealthSubject = (x: unknown): x is HealthSubject => HEALTH_SUBJECTS.some((s) => s.key === x);

/** What sort of study it is. Shown only when PubMed, or the study's own title, says so: a missing one is never guessed. */
export const STUDY_KINDS = {
  animals: "In animals",
  lab: "In a lab",
  plan: "A plan, no results yet",
  many: "Looks across many studies",
  trial: "Tested in people",
  review: "Review of other work",
  case: "About one or a few patients",
} as const;
export type StudyKind = keyof typeof STUDY_KINDS;

/** id = PubMed's number for it. added = the day PubMed added it. */
export interface HealthStudy { id: string; title: string; journal: string | null; added: string | null; kind: StudyKind | null }
export interface HealthStudies { subject: HealthSubject; studies: HealthStudy[] }

/** The only address a study opens, made from its number and never taken from PubMed's answer. */
export const studyUrl = (id: string): string => `https://pubmed.ncbi.nlm.nih.gov/${id}/`;
/** PubMed's own terms: whoever shows its lists has to show these. */
export const PUBMED_TERMS = "https://www.ncbi.nlm.nih.gov/home/about/policies/";

/** Draft wording for WCF's attorney to read before real members see it. */
export const HEALTH_NOTE = [
  "This is a list of new studies, not medical advice. It comes from PubMed, the U.S. government’s index of medical research. It updates by itself, and nobody at Warriors Choice Foundation has read or checked what’s in it.",
  "A study being here doesn’t mean something works or is safe. Many are done in animals or in a lab, and some turn out to be wrong. WCF doesn’t recommend, sell or supply anything they describe.",
  "Talk with your doctor or VA care team before you start, stop or change anything.",
] as const;
export const PEPTIDE_NOTE = "Many peptides sold online aren’t approved by the FDA, and how safe they are in people isn’t well known. Some are banned in sport or for service members. If you serve, compete or are drug tested, check first.";
