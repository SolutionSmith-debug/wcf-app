import { CONTACT_EMAIL } from "../legal/links";
import type { HandlerInfo } from "../lib/handler";
import { onLink } from "../lib/router";

/**
 * A page about one dog, opened by someone without one. Once WCF approved their application the page is in their menu (Seth, Dec 31 2026), so it
 * says what it waits for and where to go now. Never when a match will come, or that one will.
 */
export function NoDog({ info }: { info: HandlerInfo }) {
  if (info.approved) {
    return (
      <>
        <p className="notice-plain">Your application is approved. This page opens once WCF matches you with a dog. The training lessons are open to you now.</p>
        <p><a className="go" href="/member/training" onClick={onLink}>Training lessons</a></p>
      </>
    );
  }
  return <p className="notice-plain">This page is for service dog handlers. It opens once your dog is placed with you. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>;
}
