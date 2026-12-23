import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { REFUSALS, isRefusal, type ChangeAnswer, type AccessItem, type StaffAccessData } from "./staff-access";

async function call<T>(init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>("/api/staff-access", init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

export const getStaffAccess = () => call<StaffAccessData>();
export const changeAccess = (userId: string, role: AccessItem, give: boolean, reason: string) =>
  call<ChangeAnswer>({ method: "POST", body: JSON.stringify({ userId, role, give, reason }) });

/** What went wrong, in plain words. */
export function accessErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (isRefusal(e.code)) return REFUSALS[e.code];
    if (e.code === "forbidden") return "Only a super admin can see and change staff access. A Salesforce admin can give you the WCF Super Admin permission set.";
    if (e.code === "salesforce_unavailable") return "Salesforce didn't answer, so this may or may not have been saved. Refresh the page and look at the list of changes.";
  }
  return errorText(e);
}
