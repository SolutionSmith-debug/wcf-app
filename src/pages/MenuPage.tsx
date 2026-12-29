import { useState } from "react";
import { staffMark } from "../lib/marks";
import { staffMenu } from "../lib/useOwnMenu";
import { useMyTrack } from "../lib/my-track";
import { EVERY_PAGE, SwitchPerson, ownGroups } from "../components/Shell";
import { OwnMenu } from "../components/OwnMenu";

/** Phone menu: every page, laid out the way this person has the menu beside the page on a computer, since the bottom bar only fits four. */
export function MenuPage({ person }: { person: string | null }) {
  const mine = useMyTrack();
  const [arranging, setArranging] = useState(false);
  return (
    <>
      <div className="page-head"><h1>Menu</h1></div>
      {/* On a phone the header has no room for the name of who is using a shared login. */}
      {person && <p className="menu-person">You are <strong>{person}</strong> <SwitchPerson /></p>}
      <nav className="menu-page panel" aria-label="All sections">
        <OwnMenu mark={staffMark} store={staffMenu} every={EVERY_PAGE} groups={ownGroups(mine)} current="menu" arranging={arranging} onArrange={setArranging} listId="menu-list" />
      </nav>
    </>
  );
}
