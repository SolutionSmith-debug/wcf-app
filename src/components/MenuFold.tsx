import { Icon } from "./Icon";

/** The button at the top of a side menu that folds it away, and brings it back. One button in both states, so it keeps the keyboard's place. */
export function MenuFold({ hidden, onToggle, controls }: { hidden: boolean; onToggle: () => void; controls: string }) {
  return (
    <button type="button" className={hidden ? "menu-fold cut folded" : "menu-fold cut"} aria-controls={hidden ? undefined : controls} onClick={onToggle}>
      <Icon name={hidden ? "menu" : "left"} size={hidden ? 22 : 18} />
      {hidden ? <span><span className="sr-only">Show </span>Menu</span> : <span>Hide menu</span>}
    </button>
  );
}
