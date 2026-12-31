import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError, api } from "../lib/api";
import { PIN_LENGTH, digitsOnly, pinProblem, profileWords, type ProfileGate } from "../lib/staff-profiles";
import { LegalFooter } from "../components/LegalFooter";
import { CantCheck } from "../components/PageGuard";

type Step = "signin" | "pin" | "first";
const TITLES: Record<Step, string> = { signin: "Your name and PIN", pin: "Set your PIN", first: "Set up your profile" };

/**
 * After "Log in with Salesforce", the person using the login says who they are: last name and PIN (Seth, Dec 29 2026). Nothing else in
 * the Team Room opens before that. was: whose page this was, so only they go back to it.
 */
export default function ProfilePage({ was, sample, onSignOut }: { was: string | null; sample: boolean; onSignOut: () => void }) {
  const [gate, setGate] = useState<ProfileGate | null>(null);
  const [down, setDown] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("signin");
  const load = useCallback(() => {
    setDown(null);
    api.profile().then((g) => { setGate(g); if (g.first) setStep("first"); }).catch((e) => setDown(e instanceof ApiError ? e.code : "down"));
  }, []);
  useEffect(load, [load]);
  useEffect(() => { document.title = "Your profile · WCF Team Room"; return () => { document.title = "WCF"; }; }, []);

  const head = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  useEffect(() => { if (moved.current) head.current?.focus(); moved.current = true; }, [step]);

  if (down && down !== "not_set_up") return <CantCheck onRetry={load} />;
  if (!gate && !down) return <div className="boot" aria-busy="true" />;
  return (
    <main className="login" id="main">
      <div className="login-card">
        <img className="login-lock" src="/lockup-white.png" alt="Warriors Choice Foundation" width="220" height="138" />
        <div className="redbar" aria-hidden="true" />
        <h1 ref={head} tabIndex={-1}>{TITLES[step]}</h1>
        {gate && <p>You&rsquo;re in Salesforce as <strong>{gate.login}</strong>. {step === "first" ? "Nobody has a profile under this login yet, so make yours. You add everyone else on the Staff access page." : "What you do here is saved under your own name."}</p>}
        {sample && <p className="notice">Sample data. Nothing here is saved to Salesforce.</p>}
        {down ? <p className="notice" role="alert">{profileWords(down)}</p>
          : gate!.empty && step !== "first" ? <p className="notice">Nobody is set up under this login yet. Ask a WCF super admin to add you.</p>
          : <Form key={step} step={step} was={was} />}
        {!down && step === "signin" && !gate!.empty && <button type="button" className="btn-line block" onClick={() => setStep("pin")}>First time, or forgot your PIN</button>}
        {step === "pin" && <button type="button" className="btn-line block" onClick={() => setStep("signin")}>I have a PIN</button>}
        <p className="fine after">Not {gate ? gate.login : "your login"}? <button type="button" className="link-btn" onClick={onSignOut}>Sign out</button></p>
        <LegalFooter dark />
      </div>
    </main>
  );
}

function Form({ step, was }: { step: Step; was: string | null }) {
  const [v, setV] = useState({ name: "", first: "", last: "", secret: "", pin: "", again: "" });
  const [wrong, setWrong] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const said = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (wrong) said.current?.focus(); }, [wrong]);
  const box = (k: keyof typeof v, label: ReactNode, more: { hint?: string; pin?: boolean } = {}) => (
    // Members sign in at this same address, so a browser puts a saved member email and password in here. It leaves a one-time code alone.
    <div className="field">
      <label htmlFor={`pp-${k}`}>{label}</label>
      <input id={`pp-${k}`} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} required maxLength={40} autoComplete={more.pin ? "one-time-code" : "off"} autoCapitalize={more.pin ? "off" : "words"} spellCheck={false}
        {...(more.pin ? { type: "password", inputMode: "numeric" as const } : { type: "text" })} aria-describedby={more.hint ? `pp-${k}-h` : undefined} />
      {more.hint && <p className="hint" id={`pp-${k}-h`}>{more.hint}</p>}
    </div>
  );
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const pin = digitsOnly(v.pin);
    if (step !== "signin") {
      const bad = pinProblem(pin);
      if (bad) return setWrong(profileWords(bad));
      if (pin !== digitsOnly(v.again)) return setWrong("The two PINs don't match. Type both again.");
    }
    setBusy(true);
    setWrong(null);
    try {
      const a = await api.profileIn(step, step === "signin" ? { name: v.name, pin } : step === "pin" ? { name: v.name, secret: digitsOnly(v.secret), pin } : { first: v.first, last: v.last, pin });
      // The page that was open stays for whoever had it, or for someone who came by its link. Anyone else starts at Home.
      const here = location.pathname + location.search, open = here !== "/" && !here.startsWith("/login");
      location.replace(open && (!was || was === a.page) ? here : a.next);
    } catch (x) {
      setBusy(false);
      setWrong(x instanceof ApiError ? profileWords(x.code, x.body.seconds) : "The app couldn't be reached. Check your connection and try again.");
      setV((now) => ({ ...now, secret: step === "pin" ? now.secret : "", pin: "", again: "" }));
    }
  };
  return (
    <form onSubmit={(e) => void send(e)} noValidate={false} className="profile-form">
      {step === "first" ? <>{box("first", "First name")}{box("last", "Last name", { hint: "You sign in with this." })}</>
        : box("name", "Last name", { hint: step === "pin" ? "Or the sign-in name a super admin gave you." : undefined })}
      {step === "pin" && box("secret", "Start code", { pin: true, hint: "From a WCF super admin. To change a PIN you know, type that PIN instead." })}
      {box("pin", step === "signin" ? "PIN" : `New PIN, ${PIN_LENGTH} digits`, { pin: true, hint: step === "signin" ? undefined : "Keep it to yourself. Nobody at WCF will ask for it." })}
      {step !== "signin" && box("again", "New PIN again", { pin: true })}
      {wrong && <p ref={said} tabIndex={-1} className="notice" role="alert">{wrong}</p>}
      <button type="submit" className="btn-red block" disabled={busy}>{busy ? "Checking…" : step === "signin" ? "Continue" : "Save my PIN and continue"}</button>
    </form>
  );
}
