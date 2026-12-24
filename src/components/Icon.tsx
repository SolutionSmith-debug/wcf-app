import type { ReactNode } from "react";

/** The app's few line icons: square ends and plain corners, to sit with the brand's hard edges. Always decoration: the words beside them carry the meaning. */
const SHAPES = {
  search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></>,
  menu: <path d="M3 6h18M3 12h18M3 18h18" />,
  down: <path d="m5 9 7 7 7-7" />,
  up: <path d="m5 15 7-7 7 7" />,
  left: <path d="m15 5-7 7 7 7" />,
  home: <path d="M3 11.5 12 3l9 8.5M5.5 9.5V21h13V9.5" />,
  check: <path d="M4 4h16v16H4zM8 12.5l3 3 5.5-6.5" />,
  people: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20.5c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.8c2 .8 3 2.7 3 5.7" /></>,
  lock: <path d="M5 11h14v10H5zM8 11V7.5a4 4 0 0 1 8 0V11" />,
  more: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
  speaker: <path d="M3.5 9.5v5H8l5 4v-13l-5 4H3.5ZM16.5 9a4.2 4.2 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11" />,
  stop: <path d="M6 6h12v12H6z" />,
  calendar: <path d="M4 5.5h16V20H4zM4 10h16M8 3v4M16 3v4" />,
  pin: <><path d="M12 21.5c4.5-5 7-8.6 7-11.7a7 7 0 1 0-14 0c0 3.1 2.5 6.7 7 11.7Z" /><circle cx="12" cy="9.8" r="2.3" /></>,
  ticket: <path d="M3 7h18v3.5a1.5 1.5 0 0 0 0 3V17H3v-3.5a1.5 1.5 0 0 0 0-3zM14.5 7v10" />,
  back: <path d="m15 5-7 7 7 7" />,
  /** Six dots: something you can drag. */
  dots: <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" strokeWidth="3.4" />,
  /** Pinned to the top of the menu ("pin" is a place on a map). */
  tack: <path d="M9 4h6l-1 6 3 3H7l3-3-1-6ZM12 13v7" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof SHAPES;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter">
      {SHAPES[name]}
    </svg>
  );
}
