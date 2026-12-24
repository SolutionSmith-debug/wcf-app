// How long someone spends on a check-in or the service dog application (Seth and A.J., Dec 23 2026). The member's page
// counts (src/member/useFormTime.ts) and worker/form-time.ts passes it to Salesforce. Seconds and part names, never an answer.

export const DOG_FORM = "Service dog application";
/** The most one send may carry for one part, and how many parts a form may have. */
export const MAX_SEND_SECONDS = 3600;
export const MAX_FORM_PARTS = 30;
export const PART = /^[A-Za-z0-9_-]{1,40}$/;
export interface FormTimeSend { form: string; parts: Record<string, number>; done: boolean }
