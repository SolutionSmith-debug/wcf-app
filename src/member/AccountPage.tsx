import { CONTACT_EMAIL } from "../legal/content";
import { onLink } from "../lib/router";
import { memberApi, memberError } from "./api";
import { Message, useAction } from "./parts";

export function AccountPage({ onEnd }: { onEnd: (why: string) => void }) {
  const a = useAction(memberError);
  return (
    <>
      <h1>Account</h1>
      <section className="panel" aria-labelledby="pw-h">
        <div className="panel-head"><h2 id="pw-h">Password</h2></div>
        <p><a href="/member/reset" onClick={onLink}>Change your password</a></p>
      </section>
      <section className="panel" aria-labelledby="devices-h">
        <div className="panel-head"><h2 id="devices-h">Your devices</h2></div>
        <Message msg={a.msg} />
        <p>Lost a phone, or used a shared computer? Sign out everywhere, and every device will need a new emailed code.</p>
        <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.signOutEverywhere(); onEnd("everywhere"); })}>Sign out on every device</button>
      </section>
      <p className="hint after">Questions, or something here looks wrong? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}
