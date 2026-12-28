import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../lib/api";
import { MEMBER_MENU, onLink, routeAt, type MemberPage, type Route } from "../lib/router";
import { memberApi, memberError } from "./api";
import { CrisisLine } from "../components/CrisisLine";
import { initials } from "../lib/photo";
export { longDay } from "../lib/format";
import { LegalFooter } from "../components/LegalFooter";
import { ReadingHelp, ReadingHelpButton, useTextSize, type TextSize } from "./ReadingHelp";
import { Icon } from "../components/Icon";
import { OwnMenu } from "../components/OwnMenu";
import { BackButton } from "../components/BackButton";
import { JumpTo } from "../components/Section";
import { memberParent, memberRecord } from "../lib/back";
import { memberMark, titleMark } from "../lib/marks";
import { useMenuHidden } from "../lib/useMenuHidden";
import { fits, memberGroups } from "../lib/member-menu";
import type { MemberPlace } from "../lib/member-events";
import { memberMenu } from "../lib/useOwnMenu";

/** What the Back button calls the pages that aren't in the menu. */
const UNLISTED: Partial<Record<MemberPage, string>> = { certificate: "certificate", photo: "photo", messages: "messages", fromWcf: "messages from WCF", pass: "volunteer pass", oneOnOne: "one-on-one training", dogLessons: "3D dog lessons", dogTag: "emergency patch", dogHealth: "health and travel", dogFood: "dog food" };
/** Every member page in its area, whoever it is for. */
const EVERY_MEMBER_PAGE = memberGroups(MEMBER_MENU);
/** How much each text size enlarges the page (the same numbers as the zoom rules in app.css). */
const ZOOM: Record<TextSize, number> = { 1: 1, 2: 1.25, 3: 1.5 };
/** The menu stands beside the page from this width up, at standard text size. Larger text needs a wider screen for the same layout. */
const WIDE_AT = 1000;

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const read = () => setOn(m.matches);
    read();
    m.addEventListener("change", read);
    return () => m.removeEventListener("change", read);
  }, [query]);
  return on;
}

/**
 * Every member screen. Signed-in pages pass `menu` (the page they are), which shows the member menu.
 * Links here don't reload the page, so moving between menu pages moves focus to the new page's content.
 * Pages only for someone matched with a service dog show when `handler` is true (or when that page is open).
 * The Community page shows when `community` is true: the member community is switched on here.
 * The Fitness page shows the same way when `fitness` is true, Blood work when `labs` is, and Shop when `shop` is.
 * `program` false = a volunteer or donor who isn't in a program: the menu leaves the program pages out.
 * `place` = where they are in the Resiliency Program: its pages show only when they are for this person (src/lib/member-menu.ts).
 * The menu stands beside the page when the screen has room for both at the member's text size. Otherwise it folds
 * into one bar ("Menu" and the page you are on) that stays at the top and opens the list when pressed.
 * Beside the page, a member can hide it ("Hide menu"), and it stays hidden on every page until they show it again.
 * Its groups fold, and a member can pin and move the links (OwnMenu). Their areas are in src/lib/member-menu.ts.
 * `narrow` is for the sign-in, join and new-password forms: a shorter line, so the fields aren't stretched.
 * Text size and read-aloud open from the "Reading help" button in the header, on every screen.
 */
