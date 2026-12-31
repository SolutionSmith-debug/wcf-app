// Member sign-in, password reset and creating an account.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import { titleClass } from "../lib/format";
import { onLink } from "../lib/router";
import { CONTACT_EMAIL, SITE } from "../legal/links";
import { PHONE_ICON } from "../lib/phone-icon";
import { REAL_WCF } from "../lib/real-wcf";
import { memberApi, memberError } from "./api";
import { useBotCheck } from "./botcheck";
import { getPasskey, passkeysWork } from "./passkey";
import { toJpeg } from "./photo-crop";
import { PhotoPicker, PhotoWho, photoError, type Picked } from "./PhotoPicker";
import { boxProblems } from "../lib/new-account";
import { OfferPasskey, offersPasskey } from "./OfferPasskey";
import { Agree, BotAsks, CodeField, EmailField, MemberFrame, Message, NewPassword, OutLink, PasswordField, SharedDevice, useAction, useBoxes } from "./parts";

const ENDED: Record<string, string> = {
  idle: "You were signed out after 30 minutes without activity, to keep your information private.",
  expired: "Your sign-in reached its 12-hour limit. Sign in again to continue.",
  someone_else: "Someone signed in to another account on this browser, so the page that was open here closed. Sign in to continue.",
  out: "You're signed out.",
  everywhere: "You're signed out on every device.",
};

/** Submit without a page load. */
export const go = (work: () => void) => (e: FormEvent) => { e.preventDefault(); work(); };

/** Move to the new step's heading, so the change is seen and read out. */
export function StepHeading({ children, move }: { children: string; move: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (move) ref.current?.focus(); }, [move]);
  return <h1 ref={ref} tabIndex={-1} className={titleClass(children)}>{children}</h1>;
}

/** applying: they came for the service dog application, as the buttons on WCF's website send people here (Seth, Dec 31 2026). */
export function SignIn({ ended, onIn, applying = false }: { ended: string | null; onIn: () => Promise<void>; applying?: boolean }) {
  const [step, setStep] = useState<"password" | "code">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [shared, setShared] = useState(false);
  const a = useAction(memberError);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    memberApi.signupOpen().then((r) => { if (live) setOpen(r.open); }).catch(() => { /* the page works without the offer */ });
    return () => { live = false; };
  }, []);

  const signIn = go(() => void a.run(async () => {
    const r = await memberApi.signIn(email, password);
    if (r.next === "home") return onIn();
    setPassword("");
    setStep("code");
  }));
  const finish = go(() => void a.run(async () => { await memberApi.code(code, shared); await onIn(); }));
  // A code can be sent again for 15 minutes. After that nothing is waiting to send, so the way on is the password again, which emails a new code.
  const again = () => void a.run(async () => {
    await memberApi.resendCode().catch((e: unknown) => {
      if (e instanceof ApiError && e.code === "signin_again") { setCode(""); setStep("password"); }
      throw e;
    });
    setCode("");
  }, "We sent a new code. Older codes no longer work.");

  if (step === "code") {
    return (
      <MemberFrame title="Sign in" narrow back={false}>
        <StepHeading move>Check your email</StepHeading>
        <p>This device is new to this account, so we sent a 6-digit code to <strong className="wrap">{email.trim()}</strong>. It works for 15 minutes.</p>
        <form className="stack" onSubmit={finish}>
          <Message msg={a.msg} />
          <CodeField value={code} onChange={setCode} />
          <SharedDevice checked={shared} onChange={setShared} />
          <button type="submit" className="btn-red" disabled={a.busy}>Sign in</button>
        </form>
        <p className="after">
          <button type="button" className="link-btn" disabled={a.busy} onClick={again}>Send the code again</button>
          <button type="button" className="link-btn" onClick={() => { a.setMsg(null); setCode(""); setStep("password"); }}>Use a different email address</button>
        </p>
        <p className="hint">Type the code only on this website, and never tell it to anyone. WCF won&rsquo;t ask for it. <a className="link-btn" href={REAL_WCF.href} onClick={onLink}>Is it really WCF?</a></p>
        {passkeysWork() && <p className="hint">Once you&rsquo;re in, you can add a passkey on your Account page. It works only on WCF&rsquo;s real website, so a fake page can&rsquo;t take it.</p>}
        <p className="hint">No email? Look in your spam or junk folder.</p>
      </MemberFrame>
    );
  }
  return (
    <MemberFrame title="Sign in" narrow back={false}>
      <h1>{applying ? "Service dog application" : "Member sign-in"}</h1>
      {applying && !ended && <p>Sign in to your WCF account and your application opens. We save your answers as you go, so you can stop and come back.</p>}
      {ended && ENDED[ended] && !a.msg && <p className="notice-plain" role="status">{ENDED[ended]}</p>}
      <form className="stack" onSubmit={signIn}>
        <Message msg={a.msg} />
        <EmailField value={email} onChange={setEmail} />
        <PasswordField value={password} onChange={setPassword} />
        <button type="submit" className="btn-red" disabled={a.busy}>Sign in</button>
      </form>
      <p className="after"><a className="go" href="/member/reset" onClick={onLink}>Forgot your password?</a></p>
      {passkeysWork() && (
        <div className="passkey-in">
          <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => {
            const { options } = await memberApi.passkeyStart();
            await memberApi.passkeyFinish(await getPasskey(options));
            await onIn();
          })}>Sign in with a passkey</button>
          <p className="hint">If you added a passkey on your Account page, use your face, fingerprint or device PIN instead of a password and emailed code.</p>
        </div>
      )}
      <div className="panel">
        <h2>New here?</h2>
        {applying && <p>Every service dog team starts with the Resiliency Program. Send the short form on our website first, and we&rsquo;ll email you a code to create your account. The application is inside. <OutLink className="go" href={`${SITE}/resiliency-program-apply/`}>Start with the short form</OutLink></p>}
        <p>Did WCF send you an email with a code? <a className="go" href="/join" onClick={onLink}>Create your account</a></p>
        {open && <p>Want to volunteer, give, or hear about WCF events? You don&rsquo;t need a code. <a className="go" href="/signup" onClick={onLink}>Create a volunteer or donor account</a></p>}
      </div>
      <p>Want WCF one tap away? <a className="go" href={PHONE_ICON.member} onClick={onLink}>{PHONE_ICON.label}</a></p>
      <p className="hint">WCF staff? <a className="link-btn" href="/login" onClick={onLink}>Go to the Team Room</a></p>
    </MemberFrame>
  );
}

