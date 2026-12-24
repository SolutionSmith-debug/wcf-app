import { useEffect, useRef, useState } from "react";
import { eventErrorText, eventsApi } from "../lib/events-api";
import { MAX_PASS, PASS_PREFIX, type EventDetail } from "../lib/events-types";
import { timeOfDay } from "../lib/format";
import { onLink } from "../lib/router";
import { Face, useEventPhotos } from "../components/events/EventTabs";
import { eventDay } from "./CheckInPage";
import "../styles/events.css";

type Detect = (v: HTMLVideoElement) => Promise<string | null>;
type Camera = "starting" | "on" | "denied" | "none";
interface Said { ok: boolean; text: string; at: number; who?: { id: string; name: string } }

/** The browser's own QR reader where there is one (Android Chrome), else jsQR, loaded only here. */
async function makeDetector(): Promise<Detect> {
  type BD = { detect: (s: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
  type BDClass = { new (o: { formats: string[] }): BD; getSupportedFormats?: () => Promise<string[]> };
  const Native = (window as unknown as { BarcodeDetector?: BDClass }).BarcodeDetector;
  if (Native) {
    try {
      const formats = (await Native.getSupportedFormats?.()) ?? [];
      if (formats.includes("qr_code")) {
        const d = new Native({ formats: ["qr_code"] });
        return async (v) => (await d.detect(v))[0]?.rawValue ?? null;
      }
    } catch {
      /* fall back to jsQR */
    }
  }
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return async (v) => {
    const w = v.videoWidth, h = v.videoHeight;
    if (!ctx || !w || !h) return null;
    const k = Math.min(1, 720 / Math.max(w, h));
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
  };
}

/** True when this page was opened by a full page load at its own address (the camera is only allowed then). */
function loadedHere(): boolean {
  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  try {
    return new URL(nav?.name ?? location.href).pathname.startsWith("/check-in/");
  } catch {
    return true;
  }
}

/** Scan volunteers' passes at the door. Each pass checks one person in; the answer shows who. */
export default function ScanPage({ id }: { id: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<Camera>("starting");
  const [d, setD] = useState<EventDetail | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const photos = useEventPhotos(id);
  const busy = useRef(false);
  const last = useRef<{ code: string; at: number } | null>(null);

  // Reached without a page load (the app's own links): load the page again so the camera is allowed.
  const reload = !loadedHere();
  useEffect(() => {
    if (reload) location.replace(location.href);
  }, [reload]);

  useEffect(() => {
    if (reload) return;
    let live = true;
    eventsApi.event(id).then((x) => live && setD(x)).catch((e) => live && setLoadErr(eventErrorText(e)));
    return () => { live = false; };
  }, [id, reload]);

  useEffect(() => {
    if (reload) return;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;

    const found = async (code: string) => {
      const now = Date.now();
      // The same pass stays in view for a while: answer it once.
      if (busy.current || (last.current && last.current.code === code && now - last.current.at < 5000)) return;
      last.current = { code, at: now };
      if (!code.startsWith(PASS_PREFIX) || code.length > MAX_PASS) {
        setSaid({ ok: false, text: "That isn't a WCF volunteer pass. Find the person by name instead.", at: now });
        return;
      }
      busy.current = true;
      try {
        const x = await eventsApi.scan(id, code);
        if (stopped) return;
        setD(x);
        const p = x.last;
        const before = p?.checkedInAt ? Date.parse(p.checkedInAt) < now - 60_000 : false;
        setSaid({ ok: true, text: p ? (before ? `${p.name} was already checked in at ${timeOfDay(p.checkedInAt!)}.` : `${p.name} is checked in.`) : "Checked in.", at: Date.now(), who: p ? { id: p.contactId, name: p.name } : undefined });
        navigator.vibrate?.(80);
      } catch (e) {
        if (!stopped) setSaid({ ok: false, text: eventErrorText(e), at: Date.now() });
      } finally {
        busy.current = false;
      }
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamera("none");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      } catch (e) {
        setCamera(e instanceof DOMException && e.name === "NotFoundError" ? "none" : "denied");
        return;
      }
      if (stopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      setCamera("on");
      const detect = await makeDetector();
      const tick = async () => {
        if (stopped) return;
        try {
          const code = v.readyState >= 2 ? await detect(v) : null;
          if (code) await found(code);
        } catch {
          /* a frame that couldn't be read: try the next one */
        }
        if (!stopped) timer = window.setTimeout(tick, 250);
      };
      void tick();
    })();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [id, reload]);

  if (reload) return <p className="empty">Opening the scanner…</p>;
  const e = d?.event;

  return (
    <>
      <p className="back"><a href={`/check-in/${id}`} onClick={onLink}>Back to the list</a></p>
      <div className="page-head">
        <h1 className="no-dot">Scan passes<span className="h-dot" aria-hidden="true">.</span>{e && <><span className="sr-only">: </span><span className="scan-ev">{e.name}</span></>}</h1>
        {e && <p className="fresh">{eventDay(e.start, e.end)} · {e.checkedIn} checked in of {e.signedUp} signed up</p>}
      </div>
      {loadErr && <p className="error" role="alert">{loadErr}</p>}
      {e && !e.open && <p className="error" role="alert">Check-in for this event is closed. It opens the day before and closes the day after.</p>}

      <div className="scan-box">
        <video ref={video} className="scan-video" playsInline muted aria-label="Camera view for scanning passes" hidden={camera !== "on"} />
        {camera === "starting" && <p className="empty">Starting the camera… If your phone asks, allow the camera.</p>}
        {camera === "denied" && (
          <div className="panel">
            <p>The camera is blocked for this page. Allow the camera for this site in your browser settings, then try again. You can also tap names on the list.</p>
            <button type="button" className="btn-line" onClick={() => location.reload()}>Try again</button>
          </div>
        )}
        {camera === "none" && <p className="panel">This device has no camera the browser can use. Tap names on the list instead.</p>}
      </div>

      <div role="status" aria-live="assertive" className={`scan-said${said ? (said.ok ? " is-ok" : " is-no") : ""}`}>
        {said ? <><p key={said.at}>{said.text}</p>{said.who && photos.has(said.who.id) && <Face key={said.who.id} eventId={id} personId={said.who.id} name={said.who.name} has size="door" />}</> : camera === "on" ? <p className="empty">Hold a volunteer&rsquo;s pass in the frame.</p> : null}
      </div>
      <p className="hint">A pass checks in that one person. Anyone without a pass: go back to the list and tap their name, or add them as a walk-in.</p>
    </>
  );
}
