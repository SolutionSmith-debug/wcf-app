import "../styles/run-class.css";
import { useEffect, useRef, useState } from "react";
import { shownSlides, type Deck, type Slide } from "../lib/run-class";
import { pictureSrc, runApi, runErrorText } from "../lib/run-class-api";
import { ClassCall } from "../components/ClassCall";
import { SlideView } from "../components/SlideView";

/**
 * Showing a week's slides (Seth, Dec 23 2026). Two windows: this one is for the person running the class, with the notes,
 * the next slide and a clock; the other is the one to share on Zoom, and never gets the notes. Everything is loaded at
 * the start, pictures too, so a class keeps going even if the sign-in ends halfway.
 */

/** What goes from the presenter's window to the shared one: the slide on screen, never its notes. */
interface Showing { kind: "slide"; slide: Slide; n: number; of: number; picture: string | null }
type Say = Showing | { kind: "hello" } | { kind: "move"; by: number };
const channel = (week: number) => new BroadcastChannel(`wcf-slides-${week}`);

const asData = async (id: string): Promise<string | null> => {
  try {
    const res = await fetch(pictureSrc(id), { credentials: "same-origin" });
    if (!res.ok) return null;
    const b = await res.blob();
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => ok(null); r.readAsDataURL(b); });
  } catch { return null; }
};

