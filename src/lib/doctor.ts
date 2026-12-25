// A Resiliency participant's primary care doctor, on their page (Seth, Dec 24 2026). Shared by the Worker (worker/doctor.ts) and
// the page. Who may see it is decided in Salesforce (WCF_AppDoctor). No browser or Worker globals here.

export const DOCTOR_LIMITS = { name: 80, clinic: 120, phone: 40, email: 80 } as const;
export const DOCTOR_TEXT_MAX = 1000;
export const DOCTOR_NOTE_MAX = 500;

export interface DoctorInput { name: string | null; clinic: string | null; phone: string | null; email: string | null; permission: boolean }
/** permission: staff ticked that the signed permission is on file. The signing itself happens outside the app. */
export interface Doctor extends DoctorInput { permissionOn: string | null; by: string | null; on: string | null }

export const DOCTOR_CALLS = [
  { value: "reached", label: "Reached them" },
  { value: "voicemail", label: "Left a voicemail" },
  { value: "no_answer", label: "No answer" },
] as const;
export type DoctorCall = (typeof DOCTOR_CALLS)[number]["value"];
export const isDoctorCall = (x: unknown): x is DoctorCall => DOCTOR_CALLS.some((r) => r.value === x);

/** How each email or call ended, as Salesforce keeps it, in the words staff read. */
export const DOCTOR_STATES = {
  Sent: "Email sent", Held: "Email not delivered: real email is off here", Sending: "Email may not have gone out",
  Reached: "Called, reached them", Voicemail: "Called, left a voicemail", "No answer": "Called, no answer",
} as const;
export type DoctorState = keyof typeof DOCTOR_STATES;
export interface DoctorContact { id: string; state: DoctorState; text: string | null; doctor: string | null; on: string | null; by: string | null }

/** GET /api/doctor/:person */
export interface DoctorPanelData { personName: string; stop: boolean; doctor: Doctor | null; history: DoctorContact[] }
/** POST /api/doctor/:person/email. panel is null when Salesforce couldn't log what became of it. */
export interface DoctorSent { state: "sent" | "held"; panel: DoctorPanelData | null }

export const doctorStarter = (person: string): string =>
  `I'm writing from Warriors Choice Foundation about your patient, ${person}. We'd like to talk with you or someone in your office. What is the best time and number to reach you?`;
