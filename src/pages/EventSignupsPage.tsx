import { useEffect, useRef, useState } from "react";
import { Facts, NoteForm, NoteRow, STATE_WORDS, factsFrom, hoursWords } from "../components/EventNotes";
import { EventTabs, usePartOf } from "../components/events/EventTabs";
import { Section } from "../components/Section";
import { signupsApi, signupsErrorText } from "../lib/event-signups-api";
import { EVENT_KIND_WORDS as KIND, priorityTypes, type EventCounts, type PersonSignups, type SignupPerson, type SignupState } from "../lib/event-signups";
import { fullDay, fullDays } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import "../styles/events.css";

const PersonLink = ({ id, name }: { id: string; name: string }) => <a className="plink" href={`/event-signups/person/${id}`} onClick={onLink}>{name}</a>;

/** Event sign-ups: who signed up for which events, and staff notes on how it went. Looking for a person is on Volunteers (Seth, Dec 23 2026: one place). */
export function EventSignupsPage() {
  return (
    <>
      <div className="page-head">
        <h1>Event sign-ups</h1>
        <p className="fresh">Who signed up for what, who came, and how it went. From Salesforce. Looking for someone, or for who to ask? <a href="/volunteers" onClick={onLink}>Volunteers</a> has everyone in one list.</p>
      </div>
      <ByEvent />
    </>
  );
}

function ByEvent() {
  const { data: d, err } = useData(() => signupsApi.events(), "events", { keep: true, text: signupsErrorText });
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!d) return <p className="empty">Loading…</p>;
  if (!d.canSee) return <p className="notice-plain">Event sign-ups need the &ldquo;Event check-in and volunteers&rdquo; role. A super admin can give it to you on Staff access.</p>;
  // Newest first from Salesforce: what's coming reads better soonest first.
  const next = d.events.filter((e) => (e.end ?? e.start) >= d.today).reverse(), past = d.events.filter((e) => (e.end ?? e.start) < d.today);
  return (
    <>
      <Section id="es-next" title="Coming up" count={next.length}>
        {next.length === 0 ? <p className="empty">No upcoming events in Salesforce.</p> : <EventTable events={next} />}
      </Section>
      <Section id="es-past" title="The last 12 months" count={past.length} hint="Open an event to see who came and add notes.">
        {past.length === 0 ? <p className="empty">No events in the last 12 months.</p> : <EventTable events={past} past />}
      </Section>
      <p className="hint">Every sign-up counts here, whether it came from the app, the website or was added in Salesforce. An event marked Private in Salesforce never shows.</p>
    </>
  );
}

