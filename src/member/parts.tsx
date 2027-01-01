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
import { memberGroups, offered } from "../lib/member-menu";
import type { MemberPlace } from "../lib/member-events";
import { memberMenu } from "../lib/useOwnMenu";
import { PASSWORD_MIN, boxOf, type Box, type Problems } from "../lib/new-account";

/** What the pages that aren't in the menu are called. */
const UNLISTED: Partial<Record<MemberPage, string>> = { certificate: "certificate", photo: "photo", messages: "messages", fromWcf: "messages from WCF", pass: "volunteer pass", oneOnOne: "one-on-one training", dogLessons: "3D dog lessons", dogTag: "emergency patch", dogHealth: "health and travel", dogFood: "dog food", dogFeeding: "feeding tracker" };
/** A page by its name. home: what this person's first page is called. */
const pageName = (r: Route, home: string): string =>
  r.name !== "member" || r.page === "home" ? home : memberRecord(r) ?? UNLISTED[r.page] ?? MEMBER_MENU.find((x) => x.page === r.page)?.label ?? home;
/** The same as the first words of a line, for Feedback. */
export const memberPageName = (r: Route, home: string): string => { const n = pageName(r, home); return n[0].toUpperCase() + n.slice(1); };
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
 * The dog pages show when `handler` is true (matched with a service dog) or `approved` is (WCF approved their application), or when that page is open.
 * The service dog application shows when `apply` is true: for someone without a dog from WCF, where it is open. Someone in no program gets it only while `applying` is true: started, or WCF asked them for it.
 * The Community page shows when `community` is true: the member community is switched on here.
 * The Fitness page shows the same way when `fitness` is true, Blood work when `labs` is, Shop when `shop` is, Workbook when `book` is, Book a time when `times` is, Outreach when `outreach` is, and Board when `board` is.
 * `program` false = a volunteer or donor who isn't in a program: the menu leaves the program pages out.
 * `place` = where they are in the Resiliency Program: its pages show only when they are for this person (src/lib/member-menu.ts).
 * The menu stands beside the page when the screen has room for both at the member's text size. Otherwise it folds
 * into one bar ("Menu" and the page you are on) that stays at the top and opens the list when pressed.
 * Beside the page, a member can hide it ("Hide menu"), and it stays hidden on every page until they show it again.
 * Its groups fold, and a member can pin and move the links (OwnMenu). Their areas are in src/lib/member-menu.ts.
 * `narrow` is for the sign-in, join and new-password forms: a shorter line, so the fields aren't stretched.
 * Text size and read-aloud open from the "Reading help" button in the header, on every screen.
 */
export function MemberFrame({ title, onSignOut, sample, shared = false, menu, handler = false, approved = false, apply = false, applying = false, community = false, fitness = false, labs = false, shop = false, book = false, board = false, times = false, outreach = false, program = true, place, narrow = false, back = true, children }: { title: string; onSignOut?: () => void; sample?: boolean; shared?: boolean; menu?: MemberPage; handler?: boolean; approved?: boolean; apply?: boolean; applying?: boolean; community?: boolean; fitness?: boolean; labs?: boolean; shop?: boolean; book?: boolean; times?: boolean; board?: boolean; outreach?: boolean; program?: boolean; place?: MemberPlace | null; narrow?: boolean; back?: boolean; children: ReactNode }) {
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
  const pages = MEMBER_MENU.filter((x) => offered(x, { at: menu, program, place, handler, approved, apply, applying, community, fitness, labs, shop, book, times, board, outreach }));
  const labelOf = (x: (typeof MEMBER_MENU)[number]) => (x.page === "home" && !program ? "Home" : x.label);
  const home = program ? "My steps" : "Home";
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
        {back && <BackButton parent={memberParent(at, home)} />}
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
  const [none, setNone] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setProblem(null);
    setNone(false);
    get().then((d) => { if (live) setData(d); }).catch((e: unknown) => {
      if (!live) return;
      if (e instanceof ApiError && e.status === 401) return onEnd(e.code);
      setNone(e instanceof ApiError && e.status === 404);
      setProblem(e instanceof ApiError && e.code === "not_connected" ? "off" : "down");
    });
    return () => { live = false; };
  }, [get, n, onEnd]);
  return { data, problem, none, retry: () => setN((x) => x + 1) };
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

