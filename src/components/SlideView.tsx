import { fit, pointsOf, type Slide } from "../lib/run-class";
import { pictureSrc } from "../lib/run-class-api";

/** One slide, drawn in WCF's look at whatever width it is given. Always light: it goes to everyone on the Zoom call. */
export function SlideView({ slide: s, n, label, src = pictureSrc }: { slide: Slide; n?: number; label?: string; src?: (picture: string) => string }) {
  if (s.whole && s.picture) return (
    <div className="slide slide-whole" role="group" aria-label={label ?? (n ? `Slide ${n}` : "Slide")}>
      <img src={src(s.picture)} alt={[s.title, ...pointsOf(s.text).map((p) => p.text)].filter(Boolean).join(". ") || "The picture on this slide"} />
    </div>
  );
  const points = pointsOf(s.text), opener = points.length === 0 && !s.picture;
  const { size } = fit(s.text, !!s.picture);
  const lists: { text: string; under: string[] }[] = [];
  for (const p of points) if (p.under && lists.length) lists[lists.length - 1].under.push(p.text); else lists.push({ text: p.text, under: [] });
  return (
    <div className={`slide${opener ? " slide-opener" : ""}`} role="group" aria-label={label ?? (n ? `Slide ${n}` : "Slide")}>
      <div className="slide-in">
        {s.title && <p className={`slide-title${s.title.length > 60 ? " long" : ""}`}>{s.title}</p>}
        {!opener && (
          <div className={s.picture ? "slide-body with-pic" : "slide-body"}>
            {points.length > 0 && (
              <ul style={{ fontSize: `${size}cqw` }}>
                {lists.map((p, i) => <li key={i}>{p.text}{p.under.length > 0 && <ul>{p.under.map((u, k) => <li key={k}>{u}</li>)}</ul>}</li>)}
              </ul>
            )}
            {s.picture && <img src={src(s.picture)} alt="The picture on this slide" />}
          </div>
        )}
        <span className="slide-foot" aria-hidden="true">Warriors Choice Foundation{n ? <b>{n}</b> : null}</span>
      </div>
    </div>
  );
}
