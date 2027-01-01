import type { BoardPerson } from "../../lib/board-meetings";
import { MAX } from "../../lib/board-meetings";
import { OpForm, type Field } from "../OpForm";
import { useBoardDoor } from "./door";

const FIELDS: Field[] = [
  { name: "title", label: "Title", kind: "text", max: MAX.seatTitle, hint: "What WCF calls them, such as President or Treasurer. It shows by their name and in their invitation. Running meetings goes by the office on the roster, not by this." },
  { name: "bio", label: "Bio", kind: "area", max: MAX.bio, rows: 8, hint: "Only the board and the staff who run it read this. Changing it here doesn’t change the website." },
];
/** A board member's title and bio, for whoever runs the board. They can change their own bio themselves. */
export function SeatAbout({ p, onDone }: { p: BoardPerson; onDone: () => void }) {
  const door = useBoardDoor();
  return <div className="board-forms"><OpForm fields={FIELDS} initial={p} fixed={{ id: p.id }} submit="Save" run={(b) => door.api.step("about", b)} onDone={onDone} text={door.says} /></div>;
}
