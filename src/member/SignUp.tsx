// Creating a volunteer or donor account without an invitation (Seth, Dec 23 2026: "Anyone, after an emailed code").

import { useEffect, useId, useState } from "react";
import { ApiError } from "../lib/api";
import { onLink } from "../lib/router";
import { CONTACT_EMAIL } from "../legal/links";
import { memberApi } from "./api";
import { useBotCheck } from "./botcheck";
import { StepHeading, go } from "./forms";
import { toJpeg } from "./photo-crop";
import { PhotoPicker, PhotoWho, photoError, type Picked } from "./PhotoPicker";
import { boxProblems } from "../lib/new-account";
import { OfferPasskey, offersPasskey } from "./OfferPasskey";
import { Agree, BotAsks, CodeField, EmailField, MemberFrame, Message, NewPassword, OutLink, SharedDevice, Wrong, useBoxes, wrongProps } from "./parts";

const RESILIENCY = "https://warriorschoice.org/resiliency-program/";

function signupError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "first_missing") return "Type your first name.";
    if (e.code === "last_missing") return "Type your last name.";
    if (e.code === "bad_name") return "Type your first and last name, using letters.";
    if (e.code === "not_open") return "New accounts aren't open here right now. If WCF sent you a code, you can still use it.";
    if (e.code === "signup_unfinished") return "We couldn't finish your account just now. Your code still works. Try again in a few minutes.";
  }
  return photoError(e);
}