export function MemberFrame({ title, onSignOut, sample, shared = false, menu, handler = false, community = false, fitness = false, labs = false, shop = false, program = true, place, narrow = false, back = true, children }: { title: string; onSignOut?: () => void; sample?: boolean; shared?: boolean; menu?: MemberPage; handler?: boolean; community?: boolean; fitness?: boolean; labs?: boolean; shop?: boolean; program?: boolean; place?: MemberPlace | null; narrow?: boolean; back?: boolean; children: ReactNode }) {
  const shown = useRef(menu);
  useEffect(() => {
    // Neutral on purpose: titles end up in browser history on shared devices.
    document.title = `${title} · WCF`;
    return () => { document.title = "WCF"; };
  }, [title]);
  useEffect(() => {
    if (shown.current === menu) return;
    shown.current = menu;
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [menu]);
  const textSize = useTextSize();
  const wide = useMedia(`(min-width: ${Math.round(WIDE_AT * ZOOM[textSize])}px)`) && menu !== undefined;
  const fold = useMenuHidden();
  const folded = wide && fold.hidden;
  const [open, setOpen] = useState(false);
  const [arranging, setArranging] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const listId = useId();
  // A new page, or a screen that now has room for the whole menu, closes the folded list.
  useEffect(() => { setOpen(false); setArranging(false); }, [menu, wide]);
  const close = () => { setOpen(false); setArranging(false); };
  // Escape, or a press anywhere else, closes it too.
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      nav.current?.querySelector<HTMLButtonElement>(".menu-btn")?.focus();
    };
    const press = (e: PointerEvent) => { if (!nav.current?.contains(e.target as Node)) close(); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press); };
  }, [open]);
  const pages = MEMBER_MENU.filter((x) => (!x.programOnly || (program && (fits(x.page, place) || x.page === menu))) && (!x.handlerOnly || handler || x.page === menu) && (!x.communityOnly || community || x.page === menu) && (!x.fitnessOnly || fitness || x.page === menu) && (!x.labsOnly || labs || x.page === menu) && (!x.shopOnly || shop || x.page === menu));
  const labelOf = (x: (typeof MEMBER_MENU)[number]) => (x.page === "home" && !program ? "Home" : x.label);
  const home = program ? "My steps" : "Home";
  const nameOf = (r: Route) => (r.name !== "member" || r.page === "home" ? home : memberRecord(r) ?? UNLISTED[r.page] ?? MEMBER_MENU.find((x) => x.page === r.page)?.label ?? home);
  const now = pages.find((x) => x.page === menu), here = now ? labelOf(now) : title;
  const at = routeAt(location.pathname + location.search);
  return (
    <div className="member" data-text={textSize} data-wide={wide ? "" : undefined} data-folded={folded ? "" : undefined} data-arranging={wide && arranging ? "" : undefined}>
      <JumpTo className="skip cut" id="main">Skip to content</JumpTo>
      <header className="top">
        <a href="/member" onClick={onLink} className="brand">
          <img src="/brand-white.png" alt="Warriors Choice Foundation home" width="292" height="38" />
        </a>
        <div className="top-tools">
          <ReadingHelpButton />
          {onSignOut && <button type="button" className="link-btn" onClick={onSignOut}>Sign out</button>}
        </div>
      </header>
      <div className="redbar" aria-hidden="true" />
      <CrisisLine />
      <ReadingHelp page={title} />
      {menu && (
        <nav ref={nav} className={open ? "member-nav open" : "member-nav"} aria-label="Your pages">
          {!wide && (
            <button type="button" className="menu-btn cut" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => (open ? close() : setOpen(true))}>
              <Icon name="menu" />Menu
              <span className="menu-now"><span className="sr-only">, you are on </span>{here}</span>
              <Icon name="down" size={18} />
            </button>
          )}
          {(wide || open) && (
            <OwnMenu mark={memberMark} store={memberMenu} every={EVERY_MEMBER_PAGE} groups={memberGroups(pages.map((x) => ({ ...x, label: labelOf(x) })))} current={menu}
              arranging={arranging} onArrange={setArranging} fold={wide ? fold : undefined} listId={listId} onGo={close} />
          )}
        </nav>
      )}
      {sample && <div className="sample" role="region" aria-label="Sample data notice">Sample data. This person is made up.</div>}
      {shared && <div className="sample" role="region" aria-label="Shared test account notice">Shared test account. Everyone here is made up, and other people use this sign-in too. Don&rsquo;t type anything real or private.</div>}
      <main id="main" tabIndex={-1} className={narrow ? "member-main narrow" : "member-main"} {...titleMark(menu && memberMark(at.name === "member" ? at.page : menu))}>
        {back && <BackButton parent={memberParent(at, home)} name={nameOf} />}
        {children}
      </main>
      <LegalFooter member />
    </div>
  );
}

/** Loads one member read (pass a stable function, like memberApi.home). Signed out ends the session; anything else offers to try again. */
export function useMemberRead<T>(get: () => Promise<T>, onEnd: (why: string) => void) {
  const [data, setData] = useState<T | null>(null);
  const [problem, setProblem] = useState<"off" | "down" | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setProblem(null);
    get().then((d) => { if (live) setData(d); }).catch((e: unknown) => {
      if (!live) return;
      if (e instanceof ApiError && e.status === 401) return onEnd(e.code);
      setProblem(e instanceof ApiError && e.code === "not_connected" ? "off" : "down");
    });
    return () => { live = false; };
  }, [get, n, onEnd]);
  return { data, problem, retry: () => setN((x) => x + 1) };
}