/** The keys a slide show and a clicker use. A button keeps its own space bar. */
function useKeys(move: (by: number) => void) {
  const go = useRef(move);
  go.current = move;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const onControl = e.target instanceof HTMLElement && !!e.target.closest("button, a, select, input");
      const by = ["ArrowRight", "ArrowDown", "PageDown"].includes(e.key) || (e.key === " " && !onControl) ? 1 : ["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key) ? -1
        : e.key === "Home" ? -Infinity : e.key === "End" ? Infinity : 0;
      if (!by || (e.target instanceof HTMLSelectElement)) return;
      e.preventDefault();
      go.current(by);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

const clock = (s: number) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;

export function PresentPage({ week }: { week: number }) {
  const [deck, setDeck] = useState<Deck | null>(null), [pics, setPics] = useState<Map<string, string>>(new Map());
  const [err, setErr] = useState<string | null>(null), [ready, setReady] = useState(false), [at, setAt] = useState(0);
  const [since] = useState(() => Date.now()), [secs, setSecs] = useState(0), [blocked, setBlocked] = useState(false), [shared, setShared] = useState(false);
  const bus = useRef<BroadcastChannel | null>(null);
  const slides = deck ? shownSlides(deck.slides) : [];
  const now = slides[at], next = slides[at + 1];

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const d = await runApi.deck(week);
        if (!live) return;
        setDeck(d);
        const got = new Map<string, string>();
        await Promise.all([...new Set(shownSlides(d.slides).flatMap((s) => (s.picture ? [s.picture] : [])))].map(async (id) => { const u = await asData(id); if (u) got.set(id, u); }));
        if (live) { setPics(got); setReady(true); }
      } catch (e) { if (live) setErr(runErrorText(e)); }
    })();
    return () => { live = false; };
  }, [week]);
  useEffect(() => { document.title = `Presenting week ${week}`; }, [week]);
  useEffect(() => { const t = window.setInterval(() => setSecs(Math.floor((Date.now() - since) / 1000)), 1000); return () => window.clearInterval(t); }, [since]);

  const move = (by: number) => setAt((i) => Math.min(Math.max(i + by, 0), Math.max(0, slides.length - 1)));
  useKeys(move);
  const say = () => {
    if (ready && now) bus.current?.postMessage({ kind: "slide", slide: { ...now, notes: "" }, n: at + 1, of: slides.length, picture: (now.picture && pics.get(now.picture)) ?? null } satisfies Say);
  };
  const latest = useRef({ say, move });
  latest.current = { say, move };
  useEffect(() => {
    const b = (bus.current = channel(week));
    b.onmessage = (e: MessageEvent<Say>) => {
      if (e.data.kind === "hello") { setShared(true); latest.current.say(); }
      if (e.data.kind === "move") latest.current.move(e.data.by);
    };
    return () => b.close();
  }, [week]);
  // Tell the shared window whenever the slide changes.
  useEffect(() => latest.current.say(), [at, ready]);

  const share = () => {
    const w = window.open(`/resiliency/slideshow?week=${week}`, `wcf-slides-${week}`, "popup,width=1280,height=720");
    setBlocked(!w);
  };
  // The class itself beside the slides, when it was opened that way from Run a class.
  const call = new URLSearchParams(location.search).get("call");
  const src = (id: string) => pics.get(id) ?? pictureSrc(id);
  return (
    <main className="present" id="main">
      {call && <ClassCall load={() => runApi.room(call)} errorText={runErrorText} outside="To open it in Zoom instead, go back to Run a class." />}
      <header className="present-top">
        <h1>Week {week}{deck?.title && `: ${deck.title}`}</h1>
        <span className="present-clock" role="timer" aria-label="Time since you opened this">{clock(secs)}</span>
        <button type="button" className="btn-red" disabled={!ready || !now} onClick={share}>{shared ? "Show the slide window" : "Open the window to share"}</button>
      </header>
      {err && <p className="error" role="alert">{err}</p>}
      {blocked && <p className="error" role="alert">Your browser blocked the slide window. Allow pop-ups for this site, then press the button again.</p>}
      {!err && !ready && <p className="empty">Loading the slides…</p>}
      {ready && !now && <p className="empty">There are no slides to show for week {week} yet.</p>}
      {ready && now && (
        <>
          <p className="hint">{shared ? "In Zoom, press Share and pick the window called \"Slides\". People see only the slide, never these notes." : "This window is just for you. Open the other one, then share that window in Zoom."}</p>
          <div className="present-grid">
            <section aria-label="On screen now">
              <SlideView slide={now} n={at + 1} src={src} label={`On screen now: slide ${at + 1} of ${slides.length}`} />
              <p className="present-moves">
                <button type="button" className="btn-back quiet" disabled={at === 0} onClick={() => move(-1)}>Back</button>
                <label><span className="sr-only">Go to a slide</span>
                  <select value={at} onChange={(e) => setAt(Number(e.target.value))}>{slides.map((s, i) => <option key={i} value={i}>{i + 1} of {slides.length}{s.title && `: ${s.title.slice(0, 60)}`}</option>)}</select>
                </label>
                <button type="button" className="btn-line" disabled={at === slides.length - 1} onClick={() => move(1)}>Next</button>
              </p>
            </section>
            <section aria-label="Your notes" className="present-side">
              <h2>Your notes</h2>
              <div className="present-notes" tabIndex={0} role="region" aria-label="Notes for this slide">{now.notes || <span className="muted">No notes for this slide.</span>}</div>
              <h2>{next ? "Next" : "Last slide"}</h2>
              {next && <SlideView slide={next} n={at + 2} src={src} label={`Next: slide ${at + 2}`} />}
            </section>
          </div>
        </>
      )}
    </main>
  );
}

/** The window to share on Zoom: the slide, edge to edge, and nothing else. */
export function SlideShowPage({ week }: { week: number }) {
  const [show, setShow] = useState<Showing | null>(null);
  const bus = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    document.title = "Slides";
    const b = (bus.current = channel(week));
    b.onmessage = (e: MessageEvent<Say>) => { if (e.data.kind === "slide") setShow(e.data); };
    b.postMessage({ kind: "hello" } satisfies Say);
    return () => b.close();
  }, [week]);
  useKeys((by) => bus.current?.postMessage({ kind: "move", by } satisfies Say));
  const full = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined);
  return (
    <main className="slideshow" id="main" onDoubleClick={() => void full()}>
      <h1 className="sr-only">Slides</h1>
      {/* A picture that didn't come with the slide (it failed to load when the presenter's page opened) is asked for from here,
          as the presenter's own window does. Otherwise the presenter would see it and the people on Zoom would not. */}
      {show ? <SlideView slide={show.slide} n={show.n} src={(id) => show.picture ?? pictureSrc(id)} label={`Slide ${show.n} of ${show.of}`} />
        : <p className="slideshow-wait">Waiting for the presenter&rsquo;s window. Open it from Run a class, with Present.</p>}
    </main>
  );
}
