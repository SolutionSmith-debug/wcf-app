import { useEffect, useRef, useState } from "react";
import { errorText } from "./api";

/**
 * Load once per key; returns data, a readable error, and a reload function. text: how to word a failure.
 * A reload keeps showing what was there until the fresh answer arrives, so forms and messages on the page stay put.
 */
export function useData<T>(load: () => Promise<T>, key: string, text: (e: unknown) => string = errorText): { data: T | null; err: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const last = useRef(key);
  useEffect(() => {
    let live = true;
    if (last.current !== key) setData(null);
    last.current = key;
    setErr(null);
    load().then((d) => live && setData(d)).catch((e) => live && setErr(text(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n]);
  return { data, err, reload: () => setN((x) => x + 1) };
}
