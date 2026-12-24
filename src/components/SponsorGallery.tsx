import { useState } from "react";
import type { ShownMedia } from "../lib/donor-pages";
import { shortDate } from "../lib/format";

const FIRST = 3;

/** Photos and videos of what the gifts pay for, newest first (A.J. and Seth, Dec 23 2026). A video loads only once someone plays it. */
export function SponsorGallery({ title, media }: { title: string; media: ShownMedia[] }) {
  const [all, setAll] = useState(false);
  if (media.length === 0) return null;
  const shown = all ? media : media.slice(0, FIRST);
  return (
    <section className="sp-gallery" aria-label={`${title}: photos and videos`}>
      <h4 className="sp-label">What gifts are paying for</h4>
      <ul>{shown.map((m) => <li key={m.key}><MediaTile m={m} /></li>)}</ul>
      {media.length > FIRST && (
        <button type="button" className="link-btn" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${media.length} photos and videos`}<span className="sr-only"> of {title}</span></button>
      )}
    </section>
  );
}

export function MediaTile({ m }: { m: ShownMedia }) {
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  return (
    <figure className="sp-shot">
      <div className="sp-frame">
        {playing && m.video ? (
          <video src={m.video} poster={m.picture} controls autoPlay playsInline aria-label={m.caption} onError={() => { setPlaying(false); setBroken(true); }} />
        ) : m.video ? (
          <button type="button" onClick={() => { setBroken(false); setPlaying(true); }} aria-label={`Play the video: ${m.caption}`}>
            <img src={m.picture} alt="" loading="lazy" decoding="async" />
            <span className="sp-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M7 4.5v15l12.5-7.5z" fill="currentColor" /></svg></span>
          </button>
        ) : (
          // The caption under it says what it shows, so a screen reader hears it once.
          <img src={m.picture} alt="" loading="lazy" decoding="async" />
        )}
      </div>
      <figcaption>
        {m.caption}{m.on && <span className="sp-when">{shortDate(m.on)}</span>}
        {broken && <span className="sp-when" role="alert">This video won&rsquo;t play right now. Try again, or try another browser.</span>}
      </figcaption>
    </figure>
  );
}
