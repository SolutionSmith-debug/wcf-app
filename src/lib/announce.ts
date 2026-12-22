// One polite live region for the staff pages (in Shell), so a screen reader hears that a change was saved even when
// the form that made it closes or the row moves to another list.

export const ANNOUNCER_ID = "announcer";

export function announce(text: string): void {
  const el = document.getElementById(ANNOUNCER_ID);
  if (!el) return;
  el.textContent = "";
  window.setTimeout(() => { el.textContent = text; }, 50);
}
