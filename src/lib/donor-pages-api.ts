import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { FUND_MAX, REFUSALS, isRefusal, type ListingInput, type ReportInput, type StaffFunds, type StaffListing, type StaffReport, type StaffSponsors } from "./donor-pages";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(`/api/donor-pages${path}`, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}
const post = <T>(path: string, body: unknown) => call<T>(path, { method: "POST", body: JSON.stringify(body) });
const at = (x: { id: string }) => encodeURIComponent(x.id);
const which = (x: { id: string; version: string } | null) => ({ id: x?.id ?? null, version: x?.version ?? null });

export const getFunds = () => call<StaffFunds>("/funds");
export const saveReport = (r: StaffReport | null, v: ReportInput) => post<StaffReport>("/funds", { ...which(r), ...v });
export const publishReport = (r: StaffReport, approval: string) => post<StaffReport>(`/funds/${at(r)}/publish`, { version: r.version, approval });
export const takeDownReport = (r: StaffReport) => post<StaffReport>(`/funds/${at(r)}/takedown`, { version: r.version });
export const removeReport = (r: StaffReport) => post<unknown>(`/funds/${at(r)}/remove`, { version: r.version });

export const getSponsors = () => call<StaffSponsors>("/sponsors");
export const saveListing = (l: StaffListing | null, v: ListingInput) => post<StaffListing>("/sponsors", { ...which(l), ...v });
export const turnListing = (l: StaffListing, to: "open" | "close") => post<StaffListing>(`/sponsors/${at(l)}/${to}`, { version: l.version });
/** v: a number that changes with the picture, so the browser asks for the new one. */
export const photoUrl = (l: StaffListing, v: number) => `/api/donor-pages/sponsors/${at(l)}/photo?v=${v}`;
export const savePhoto = (l: StaffListing, jpeg: Blob) => call<{ photo: boolean }>(`/sponsors/${at(l)}/photo`, { method: "POST", body: jpeg, headers: { "Content-Type": "image/jpeg" } });
export const removePhoto = (l: StaffListing) => post<{ photo: boolean }>(`/sponsors/${at(l)}/photo/remove`, {});

/** What went wrong, in plain words. */
export function donorPagesError(e: unknown): string {
  if (e instanceof ApiError) {
    if (isRefusal(e.code)) return REFUSALS[e.code];
    if (e.code === "forbidden") return "This is only for super admins and staff with the Donor pages role. A super admin can give it on Staff access.";
    if (e.code === "bad_approval") return `Write who approved the figures and when, in ${FUND_MAX.approvalMin} characters or more.`;
    if (e.code === "rejected" || e.code === "bad_request") return "Something here can't be saved. Check each part and try again.";
    if (e.code === "bad_file" || e.code === "bad_size" || e.code === "no_file") return "That picture couldn't be used. Choose another photo.";
    if (e.code === "too_big") return "That picture is too big. Choose another photo.";
    if (e.code === "salesforce_unavailable") return "Salesforce didn't answer, so this may or may not have saved. Refresh the page to see how it stands.";
  }
  return errorText(e);
}
