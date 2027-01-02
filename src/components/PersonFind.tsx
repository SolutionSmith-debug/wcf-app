import { useState, type ReactNode } from "react";
import { api } from "../lib/api";
import type { SearchRow } from "../lib/types";
import { phoneDigits } from "../lib/phone-digits";
import { useLiveSearch } from "../lib/useLiveSearch";
import { Section } from "./Section";

/** The most people one search answers with (WCF_AppViews.search). */
const FOUND_MAX = 25;

/** Text with the start of each word that matches what was typed marked. */
export function Hit({ text, q }: { text: string; q: string }) {
  const typed = q.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort((a, b) => b.length - a.length);
  // Splitting on a captured group puts the words at the odd places.
  return <>{text.split(/([\p{L}\p{N}]+)/u).map((part, i) => {
    const w = i % 2 ? typed.find((t) => part.toLowerCase().startsWith(t)) : undefined;
    return w ? <span key={i}><mark className="hit">{part.slice(0, w.length)}</mark>{part.slice(w.length)}</span> : part;
  })}</>;
}

/** A phone number with the typed digits marked, however either one is spaced. */
export function PhoneHit({ phone, q }: { phone: string; q: string }) {
  const typed = phoneDigits(q);
  const places = [...phone].flatMap((c, i) => (/\d/.test(c) ? [i] : []));
  const at = typed ? places.map((i) => phone[i]).join("").indexOf(typed) : -1;
  if (at < 0) return <>{phone}</>;
  const from = places[at], to = places[at + typed.length - 1] + 1;
  return <>{phone.slice(0, from)}<mark className="hit">{phone.slice(from, to)}</mark>{phone.slice(to)}</>;
}

/** On a list without contact details: why someone is on it when it isn't their name. */
export const whyFound = (p: Pick<SearchRow, "by">): string | null => (p.by === "email" ? "email matches" : p.by === "phone" ? "phone number matches" : null);

/**
 * The email address under a name, in gray, so two people with the same name can be told apart (Seth, Jan 2 2027: "This should have email
 * address, so we can find who is who"). Without one it says so. place: a row that doesn't show the city itself gives it here instead.
 */
export const FoundEmail = ({ p, q, place }: { p: Pick<SearchRow, "email" | "place" | "by">; q: string; place?: boolean }) => (
  <span className="row-meta found-email">{p.email ? (p.by === "email" ? <Hit text={p.email} q={q} /> : p.email) : ["No email address", place && p.place].filter(Boolean).join(" · ")}</span>
);

interface Shown<T> {
  id: string; label: string; none: string; named?: string; rowClass?: string; titled?: boolean;
  children: (p: T, name: ReactNode, q: string) => ReactNode;
}

/**
 * Find a person, answering while you type: every staff page that looks someone up in Salesforce uses this one.
 * children draws a row (inside its <li>); name is the person's name with the match marked, q what the answer is for.
 * named tells the searches on one page apart for a screen reader.
 */
export const PersonFind = (props: Shown<SearchRow>) => <LiveFind {...props} ask={api.people} who={["person", "people"]} />;

/** The same search over another list with the same rules. ask answers for what is typed; who says whom it finds, one and several. */
export function LiveFind<T extends { id: string; name: string }>(props: Shown<T> & { ask: (q: string) => Promise<{ people: T[] }>; who: [string, string] }) {
  const { id, none, who: [one, many] } = props;
  const [text, setText] = useState("");
  const { term, answer, busy, now } = useLiveSearch(text, props.ask);
  const people = answer?.data?.people ?? [];
  const n = people.length, title = answer ? `Results for “${answer.q}”` : "";
  const said = !term ? "" : !answer ? "Searching…" : answer.err ? "" : n === 0 ? `No one found for “${answer.q}”. ${none}`
    : `${n === FOUND_MAX ? `The first ${n} ${many}` : n === 1 ? `1 ${one}` : `${n} ${many}`} for “${answer.q}”.${n === FOUND_MAX ? " Keep typing to narrow it down." : ""}`;
  const list = n > 0 && (
    <ul className="rows" aria-busy={busy}>
      {people.map((p) => <li key={p.id} className={props.rowClass}>{props.children(p, <Hit text={p.name} q={answer!.q} />, answer!.q)}</li>)}
    </ul>
  );
  const status = <p className="find-count" role="status">{said}</p>;
  return (
    <>
      <form className="search" role="search" aria-label={props.named} onSubmit={(e) => { e.preventDefault(); now(); }}>
        <label htmlFor={id}>{props.label}</label>
        <div className="search-row find-row">
          <input id={id} type="search" value={text} maxLength={80} autoComplete="off" spellCheck={false} placeholder="Name, email or phone"
            aria-describedby={`${id}-hint`} onChange={(e) => setText(e.target.value)} />
        </div>
        <p id={`${id}-hint`} className="hint">Results show as you type. Email and phone start at two letters or numbers.</p>
        {status}
      </form>
      {answer?.err && <p className="error" role="alert">{answer.err}</p>}
      {list && (props.titled ? <Section id={`${id}-results`} title={title}>{list}</Section> : list)}
    </>
  );
}
