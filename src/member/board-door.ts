import type { BoardDoor } from "../components/board/door";
import { ApiError } from "../lib/api";
import { BOARD_NO } from "../lib/board-meetings";
import { memberApi, memberError, myBoardPdf } from "./api";
import { keepPage } from "./keep-page";

/** What to say when something on a board member's pages doesn't work. */
export function boardSays(e: unknown): string {
  if (e instanceof ApiError) {
    if (Object.hasOwn(BOARD_NO, e.code)) return BOARD_NO[e.code];
    if (e.code === "forbidden") return "Only the Chair and the Secretary can do that.";
    if (e.code === "not_found") return "That isn\u2019t there any more. Load the page again.";
  }
  return memberError(e);
}

/**
 * Running the board from the Chair's or the Secretary's own pages (Seth, Dec 31 2026: "Chair and Secretary run them"). Every record is a sealed
 * ref here, and Salesforce checks on each call that this account's seat holds the office. Lists that a form asks for are read without ever
 * moving the page to the sign-in: something may be typed in it.
 */
export const MY_BOARD: BoardDoor = {
  api: {
    home: () => keepPage(memberApi.board),
    meeting: (ref) => keepPage(() => memberApi.boardMeeting(ref)),
    step: memberApi.boardRun,
    add: memberApi.boardRunNew,
    host: memberApi.boardHost,
    owners: () => keepPage(async () => (await memberApi.boardOwners()).owners),
  },
  says: boardSays, pdf: myBoardPdf, staff: false,
  links: { meeting: (ref) => `/member/board/meeting/${ref}`, item: (ref) => `/member/board/item/${ref}` },
};
