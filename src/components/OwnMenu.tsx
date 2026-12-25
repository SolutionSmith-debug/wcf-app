import "../styles/own-menu.css";
import { useEffect, useId, useRef, useState, type PointerEvent as Press, type ReactNode } from "react";
import { onLink } from "../lib/router";
import { laidOut, type MenuGroup, type MenuLink, type MenuList, type OwnMenu as Kept } from "../lib/own-menu";
import { useOwnMenu, type MenuStore } from "../lib/useOwnMenu";
import { groupMark, type MarkName } from "../lib/marks";
import { Icon } from "./Icon";
import { MenuFold } from "./MenuFold";

interface Drag { list: MenuList; id: string; ids: string[] }

/**
 * A side menu someone can make their own: its groups fold (all of them start folded), pages can be pinned to the top, and
 * links and groups can be moved. The pins, dots and arrows show only while arranging, so nobody moves a link by accident.
 * One menu for the staff side, the member side and the staff phone's More page.
 * `every` is the whole menu, whoever it is for; `groups` is what this person is offered. `current` is the page they are on.
 * `mark` gives a page its area's drawing: the links above the groups and the pinned ones have it, and so does each group.
 * `fold` is the "Hide menu" button of a menu that stands beside the page. Without it, this is a phone's menu.
 */
