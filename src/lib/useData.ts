import { useEffect, useRef, useState } from "react";
import { errorText } from "./api";

/**
 * Load once per key; returns data, a readable error, and a reload function. With keep, a reload (same key) leaves the
 * current data on screen until the new data arrives, so forms and their messages stay put; a new key starts empty.
 * text: how to word a failure (errorText by default).
 */
export function useData<T>(
  load: () => Promise<T>,
  key: string,
  opts: { keep?: boolean; text?: (e: unknown) => string } = {},
): { data: T | null; err: string | null; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!opts.keep || shown.current !== key) setData(null);
    shown.current = key;
    setErr(null);
    load().then((d) => live && setData(d)).catch((e) => live && setErr((opts.text ?? errorText)(e)));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n]);
  return { data, err, reload: () => setN((x) => x + 1) };
}
