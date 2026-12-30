// What the Community page and Private messages share: the words for a refusal, the box to write in, the report form,
// and the note with the crisis lines.

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ApiError } from "../lib/api";
import { POST_MAX, REPLY_MAX, REPORT_REASONS, SPACE_NAMES, TITLE_MAX, type ForumSpace, type ReportReason } from "../lib/forum";
import { MESSAGE_MAX } from "../lib/messages";
import { CONTACT_EMAIL } from "../legal/links";
import { navigate, onLink } from "../lib/router";
import { memberError } from "./api";
import { keepPage } from "./keep-page";
import { useAction } from "./parts";

const many = (n: number) => n.toLocaleString("en-US");

type Named = Pick<ForumSpace, "kind" | "name">;
export const spaceTitle = (s: Named): string => (s.kind === "class" ? s.name ?? "Your class" : s.kind === "group" ? s.name ?? "Group" : s.kind === "board" ? "Posts without names" : SPACE_NAMES[s.kind]);
export const WHO: Record<ForumSpace["kind"], string> = {
  class: "the people in your class", group: "alumni in this group", graduates: "everyone who has finished the course",
  board: "everyone in a class and all alumni", wcf: "everyone in a class and all alumni", standard: "everyone in a class and all alumni",
};

/** What to tell a member about a community request. The rest reads as every other member page does. */
export function forumError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "closed": return "The community isn't open right now, so that wasn't saved.";
      case "paused": return "New posts aren't being taken right now. Your words weren't posted, and they're still in the box.";
      case "bad_text": return `Give a post a subject and write something in it. Keep a post under ${many(POST_MAX)} characters and a reply under ${many(REPLY_MAX)}.`;
      case "own_post": return "That's your own post. You can take it back instead.";
      case "wcf_post": return `That post is from WCF. To raise something about it, email ${CONTACT_EMAIL}.`;
      case "not_found": return "That isn't showing any more. Reload the page.";
      case "slow_down": return "That's a lot in a short time. Take a break and try again later.";
      case "no_topic": return "That topic has closed since you opened this page. Choose another one, or none.";
      case "no_photos": return "Photos aren't being taken right now. Take the photo off to post your words.";
      case "bad_file": case "bad_size": case "too_big": return "That photo couldn't be used. Choose a different one, or post without it.";
    }
  }
  return memberError(e);
}

/** The same for private messages. "not_taking" never says why. */
export function messageError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "closed": return "Private messages aren't switched on right now, so nothing was sent or changed.";
      case "off": return "Turn messages on first. Reload the page.";
      case "changed": return "How messages work has just changed. Reload the page and read it again.";
      case "not_taking": return "This person isn't taking messages right now, so yours wasn't sent.";
      case "wait_reply": return "They haven't answered your first message yet. You can write again once they do.";
      case "own_post": return "That's your own message. You can take it back instead.";
      case "bad_text": return `Write something first, and keep a message under ${many(MESSAGE_MAX)} characters.`;
      case "not_found": return "That isn't here any more. Reload the page.";
      case "slow_down": return "That's a lot in a short time. Take a break and try again later.";
    }
  }
  return memberError(e);
}

/** "Today, 3:10 PM", "Dec 20, 3:10 PM", or with the year once it isn't this year. */
export function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return `Today, ${time}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) })}, ${time}`;
}

/** "Today", "Dec 20", or with the year: for a post on the board, which comes with its day and no time. */
export function whichDay(iso: string): string {
  const d = new Date(iso), now = new Date();
  if (Number.isNaN(d.getTime())) return "";
  return d.toDateString() === now.toDateString() ? "Today"
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
}

/**
 * One request at a time. `act` says whether it worked, so a box is emptied only once its words are safely sent, and
 * shows what the work gives back as a confirmation. Once the sign-in has ended the page stays, with whatever is in its boxes.
 */
export function useActs(errorText: (e: unknown) => string) {
  const a = useAction(errorText);
  const act = async (work: () => Promise<string | void>): Promise<boolean> => {
    let ok = false;
    await a.run(async () => {
      const done = await keepPage(work);
      ok = true;
      if (done) a.setMsg({ ok: true, text: done });
    });
    return ok;
  };
  return { busy: a.busy, msg: a.msg, act };
}
export type Act = ReturnType<typeof useActs>["act"];

/** Shown after a post or a message when WCF has the note switched on. It never says why it is there, and promises nothing. asked = they just asked WCF for a call, so it doesn't send them to do that. */
export function SupportNote({ asked = false }: { asked?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <section ref={ref} tabIndex={-1} className="notice-plain forum-support" aria-labelledby="support-h">
      <h2 id="support-h">If today is a hard day</h2>
      <p>You don&rsquo;t have to carry it alone. You can talk with someone right now: <a href="tel:988">call 988</a> and press 1, or <a href="sms:838255">text 838255</a>, the Veterans Crisis Line, day or night. In immediate danger in the U.S., <a href="tel:911">call 911</a>.</p>
      {!asked && <p>To talk with someone at WCF, choose &ldquo;Ask WCF to call me&rdquo; on My steps. <a className="link-btn" href="/member" onClick={onLink}>Open My steps</a></p>}
    </section>
  );
}

