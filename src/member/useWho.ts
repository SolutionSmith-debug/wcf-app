import { useEffect, useState } from "react";
import type { MemberMe, MemberPlace } from "../lib/member-events";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";

/** Whether WCF has them in a program. Where Salesforce isn't connected yet, the pages show as they always have, and say so. */
export function useMe(onEnd: (why: string) => void) {
  const r = useMemberRead(memberApi.me, onEnd);
  const [off] = useState<MemberMe>({ firstName: null, program: true, outreach: false, application: null });
  return { me: r.data ?? (r.problem === "off" ? off : null), down: r.problem === "down", retry: r.retry };
}

/**
 * Where they are in the Resiliency Program, for the menu only. Asked once per visit, for people in a program. undefined
 * until it is known, so the menu never shows a line and then takes it away; null when it can't be: then every page shows.
 */
export function usePlace(program: boolean): MemberPlace | null | undefined {
  const [place, setPlace] = useState<MemberPlace | null>();
  useEffect(() => {
    if (!program) return;
    let live = true;
    memberApi.place().then((p) => { if (live) setPlace(p); }).catch(() => { if (live) setPlace(null); });
    return () => { live = false; };
  }, [program]);
  return place;
}
