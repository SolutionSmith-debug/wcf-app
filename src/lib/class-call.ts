// The Zoom class inside the app (Seth, Dec 31 2026: "Zoom will run directly into the web app without leaving"): what the page, the
// framed room (public/zoom-room/room.js) and the Worker (worker/class-call.ts) say to each other.

/** What Zoom's own web screen needs to open one meeting for one person. Asked for as the call opens, held in memory only. */
export interface CallRoom {
  /** The Zoom app's public id. Its secret never leaves the Worker. */
  key: string;
  signature: string;
  meeting: string;
  pass: string;
  name: string;
  email: string;
  /** A member's own registration. */
  tk: string;
  /** The host's key: only for whoever runs the class. */
  zak: string;
}
/** From the room to the page around it. code: Zoom's own number for what went wrong. */
export type RoomSays = { kind: "ready" | "joined" | "left" } | { kind: "failed"; code: number };
export const roomSays = (x: unknown): RoomSays | null => {
  const k = x && typeof x === "object" ? (x as { kind?: unknown; code?: unknown }) : null;
  if (k?.kind === "ready" || k?.kind === "joined" || k?.kind === "left") return { kind: k.kind };
  return k?.kind === "failed" ? { kind: "failed", code: typeof k.code === "number" ? k.code : 0 } : null;
};