/** A link that leaves the app. Says so to screen readers. */
export function OutLink({ href, className, children, what = "opens in a new tab" }: { href: string; className?: string; children: ReactNode; what?: string }) {
  return (
    <a href={href} className={className} target="_blank" rel="noopener noreferrer">
      {children}<span className="sr-only"> ({what})</span>
    </a>
  );
}

/** "November 30, 2026": a calendar day with its year, without the weekday. */
export function fullDate(ymd: string | null): string {
  if (!ymd) return "";
  const d = new Date(`${ymd}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
}

/**
 * Shows a problem or a confirmation and moves to it, so it is seen and read out.
 * near: it sits beside the button that was pressed, so the page moves only as far as it takes to show it.
 */
export function Message({ msg, near = false }: { msg: { ok: boolean; text: string } | null; near?: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (msg) ref.current?.focus({ preventScroll: near });
    if (msg && near) ref.current?.scrollIntoView({ block: "nearest" });
  }, [msg, near]);
  return msg ? <p ref={ref} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p> : null;
}

export function EmailField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>Email address</label>
      <input id={id} type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function PasswordField({ value, onChange, fresh = false }: { value: string; onChange: (v: string) => void; fresh?: boolean }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{fresh ? "Choose a password" : "Password"}</label>
      {fresh && <p className="hint" id={`${id}-h`}>At least 12 characters, with no spaces. A few words run together work well.</p>}
      <div className="field-row">
        <input id={id} type={show ? "text" : "password"} name="password" autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" spellCheck={false}
          required maxLength={600} aria-describedby={fresh ? `${id}-h` : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="btn-line" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}<span className="sr-only"> password</span></button>
      </div>
    </div>
  );
}

export function CodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>6-digit code from the email</label>
      <input id={id} className="code-input" type="text" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={9} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export const SharedDevice = ({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) => (
  <Check checked={checked} onChange={onChange}>This is a shared or public device. Don&rsquo;t remember it.</Check>
);

/** One request at a time, with its message. */
export function useAction(errorText: (e: unknown) => string) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (work: () => Promise<unknown>, done?: string) => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await work();
      if (done) setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  return { busy, msg, setMsg, run };
}

/** The warning before sign-out. */
export function StillThere({ minutes, onStay, onOut }: { minutes: number; onStay: () => void; onOut: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="still" aria-labelledby="still-h" aria-describedby="still-p" onCancel={(e) => { e.preventDefault(); onStay(); }}>
      <h2 id="still-h">Are you still there?</h2>
      <p id="still-p">To keep your information private, you&rsquo;ll be signed out in about {minutes} minute{minutes === 1 ? "" : "s"}.</p>
      <div className="search-row">
        <button type="button" className="btn-red" onClick={onStay}>Stay signed in</button>
        <button type="button" className="btn-line" onClick={onOut}>Sign out now</button>
      </div>
    </dialog>
  );
}

/** The terms or privacy notice changed since this member last agreed to them. */
export function NoticesChanged({ refresh }: { refresh: () => Promise<void> }) {
  const a = useAction(memberError);
  return (
    <section className="notice-plain" aria-label="Changed notices">
      <Message msg={a.msg} />
      <p>We changed our <a href="/member/terms" target="_blank" rel="noopener">terms<span className="sr-only"> (opens in a new tab)</span></a> or <a href="/member/privacy" target="_blank" rel="noopener">privacy notice<span className="sr-only"> (opens in a new tab)</span></a> since you last agreed to them. Please read what&rsquo;s new.</p>
      <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.acceptNotices(); await refresh(); })}>I&rsquo;ve read them and agree</button>
    </section>
  );
}

/**
 * Another member's photo beside their name, or their initials when they have none (or it can't be shown).
 * Empty alt text: the name is right beside it, so a screen reader doesn't read it twice.
 */
export function Avatar({ name, src }: { name: string; src: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <span className="avatar avatar-none" aria-hidden="true">{initials(name)}</span>;
  return <img className="avatar" src={src} alt="" width="40" height="40" loading="lazy" decoding="async" onError={() => setBroken(true)} />;
}
