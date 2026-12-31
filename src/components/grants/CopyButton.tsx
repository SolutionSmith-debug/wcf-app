import { useEffect, useState, type ReactNode } from "react";
import { announce } from "../../lib/announce";

/** The clipboard, also where the browser only has the older way. */
async function toClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement("textarea"), had = document.activeElement as HTMLElement | null;
    box.value = text;
    box.style.cssText = "position:fixed;top:0;left:-9999px";
    document.body.append(box);
    box.select();
    const ok = document.execCommand("copy");
    box.remove();
    had?.focus({ preventScroll: true });
    return ok;
  }
}

/** Copies one thing and says so on the button itself. what: its name, for a screen reader. children: what the button reads, "Copy" by default. look: a full-size button, or a number in a table. */
export function CopyButton({ text, what, look, children = "Copy" }: { text: string; what: string; look?: "big" | "number"; children?: ReactNode }) {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const t = window.setTimeout(() => setSaid(null), 2500);
    return () => window.clearTimeout(t);
  }, [said]);
  const go = () => void toClipboard(text).then((ok) => {
    setSaid(ok ? "Copied" : "Select it to copy");
    announce(ok ? `${what} copied.` : `${what} couldn't be copied. Select the words and copy them.`);
  });
  return <button type="button" className={look === "big" ? "btn-line" : look === "number" ? "link-btn ga-num" : "link-btn"} data-copied={said === "Copied" || undefined} onClick={go}>{said ?? children}<span className="sr-only"> {what}</span></button>;
}