/**
 * A box to write in, with how much room is left. It empties only once what was written has been sent.
 * subject: a line for the subject comes first, and nothing goes without one. note: a line that stays under the box. children: what else goes with it, like a photo. hold: it can't go just yet.
 */
export function Write({ label, max, busy, hold = false, subject = false, open = false, button, onSend, onCancel, note, kept, children }: {
  label: string; max: number; busy: boolean; hold?: boolean; subject?: boolean; button: string; onSend: (text: string, title: string) => Promise<boolean>; onCancel?: () => void; note?: string; children?: ReactNode;
  /** It has just been opened by a button: start in its first box. */
  open?: boolean;
  /** Holds what is typed while the reader looks at another tab of the same page. */
  kept?: { words: Map<string, string>; at: string };
}) {
  const id = useId();
  const [text, setText] = useState(() => kept?.words.get(kept.at) ?? "");
  const [title, setTitle] = useState(() => kept?.words.get(`${kept.at}:subject`) ?? "");
  const type = (v: string) => { setText(v); kept?.words.set(kept.at, v); };
  const name = (v: string) => { setTitle(v); kept?.words.set(`${kept.at}:subject`, v); };
  const first = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => { if (open) first.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once
  const left = max - text.trim().length, ready = !hold && text.trim() !== "" && left >= 0 && (!subject || title.trim() !== "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void onSend(text, title.trim()).then((ok) => {
      if (!ok) return;
      type("");
      name("");
      onCancel?.();
    });
  };
  return (
    <form className="forum-write" onSubmit={submit}>
      {subject && (
        <div className="field">
          <label htmlFor={`${id}-s`}>Subject</label>
          <input ref={first} id={`${id}-s`} type="text" maxLength={TITLE_MAX} autoComplete="off" value={title} onChange={(e) => name(e.target.value)} />
        </div>
      )}
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea ref={subject ? undefined : first} id={id} rows={subject ? 5 : 3} value={text} maxLength={max * 2} aria-describedby={`${id}-n`} onChange={(e) => type(e.target.value)} />
        <p className="hint" id={`${id}-n`}>{left >= 0 ? `${many(left)} characters left.` : `${many(-left)} characters too long.`}{note ? ` ${note}` : ""}</p>
      </div>
      {children}
      <div className="search-row">
        <button type="submit" className="btn-line" disabled={busy || !ready}>{busy ? "Sending…" : button}</button>
        {onCancel && <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

/** "Why are you reporting this?" The reasons are the same for a post and a message. children: who will read it. */
export function ReportForm({ what, busy, onSend, onCancel, children }: { what: string; busy: boolean; onSend: (reason: ReportReason) => void; onCancel: () => void; children: ReactNode }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const id = useId();
  return (
    <form className="notice-plain" onSubmit={(e) => { e.preventDefault(); if (reason) onSend(reason); }}>
      <fieldset className="field">
        <legend>Why are you reporting this {what}?</legend>
        <div className="radios">
          {REPORT_REASONS.map((x) => (
            <label key={x.value} className="check" htmlFor={`${id}-${x.value}`}>
              <input id={`${id}-${x.value}`} type="radio" name={`${id}-why`} checked={reason === x.value} onChange={() => setReason(x.value)} />
              <span>{x.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="hint">{children} A report isn&rsquo;t read right away: if someone may be in danger now, call 911, or call 988 and press 1.</p>
      <div className="search-row">
        <button type="submit" className="btn-line" disabled={busy || !reason}>Send report</button>
        <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** A yes-or-no question about one post, message or person, right where it was asked. */
export function Sure({ label, busy, yes, no = "Cancel", onYes, onNo, children }: { label: string; busy: boolean; yes: string; no?: string; onYes: () => void; onNo: () => void; children: ReactNode }) {
  return (
    <div className="notice-plain" role="group" aria-label={label}>
      <p>{children}</p>
      <div className="search-row">
        <button type="button" className="btn-stop" disabled={busy} onClick={onYes}>{yes}</button>
        <button type="button" className="link-btn" onClick={onNo}>{no}</button>
      </div>
    </div>
  );
}

export const BLOCK_WORDS = "They won't be able to message you, and you won't see posts with their name on them. They can still see yours, and they aren't told. You can undo it under Private messages.";

/**
 * "Message" on a post opens Private messages at that person. Who it is stays in this page's memory for the one move:
 * never in the address, which ends up in the browser's history.
 */
let writeTo: string | null = null;
export function messageTo(person: string): void {
  writeTo = person;
  navigate("/member/messages");
}
export function takeWriteTo(): string | null {
  const p = writeTo;
  writeTo = null;
  return p;
}