export function SignUp({ onIn }: { onIn: () => Promise<void> }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const [step, setStep] = useState<"email" | "you" | "review" | "made">("email");
  const [email, setEmail] = useState("");
  const [v, setV] = useState({ code: "", first: "", last: "", password: "", accept: false, shared: false });
  const [again, setAgain] = useState("");
  const [picked, setPicked] = useState<Picked | null>(null);
  const a = useBoxes(signupError, ["code", "first", "last", "password", "again", "photo", "accept"]);
  const set = <K extends keyof typeof v>(k: K) => (x: (typeof v)[K]) => {
    setV((o) => ({ ...o, [k]: x }));
    if (k === "password") a.fixed("password", "again");
    else if (k !== "shared") a.fixed(k);
  };
  const bot = useBotCheck("signup");
  useEffect(() => {
    let live = true;
    memberApi.signupOpen().then((r) => { if (live) setOpen(r.open); }).catch(() => { if (live) setOpen(true); }); // sending the form says what's wrong
    return () => { live = false; };
  }, []);

  if (open === false) {
    return (
      <MemberFrame title="Create an account" narrow>
        <h1>Create an account</h1>
        <p className="notice-plain">New volunteer and donor accounts aren&rsquo;t open yet. Did WCF send you an email with a code? <a className="go" href="/join" onClick={onLink}>Create your account</a></p>
        <p className="after"><a className="go" href="/member/signin" onClick={onLink}>Back to sign-in</a></p>
      </MemberFrame>
    );
  }

  if (step === "made") return <OfferPasskey email={email} password={v.password} onIn={onIn} />;

  if (step === "review") {
    return (
      <MemberFrame title="Create an account" narrow>
        <StepHeading move>Almost there</StepHeading>
        <p className="notice-plain">Thank you. Someone at WCF needs to finish setting up your account. When it&rsquo;s ready, WCF will email you a code to open it.</p>
        <p className="hint">Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        <p className="after"><a className="go" href="/member/signin" onClick={onLink}>Back to sign-in</a></p>
      </MemberFrame>
    );
  }

  if (step === "email") {
    return (
      <MemberFrame title="Create an account" narrow>
        <h1>Create an account</h1>
        <p>For volunteers, donors and anyone who&rsquo;d like to come to a WCF event. Sign up for events with one tap, offer to help, and see the hours you&rsquo;ve given.</p>
        <form className="stack" onSubmit={go(() => void a.run(async () => { await memberApi.signupStart(email, await bot.token()); setStep("you"); }))}>
          <EmailField value={email} onChange={setEmail} />
          <p className="hint">We&rsquo;ll send a 6-digit code to this address, to check it&rsquo;s yours.</p>
          <BotAsks on={bot.asking} />
          <div ref={bot.box} className="bot-box" />
          <Message near msg={a.msg} />
          <button type="submit" className="btn-red" disabled={a.busy}>Send the code</button>
        </form>
        <p className="after">
          <a className="go" href="/member/signin" onClick={onLink}>I already have an account</a>
          <a className="go" href="/join" onClick={onLink}>WCF already sent me a code</a>
        </p>
        <p className="hint">Here for the Resiliency Program or a service dog? Start on WCF&rsquo;s website instead, and WCF will send you an invitation. <OutLink className="link-btn" href={RESILIENCY}>Open WCF&rsquo;s website</OutLink></p>
      </MemberFrame>
    );
  }

  const create = go(() => a.submit(boxProblems({ code: v.code, first: v.first, last: v.last, password: v.password, again, photo: picked !== null, accept: v.accept }, email), async () => {
    if (!picked) throw new ApiError(0, "photo_required");
    const out = await toJpeg(picked.bmp, picked.frame);
    if (!out) throw new ApiError(0, "cant_draw");
    const r = await memberApi.signupFinish({ ...v, photo: out.preview.slice(out.preview.indexOf(",") + 1) });
    if (r.next === "home") return offersPasskey(v.shared) ? setStep("made") : onIn();
    setStep("review");
  }));
  return (
    <MemberFrame title="Create an account" narrow>
      <StepHeading move>Check your email</StepHeading>
      <p>We sent an email to <strong className="wrap">{email.trim()}</strong>. Type the 6-digit code from it here. It works for 15 minutes.</p>
      <form ref={a.ref} className="stack" noValidate onSubmit={create}>
        <CodeField value={v.code} wrong={a.wrong("code")} onChange={set("code")} />
        <NameField label="First name" name="given-name" max={40} value={v.first} wrong={a.wrong("first")} onChange={set("first")} />
        <NameField label="Last name" name="family-name" max={80} value={v.last} wrong={a.wrong("last")} onChange={set("last")} />
        <NewPassword value={v.password} again={again} wrong={a.wrong("password")} wrongAgain={a.wrong("again")} onChange={set("password")} onAgain={(x) => { setAgain(x); a.fixed("again"); }} />
        <section className="panel" aria-labelledby="signup-photo-h">
          <div className="panel-head"><h2 id="signup-photo-h">Your photo</h2></div>
          <p>Every account needs one, so WCF staff know who you are when you come to an event.</p>
          <PhotoWho supporter />
          <PhotoPicker label="Photo of you" required supporter picked={picked} wrong={a.wrong("photo")} onPick={(p) => { setPicked(p); a.fixed("photo"); }} disabled={a.busy} />
        </section>
        <Agree checked={v.accept} wrong={a.wrong("accept")} onChange={set("accept")} />
        <SharedDevice checked={v.shared} onChange={set("shared")} />
        <Message near msg={a.msg} />
        <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Creating…" : "Create account"}</button>
      </form>
      <BotAsks on={bot.asking} />
      <div ref={bot.box} className="bot-box" />
      <p className="after">
        <button type="button" className="link-btn" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.signupStart(email, await bot.token()); set("code")(""); }, "We sent another email. Older codes no longer work.")}>Send the code again</button>
        {/* Going back takes the photo box off the page, which closes the picture it held. So the photo is let go too and is chosen again: coming back with a closed picture broke the page. */}
        <button type="button" className="link-btn" onClick={() => { a.setMsg(null); set("code")(""); setPicked(null); setStep("email"); }}>Use a different email address</button>
      </p>
      <p className="hint">No code in the email? Then there&rsquo;s already an account for that address. <a className="link-btn" href="/member/signin" onClick={onLink}>Sign in</a> No email at all? Look in your spam or junk folder.</p>
    </MemberFrame>
  );
}

function NameField({ label, name, max, value, wrong, onChange }: { label: string; name: string; max: number; value: string; wrong?: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Wrong id={id} text={wrong} />
      <input id={id} {...wrongProps(id, wrong)} name={name} autoComplete={name} autoCapitalize="words" spellCheck={false} required maxLength={max} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
