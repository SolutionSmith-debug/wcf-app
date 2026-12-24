import "../styles/member-home.css";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";

/**
 * One slim line on Home for someone who isn't in a program and has no photo: their account is older than the rule that every account has one, or
 * WCF took theirs down. Nothing if it can't be checked. In a program it is a line under To do on My steps instead.
 */
export function PhotoReminder({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.photoStatus, onEnd);
  if (!r.data || r.data.photo) return null;
  return (
    <p className="strip">
      <span><strong>Add your photo</strong> so WCF staff know who you are at events.</span>
      <a className="go" href="/member/photo" onClick={onLink}>Add<span className="sr-only"> your photo</span></a>
    </p>
  );
}
