import { useState } from "react";
import { ApiError } from "../lib/api";
import { CONTACT_EMAIL } from "../legal/links";
import type { MemberClass } from "../lib/types";
import { memberApi, memberError } from "./api";
import { Message, OutLink, longDay, useAction } from "./parts";

/** Zoom's own free test meeting: checks speaker, microphone and camera, with no one else in it. */
export const ZOOM_TEST_URL = "https://zoom.us/test";

type Cohort = NonNullable<MemberClass["cohort"]>;

/** Before the first class (no session has gone by yet) of a class that isn't over. */
const beforeFirstClass = (k: Cohort | null): k is Cohort =>
  k !== null && k.state !== "finished" && !k.sessions.some((s) => s.when === "past");

/** For "Coming up" on My steps: they have a class starting and haven't said Zoom works yet. */
export const needsZoomTest = (c: MemberClass): boolean => beforeFirstClass(c.cohort) && c.cohort?.zoomTestedOn === null;

function zoomError(e: unknown): string {
  if (e instanceof ApiError && e.code === "no_class") return "Your class has already started or finished, so there's nothing to test here.";
  return memberError(e);
}

/**
 * "Test your Zoom" on My class, until the first class: Zoom's test meeting, then "It worked", which saves the day on their class
 * so WCF knows they're ready. Shown only before the first session; nothing about it after that.
 */
export function ZoomTest({ k }: { k: Cohort | null }) {
  const [on, setOn] = useState<string | null>(k?.zoomTestedOn ?? null);
  const act = useAction(zoomError);
  if (!beforeFirstClass(k)) return null;
  return (
    <section className="panel" aria-labelledby="zoom-h">
      <div className="panel-head"><h2 id="zoom-h">Test your Zoom</h2></div>
      {on ? (
        <>
          <p>You tested Zoom on {longDay(on)}. You&rsquo;re set. If you switch to a different phone or computer, test again on that one.</p>
          <p><OutLink className="go" href={ZOOM_TEST_URL} what="Zoom's test meeting, opens in a new tab">Open the Zoom test again</OutLink></p>
        </>
      ) : (
        <>
          <p>Before your first class, check that Zoom works on the phone, tablet or computer you&rsquo;ll use. Zoom has a free test meeting for this. It takes about two minutes, and no one else is in it.</p>
          <ol className="plain-steps">
            <li>Open the test and join. If you&rsquo;re asked, let Zoom use your microphone and camera.</li>
            <li>Check you can hear the ringtone, then say something and listen for it played back.</li>
            <li>Check you can see yourself.</li>
          </ol>
          <p><OutLink href={ZOOM_TEST_URL} className="btn-line" what="Zoom's test meeting, opens in a new tab">Open the Zoom test</OutLink></p>
          <p className="zoom-done">
            <button type="button" className="btn-red" disabled={act.busy}
              onClick={() => act.run(async () => setOn((await memberApi.zoomTested()).zoomTestedOn), "Saved. WCF knows you're ready for your first class.")}>
              {act.busy ? "Saving…" : "It worked"}
            </button>
          </p>
          <p className="hint">This lets WCF know you&rsquo;re ready. Something didn&rsquo;t work? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> before your class, or ask WCF to call you below.</p>
        </>
      )}
      <Message msg={act.msg} />
    </section>
  );
}
