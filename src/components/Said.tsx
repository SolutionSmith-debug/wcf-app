import { useEffect, useRef } from "react";

/** What was just done. It takes the focus, because the button that was pressed is often gone. */
export function Said({ text }: { text: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (text) ref.current?.focus(); }, [text]);
  return text ? <p ref={ref} tabIndex={-1} role="status" className="notice-ok">{text}</p> : null;
}
