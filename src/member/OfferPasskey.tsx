// The last step of creating an account: a passkey, recommended and never needed (Seth, Dec 29 2026: "the optional but
// recommended creation of a passkey"). The account is already open, so nothing here can lose it.

import { useState } from "react";
import { ApiError } from "../lib/api";
import { navigate } from "../lib/router";
import { memberApi, memberError } from "./api";
import { StepHeading } from "./forms";
import { MemberFrame, Message, useAction } from "./parts";
import { makePasskey, passkeysWork } from "./passkey";

/** Never on a shared device: the passkey would stay there for whoever uses it next. */
export const offersPasskey = (shared: boolean): boolean => !shared && passkeysWork();

/** The Worker asks for the address and password again before it adds one. They were typed a moment ago, so the page still has them. */
export function OfferPasskey({ email, password, onIn }: { email: string; password: string; onIn: () => Promise<void> }) {
  const [added, setAdded] = useState(false);
  const a = useAction(memberError);
  const add = () => void a.run(async () => {
    await memberApi.openSession(); // from here on this page is the new account's
    const { options } = await memberApi.passkeyAddStart(email, password);
    await memberApi.passkeyAddFinish(await makePasskey(options));
    setAdded(true);
  });
  const carryOn = () => void a.run(() => onIn().catch((e: unknown) => {
    // Left open past the 30 minutes: the account is there, so sign in to it.
    if (e instanceof ApiError && e.status === 401) return navigate("/member/signin");
    throw e;
  }));

  if (added) {
    return (
      <MemberFrame key="added" title="Passkey added" narrow back={false}>
        <StepHeading move>Your passkey is added</StepHeading>
        <p>Next time you sign in on this device, choose &ldquo;Sign in with a passkey&rdquo;. Your password still works too.</p>
        <Message near msg={a.msg} />
        <button type="button" className="btn-red" disabled={a.busy} onClick={carryOn}>Continue</button>
      </MemberFrame>
    );
  }
  return (
    <MemberFrame key="offer" title="Add a passkey" narrow back={false}>
      <StepHeading move>Your account is ready</StepHeading>
      <p>We recommend one more step: add a passkey. Then you can sign in with your face, fingerprint or screen lock instead of your password and an emailed code.</p>
      <p>It works only on WCF&rsquo;s real website, so a fake page can&rsquo;t take it. Your face and fingerprint stay on your device: WCF never sees them.</p>
      <Message near msg={a.msg} />
      <div className="search-row">
        <button type="button" className="btn-red" disabled={a.busy} onClick={add}>Add a passkey</button>
        <button type="button" className="btn-line" disabled={a.busy} onClick={carryOn}>Not now</button>
      </div>
      <p className="hint after">You can add one any time on your Account page.</p>
    </MemberFrame>
  );
}
