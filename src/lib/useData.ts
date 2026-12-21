import { useEffect, useState } from "react";
import { errorText } from "./api";

/** Load once per key; returns data, a readable error, and a reload function. */
export function useData<T>(load: () => Promise<T>, key: string): { data: T | null; err: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    setErr(null);
    load().then((d) => live && setData(d)).catch((e) => live && setErr(errorText(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n]);
  return { data, err, reload: () => setN((x) => x + 1) };
}
