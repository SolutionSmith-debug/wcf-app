import { useEffect } from "react";

/** A link can end in #<heading id>: the page opens at that part. `ready` = the part is on the page. */
export function useAtHash(ready = true): void {
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [ready]);
}
