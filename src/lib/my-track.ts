import { createContext, useContext } from "react";
import { NO_TRACK, type MyTrack } from "./tracks";

/** The signed-in staff member's track, from the session. Pages use it to offer only what their track opens. */
export const MyTrackContext = createContext<MyTrack>(NO_TRACK);
export const useMyTrack = (): MyTrack => useContext(MyTrackContext);
