import { onLink } from "../lib/router";
import { BOOK_HREF } from "../lib/workbook";
import type { MemberCertificate } from "../lib/types";
import { binderNeeded } from "./AfterCourse";
import { memberApi } from "./api";
import { fullDate, useMemberRead } from "./parts";

/**
 * The top of a graduate's My steps, in the certificate's look: they finished, their certificate, and what is open to them now
 * (src/lib/steps.ts `opensWithFinish` decides who gets it). No button until the certificate is issued.
 */
export function Finish({ cert, community, book, onEnd }: { cert: MemberCertificate | null; community: boolean; book: boolean; onEnd: (why: string) => void }) {
  // Nothing to compare yet, or it can't be read: no link to a part of the page that isn't there.
  const progress = useMemberRead(memberApi.progress, onEnd).data;
  const c = cert?.certificate;
  return (
    <section className="coming finish" aria-labelledby="finish-h">
      <span className="finish-corner" aria-hidden="true" />
      <img src="/mark-white.png" alt="" className="finish-mark" />
      <h2 id="finish-h">You finished the Resiliency Program</h2>
      {c?.completedOn && <p>{fullDate(c.completedOn)}</p>}
      {c && <p><a className="btn-red" href="/member/certificate" onClick={onLink}>See your certificate</a></p>}
      {binderNeeded(cert) && <p>We need your mailing address to send your printed binder. <a className="go" href="/member/certificate" onClick={onLink}>Confirm your address</a></p>}
      <ul className="link-line">
        {book && <li><a className="go" href={BOOK_HREF} onClick={onLink}>Your workbook</a></li>}
        {(progress?.items.length ?? 0) > 0 && <li><a className="go" href="/member/checkin/progress" onClick={onLink}>Since you started</a></li>}
        <li><a className="go" href="/member/alumni" onClick={onLink}>Alumni</a></li>
        {community && <li><a className="go" href="/member/community" onClick={onLink}>Community</a></li>}
        <li><a className="go" href="/member/volunteer" onClick={onLink}>Give back</a></li>
      </ul>
    </section>
  );
}
