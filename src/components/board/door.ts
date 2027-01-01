import { createContext, useContext } from "react";
import type { BoardHome, MeetingFull } from "../../lib/board-meetings";
import type { BoardLinks } from "../BoardParts";

/**
 * Running the board works the same from two places (Seth, Dec 31 2026: "Chair and Secretary run them"): staff do it in the Team Room, and the
 * Chair and the Secretary on their own board pages. The tools are these same components in both, and each side says here where its calls go, what
 * to say when one fails and where its links lead. Salesforce decides on every call who may: a door opens nothing.
 */
export interface BoardDoor {
  api: {
    home: () => Promise<BoardHome>;
    meeting: (id: string) => Promise<MeetingFull>;
    /** One step on something that is already there. */
    step: (what: string, body: Record<string, unknown>) => Promise<{ id: string | null }>;
    /** Something new, saved once however often the button is pressed after a lost answer. */
    add: (what: string, body: Record<string, unknown>) => Promise<{ id: string | null }>;
    /** What opens the Zoom meeting as its host. Asked for as it is pressed, never kept. The Team Room only: a board member's own account can't reach Zoom, so there they ask staff to set it up. */
    host: ((id: string) => Promise<{ url: string }>) | null;
    /** Who on staff can carry something out. */
    owners: () => Promise<{ id: string; name: string }[]>;
  };
  says: (e: unknown) => string;
  pdf: (id: string, what: "agenda" | "minutes") => string;
  links: BoardLinks;
  /** The Team Room, and not a board member's own pages. */
  staff: boolean;
}

export const BoardDoorContext = createContext<BoardDoor | null>(null);
export function useBoardDoor(): BoardDoor {
  const door = useContext(BoardDoorContext);
  if (!door) throw new Error("The board's tools need to know which side they are on.");
  return door;
}
