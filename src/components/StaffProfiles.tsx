import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api } from "../lib/api";
import { NAME_MAX, PIN_WORDS, START_DAYS, plainName, profileWords, type ProfileLogin, type ProfileSaved, type ProfilesData, type StaffProfile } from "../lib/staff-profiles";
import { TRACK_LABEL } from "../lib/tracks";
import { FoundEmail, PersonFind } from "./PersonFind";
import { Section } from "./Section";

const words = (e: unknown) => (e instanceof ApiError ? profileWords(e.code) : "The app couldn't be reached. Check your connection and try again.");
/** "12345678" as "1234 5678", easier to read out. The spaces don't count when it is typed. */
const spaced = (code: string) => code.replace(/(\d{4})(?=\d)/g, "$1 ");

/** Super admins: who signs in under each Salesforce login (Seth, Dec 29 2026). A tab of Staff access. */
export function StaffProfiles() {
  const [d, setD] = useState<ProfilesData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [given, setGiven] = useState<{ name: string; signIn: string; login: string; code: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const load = useCallback(() => api.profiles().then((x) => { setD(x); setErr(null); }).catch((e) => setErr(words(e))), []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (given || done) top.current?.focus(); }, [given, done]);

  const saved = async (work: Promise<ProfileSaved>, said: (p: StaffProfile) => string): Promise<string | null> => {
    setGiven(null);
    setDone(null);
    try {
      const { person: p, start } = await work;
      setGiven(start ? { name: p.name, signIn: p.signIn, login: p.loginName, code: start } : null);
      setDone(said(p));
      await load();
      return null;
    } catch (e) {
      return words(e);
    }
  };
  if (!d) return err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>;
  return (
    <>
      {err && <p className="error" role="alert">{err}</p>}
      {!d.on && <p className="notice-plain">Profiles aren&rsquo;t switched on yet. You can set people up now. Until they are on, nobody is asked for a PIN.</p>}
      {(given || done) && (
        <div ref={top} tabIndex={-1} className="sa-result">
          {done && <p className="notice-ok" role="status">{done}</p>}
          {given && (
            <div className="notice-plain">
              <p><strong>Give this start code to {given.name}: <span className="start-code">{spaced(given.code)}</span></strong></p>
              <p>It shows only this once and works for {START_DAYS} days. They log in to Salesforce as {given.login}, choose &ldquo;First time, or forgot your PIN&rdquo;, type {given.signIn} and this code, and set their own PIN.</p>
              <button type="button" className="btn-line" onClick={() => { setGiven(null); setDone(null); }}>I gave it to them</button>
            </div>
          )}
        </div>
      )}
      {d.logins.map((l) => <Login key={l.id} login={l} people={d.people.filter((p) => p.login === l.id)} saved={saved} />)}
      {/* People under a login that no longer has the app. */}
      {d.people.some((p) => !d.logins.some((l) => l.id === p.login)) && (
        <Section id="sp-gone" title="Under a login without the app">
          <ul className="rows">{d.people.filter((p) => !d.logins.some((l) => l.id === p.login)).map((p) => <li key={p.id} className="row"><span>{p.name} <span className="muted">({p.loginName})</span></span></li>)}</ul>
        </Section>
      )}
    </>
  );
}

type Saved = (work: Promise<ProfileSaved>, said: (p: StaffProfile) => string) => Promise<string | null>;

function Login({ login, people, saved }: { login: ProfileLogin; people: StaffProfile[]; saved: Saved }) {
  const [adding, setAdding] = useState(false);
  const on = people.filter((p) => p.active);
  return (
    <Section id={`sp-${login.id}`} title={login.name} count={on.length} hint={login.track ? `${TRACK_LABEL[login.track]} track` : undefined}>
      {people.length === 0 && !adding && <p className="empty">Nobody yet. Without anyone here, this login can&rsquo;t get past the PIN screen.</p>}
      {[...on, ...people.filter((p) => !p.active)].map((p) => <Person key={p.id} p={p} others={people} saved={saved} />)}
      {adding
        ? <Editor login={login} p={null} others={people} onCancel={() => setAdding(false)} onSave={async (x) => { const no = await saved(api.saveProfile(x), (q) => `Added ${q.name} under ${login.name}.`); if (!no) setAdding(false); return no; }} />
        : <div className="row-actions after"><button type="button" className="btn-line" onClick={() => setAdding(true)}>Add a person<span className="sr-only"> under {login.name}</span></button></div>}
    </Section>
  );
}