function EventTable({ events, past }: { events: EventCounts[]; past?: boolean }) {
  const partOf = usePartOf();
  return (
    <table className="dtable">
      <thead><tr><th scope="col">Event</th><th scope="col">Date</th><th scope="col">Signed up</th>{past && <><th scope="col">Came</th><th scope="col">Hours</th></>}<th scope="col">Canceled</th></tr></thead>
      <tbody>
        {events.map((e) => (
          <tr key={e.id}>
            <th scope="row" data-label="Event"><a href={`/event-signups/${e.id}`} onClick={onLink}>{e.name}</a><span className="muted small"> · {KIND[e.kind]}{partOf.has(e.id) && ` · Part of ${partOf.get(e.id)!.name}`}</span></th>
            <td data-label="Date">{fullDays(e.start, e.end)}</td>
            <td data-label="Signed up">{e.signedUp}</td>
            {past && <><td data-label="Came">{e.came}{e.noShow > 0 && <span className="muted small"> · {e.noShow} didn&rsquo;t</span>}</td><td data-label="Hours">{e.hours || "None"}</td></>}
            <td data-label="Canceled">{e.canceled}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** While one event or one person loads, or when it can't be shown. */
const Waiting = ({ err }: { err: string | null }) => (
  <>
    <p className="back"><a href="/event-signups" onClick={onLink}>All events</a></p>
    <h1>Event sign-ups</h1>
    {err ? <p className="error" role="alert">{err}</p> : <p className="empty">Loading…</p>}
  </>
);

// ── one event ────────────────────────────────────────────────────────────────

const GROUPS: { state: SignupState; title: string }[] = [
  { state: "came", title: "Came" }, { state: "signed_up", title: "Signed up" }, { state: "no_show", title: "Didn't come" },
  { state: "canceled", title: "Canceled" }, { state: "invited", title: "Invited, no answer yet" },
];

export function EventSignupsEventPage({ id }: { id: string }) {
  const { data: d, err } = useData(() => signupsApi.event(id), id, { text: signupsErrorText });
  const [people, setPeople] = useState<SignupPerson[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (d) setPeople(d.people); }, [d]);
  if (!d) return <Waiting err={err} />;
  const e = d.event, over = (e.end ?? e.start) < d.today, n = (s: SignupState) => people.filter((p) => p.state === s).length;
  const going = people.filter((p) => p.state !== "canceled" && p.state !== "invited"), agreed = going.filter((p) => p.agreedOn).length;
  const saved = (name: string) => (p: PersonSignups) => {
    setPeople((l) => l.map((x) => (x.personId === p.personId ? { ...x, ...factsFrom(p) } : x)));
    setOpen(null);
    setMsg(`Saved your note about ${name}.`);
  };
  return (
    <>
      <p className="back"><a href="/event-signups" onClick={onLink}>All events</a></p>
      <div className="page-head">
        <h1 className="as-written">{e.name}</h1>
        <p className="fresh">{KIND[e.kind]} · {fullDays(e.start, e.end)}</p>
      </div>
      <EventTabs id={e.id} kind={e.kind} at="signups" />
      <div className="ev-stats" role="group" aria-label="Sign-ups">
        <div className="ev-stat"><span className="ev-n">{n("signed_up") + n("came") + n("no_show")}</span><span className="ev-l">signed up</span></div>
        <div className="ev-stat"><span className="ev-n">{n("came")}</span><span className="ev-l">came</span></div>
        <div className="ev-stat"><span className="ev-n">{n("no_show")}</span><span className="ev-l">didn&rsquo;t come</span></div>
        <div className="ev-stat"><span className="ev-n">{n("canceled")}</span><span className="ev-l">canceled</span></div>
      </div>
      {e.kind === "volunteer" && <p><a href={`/check-in/${e.id}`} onClick={onLink}>Open this event&rsquo;s check-in list</a> to check people in or change hours.</p>}
      {!over && <p><a href="/volunteers" onClick={onLink}>Find people to ask first</a>, by what staff noted they&rsquo;re good for.</p>}
      {e.kind === "volunteer" && going.length > 0 && (
        <p>{agreed === 0 ? "None" : agreed} of the {going.length} {d.more ? "shown" : "who signed up"} {agreed === 1 ? "has" : "have"} agreed to WCF&rsquo;s volunteer policies and waiver in the app{agreed > 0 && ", with the date by their name"}.
          {agreed < going.length && " The website’s form asks people to agree too, but doesn’t save it on their record."}</p>
      )}
      <Said text={msg} />
      {people.length === 0 && <p className="empty">Nobody has signed up yet.</p>}
      {GROUPS.filter((g) => n(g.state) > 0).map((g) => (
        <Section key={g.state} id={`es-${g.state}`} title={g.state === "signed_up" && over ? "Signed up, not marked either way" : g.title} count={n(g.state)}>
          <ul className="rows">
            {people.filter((p) => p.state === g.state).map((p) => (
              <li key={p.personId} className="es-row">
                {p.own ? <span>{p.name} <span className="muted small">(you)</span></span> : <PersonLink id={p.personId} name={p.name} />}
                <Meta parts={[g.state === "signed_up" && p.since && `on the list since ${fullDay(p.since)}`, p.hours !== null && p.hours > 0 && hoursWords(p.hours),
                  e.kind === "volunteer" && p.agreedOn && `agreed to the volunteer policies ${fullDay(p.agreedOn)}`]} />
                <Facts f={p} />
                {!p.own && open !== p.personId && <button type="button" className="btn-line es-add" onClick={() => { setOpen(p.personId); setMsg(null); }}>Add a note<span className="sr-only"> about {p.name}</span></button>}
                {open === p.personId && <NoteForm personId={p.personId} name={p.name} eventId={e.id} ratings={d.ratings} types={d.types} onSaved={saved(p.name)} onCancel={() => setOpen(null)} />}
              </li>
            ))}
          </ul>
        </Section>
      ))}
      {d.more && <p className="notice-plain">This list is long, so only the first {people.length} people show. See the campaign in Salesforce for everyone.</p>}
    </>
  );
}

/** The small print after a name. Nothing at all when there is none. */
const Meta = ({ parts }: { parts: (string | false | null)[] }) => {
  const t = parts.filter(Boolean).join(" · ");
  return t ? <span className="row-meta">{t}</span> : null;
};

/** What was just done. It takes the focus, because the button that was pressed is gone. */
function Said({ text }: { text: string | null }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (text) ref.current?.focus(); }, [text]);
  return text ? <p ref={ref} tabIndex={-1} role="status" className="notice-ok">{text}</p> : null;
}

// ── one person ───────────────────────────────────────────────────────────────

export function EventSignupsPersonPage({ id }: { id: string }) {
  const { data, err } = useData(() => signupsApi.person(id), id, { text: signupsErrorText });
  const [p, setP] = useState<PersonSignups | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { setP(data); }, [data]);
  if (err || !p) return <Waiting err={err} />;
  const types = priorityTypes(p), eventName = (x: string | null) => p.events.find((e) => e.id === x)?.name ?? null;
  const remove = async (noteId: string) => {
    setProblem(null);
    setMsg(null);
    try {
      setP(await signupsApi.removeNote(noteId));
      setMsg("Note removed.");
    } catch (e) {
      setProblem(signupsErrorText(e));
    }
  };
  return (
    <>
      <p className="back"><a href="/volunteers" onClick={onLink}>All volunteers</a></p>
      <div className="page-head">
        <h1 className="as-written">{p.name}</h1>
        <p className="fresh">{[p.hours > 0 ? `${hoursWords(p.hours)} given` : "No volunteer hours yet", p.agreedOn ? `agreed to the volunteer policies ${fullDay(p.agreedOn)}` : "no volunteer agreement saved"].join(" · ")}. <a href={`/person/${p.personId}`} onClick={onLink}>Open their record</a></p>
      </div>
      {types.length > 0 && <p className="es-first"><strong>Ask first for:</strong> {types.join(", ")}</p>}
      <Said text={msg} />
      {problem && <p className="error" role="alert">{problem}</p>}
      <Section id="es-notes" title="Notes" count={p.notes.length} hint="Seen only by staff with the Event check-in and volunteers role.">
        {p.notes.length === 0 ? <p className="empty">No notes yet.</p> : (
          <ul className="rows">{p.notes.map((n) => <NoteRow key={n.id} n={n} event={eventName(n.eventId)} onRemove={() => remove(n.id)} />)}</ul>
        )}
      </Section>
      <Section id="es-add" title="Add a note">
        <NoteForm personId={p.personId} name={p.name} eventId={p.events.find((e) => e.state === "came" || e.state === "no_show")?.id ?? null} events={p.events}
          ratings={p.ratings} types={p.types} onSaved={(x) => { setP(x); setMsg("Note saved."); }} />
      </Section>
      <Section id="es-events" title="Events" count={p.events.length}>
        {p.events.length === 0 ? <p className="empty">They haven&rsquo;t signed up for an event.</p> : (
          <ul className="rows">
            {p.events.map((e) => (
              <li key={e.id} className="es-row">
                <a className="plink" href={`/event-signups/${e.id}`} onClick={onLink}>{e.name}</a>
                <span className="row-meta">{[fullDay(e.start), STATE_WORDS[e.state], e.hours !== null && e.hours > 0 && hoursWords(e.hours)].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