export function OwnMenu({ store, every, groups, current, mark, arranging, onArrange, fold, listId, onGo }: {
  store: MenuStore; every: MenuGroup[]; groups: MenuGroup[]; current: string; mark: (page: string) => MarkName | undefined; arranging: boolean; onArrange: (on: boolean) => void;
  fold?: { hidden: boolean; toggle: () => void }; listId: string; onGo?: () => void;
}) {
  const menu = useOwnMenu(store, every);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [said, setSaid] = useState("");
  const [was, setWas] = useState<Kept | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const focusOn = useRef<string[] | null>(null);
  const stopDrag = useRef<(() => void) | null>(null);
  const uid = useId();

  const own = laidOut(groups, menu.own);
  // While something is dragged, its list shows the order it would have if let go here.
  const inOrder = <T extends { id: string }>(list: MenuList, items: T[]): T[] =>
    drag?.list === list ? drag.ids.flatMap((id) => items.find((x) => x.id === id) ?? []) : items;
  const pins = inOrder("pins", own.pins), top = own.groups.filter((g) => g.label === null), named = inOrder("groups", own.groups.filter((g) => g.label !== null));

  // Keep the keyboard where it was when the button it was on goes away or can't be pressed any more.
  useEffect(() => {
    const want = focusOn.current;
    if (!want) return;
    focusOn.current = null;
    for (const k of want) {
      const el = root.current?.querySelector<HTMLButtonElement>(`[data-k="${k}"]:not(:disabled)`);
      if (el) return el.focus({ preventScroll: true });
    }
  });
  useEffect(() => () => stopDrag.current?.(), []);

  const arrange = (on: boolean, from: "top" | "end") => {
    setWas(null);
    setSaid(on ? "Arranging your menu. Pin with the tack, drag by the dots, or use the arrows." : "Done. Your menu is saved in this browser.");
    focusOn.current = [from === "end" ? "end" : on ? "done" : "arrange"];
    onArrange(on);
  };
  const save = (list: MenuList, name: string, id: string, ids: string[]) => {
    menu.put(list, ids);
    setWas(null);
    setSaid(`${name} is now ${ids.indexOf(id) + 1} of ${ids.length}.`);
  };
  const step = (list: MenuList, name: string, id: string, ids: string[], by: 1 | -1, from: string) => {
    const at = ids.indexOf(id), to = at + by;
    if (to < 0 || to >= ids.length) return;
    const next = ids.filter((x) => x !== id);
    next.splice(to, 0, id);
    focusOn.current = [`${list}:${id}:${from}`, `${list}:${id}:grip`];
    save(list, name, id, next);
  };
  const pin = (list: MenuList, x: MenuLink) => {
    const on = menu.own.pins.includes(x.id);
    menu.pin(x.id);
    setWas(null);
    setSaid(on ? `${x.label} is no longer pinned.` : `${x.label} is pinned to the top. It stays in its group too.`);
    const home = groups.find((g) => g.items.some((i) => i.id === x.id));
    focusOn.current = [`${list}:${x.id}:pin`, `${home?.id}:${x.id}:pin`, "done"];
  };

  /** Drag by the dots: the row follows the finger or the mouse one place at a time, and the order is saved on letting go. */
  const startDrag = (e: Press<HTMLButtonElement>, list: MenuList, name: string, id: string, ids: string[]) => {
    if (e.button !== 0 || !e.isPrimary) return;
    const box = e.currentTarget.closest("[data-list]"), pointer = e.pointerId, y0 = e.clientY;
    if (!box) return;
    stopDrag.current?.();
    let now: string[] | null = null;
    const scroller = scrollsIn(box);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer || (!now && Math.abs(ev.clientY - y0) < 4)) return;
      const others = [...box.children].filter((c): c is HTMLElement => c instanceof HTMLElement && !!c.dataset.id && c.dataset.id !== id);
      const before = others.find((c) => { const r = c.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      const next = others.map((c) => c.dataset.id!);
      next.splice(before ? others.indexOf(before) : next.length, 0, id);
      now = next;
      setDrag({ list, id, ids: next });
      const r = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
      if (ev.clientY < r.top + 36) scroller.scrollTop -= 14;
      else if (ev.clientY > r.bottom - 36) scroller.scrollTop += 14;
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", gone);
      window.removeEventListener("keydown", key, true);
      stopDrag.current = null;
      setDrag(null);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return;
      stop();
      if (now && now.join() !== ids.join()) save(list, name, id, now);
    };
    const gone = (ev: PointerEvent) => { if (ev.pointerId === pointer) stop(); };
    // Escape puts it back, and doesn't also close the menu it is in.
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      stop();
    };
    stopDrag.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", gone);
    window.addEventListener("keydown", key, true);
  };

  const grip = (list: MenuList, name: string, id: string, ids: string[]) => (
    <button type="button" className="om-btn cut om-grip" data-k={`${list}:${id}:grip`} title="Drag to move" aria-label={`Move ${name}. Drag it, or press the up or down arrow key.`}
      onPointerDown={(e) => startDrag(e, list, name, id, ids)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        step(list, name, id, ids, e.key === "ArrowUp" ? -1 : 1, "grip");
      }}><Icon name="dots" size={18} /></button>
  );
  const arrows = (list: MenuList, name: string, id: string, ids: string[]) => (
    <>
      <button type="button" className="om-btn cut" data-k={`${list}:${id}:up`} title="Move up" aria-label={`Move ${name} up`} disabled={ids[0] === id} onClick={() => step(list, name, id, ids, -1, "up")}><Icon name="up" size={16} /></button>
      <button type="button" className="om-btn cut" data-k={`${list}:${id}:down`} title="Move down" aria-label={`Move ${name} down`} disabled={ids.at(-1) === id} onClick={() => step(list, name, id, ids, 1, "down")}><Icon name="down" size={16} /></button>
    </>
  );
  const drawn = (m: MarkName | undefined) => m && <Icon name={m} size={18} />;
  const links = (list: MenuList, items: MenuLink[], more?: { id: string }): ReactNode => {
    const shown = inOrder(list, items), order = shown.map((x) => x.id);
    return (
      <ul className="om-links" data-list={list} {...more}>
        {shown.map((x) => {
          const here = x.id === current, pinned = menu.own.pins.includes(x.id);
          if (!arranging) {
            return <li key={x.id}><a href={x.href} onClick={(e) => { onLink(e); onGo?.(); }} aria-current={here ? "page" : undefined}>{!more && drawn(mark(x.id))}{x.label}</a></li>;
          }
          return (
            <li key={x.id} data-id={x.id} className={`om-row${here ? " here" : ""}${drag?.list === list && drag.id === x.id ? " dragging" : ""}`}>
              {grip(list, x.label, x.id, order)}
              <span className="om-name">{x.label}</span>
              <span className="om-end">
                <button type="button" className="om-btn cut om-pin" data-k={`${list}:${x.id}:pin`} title={pinned ? "Unpin" : "Pin to the top"} aria-label={pinned ? `Unpin ${x.label}` : `Pin ${x.label} to the top`} data-on={pinned ? "" : undefined} onClick={() => pin(list, x)}><Icon name="tack" size={18} /></button>
                {arrows(list, x.label, x.id, order)}
              </span>
            </li>
          );
        })}
      </ul>
    );
  };

  const hidden = fold?.hidden === true;
  const groupIds = named.map((g) => g.id);
  return (
    <div ref={root} className={`own-menu${fold ? "" : " om-phone"}${arranging ? " om-arranging" : ""}${drag ? " om-dragging" : ""}`}>
      {fold && !arranging && (
        <div className="om-tools">
          <MenuFold hidden={hidden} onToggle={fold.toggle} controls={listId} />
          {!hidden && <button type="button" className="om-tool cut" data-k="arrange" onClick={() => arrange(true, "top")}><Icon name="dots" size={18} />Arrange</button>}
        </div>
      )}
      {arranging && !hidden && (
        <div className="om-bar" role="group" aria-label="Arranging your menu">
          <p><b>Arranging your menu</b> Open a group to see its pages. Pin one with the tack. Drag by the dots, or use the arrows.</p>
          <div className="om-bar-btns">
            <button type="button" className="btn-red" data-k="done" onClick={() => arrange(false, "top")}>Done</button>
            {was ? <button type="button" className="om-reset" data-k="reset" onClick={() => { menu.restore(was); setWas(null); setSaid("Your pins and your order are back."); }}>Undo</button>
              : <button type="button" className="om-reset" data-k="reset" onClick={() => { setWas(menu.own); menu.reset(); setSaid("Back to WCF's order, with nothing pinned."); }}>Back to WCF&rsquo;s order</button>}
          </div>
        </div>
      )}
      {!hidden && (
        <div className="om-list" id={listId}>
          {(pins.length > 0 || arranging) && (
            <div className="om-pins" role="group" aria-labelledby={`${uid}-pins`}>
              <div className="side-h" id={`${uid}-pins`}><Icon name="tack" size={14} />Pinned</div>
              {pins.length > 0 ? links("pins", pins) : <p className="om-none">Press the tack beside a page to pin it here.</p>}
            </div>
          )}
          {top.map((g) => <div key={g.id}>{links(g.id, g.items)}</div>)}
          <div data-list="groups">
            {named.map((g) => {
              const open = menu.own.open.includes(g.id), within = !open && g.items.some((x) => x.id === current);
              return (
                <div key={g.id} data-id={g.id} role="group" aria-labelledby={`${uid}-${g.id}`} className={`om-group${drag?.list === "groups" && drag.id === g.id ? " dragging" : ""}`}>
                  <div className="om-head">
                    {arranging && grip("groups", `the ${g.label} group`, g.id, groupIds)}
                    <button type="button" className={within ? "om-h within" : "om-h"} aria-expanded={open} aria-controls={open ? `${uid}-${g.id}-list` : undefined} onClick={() => menu.fold(g.id)}>
                      {drawn(groupMark(g.id))}
                      <span className="om-name" id={`${uid}-${g.id}`}>{g.label}</span>
                      {within && <span className="sr-only">, the page you are on is inside</span>}
                      {!open && <span className="om-n"><span className="sr-only">, </span>{g.items.length}<span className="sr-only"> {g.items.length === 1 ? "page" : "pages"}</span></span>}
                      <span className="om-turn"><Icon name="down" size={18} /></span>
                    </button>
                    {arranging && <span className="om-end">{arrows("groups", `the ${g.label} group`, g.id, groupIds)}</span>}
                  </div>
                  {open && links(g.id, g.items, { id: `${uid}-${g.id}-list` })}
                </div>
              );
            })}
          </div>
          {!fold && (
            <button type="button" className="btn-line om-end-tool" data-k="end" onClick={() => arrange(!arranging, "end")}>
              {arranging ? "Done arranging" : <><Icon name="dots" size={18} />Arrange menu</>}
            </button>
          )}
        </div>
      )}
      <p className="sr-only" role="status" aria-live="polite">{said}</p>
    </div>
  );
}

/** What scrolls when a row is dragged to the edge: the menu itself, or the page. */
function scrollsIn(from: Element): Element {
  for (let el = from.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return document.scrollingElement ?? document.documentElement;
}
