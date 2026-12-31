// The two switches of the board's pages (board-meetings.ts, member-board.ts), apart so the member side can read them on its own.

import { useMock } from "./data";
import type { Env } from "./types";

/** Board members' own pages. Off unless BOARD_ACCOUNTS is "1": nobody on the board gets an account before Seth says who. */
export const boardAccountsOpen = (env: Env, url: string): boolean => env.BOARD_ACCOUNTS === "1" || useMock(env, url);
/** Acting without a meeting, by every director's signature. Off unless BOARD_WRITTEN_CONSENT is "1": counsel checks the bylaws first. */
export const boardWrittenOpen = (env: Env, url: string): boolean => env.BOARD_WRITTEN_CONSENT === "1" || useMock(env, url);