/** What is wrong with one box, right above it. */
export const Wrong = ({ id, text, alert = false }: { id: string; text?: string; alert?: boolean }) => (text ? <p className="field-error" id={`${id}-e`} role={alert ? "alert" : undefined}><span aria-hidden="true">! </span>{text}</p> : null);
/** What a box with a problem carries, so it is found, read out and moved to. `hint` is the id of any words that always describe it. */
export const wrongProps = (id: string, text?: string, hint?: string) =>
  ({ "aria-invalid": text ? true : undefined, "aria-describedby": [text && `${id}-e`, hint].filter(Boolean).join(" ") || undefined });

export function EmailField({ value, onChange, wrong }: { value: string; onChange: (v: string) => void; wrong?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>Email address</label>
      <Wrong id={id} text={wrong} />
      <input id={id} {...wrongProps(id, wrong)} type="email" name="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

/** The password someone already has. A new one is NewPassword. */
export function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>Password</label>
      <div className="field-row">
        <input id={id} type={show ? "text" : "password"} name="password" autoComplete="current-password" autoCapitalize="none" spellCheck={false}
          required maxLength={600} value={value} onChange={(e) => onChange(e.target.value)} />
        <button type="button" className="btn-line" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}<span className="sr-only"> password</span></button>
      </div>
    </div>
  );
}

/** A new password, typed twice (Seth, Dec 28 2026: "add a second password block to make sure they match"). One button shows or hides both. */
export function NewPassword({ value, again, onChange, onAgain, wrong, wrongAgain }: { value: string; again: string; onChange: (v: string) => void; onAgain: (v: string) => void; wrong?: string; wrongAgain?: string }) {
  const id = useId(), id2 = useId();
  const [show, setShow] = useState(false);
  const box = { type: show ? "text" : "password", autoComplete: "new-password", autoCapitalize: "none", spellCheck: false, required: true, maxLength: 600 };
  return (
    <>
      <div className="field">
        <label htmlFor={id}>Choose a password</label>
        <p className="hint" id={`${id}-h`}>At least {PASSWORD_MIN} characters, with a number and a capital letter. No spaces.</p>
        <Wrong id={id} text={wrong} />
        <div className="field-row">
          <input id={id} {...wrongProps(id, wrong, `${id}-h`)} {...box} name="password" value={value} onChange={(e) => onChange(e.target.value)} />
          <button type="button" className="btn-line" aria-pressed={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}<span className="sr-only"> both passwords</span></button>
        </div>
      </div>
      <div className="field">
        <label htmlFor={id2}>Type the password again</label>
        <Wrong id={id2} text={wrongAgain} />
        <input id={id2} {...wrongProps(id2, wrongAgain)} {...box} name="password-again" value={again} onChange={(e) => onAgain(e.target.value)} />
      </div>
    </>
  );
}

