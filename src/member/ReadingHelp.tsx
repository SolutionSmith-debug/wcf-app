// Larger text and read-aloud, on every member screen (Dec 22 2026: for members with a brain injury or low vision).
//
// Text size is kept in this browser's own storage, never sent anywhere. Read-aloud uses only a voice that runs on the
// device itself: some browsers offer voices that send the words to a company's servers, and these pages hold a
// member's own information, so those voices are never used. Without an on-device voice the button doesn't show.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Icon } from "../components/Icon";

export type TextSize = 1 | 2 | 3;
const KEY = "wcf-text-size";
const SIZES: { size: TextSize; label: string }[] = [{ size: 1, label: "Standard" }, { size: 2, label: "Large" }, { size: 3, label: "Largest" }];

const listeners = new Set<() => void>();
function readSize(): TextSize {
  try {
    const v = Number(localStorage.getItem(KEY));
    return v === 2 || v === 3 ? v : 1;
  } catch {
    return 1;
  }
}
function setSize(s: TextSize): void {
  try {
    if (s === 1) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(s));
  } catch {
    /* private mode: it lasts until the page closes */
  }
  listeners.forEach((f) => f());
}
function subscribe(f: () => void) {
  listeners.add(f);
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) f(); };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(f); window.removeEventListener("storage", onStorage); };
}
/** The member's chosen text size (1 standard, 2 large, 3 largest), the same on every page and tab. */
export const useTextSize = (): TextSize => useSyncExternalStore(subscribe, readSize, () => 1);

// ── read-aloud ───────────────────────────────────────────────────────────────

/** An English voice that runs on this device, or null. */
function onDeviceVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const local = voices.filter((v) => v.localService);
  return local.find((v) => v.lang === "en-US" && v.default) ?? local.find((v) => v.lang === "en-US")
    ?? local.find((v) => v.lang.toLowerCase().startsWith("en")) ?? null;
}

const BLOCKS = "h1, h2, h3, h4, p, li, dt, dd, label, legend, summary, th, td, figcaption, blockquote, button, a.btn-red";

/** The page's text in reading order, one piece per block, skipping anything hidden. What's typed into a field isn't read. */
function pieces(root: HTMLElement): { el: HTMLElement; text: string }[] {
  const all = [...root.querySelectorAll<HTMLElement>(BLOCKS)];
  return all
    .filter((el) => {
      const outer = el.parentElement?.closest(BLOCKS);
      return !(outer && root.contains(outer)) && el.getClientRects().length > 0 && !el.closest("[aria-hidden='true'], dialog:not([open])");
    })
    .map((el) => ({ el, text: el.innerText.replace(/\s+/g, " ").trim() }))
    .filter((p) => p.text.length > 0);
}

const HIGHLIGHT = "wcf-reading";
function mark(el: HTMLElement | null): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined") return;
  if (!el) {
    CSS.highlights.delete(HIGHLIGHT);
    return;
  }
  const r = document.createRange();
  r.selectNodeContents(el);
  CSS.highlights.set(HIGHLIGHT, new Highlight(r));
}

/** Reads the page's main content aloud, block by block, marking each as it goes. Stops when the page changes. */
function useReadAloud(page: string) {
  const synth = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);
  const [reading, setReading] = useState(false);
  const run = useRef(0);

  useEffect(() => {
    if (!synth) return;
    const pick = () => setVoice(onDeviceVoice(synth.getVoices()));
    pick();
    synth.addEventListener("voiceschanged", pick);
    return () => synth.removeEventListener("voiceschanged", pick);
  }, [synth]);

  const stop = useCallback(() => {
    run.current++;
    synth?.cancel();
    mark(null);
    setReading(false);
  }, [synth]);

  // A new page, or leaving the member side, stops the reading.
  useEffect(() => stop, [page, stop]);

  const start = useCallback(() => {
    const main = document.getElementById("main");
    if (!synth || !voice || !main) return;
    synth.cancel();
    const mine = ++run.current;
    const list = pieces(main);
    if (list.length === 0) return;
    setReading(true);
    list.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p.text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = 0.95;
      u.onstart = () => {
        if (run.current !== mine) return;
        mark(p.el);
        p.el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      };
      const done = () => { if (run.current === mine && i === list.length - 1) stop(); };
      u.onend = done;
      u.onerror = done;
      synth.speak(u);
    });
  }, [synth, voice, stop]);

  return { can: Boolean(synth && voice), reading, start, stop };
}

/** The bar under the crisis line: text size, and read this page aloud. */
export function ReadingHelp({ page }: { page: string }) {
  const size = useTextSize();
  const read = useReadAloud(page);
  return (
    <div className="reading-help" role="region" aria-label="Reading help">
      <div className="text-size" role="group" aria-labelledby="text-size-l">
        <span id="text-size-l">Text size</span>
        <span className="ts-set">
          {SIZES.map((s) => (
            <button key={s.size} type="button" className={`ts ts-${s.size}`} aria-pressed={size === s.size} onClick={() => setSize(s.size)}>{s.label}</button>
          ))}
        </span>
      </div>
      {read.can && (
        <button type="button" className="read-btn" onClick={read.reading ? read.stop : read.start}>
          <Icon name={read.reading ? "stop" : "speaker"} size={18} />{read.reading ? "Stop reading" : "Read this page aloud"}
        </button>
      )}
    </div>
  );
}
