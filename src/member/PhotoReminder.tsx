import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";

/**
 * Home for someone who isn't in a program and has no photo: their account is older than the rule that every account has one, or
 * WCF took theirs down. Nothing if it can't be checked. In a program it is a line under To do on My steps instead.
 */
export function PhotoReminder({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.photoStatus, onEnd);
  if (!r.data || r.data.photo) return null;
  return (
    <section className="panel" aria-labelledby="photo-h">
      <div className="panel-head"><h2 id="photo-h">Add your photo</h2></div>
      <p>Every account now needs a photo, so WCF staff know who you are when you come to an event. Please add yours.</p>
      <p><a href="/member/photo" onClick={onLink} className="btn-line">Add your photo</a></p>
    </section>
  );
}
