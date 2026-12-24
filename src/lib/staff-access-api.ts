import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { BATCH_MAX, REFUSALS, isRefusal, runSteps, type AccessItem, type AccessStep, type BatchAnswer, type ChangeAnswer, type RoleChange, type RoleResult, type StaffAccessData } from "./staff-access";

async function call<T>(init: RequestInit = {}, path = ""): Promise<T> {
  try {
    return await send<T>(`/api/staff-access${path}`, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

export const getStaffAccess = () => call<StaffAccessData>();
export const changeAccess = (userId: string, role: AccessItem, give: boolean, reason: string) =>
  call<ChangeAnswer>({ method: "POST", body: JSON.stringify({ userId, role, give, reason }) });

/**
 * Several roles for one person with one reason, sent a few at a time so the page can say how far it is. Never throws
 * once something was saved: what didn't go through is in the results, role by role.
 */
async function changeRoles(userId: string, changes: RoleChange[], reason: string, progress: (done: number) => void): Promise<{ results: RoleResult[]; data: StaffAccessData | null; stopped: boolean }> {
  const results: RoleResult[] = [];
  let data: StaffAccessData | null = null, halted = false;
  for (let i = 0; i < changes.length; i += BATCH_MAX) {
    const part = changes.slice(i, i + BATCH_MAX);
    let stopped = false;
    try {
      const a = await call<BatchAnswer>({ method: "POST", body: JSON.stringify({ userId, changes: part, reason }) }, "/batch");
      results.push(...a.results);
      data = a.data;
      stopped = a.stopped;
    } catch (e) {
      if (!results.length) throw e;
      results.push(...part.map((c) => ({ ...c, error: e instanceof ApiError ? e.code : "error" })));
      data = null;
      stopped = true;
    }
    progress(results.length);
    if (stopped) {
      halted = true;
      results.push(...changes.slice(results.length).map((c) => ({ ...c, error: "not_tried" })));
      break;
    }
  }
  return { results, data, stopped: halted };
}

/** Everything chosen for one person, one part after the other. */
export const saveSteps = (userId: string, steps: AccessStep[], reason: string, progress: (done: number) => void) => runSteps(steps, {
  track: (s) => changeAccess(userId, s.role, s.give, reason),
  roles: (part, done) => changeRoles(userId, part, reason, done),
}, progress);

/** Why one change of several wasn't made, in plain words. */
export function resultErrorText(code: string): string {
  if (code === "not_tried") return "Not tried, because of the problem before it.";
  return accessErrorText(new ApiError(0, code));
}

/** What went wrong, in plain words. */
export function accessErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    if (isRefusal(e.code)) return REFUSALS[e.code];
    if (e.code === "forbidden") return "Only a super admin can see and change staff access. A Salesforce admin can give you the WCF Super Admin permission set.";
    if (e.code === "salesforce_unavailable") return "Salesforce didn't answer, so this may or may not have been saved. Refresh the page and look at the list of changes.";
  }
  return errorText(e);
}
