import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import type { ForumOverview, ForumSettings, HideReason, SpaceKey, StaffCursor, StaffGroup, StaffPost, StaffSpaceData } from "./forum";

// The staff side of the member community (/api/forum). The member side is in src/member/api.ts.

async function call<T>(path = "", body?: Record<string, unknown>): Promise<T> {
  try {
    return await send<T>(`/api/forum${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {});
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    throw e;
  }
}

const at = (s: SpaceKey) => ({ kind: s.kind, cohortId: s.cohortId, groupId: s.groupId });

export const getForum = () => call<ForumOverview>();
export const getForumSpace = (s: SpaceKey, before: StaffCursor | null) => call<StaffSpaceData>("/space", { ...at(s), before });
export const decidePost = (id: string, action: "show" | "hide", reason: HideReason | null) =>
  call<{ ok: true; post: StaffPost }>("/decide", action === "hide" ? { id, action, reason } : { id, action });
/** Who wrote a post on the board. Null when that person's record has since been deleted. */
export const getWriter = (id: string) => call<{ ok: true; author: StaffPost["author"] }>("/writer", { id });
/** Leave a reported private message showing, or take it down. Either way its reports are closed. */
export const decideMessage = (id: string, action: "leave" | "hide", reason: HideReason | null) =>
  call<{ ok: true }>("/message", action === "hide" ? { id, action, reason } : { id, action });
/** topic: its id, for a post in the graduates' space. */
export const postAsWcf = (s: SpaceKey, text: string, topic: string | null) => call<{ ok: true; post: StaffPost }>("/say", { ...at(s), text, ...(topic ? { topic } : {}) });
/** Add a topic or group (id null), or rename, describe, close or open one again. */
export const saveGroup = (g: Pick<StaffGroup, "kind" | "name" | "about" | "active"> & { id: string | null }) =>
  call<{ ok: true; groups: StaffGroup[] }>("/group", { id: g.id, kind: g.kind, name: g.name, about: g.about, active: g.active });
/** The photo on a post, for a moderator. */
export const staffPostPhotoUrl = (id: string) => `/api/forum/photo/${encodeURIComponent(id)}`;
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
      case "same_name": return "There is already an open one with that name. Choose a different name, or open that one again.";
      case "too_many": return "That is the most that can be open at once. Close one you no longer need first.";
      case "no_topic": return "That topic has closed since this page loaded. Choose another one, or none.";
      case "salesforce_unavailable": return "Salesforce didn't answer, so this may or may not have been saved. Refresh the page to see where things stand.";
    }
  }
  return errorText(e);
}
