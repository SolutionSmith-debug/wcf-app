import "../styles/class-call.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { roomSays, type CallRoom } from "../lib/class-call";
import { BUSY_EVENT } from "../lib/busy";

/**
 * The class on Zoom, beside the workbook or the presenter's slides. Zoom's own web screen runs in a frame of ours (public/zoom-room/),
 * because it needs its own version of React and its own security rules. Being in the call counts as being here, so nobody is
 * signed out in the middle of a class. outside: the way into the same class in Zoom itself, always offered.
 * what: what is on Zoom, when it isn't a class (a board meeting).
 */
export function ClassCall({ load, errorText, outside, what = "class" }: { load: () => Promise<CallRoom>; errorText: (e: unknown) => string; outside: ReactNode; what?: "class" | "meeting" }) {
  const frame = useRef<HTMLIFrameElement>(null), ask = useRef({ load, errorText });
  ask.current = { load, errorText };
  const [at, setAt] = useState<"opening" | "in" | "left" | "failed">("opening"), [why, setWhy] = useState(""), [turn, setTurn] = useState(0);
  const up = at === "opening" || at === "in", name = what === "class" ? "Class on Zoom" : "Meeting on Zoom";

  useEffect(() => {
    let live = true;
    const fail = (text: string) => { if (live) { setWhy(text); setAt("failed"); } };
    const on = async (e: MessageEvent) => {
      const room = frame.current?.contentWindow, said = roomSays(e.data);
      if (!said || !room || e.origin !== location.origin || e.source !== room) return;
      if (said.kind === "joined") setAt("in");
      if (said.kind === "left") setAt("left");
      if (said.kind === "failed") fail(`Zoom couldn't open the ${what} here${said.code ? ` (Zoom's number for it: ${said.code})` : ""}. Try again, or join in Zoom itself.`);
      if (said.kind !== "ready") return;
      try {
        const r = await ask.current.load();
        if (live) room.postMessage({ kind: "join", room: r }, location.origin);
      } catch (err) { fail(ask.current.errorText(err)); }
    };
    window.addEventListener("message", on);
    return () => { live = false; window.removeEventListener("message", on); };
  }, [turn, what]);

  useEffect(() => {
    if (at !== "in") return;
    const here = () => window.dispatchEvent(new Event(BUSY_EVENT));
    here();
    const t = window.setInterval(here, 60_000);
    return () => window.clearInterval(t);
  }, [at]);

  return (
    <section className="class-call" aria-label={name}>
      {up ? <iframe key={turn} ref={frame} title={name} src="/zoom-room/" allow="camera; microphone; display-capture; autoplay; fullscreen" /> : (
        <div className="class-call-off">
          <p role="status">{at === "left" ? `You left the ${what}.` : why}</p>
          <button type="button" className="btn-red" onClick={() => { setAt("opening"); setTurn((n) => n + 1); }}>{at === "left" ? "Join again here" : "Try again here"}</button>
        </div>
      )}
      <p className="class-call-out">{outside}</p>
    </section>
  );
}
