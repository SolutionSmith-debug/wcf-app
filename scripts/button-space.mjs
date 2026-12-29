// The room inside and around buttons, measured in the page (Seth, Dec 28 2026: "Check the margins on all of the buttons").
// A page's own style can quietly take a button's room away, so scripts/a11y.mjs runs this on every page it opens.
// It runs in the browser, so it can't use anything from outside itself.
export function buttonSpace() {
  const FRAMED = ".btn-red, .btn-line, .btn-stop, .btn-back, .chip, .rate-btn, .answer, .radios label, .rh-toggle, .reading-help button, .om-reset, .go, .link-btn, .cut, details > summary:not(:has(h2, h3))";
  /** The map of states is drawn from small squares that stand close on purpose. */
  const MAP = ".rm-tiles";
  const SIDE = 4, TOP = 2, BETWEEN = 4, WORDS = 3;
  /** Words kept for screen readers only, or cut off by a box too small to see. */
  const hidden = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) if (e.offsetWidth <= 1 && e.offsetHeight <= 1 && getComputedStyle(e).position === "absolute") return true; return false; };
  const shown = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest(".sr-only, .skip");
  const name = (el) => {
    const one = (e) => e.tagName.toLowerCase() + [...e.classList].map((c) => `.${c}`).join("");
    const up = [];
    for (let e = el; e && e !== document.body && up.length < 4; e = e.parentElement) up.unshift(one(e));
    return up.join(" > ");
  };
  const box = (r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom });
  const bare = (el) => { const s = getComputedStyle(el, "::after"), f = getComputedStyle(el, "::before"); return s.content === "none" && f.content === "none"; };
  const clear = (el) => { const s = getComputedStyle(el); return [s.getPropertyValue("--frame"), s.getPropertyValue("--face")].every((v) => v.trim() === "transparent") && !el.matches(".go"); };
  const buttons = [...document.querySelectorAll(FRAMED)].filter((el) => shown(el) && !el.closest(MAP) && !bare(el) && !clear(el) && el.getBoundingClientRect().width > 2);
  const inside = new Set(buttons);
  /** Every piece of words or picture, with the framed button it is in, if any. */
  const words = [];
  /** A comma or colon belongs right after what it follows. */
  const joins = (t) => /^[,.:;)?!’]/.test(t) || /[(“]$/.test(t);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.data.trim() || !n.parentElement || !shown(n.parentElement) || hidden(n.parentElement) || n.parentElement.closest("svg")) continue;
    let b = n.parentElement;
    while (b && !inside.has(b)) b = b.parentElement;
    const range = document.createRange();
    // Without the spaces at either end, which are room and not words.
    range.setStart(n, n.data.search(/\S/));
    range.setEnd(n, n.data.trimEnd().length);
    // The letters themselves, without the empty part of a tall line.
    const size = parseFloat(getComputedStyle(n.parentElement).fontSize);
    // Words cut short with an ellipsis end where their box does.
    let cut = null, list = null;
    for (let e = n.parentElement; e && e !== document.body && !inside.has(e); e = e.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(e).overflowY)) { list = e; cut = e.getBoundingClientRect(); break; }
    for (const whole of range.getClientRects()) {
      const r = cut ? { left: Math.max(whole.left, cut.left), right: Math.min(whole.right, cut.right), top: whole.top, bottom: whole.bottom } : whole;
      if (r.right - r.left < 1 || (cut && (r.top >= cut.bottom - 2 || r.bottom <= cut.top + 2))) continue;
      const mid = (r.top + r.bottom) / 2;
      // A list that is scrolled, or a line cut off at its edge: where it stops against what is outside the list is the scrolling, not the page.
      const moved = cut && (list.scrollTop > 0 || mid - size * .5 < cut.top - 1 || mid + size * .5 > cut.bottom + 1) ? list : null;
      words.push({ el: n.parentElement, b, moved, joins: joins(n.data.trim()), l: r.left, r: r.right, t: Math.max(mid - size * .5, cut?.top ?? -Infinity), bt: Math.min(mid + size * .5, cut?.bottom ?? Infinity) });
    }
  }
  const out = [];
  const say = (kind, el, px, more = "") => out.push({ kind, at: name(el), px: Math.round(px * 10) / 10, text: el.textContent.trim().slice(0, 40), more });
  for (const el of buttons) {
    const e = box(el.getBoundingClientRect());
    const mine = words.filter((w) => w.b === el);
    if (!mine.length) continue;
    const side = Math.min(...mine.map((w) => Math.min(w.l - e.l, e.r - w.r))), top = Math.min(...mine.map((w) => Math.min(w.t - e.t, e.b - w.bt)));
    if (side < SIDE) say("words touch the side", el, side);
    if (top < TOP) say("words touch the top or bottom", el, top);
  }
  /** The part of a button that shows: a list that scrolls cuts off what is past its end. */
  const seen = (el) => {
    const b = box(el.getBoundingClientRect());
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(e).overflowY)) { const c = e.getBoundingClientRect(); b.t = Math.max(b.t, c.top); b.b = Math.min(b.b, c.bottom); }
    return b;
  };
  const boxes = buttons.map((el) => ({ el, ...seen(el) })).filter((b) => b.b > b.t);
  /** What floats over the page (the header, a bar that stays in view) is only held against what floats with it. */
  const layers = new Map();
  const layer = (el) => {
    if (!el || el === document.body) return null;
    if (!layers.has(el)) layers.set(el, ["fixed", "sticky"].includes(getComputedStyle(el).position) || el.matches("dialog") ? el : layer(el.parentElement));
    return layers.get(el);
  };
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length; j++) {
      const c = boxes[j];
      if (a.el.contains(c.el) || c.el.contains(a.el) || layer(a.el) !== layer(c.el)) continue;
      const dx = Math.max(a.l, c.l) - Math.min(a.r, c.r), dy = Math.max(a.t, c.t) - Math.min(a.b, c.b);
      if (dx < BETWEEN && dy < BETWEEN) say("too close to the next button", a.el, Math.max(dx, dy), name(c.el));
    }
    for (const w of words) {
      if (w.b || a.el.contains(w.el) || layer(a.el) !== layer(w.el) || (w.moved && !w.moved.contains(a.el))) continue;
      const dx = Math.max(a.l, w.l) - Math.min(a.r, w.r), dy = Math.max(a.t, w.t) - Math.min(a.b, w.bt);
      if (dx < WORDS && dy < WORDS && !(w.joins && dy < -4)) say("too close to the words beside it", a.el, Math.max(dx, dy), `${name(w.el)}: ${w.el.textContent.trim().slice(0, 30)}`);
    }
  }
  return out;
}
