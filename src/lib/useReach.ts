import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { ReachWays } from "./reach";
import type { WorkItem } from "./types";

/** Which ways someone can be reached, asked for only when staff open the message box. */
export function useReachWays(id: string, open: boolean) {
  const [ways, setWays] = useState<ReachWays | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const load = useCallback(() => {
    setErr(null);
    api.reachWays(id).then((w) => { if (live.current) setWays(w); }).catch((e: unknown) => { if (live.current) setErr(e); });
  }, [id]);
  useEffect(() => { if (open && !ways) load(); }, [open, load]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ways, err, retry: load };
}

/** A list's row: the follow-up as it stands after a message or a call logged from it, until the list is read again. */
export function useTried(item: WorkItem): [WorkItem, (item: WorkItem | null) => void] {
  const [now, setNow] = useState({ of: item, item });
  return [now.of === item ? now.item : item, (x) => { if (x) setNow({ of: item, item: x }); }];
}
