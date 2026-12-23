import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { ForumOverview, ForumSettings, HideReason, SpaceKind, StaffCursor, StaffPost, StaffSpaceData } from "./forum";

// The staff side of the member community (/api/forum). The member side is in src/member/api.ts.

async function call<T>(path = "", body?: Record<string, unknown>): Promise<T> {
  try {
    return await send<T>(`/api/forum${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {});
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

/** A class by its Id, or the graduates' space. */
export interface SpaceKey { kind: SpaceKind; cohortId: string | null }

export const getForum = () => call<ForumOverview>();
export const getForumSpace = (s: SpaceKey, before: StaffCursor | null) => call<StaffSpaceData>("/space", { kind: s.kind, cohortId: s.cohortId, before });
export const decidePost = (id: string, action: "show" | "hide", reason: HideReason | null) =>
  call<{ ok: true; post: StaffPost }>("/decide", action === "hide" ? { id, action, reason } : { id, action });
export const postAsWcf = (s: SpaceKey, text: string) => call<{ ok: true; post: StaffPost }>("/say", { kind: s.kind, cohortId: s.cohortId, text });
export const replyAsWcf = (parent: string, text: string) => call<{ ok: true; post: StaffPost }>("/say", { parent, text });
export const saveForumSettings = (s: ForumSettings) => call<{ ok: true; data: ForumOverview }>("/settings", { ...s });

/** What went wrong, in plain words. */
export function forumStaffError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "not_connected": return "The member community isn't switched on for this site yet.";
      case "forbidden": return "The member community is for staff with the Community moderator role, and for super admins. A super admin gives the role on the Staff access page.";
      case "own_record": return "You wrote this post as a participant, so another moderator decides on it.";
      case "no_moderator": return "Nobody holds the Community moderator role, so the community can't be opened and members can't post. Give the role on the Staff access page first.";
      case "gone": return "That post has changed since this page loaded: its writer took it back, or it isn't there any more. Refresh the page.";
      case "bad_text": return "Write something first, and keep a post under 2,000 characters and a reply under 1,000.";
      case "salesforce_unavailable": return "Salesforce didn't answer, so this may or may not have been saved. Refresh the page to see where things stand.";
    }
  }
  return errorText(e);
}
