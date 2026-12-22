import { useMemo } from "react";
import qrcode from "qrcode-generator";
import { send } from "../lib/api";
import { useMemberRead } from "./parts";
import "../styles/events.css";

const getPass = () => send<{ pass: string }>("/api/member/pass");

/** The QR code as one SVG path: black squares on white, with the quiet zone scanners need, in light and dark mode. */
function Qr({ text }: { text: string }) {
  const { n, d } = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(text, "Byte");
    q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { n, d };
  }, [text]);
  const size = n + 8;
  return (
    <svg className="pass-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Your volunteer pass QR code" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#FFFFFF" />
      <path d={d} fill="#000000" />
    </svg>
  );
}

/** "Volunteer pass": helping at a WCF event, the member shows this and staff scan it to check them in. */
export function PassPage({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(getPass, onEnd);
  return (
    <>
      <h1>Volunteer pass</h1>
      <p className="lede-sub">Helping at a WCF event? Show this at check-in. Staff scan it to check you in and count your volunteer hours.</p>
      {!r.data && !r.problem && <p className="empty">Loading…</p>}
      {r.problem && (
        <p className="error" role="alert">We can&rsquo;t show your pass right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {r.data && (
        <div className="pass-box">
          <Qr text={r.data.pass} />
        </div>
      )}
      <p className="hint">If it doesn&rsquo;t scan, turn your screen brightness up, or give staff your name. The pass checks in only you, so please don&rsquo;t share it.</p>
    </>
  );
}