export function Reset({ onIn }: { onIn: () => Promise<void> }) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [again, setAgain] = useState("");
  const [shared, setShared] = useState(false);
  const a = useBoxes(memberError, ["code", "password", "again"]);
  const bot = useBotCheck("reset");

  if (step === "email") {
    return (
      <MemberFrame title="Choose a new password" narrow>
        <h1>Choose a new password</h1>
        <p>Type your email address and we&rsquo;ll send you a 6-digit code.</p>
        <form className="stack" onSubmit={go(() => void a.run(async () => { await memberApi.reset(email, await bot.token()); setStep("code"); }))}>
          <EmailField value={email} onChange={setEmail} />
          <BotAsks on={bot.asking} />
          <div ref={bot.box} className="bot-box" />
          <Message near msg={a.msg} />
          <button type="submit" className="btn-red" disabled={a.busy}>Send the code</button>
        </form>
        <p className="after"><a className="go" href="/member/signin" onClick={onLink}>Back to sign-in</a></p>
      </MemberFrame>
    );
  }
  return (
    <MemberFrame title="Choose a new password" narrow>
      <StepHeading move>Check your email</StepHeading>
      <p>If <strong className="wrap">{email.trim()}</strong> has a WCF account, a 6-digit code is on its way. It works for 15 minutes. Your new password signs you out everywhere else and removes any passkeys.</p>
      <form ref={a.ref} className="stack" noValidate onSubmit={go(() => a.submit(boxProblems({ code, password, again }, email), async () => { await memberApi.finishReset(code, password, shared); await onIn(); }))}>
        <CodeField value={code} wrong={a.wrong("code")} onChange={(x) => { setCode(x); a.fixed("code"); }} />
        <NewPassword value={password} again={again} wrong={a.wrong("password")} wrongAgain={a.wrong("again")}
          onChange={(x) => { setPassword(x); a.fixed("password", "again"); }} onAgain={(x) => { setAgain(x); a.fixed("again"); }} />
        <SharedDevice checked={shared} onChange={setShared} />
        <Message near msg={a.msg} />
        <button type="submit" className="btn-red" disabled={a.busy}>Save and sign in</button>
      </form>
      <BotAsks on={bot.asking} />
      <div ref={bot.box} className="bot-box" />
      <p className="after">
        <button type="button" className="link-btn" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.reset(email, await bot.token()); setCode(""); }, "If that address has an account, a new code is on its way. Older codes no longer work.")}>Send the code again</button>
        <button type="button" className="link-btn" onClick={() => { a.setMsg(null); setCode(""); setStep("email"); }}>Use a different email address</button>
      </p>
      <p className="hint">No email? Look in your spam or junk folder, or check that you used the address WCF has for you.</p>
    </MemberFrame>
  );
}