export function CodeField({ value, onChange, wrong }: { value: string; onChange: (v: string) => void; wrong?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>6-digit code from the email</label>
      <Wrong id={id} text={wrong} />
      <input id={id} {...wrongProps(id, wrong)} className="code-input" type="text" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength={9} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Check({ checked, onChange, wrong, children }: { checked: boolean; onChange: (v: boolean) => void; wrong?: string; children: ReactNode }) {
  const id = useId();
  const box = (
    <label className="check">
      <input type="checkbox" {...wrongProps(id, wrong)} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
  return wrong ? <div className="field"><Wrong id={id} text={wrong} alert />{box}</div> : box;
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

/**
 * A form that says everything wrong with it at once, each problem beside its box, and moves to the first one. An answer from the
 * Worker about one box goes beside that box too; anything else is `msg`, which goes right above the button that was pressed.
 * The form needs `ref` and noValidate: the browser's own bubble names one box, then disappears.
 */
export function useBoxes(errorText: (e: unknown) => string, boxes: readonly Box[]) {
  const a = useAction(errorText);
  const [problems, setProblems] = useState<Problems>({});
  const ref = useRef<HTMLFormElement>(null);
  const move = useRef(false);
  // After the button is back: a box that is switched off while sending can't be moved to.
  useEffect(() => {
    if (!move.current || a.busy) return;
    move.current = false;
    ref.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [problems, a.busy]);
  const point = (p: Problems) => { move.current = true; setProblems(p); };
  const submit = (found: Problems, work: () => Promise<unknown>) => {
    if (a.busy) return;
    if (Object.keys(found).length) { a.setMsg(null); return point(found); }
    setProblems({});
    void a.run(async () => {
      try {
        await work();
      } catch (e) {
        const box = e instanceof ApiError ? boxOf(e.code) : null;
        if (!box || !boxes.includes(box)) throw e;
        point({ [box]: (e as ApiError).code });
      }
    });
  };
  /** The words for a box with a problem. */
  const wrong = (b: Box) => (problems[b] ? errorText(new ApiError(0, problems[b])) : undefined);
  /** Changing a box takes its problem away. */
  const fixed = (...b: Box[]) => setProblems((p) => (b.some((x) => p[x]) ? Object.fromEntries(Object.entries(p).filter(([k]) => !b.includes(k as Box))) : p));
  return { ...a, ref, submit, wrong, fixed };
}

/** Under a form while Cloudflare's check wants an answer, so a waiting button is never a mystery. */
export const BotAsks = ({ on }: { on: boolean }) => <p className={on ? "notice-plain" : "sr-only"} role="status">{on ? "One more step: finish the security check here to carry on." : ""}</p>;

/** The warning before sign-out. */
export function StillThere({ minutes, cant, msg, onStay, onOut }: { minutes: number; cant: boolean; msg: { ok: boolean; text: string } | null; onStay: () => void; onOut: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Each button's trouble is its own: only the last one pressed says something.
  const [last, setLast] = useState<"stay" | "out">("stay");
  const stay = () => { setLast("stay"); onStay(); };
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} className="still" aria-labelledby="still-h" aria-describedby="still-p" onCancel={(e) => { e.preventDefault(); stay(); }}>
      <h2 id="still-h">Are you still there?</h2>
      <p id="still-p">To keep your information private, you&rsquo;ll be signed out in about {minutes} minute{minutes === 1 ? "" : "s"}.</p>
      {last === "stay" ? cant && <p className="error" role="alert">We couldn&rsquo;t reach WCF, so that didn&rsquo;t work. Check your internet connection, then press Stay signed in again.</p>
        : msg && !msg.ok && <p className="error" role="alert">{msg.text}</p>}
      <div className="search-row">
        <button type="button" className="btn-red" onClick={stay}>Stay signed in</button>
        <button type="button" className="btn-line" onClick={() => { setLast("out"); onOut(); }}>Sign out now</button>
      </div>
    </dialog>
  );
}

/** A link to the terms or the privacy notice, in a tab of its own. */
const NoticeLink = ({ which, className, opened, children }: { which: "terms" | "privacy"; className?: string; opened?: () => void; children: ReactNode }) => (
  <a className={className} href={`/member/${which}`} target="_blank" rel="noopener" onClick={opened} onAuxClick={(e) => { if (e.button === 1) opened?.(); }}>{children}<span className="sr-only"> (opens in a new tab)</span></a>
);

/**
 * Notices that changed have to be opened before a member agrees to them again (Seth, Dec 28 2026: "it should pull up the
 * agreement page first"). Which ones were opened is known only while this page is open, and is never sent.
 */
function useNotices(version: string) {
  const [seen, setSeen] = useState({ terms: false, privacy: false });
  // Changed again while the page was open: what was opened before doesn't count.
  useEffect(() => setSeen({ terms: false, privacy: false }), [version]);
  const link = (which: "terms" | "privacy", words: string) => <NoticeLink which={which} className="go" opened={() => setSeen((o) => ({ ...o, [which]: true }))}>{words}</NoticeLink>;
  /** What still has to be opened, as the code the page has words for. */
  const missing = !seen.terms && !seen.privacy ? "open_both" : !seen.terms ? "open_terms" : !seen.privacy ? "open_privacy" : null;
  return { link, missing };
}

/** The box to agree on the forms that create an account. Nobody has to open the notices first (Seth, Dec 29 2026: "drop the requirement at signup"). */
export function Agree({ checked, onChange, wrong }: { checked: boolean; onChange: (v: boolean) => void; wrong?: string }) {
  return (
    <Check checked={checked} wrong={wrong} onChange={onChange}>
      I agree to the <NoticeLink which="terms">terms</NoticeLink> and have read the <NoticeLink which="privacy">privacy notice</NoticeLink>.
    </Check>
  );
}

/** The terms or privacy notice changed since this member last agreed to them. */
export function NoticesChanged({ version, refresh }: { version: string; refresh: () => Promise<void> }) {
  const a = useAction(memberError);
  const n = useNotices(version);
  return (
    <section className="notice-plain" aria-label="Changed notices">
      <p>We changed our terms or privacy notice since you last agreed to them. Open both and read what&rsquo;s new, then agree.</p>
      <p className="after">{n.link("terms", "Read the terms")} {n.link("privacy", "Read the privacy notice")}</p>
      <Message near msg={a.msg} />
      <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(async () => {
        if (n.missing) throw new ApiError(0, n.missing);
        await memberApi.acceptNotices(version).catch(async (e: unknown) => {
          if (e instanceof ApiError && e.code === "notices_changed") await refresh();
          throw e;
        });
        await refresh();
      })}>I&rsquo;ve read them and agree</button>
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