function Person({ p, others, saved }: { p: StaffProfile; others: StaffProfile[]; saved: Saved }) {
  const [open, setOpen] = useState<"edit" | "start" | "off" | null>(null);
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState<string | null>(null);
  const go = async (work: () => Promise<ProfileSaved>, said: string) => {
    setBusy(true);
    setWrong(null);
    const no = await saved(work(), () => said);
    setBusy(false);
    setWrong(no);
    if (!no) setOpen(null);
  };
  const sure = open === "start"
    ? { ask: `${p.name}'s PIN stops working now, and they are signed out until they set a new one.`, button: "Make a new start code", stop: false, go: () => go(() => api.profileStart(p.id), `New start code for ${p.name}.`) }
    : { ask: `${p.name} is signed out now and can't sign in again. What they did keeps their name.`, button: "Turn off", stop: true, go: () => go(() => api.profileActive(p.id, false), `Turned off ${p.name}.`) };
  return (
    <details className="grant">
      <summary><span>{p.name}{p.me && " (you)"} <span className="muted">({p.active ? PIN_WORDS[p.pin] : "Turned off"})</span></span></summary>
      <p className="grant-meta">
        <span className="muted small">Signs in as {p.signIn}</span>
        <span className="muted small">{p.contactId ? "Own record linked" : "No own record linked"}</span>
      </p>
      {wrong && <p className="error" role="alert">{wrong}</p>}
      {open === "edit" ? <Editor login={{ id: p.login, name: p.loginName, track: null }} p={p} others={others} onCancel={() => setOpen(null)} onSave={async (x) => { const no = await saved(api.saveProfile(x), (q) => `Saved ${q.name}.`); if (!no) setOpen(null); return no; }} />
        : open ? (
          <div className="notice-plain">
            <p>{sure.ask}</p>
            <div className="row-actions">
              <button type="button" className={sure.stop ? "btn-stop" : "btn-red"} disabled={busy} onClick={() => void sure.go()}>{busy ? "Saving…" : sure.button}</button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => setOpen(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="row-actions">
            {p.active && <button type="button" className="btn-line" onClick={() => setOpen("edit")}>Edit</button>}
            {p.active && !p.me && <button type="button" className="btn-line" onClick={() => setOpen("start")}>New start code</button>}
            {p.active && !p.me && <button type="button" className="btn-line" onClick={() => setOpen("off")}>Turn off</button>}
            {!p.active && <button type="button" className="btn-line" disabled={busy} onClick={() => void go(() => api.profileActive(p.id, true), `Turned on ${p.name}.`)}>Turn on again</button>}
          </div>
        )}
      {p.me && !open && <p className="hint">To change your PIN, choose Switch person, then &ldquo;First time, or forgot your PIN&rdquo;, and type the PIN you have as the start code.</p>}
    </details>
  );
}

function Editor({ login, p, others, onSave, onCancel }: { login: ProfileLogin; p: StaffProfile | null; others: StaffProfile[]; onSave: (x: Parameters<typeof api.saveProfile>[0]) => Promise<string | null>; onCancel: () => void }) {
  const [first, setFirst] = useState(p?.first ?? ""), [last, setLast] = useState(p?.last ?? "");
  /** null: goes along with the last name until someone types one. */
  const [typed, setTyped] = useState<string | null>(p?.signIn ?? null);
  const [own, setOwn] = useState<{ id: string; name: string; email?: string | null } | null>(p?.contactId ? { id: p.contactId, name: "linked" } : null);
  const [busy, setBusy] = useState(false), [wrong, setWrong] = useState<string | null>(null);
  const uid = p?.id ?? login.id;
  const taken = (s: string) => others.some((o) => o.id !== p?.id && plainName(o.signIn) === plainName(s));
  const lastOnly = last.trim(), suggested = taken(lastOnly) && first.trim() ? `${lastOnly} ${first.trim()[0].toUpperCase()}` : lastOnly;
  const signIn = typed ?? suggested;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setWrong(null);
    const no = await onSave({ id: p?.id ?? null, login: login.id, first: first.trim(), last: lastOnly, signIn: signIn.trim(), contact: own?.id ?? null });
    if (no) { setBusy(false); setWrong(no); }
  };
  const field = (key: string, label: string, value: string, set: (x: string) => void, hint?: string) => (
    <div className="field">
      <label htmlFor={`${uid}-${key}`}>{label}</label>
      <input id={`${uid}-${key}`} type="text" value={value} required maxLength={NAME_MAX} autoComplete="off" onChange={(e) => set(e.target.value)} aria-describedby={hint ? `${uid}-${key}-h` : undefined} />
      {hint && <p className="hint" id={`${uid}-${key}-h`}>{hint}</p>}
    </div>
  );
  return (
    <div className="profile-edit">
      <form id={`${uid}-form`} onSubmit={(e) => void save(e)}>
        {field("first", "First name", first, setFirst)}
        {field("last", "Last name", last, setLast)}
        {field("signin", "Sign-in name", signIn, setTyped, "Their last name. When two people share one, add a first initial, like Smith A.")}
      </form>
      {p?.me ? null : own ? (
        <p>Own record: <strong>{own.name}</strong>{own.email && <span className="muted"> ({own.email})</span>} <button type="button" className="link-btn" onClick={() => setOwn(null)}>Unlink</button></p>
      ) : (
        <>
          <p className="hint">If they are also a participant or a volunteer, link their own record. The app then keeps it closed to them on the staff side.</p>
          <PersonFind id={`${uid}-find`} label="Their own record (optional)" named="Find their own record" none="Leave it out if they have none.">
            {(x, name, q) => <><button type="button" className="link-btn" onClick={() => setOwn({ id: x.id, name: x.name, email: x.email })}>{name}</button><FoundEmail p={x} q={q} place /></>}
          </PersonFind>
        </>
      )}
      {wrong && <p className="error" role="alert">{wrong}</p>}
      <div className="row-actions after">
        <button type="submit" form={`${uid}-form`} className="btn-red" disabled={busy}>{busy ? "Saving…" : p ? "Save" : "Add and make a start code"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}
