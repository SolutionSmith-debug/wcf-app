import { useEffect, useState } from "react";
import { onLink, type Route } from "../lib/router";
import { CHAT_SEEN_EVENT, chatApi } from "../lib/team-chat-api";
import { isChatList } from "../lib/team-chat";
import { MARKS } from "../lib/marks";

const EVERY_MS = 5 * 60 * 1000;

/** "Chat" in the header with how many messages are new. Counts again every 5 minutes while the tab is open, and follows the page once they're read. */
export function ChatBell({ route }: { route: Route }) {
  const [count, setCount] = useState<number | null>(null);
  const here = route.name === "teamChat", reading = route.name === "teamChat" && isChatList(route.show);

  useEffect(() => {
    if (reading) return;   // the page marks them read, and says how many are left
    let live = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      chatApi.news().then((r) => live && setCount(r.news)).catch(() => live && setCount(null));
    };
    load();
    const t = window.setInterval(load, EVERY_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      live = false;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", load);
    };
  }, [reading]);
  useEffect(() => {
    const seen = (e: Event) => setCount((e as CustomEvent<number>).detail);
    window.addEventListener(CHAT_SEEN_EVENT, seen);
    return () => window.removeEventListener(CHAT_SEEN_EVENT, seen);
  }, []);

  const n = count ?? 0;
  return (
    <a href="/team-chat" onClick={onLink} className="bell cut" aria-current={here ? "page" : undefined}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.2"><path d={MARKS.chat} /></svg>
      <span className="bell-text">Team chat</span>
      {n > 0 && <span className="bell-count" aria-hidden="true">{n > 99 ? "99+" : n}</span>}
      {count !== null && <span className="sr-only">{n === 0 ? ", nothing new" : `, ${n} new`}</span>}
    </a>
  );
}