export function Join({ onIn }: { onIn: () => Promise<void> }) {
  const [v, setV] = useState({ email: "", code: "", password: "", accept: false, shared: false });
  const [again, setAgain] = useState("");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [made, setMade] = useState(false);
  const a = useBoxes(photoError, ["email", "code", "password", "again", "photo", "accept"]);
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => {
    setV((o) => ({ ...o, [k]: x }));
    if (k === "password") a.fixed("password", "again");
    else if (k !== "shared") a.fixed(k);
  };
  const bot = useBotCheck("join");

  const create = go(() => a.submit(boxProblems({ email: v.email, code: v.code, password: v.password, again, photo: picked !== null, accept: v.accept }), async () => {
    if (!picked) throw new ApiError(0, "photo_required");
    const out = await toJpeg(picked.bmp, picked.frame);
    if (!out) throw new ApiError(0, "cant_draw");
    await memberApi.join({ ...v, photo: out.preview.slice(out.preview.indexOf(",") + 1) }, await bot.token());
    if (offersPasskey(v.shared)) return setMade(true);
    await onIn();
  }));

  if (made) return <OfferPasskey email={v.email} password={v.password} onIn={onIn} />;
  return (
    <MemberFrame title="Create your account" narrow>
      <h1>Create your account</h1>
      <p>Use the email address and the 6-digit code from the email WCF sent you. You&rsquo;ll also need a photo of yourself.</p>
      <form ref={a.ref} className="stack" noValidate onSubmit={create}>
        <EmailField value={v.email} wrong={a.wrong("email")} onChange={set("email")} />
        <CodeField value={v.code} wrong={a.wrong("code")} onChange={set("code")} />
        <NewPassword value={v.password} again={again} wrong={a.wrong("password")} wrongAgain={a.wrong("again")} onChange={set("password")} onAgain={(x) => { setAgain(x); a.fixed("again"); }} />
        <section className="panel" aria-labelledby="join-photo-h">
          <div className="panel-head"><h2 id="join-photo-h">Your photo</h2></div>
          <p>Every account needs one, so WCF staff and the people in your class know who you are.</p>
          <PhotoWho />
          <PhotoPicker label="Photo of you" required picked={picked} wrong={a.wrong("photo")} onPick={(p) => { setPicked(p); a.fixed("photo"); }} disabled={a.busy} />
        </section>
        <Agree checked={v.accept} wrong={a.wrong("accept")} onChange={set("accept")} />
        <SharedDevice checked={v.shared} onChange={set("shared")} />
        <BotAsks on={bot.asking} />
        <div ref={bot.box} className="bot-box" />
        <Message near msg={a.msg} />
        <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Creating…" : "Create account"}</button>
      </form>
      <p className="after">
        <button type="button" className="link-btn" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.resendInvite(v.email, await bot.token()); set("code")(""); }, "If WCF has an invitation for that address, a new code is on its way. Older codes no longer work.")}>Send the code again</button>
        <a className="go" href="/member/signin" onClick={onLink}>I already have an account</a>
      </p>
      <p className="hint">The code works for 7 days. No email? Look in your spam or junk folder. Trouble adding a photo? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </MemberFrame>
  );
}
