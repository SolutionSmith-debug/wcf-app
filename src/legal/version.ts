/** The date the current notices took effect, shown on each notice page. */
export const NOTICE_DATE = "2026-12-28";

/**
 * What a member's account records as accepted. Change it whenever a notice in content.tsx changes: a new date, or
 * the same date with ".2", ".3" for a second change that day. Members are asked to accept it again when it differs.
 * Used by the page and by the Worker.
 */
export const NOTICE_VERSION: string = `${NOTICE_DATE}.5`;
