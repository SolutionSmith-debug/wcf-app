import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";

/**
 * For a member with no photo: their account is older than the rule that every account has one, or WCF took theirs down.
 * Nothing if it can't be checked. supporter = they aren't in a program, so there is no class to see it.
 */
export function PhotoReminder({ onEnd, supporter = false }: { onEnd: (why: string) => void; supporter?: boolean }) {
  const r = useMemberRead(memberApi.photoStatus, onEnd);
  if (!r.data || r.data.photo) return null;
  return (
    <section className="panel" aria-labelledby="photo-h">
      <div className="panel-head"><h2 id="photo-h">Add your photo</h2></div>
      <p>Every account now needs a photo, so WCF staff {supporter ? "know who you are when you come to an event" : "and the people in your class know who you are"}. Please add yours.</p>
      <p><a href="/member/photo" onClick={onLink} className="btn-line">Add your photo</a></p>
    </section>
  );
}
