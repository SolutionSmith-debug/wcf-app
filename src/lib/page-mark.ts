// Which account an open member page belongs to. A page left open can outlive its sign-in, and someone else may then sign in
// on the same browser. So the page keeps the mark its first check came with and sends it with every call. The Worker refuses
// a mark that isn't the signed-in member's (requireMember, worker/member.ts): nothing lands on another person's record.

export const PAGE_MARK = "X-WCF-Page";
let mark: string | null = null;
let staff: string | null = null;

/** From the check a page opens with. Kept in this page's memory only, also after sign-out: a last save still on its way carries it. */
export const setPageMark = (m: string | null): void => { mark = m; };
export const pageMark = (): string | null => mark;
/** The same for the Team Room, where people share a login: the mark is the person's (requireSession, worker/guard.ts). */
export const setStaffPageMark = (m: string | null): void => { staff = m; };
/** What a call to `path` carries. Nothing before the first check. */
export const markFor = (path: string): Record<string, string> => {
  const m = path.startsWith("/api/member/") ? mark : path.startsWith("/api/") ? staff : null;
  return m ? { [PAGE_MARK]: m } : {};
};
