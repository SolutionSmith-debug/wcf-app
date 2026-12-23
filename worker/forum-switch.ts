// The member community's switch (worker/forum.ts), in a file of its own so the member session can read it too.

import { useMock } from "./data";
import type { Env } from "./types";

/**
 * Off = the community isn't in the app at all: no menu item, and every community route answers 503. Set
 * MEMBER_COMMUNITY to "1" only once the Salesforce side (WCF_Forum, WCF_MemberForum, WCF_AppForum and their objects)
 * is in that org. Even then it stays closed to members until a WCF super admin opens it. Always on with sample data on localhost.
 */
export const communityOpen = (env: Env, url: string): boolean => useMock(env, url) || env.MEMBER_COMMUNITY === "1";
