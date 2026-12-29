import { useEffect, useState } from "react";
import { FeedbackForm, SentBefore } from "../components/FeedbackForm";
import type { MemberFeedback } from "../lib/feedback";
import { readCameFrom, routeAt } from "../lib/router";
import { memberApi, memberError } from "./api";
import { SupportNote } from "./forum-parts";
import { memberPageName, useMemberRead } from "./parts";

/**
 * "Feedback": a bug, what someone thinks, or an idea (Seth, Dec 29 2026: "for all users"), so every account has it. WCF's admins read
 * it with the member's name, which the form says. Nobody watches it, so the crisis line stands beside the box, as on "Ask WCF to call me".
 */
export function FeedbackPage({ onEnd, home }: { onEnd: (why: string) => void; home: string }) {
  const r = useMemberRead(memberApi.feedback, onEnd);
  const [d, setD] = useState<MemberFeedback | null>(null);
  useEffect(() => { if (r.data) setD(r.data); }, [r.data]);
  const [page] = useState(() => { const came = readCameFrom(); return came ? memberPageName(routeAt(came.from), home) : ""; });
  const [support, setSupport] = useState(0);
  return (
    <>
      <h1>Feedback</h1>
      <p>Is something not working? Do you have an idea, or something to say about the app or WCF? Tell us here.</p>
      <p className="notice-plain not-crisis">
        <strong>This is not for a crisis.</strong> Nobody watches this page. If you are in crisis or thinking about harming yourself,
        {" "}<a href="tel:988">call 988</a> and press 1, or <a href="sms:838255">text 838255</a>, right now. If anyone is in immediate danger, <a href="tel:911">call 911</a>.
      </p>
      <FeedbackForm page={page} errorText={memberError} note="WCF’s admins read what you send, with your name. A bug report also says what kind of phone or computer you’re on."
        send={async (f) => { const now = await memberApi.sendFeedback(f); setD(now); if (now.support) setSupport((n) => n + 1); }}>
        {support > 0 && <SupportNote key={support} />}
      </FeedbackForm>
      {d ? <SentBefore data={d} /> : r.problem ? <p className="error" role="alert">We can&rsquo;t show what you sent before right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p> : <p className="empty">Loading…</p>}
    </>
  );
}
