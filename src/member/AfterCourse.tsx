import { CONTACT_EMAIL } from "../legal/links";
import { onLink } from "../lib/router";
import type { MemberCertificate, MemberProgress } from "../lib/types";
import { useAtHash } from "../lib/useAtHash";
import { memberApi } from "./api";
import { fullDate, useMemberRead } from "./parts";

/** On My class: a way to the certificate once WCF has issued it. Nothing before then. */
export function CertificateNote({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.certificate, onEnd);
  if (!r.data?.certificate) return null;
  return (
    <section className="panel" aria-labelledby="cert-h">
      <div className="panel-head"><h2 id="cert-h">Your certificate</h2></div>
      <p>Your Certificate of Recognition is ready.{r.data.binder?.status === "needed" ? " We also need your mailing address for your printed binder." : ""}</p>
      <p><a className="go" href="/member/certificate" onClick={onLink}>{r.data.binder?.status === "needed" ? "See your certificate and confirm your address" : "See and download your certificate"}</a></p>
    </section>
  );
}

/** For "Coming up" on My steps: only when there is something to do (the binder needs an address). */
export const binderNeeded = (c: MemberCertificate | null): boolean => Boolean(c?.certificate && c.binder?.status === "needed");

/**
 * "Since you started": each later check-in compared with the answers they gave when they started, in the same words
 * as the comparison email (WCF_BaselineComparison). The areas that improved, or a supportive line. Never a score and
 * never an area that moved the wrong way (Seth, Dec 7 2026).
 */
export function SinceYouStarted({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.progress, onEnd);
  const items = r.data?.items ?? [];
  // It arrives after the rest of the page, so a link to it waits for it here.
  useAtHash(items.length > 0 && location.hash === "#since-h");
  if (items.length === 0) return null;
  const hard = items.some((i) => i.result !== "improved");
  return (
    <section className="panel" aria-labelledby="since-h">
      <div className="panel-head"><h2 id="since-h">Since you started</h2></div>
      <p className="hint">We compare each check-in with the answers you gave when you started the program. Your results letter for each check-in comes by email.</p>
      <ul className="progress-list">
        {items.map((i, k) => <li key={k}><Item i={i} /></li>)}
      </ul>
      <p className="hint after">
        {hard ? "If you would like to talk anything through" : "If you ever want to talk"}, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and someone from our team will reach out to you.
      </p>
    </section>
  );
}

function Item({ i }: { i: MemberProgress["items"][number] }) {
  return (
    <>
      <h3>{i.label}{i.on ? `, ${fullDate(i.on)}` : ""}</h3>
      {i.result === "improved" && (
        <>
          <p>{i.improved.length === 1 ? "You have made real progress in this area since you started:" : "You have made real progress in these areas since you started:"}</p>
          <ul>{i.improved.map((a) => <li key={a}>{a}</li>)}</ul>
          <p>That progress is yours. You put in the work, and the skills you practiced are paying off. Keep using them.</p>
          {i.othersSteady && <p>Your other areas are holding steady.</p>}
        </>
      )}
      {i.result === "steady" && <p>Your results are holding steady overall. Progress is not always a straight line, and checking in like this is a step that matters.</p>}
      {i.result === "support" && (
        <p>Progress is not always a straight line, and checking in like this is a step that matters. Some seasons are harder than others, and you do not have to handle them alone.</p>
      )}
    </>
  );
}
