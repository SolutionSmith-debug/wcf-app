import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";

const some = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n.toLocaleString("en-US")} ${many}`);

/** My steps, when someone has answered them in the community or written to them since they last looked. Nothing otherwise, or if it can't be checked. */
export function CommunityNews({ onEnd }: { onEnd: (why: string) => void }) {
  const n = useMemberRead(memberApi.forumNew, onEnd).data;
  if (!n || n.replies + n.messages === 0) return null;
  return (
    <section className="panel" aria-labelledby="news-h">
      <div className="panel-head"><h2 id="news-h">New for you</h2></div>
      <ul className="rows act-end">
        {n.replies > 0 && <li><span>{some(n.replies, "new reply", "new replies")} in Community</span><a className="btn-line rec" href="/member/community" onClick={onLink}>Open Community</a></li>}
        {n.messages > 0 && <li><span>{some(n.messages, "conversation has", "conversations have")} a new private message</span><a className="btn-line rec" href="/member/messages" onClick={onLink}>Open messages</a></li>}
      </ul>
    </section>
  );
}
