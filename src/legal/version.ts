/** The date the current notices took effect, shown on each notice page. */
export const NOTICE_DATE = "2026-12-31";

/**
 * What a member's account records as accepted. Change it whenever a notice in content.tsx changes: a new date, or
 * the same date with ".2", ".3" for a second change that day. Members are asked to accept it again when it differs.
 * Used by the page and by the Worker.
 */
export const NOTICE_VERSION: string = `${NOTICE_DATE}.10`;

/**
 * The version a page says it showed, as it is recorded. A page opened before a release can still show the older notices, so its
 * own word is kept, never today's version: an older one, or none, means the person is asked again.
 */
export const versionShown = (x: unknown): string => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}(\.\d{1,2})?$/.test(x) ? x : "unknown");
