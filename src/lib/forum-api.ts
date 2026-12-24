import { ApiError, SIGNED_OUT_EVENT, errorText, send } from "./api";
import { VIDEO_BIG, VIDEO_NO } from "./donor-pages-api";
import type { Coach, ForumOverview, ForumSettings, HideReason, SpaceKey, StaffCursor, StaffGroup, StaffPost, StaffSpaceData, WcfExtras } from "./forum";
import type { Ready } from "../components/pick-media";
import { sendInPieces } from "../member/upload";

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
export interface NewWcfPost { text: string; topic: string | null; extras: WcfExtras; file: Ready | null }
/** A post from WCF. A video goes first, in pieces, and its post is saved in the same step that finishes it. */
export function postAsWcf(s: SpaceKey, p: NewWcfPost, onProgress: (sent: number, all: number) => void, signal: AbortSignal): Promise<{ ok: true; post: StaffPost }> {
  const extras = Object.fromEntries(Object.entries(p.extras).filter(([, x]) => x !== null));
  const body = { ...at(s), text: p.text, ...(p.topic ? { topic: p.topic } : {}), ...extras, ...(p.file ? { photo: p.file.jpeg } : {}) };
  return p.file?.kind === "video" ? sendInPieces("/api/forum/video", p.file.video, { ...at(s), type: p.file.type }, body, onProgress, signal) : call("/say", body);
}
/** Name someone a class coach, or take that back. */
export const setCoach = (id: string, on: boolean) => call<{ ok: true; coaches: Coach[] }>("/coach", { id, on });
/** Take the video off a post for good. */
export const dropPostVideo = (id: string) => call<{ ok: true }>(`/video/${encodeURIComponent(id)}/remove`, {});
export const staffPostVideoUrl = (id: string) => `/api/forum/video/${encodeURIComponent(id)}`;
/** Add a topic or group (id null), or rename, describe, close or open one again. */
export const saveGroup = (g: Pick<StaffGroup, "kind" | "name" | "about" | "active"> & { id: string | null }) =>
  call<{ ok: true; groups: StaffGroup[] }>("/group", { id: g.id, kind: g.kind, name: g.name, about: g.about, active: g.active });
/** The photo on a post, for a moderator. */
export const staffPostPhotoUrl = (id: string) => `/api/forum/photo/${encodeURIComponent(id)}`;
export const replyAsWcf = (parent: string, text: string) => call<{ ok: true; post: StaffPost }>("/say", { parent, text });
export const saveForumSettings = (s: ForumSettings) => call<{ ok: true; data: ForumOverview }>("/settings", { ...s });

/** What went wrong, in plain words. */
export function forumStaffError(e: unknown): string {
  if (e instanceof DOMException && e.name === "AbortError") return "Stopped. Nothing was posted.";
  if (e instanceof ApiError) {
    switch (e.code) {
      case "not_connected": return "The member community isn't switched on for this site yet.";
      case "forbidden": return "The member community is for staff with the Community moderator role, and for super admins. A super admin gives the role on the Staff access page.";
      case "own_record": return "This one is yours: you wrote it as a participant, or it would be about you. Another moderator has to do it.";
      case "needs_yes": return "This post is about someone who hasn't said yes to it, so it can't be shown.";
      case "not_member": return "That person isn't in a class and hasn't finished one, so they aren't in the community.";
      case "bad_file": case "bad_size": case "too_big": case "no_file": return "That photo couldn't be used. Choose a different one.";
      case "bad_video": return VIDEO_NO;
      case "video_too_big": return VIDEO_BIG;
      case "storage_full": return "The app's free storage for videos is full, so no video can be added right now. Take an old one off, or use a photo instead.";
      case "storage_unavailable": return "Video storage didn't answer. Wait a minute and try again.";
      case "bad_upload": return "That upload ran out of time. Try the video again.";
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
