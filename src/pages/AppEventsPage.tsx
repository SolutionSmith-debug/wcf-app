import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError, api, errorText } from "../lib/api";
import { dueDate } from "../lib/format";
import { APP_EVENT_LIMITS as MAX, EVENT_BUTTONS, costsMoney, type AppEvent, type AppEventInput, type EventButton, type EventKind, type Listing } from "../lib/member-events";
import { onLink } from "../lib/router";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { EventCardFace } from "../components/events/EventFace";
import { Section } from "../components/Section";
import { Picture, eventError } from "./WebsiteEventsPage";
import { LINK_BUTTON, type EventInput } from "../lib/website-events";

function problemText(e: unknown): string {
  if (!(e instanceof ApiError)) return errorText(e);
  const m: Record<string, string> = {
    bad_title: `Give the event a name (up to ${MAX.title} characters).`,
    bad_date: "Check the dates: today or later, with the last day no earlier than the first.",
    bad_time: `The time can be up to ${MAX.time} characters, like "1 to 4 PM".`,
    bad_place: `The place can be up to ${MAX.place} characters.`,
    bad_address: `The street address can be up to ${MAX.address} characters.`,
    bad_cost: `The cost can be up to ${MAX.cost} characters, like "Free" or "$75 a seat".`,
    bad_who: `Who it's for can be up to ${MAX.who} characters.`,
    bad_bring: `What to bring can be up to ${MAX.bring} characters.`,
    bad_know: `Good to know can be up to ${MAX.know} characters.`,
    bad_details: `The details can be up to ${MAX.details} characters.`,
    bad_link: "The link must be a full web address starting with https://.",
    bad_button: "Choose the words on the link's button.",
    bad_image: "Choose a picture from the website, or add a new one.",
    not_found: "That event isn't open in Salesforce any more. The list below is up to date.",
    forbidden: "Salesforce wouldn't let you save that. Changing events needs the WCF Website Events permission set and, for a new event, the Marketing User box on your user.",
  };
  return m[e.code] ?? errorText(e);
}

const KIND: Record<EventKind, string> = { volunteer: "Volunteer event", event: "Event", fundraiser: "Fundraiser" };
const STATE: Record<Listing, string> = { Featured: "Featured", Show: "In the app", Hidden: "Not in the app" };

const inputOf = (e: AppEvent): AppEventInput => ({
  kind: e.kind, title: e.title, date: e.date, endDate: e.endDate, time: e.time, place: e.place, address: e.address, cost: e.cost, who: e.who, bring: e.bring, know: e.know,
  details: e.details, link: e.link, button: e.button, image: e.image, listing: e.listing,
});

/** What people would look for and not find. Only a nudge: an event can go in the app with a name and a date. */
function missing(e: AppEvent, pictures: boolean): string {
  const gaps = [
    pictures && !e.image && "a picture", !e.time && "the time", !e.place && "the place", e.place && !e.address && "the street address", !e.cost && e.kind !== "volunteer" && "the cost",
    costsMoney(e.cost) && !e.link && "a link where people pay",
    !e.who && "who it's for", !e.details && "the details",
  ].filter((x): x is string => Boolean(x));
  return gaps.length > 1 ? `${gaps.slice(0, -1).join(", ")} and ${gaps[gaps.length - 1]}` : gaps[0] ?? "";
}

/** Under the web address: what a link changes, and a reminder when the event costs money and nothing says where to pay. */
function linkHint(v: AppEventInput): string {
  if (costsMoney(v.cost) && !v.link.trim()) return "This event costs money. Add the page where people pay. Without it they sign up with one tap, and nothing shows them how to pay.";
  return v.kind === "volunteer" ? "People still sign up in the app with one tap." : "With a link, people get tickets or register there. Without one, they sign up in the app with one tap.";
}

/** App events: which WCF events the member app shows to volunteers, donors and people in a program, and what it says. */
export function AppEventsPage() {
  const { data: d, err, reload, retry } = useData(() => api.appEvents(), "app-events", { keep: true });
  const [edit, setEdit] = useState<{ event: AppEvent | null } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const said = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (msg) said.current?.focus(); }, [msg]);

  const head = (
    <div className="page-head">
      <h1>App events</h1>
      <p className="fresh">What volunteers, donors and program members see under Events when they sign in.</p>
    </div>
  );
  if (err && !d) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;
  if (!d.canManage) return <>{head}<p className="notice-plain">Choosing the events in the app needs the WCF Website Events permission set in Salesforce.</p></>;

  // row = the event a row's button was for. A form open on another event, or on a new one, stays open with what was
  // typed in it: only the form's own save, or a button on that same event, closes it.
  const saved = (text: string, row?: string) => {
    setEdit((open) => (row !== undefined && open && open.event?.id !== row ? open : null));
    setMsg({ ok: true, text });
    reload();
  };
  const failed = (e: unknown) => {
    setMsg({ ok: false, text: problemText(e) });
    if (e instanceof ApiError && e.code === "not_found") reload();
  };
  const shown = d.events.filter((e) => e.listing !== "Hidden"), hidden = d.events.filter((e) => e.listing === "Hidden");
  const rows = (list: AppEvent[]) => (
    <ul className="ev-list">
      {list.map((e) => <Row key={e.id} e={e} gaps={e.listing === "Hidden" ? "" : missing(e, d.pictures)} onEdit={() => { setMsg(null); setEdit({ event: e }); }} onSaved={(text) => saved(text, e.id)} onError={failed} />)}
    </ul>
  );
  return (
    <>
      {head}
      {msg && <p ref={said} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {edit
        ? <EventForm key={edit.event?.id ?? "new"} e={edit.event} today={d.today} pictures={d.pictures} onCancel={() => setEdit(null)} onSaved={saved} />
        : <button type="button" className="btn-red" onClick={() => { setMsg(null); setEdit({ event: null }); }}>Add an event</button>}
      <Section id="ae-shown" title="In the app" count={shown.length} hint="Soonest first. Featured events come first in the app, and larger. An event leaves by itself once its last day has passed.">
        {shown.length === 0 ? <p className="empty">No events are in the app right now.</p> : rows(shown)}
      </Section>
      <Section id="ae-hidden" title="Not in the app" count={hidden.length} hint="Other upcoming events in Salesforce. Nobody outside WCF sees these here.">
        {hidden.length === 0 ? <p className="empty">Nothing here.</p> : rows(hidden)}
      </Section>
      <p className="hint">
        Events are campaigns in Salesforce. This page doesn&rsquo;t change warriorschoice.org: post there from Website events. <a className="link-btn" href="/event-signups" onClick={onLink}>See who signed up</a> <a className="link-btn" href="/website-events" onClick={onLink}>Open Website events</a>{" "}
        An event marked Private in Salesforce never shows here or in the app.
      </p>
    </>
  );
}

function Row({ e, gaps, onEdit, onSaved, onError }: { e: AppEvent; gaps: string; onEdit: () => void; onSaved: (text: string) => void; onError: (x: unknown) => void }) {
  const [busy, setBusy] = useState(false);
  const list = async (listing: Listing, text: string) => {
    setBusy(true);
    try {
      await api.saveAppEvent(e.id, { ...inputOf(e), listing });
      onSaved(text);
    } catch (x) {
      onError(x);
    } finally {
      setBusy(false);
    }
  };
  const name = <span className="sr-only"> {e.title}</span>;
  return (
    <li className="ev-row">
      {e.image ? <img className="ev-thumb" src={e.image} alt="" loading="lazy" width="96" height="54" /> : <span className="ev-thumb" aria-hidden="true" />}
      <div className="ev-body">
        <p className="ev-head"><strong>{dueDate(e.date)}{e.endDate && ` to ${dueDate(e.endDate)}`}</strong> · {e.title} <span className="tag">{STATE[e.listing]}</span></p>
        <p className="ev-meta">{[KIND[e.kind], e.time, e.place].filter(Boolean).join(" · ")}</p>
        <p className="ev-meta">
          {e.link && <>Button &ldquo;{e.button}&rdquo; opens a link. </>}
          {(e.kind === "volunteer" || !e.link) && (e.signUps === null ? "Sign-ups can't be counted right now." : <a className="link-btn" href={`/event-signups/${e.id}`} onClick={onLink}>{e.signUps} signed up<span className="sr-only"> for {e.title}</span></a>)}
          {e.name !== e.title && <> · Campaign: {e.name}</>}
        </p>
        {gaps && <p className="ev-meta">Could still use {gaps}.</p>}
        <div className="row-actions">
          <button type="button" className="btn-line" disabled={busy} onClick={onEdit}>Edit{name}</button>
          {e.listing === "Hidden" && <button type="button" className="btn-line" disabled={busy} onClick={() => void list("Show", `${e.title} is in the app now.`)}>Show in the app{name}</button>}
          {e.listing === "Show" && <button type="button" className="btn-line" disabled={busy} onClick={() => void list("Featured", `${e.title} is featured now.`)}>Feature{name}</button>}
          {e.listing === "Featured" && <button type="button" className="btn-line" disabled={busy} onClick={() => void list("Show", `${e.title} isn't featured any more.`)}>Stop featuring{name}</button>}
          {e.listing !== "Hidden" && <button type="button" className="btn-line" disabled={busy} onClick={() => void list("Hidden", `${e.title} is out of the app. Sign-ups are kept in Salesforce.`)}>Take out of the app{name}</button>}
        </div>
      </div>
    </li>
  );
}

function EventForm({ e, today, pictures, onCancel, onSaved }: { e: AppEvent | null; today: string; pictures: boolean; onCancel: () => void; onSaved: (text: string) => void }) {
  const uid = useId();
  const f = (n: string) => `${uid}-${n}`;
  const [v, setV] = useState<AppEventInput>(() => e ? inputOf(e) : {
    kind: "event", title: "", date: "", endDate: null, time: "", place: "", address: "", cost: "", who: "", bring: "", know: "", details: "", link: "", button: null, image: "", listing: "Show",
  });
  const set = <K extends keyof AppEventInput>(k: K, x: AppEventInput[K]) => setV((o) => ({ ...o, [k]: x }));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A new event can go on warriorschoice.org in the same step (Seth, Dec 23 2026), once that connection is set up.
  const { data: site } = useData(async () => (e || !pictures ? null : api.websiteEvents()), "website-for-new-event");
  const canPost = site !== null && site.canManage && site.mode !== "off";
  const [web, setWeb] = useState(false);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => top.current?.focus(), []);

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setProblem(null);
    const post = canPost && web, gap = post ? websiteGap(v) : null;
    if (gap) return setProblem(gap);
    setBusy(true);
    try {
      const link = v.link.trim();
      const { event } = await api.saveAppEvent(e?.id ?? null, { ...v, endDate: v.endDate || null, link, button: link ? v.button ?? "Learn more" : null });
      if (post) return onSaved(await postToSite(event));
      onSaved(e ? "Saved." : v.listing === "Hidden" ? "Saved. It isn't in the app yet." : `${v.title.trim()} is in the app now.`);
    } catch (x) {
      setProblem(problemText(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="panel ev-form" onSubmit={(x) => void submit(x)} aria-labelledby={f("h")}>
      <div className="panel-head"><h2 id={f("h")} ref={top} tabIndex={-1}>{e ? "Change event" : "Add an event"}</h2></div>
      {e ? <p className="hint">A new date also changes the campaign in Salesforce. If the event is on warriorschoice.org too, change it there as well.</p>
        : <p className="hint">This makes a campaign in Salesforce, where sign-ups are kept.</p>}
      <div className="ev-fields">
        {!e && (
          <div className="field">
            <label htmlFor={f("kind")}>What it is</label>
            <select id={f("kind")} value={v.kind} onChange={(x) => set("kind", x.target.value as EventKind)}>
              <option value="event">An event to come to</option>
              <option value="volunteer">A volunteer event</option>
              <option value="fundraiser">A fundraiser</option>
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor={f("title")}>Name</label>
          <input id={f("title")} value={v.title} maxLength={MAX.title} required onChange={(x) => set("title", x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("date")}>Date</label>
          <input id={f("date")} type="date" value={v.date} min={e ? undefined : today} required onChange={(x) => set("date", x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("end")}>Last day <span className="hint-inline">(if it runs more than one day)</span></label>
          <input id={f("end")} type="date" value={v.endDate ?? ""} min={v.date || today} onChange={(x) => set("endDate", x.target.value || null)} />
        </div>
        <div className="field">
          <label htmlFor={f("time")}>Time <span className="hint-inline">(optional)</span></label>
          <input id={f("time")} value={v.time} maxLength={MAX.time} placeholder="1 to 4 PM" onChange={(x) => set("time", x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("place")}>Place <span className="hint-inline">(optional)</span></label>
          <input id={f("place")} value={v.place} maxLength={MAX.place} placeholder="Community hall, Jupiter" onChange={(x) => set("place", x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("address")}>Street address <span className="hint-inline">(optional)</span></label>
          <input id={f("address")} value={v.address} maxLength={MAX.address} autoComplete="off" aria-describedby={f("address-h")} onChange={(x) => set("address", x.target.value)} />
          <span className="hint" id={f("address-h")}>People get a link to directions. Leave a private home&rsquo;s address out.</span>
        </div>
        <div className="field">
          <label htmlFor={f("cost")}>Cost <span className="hint-inline">(optional)</span></label>
          <input id={f("cost")} value={v.cost} maxLength={MAX.cost} placeholder="Free" onChange={(x) => set("cost", x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("who")}>Who it&rsquo;s for <span className="hint-inline">(optional)</span></label>
          <input id={f("who")} value={v.who} maxLength={MAX.who} placeholder="Veterans, first responders and families" onChange={(x) => set("who", x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("bring")}>What to bring or wear <span className="hint-inline">(optional)</span></label>
          <input id={f("bring")} value={v.bring} maxLength={MAX.bring} onChange={(x) => set("bring", x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("know")}>Good to know <span className="hint-inline">(optional)</span></label>
          <textarea id={f("know")} rows={2} value={v.know} maxLength={MAX.know} aria-describedby={f("know-h")} onChange={(x) => set("know", x.target.value)} />
          <span className="hint" id={f("know-h")}>Parking, where to check in, children, dogs.</span>
        </div>
        <div className="field">
          <label htmlFor={f("details")}>Details <span className="hint-inline">(optional)</span></label>
          <textarea id={f("details")} rows={4} value={v.details} maxLength={MAX.details} aria-describedby={f("details-h")} onChange={(x) => set("details", x.target.value)} />
          <span className="hint" id={f("details-h")}>Everyone with an app account can read this. Leave out names and anything private.</span>
        </div>
      </div>

      {pictures && <Picture value={v.image} onChange={(url) => set("image", url)} optional />}

      <fieldset>
        <legend>A link to another page <span className="hint-inline">(optional)</span></legend>
        <div className="field">
          <label htmlFor={f("link")}>Web address</label>
          <input id={f("link")} type="url" inputMode="url" value={v.link} maxLength={MAX.url} placeholder="https://" aria-describedby={f("link-h")} onChange={(x) => set("link", x.target.value)} />
          <span className="hint" id={f("link-h")}>{linkHint(v)}</span>
        </div>
        {v.link.trim() && (
          <div className="field">
            <label htmlFor={f("button")}>Button words</label>
            <select id={f("button")} value={v.button ?? "Learn more"} onChange={(x) => set("button", x.target.value as EventButton)}>
              {EVENT_BUTTONS.map((b) => <option key={b}>{b}</option>)}
            </select>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>In the app</legend>
        {([["Show", "Show it"], ["Featured", "Feature it: first, and larger"], ["Hidden", "Not yet"]] as const).map(([k, label]) => (
          <label key={k} className="answer"><input type="radio" name={f("listing")} checked={v.listing === k} onChange={() => set("listing", k)} /> {label}</label>
        ))}
      </fieldset>

      {canPost && (
        <fieldset>
          <legend>On warriorschoice.org</legend>
          <label className="check"><input type="checkbox" checked={web} onChange={(x) => setWeb(x.target.checked)} /> Put it on the website too</label>
          <p className="hint">{site.mode === "test" ? "The website connection is still in test mode, so this goes to a private test list. Visitors won't see it." : "Visitors see it on the home page and the events page right away."} It needs a time, a place, details and a picture{v.kind !== "volunteer" && ", and a link for its button"}. Later changes are made under Website events.</p>
        </fieldset>
      )}

      <Preview v={v} />

      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : e ? "Save changes" : "Add event"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** What the website's event card can't do without. Checked before anything is saved. */
function websiteGap(v: AppEventInput): string | null {
  const gaps = [!v.time.trim() && "a time", !v.place.trim() && "a place", !v.details.trim() && "details", !v.image && "a picture", v.kind !== "volunteer" && !v.link.trim() && "a link for its button"].filter((x): x is string => Boolean(x));
  return gaps.length ? `The website needs ${gaps.length > 1 ? `${gaps.slice(0, -1).join(", ")} and ${gaps[gaps.length - 1]}` : gaps[0]}. Add that, or leave the event off the website for now.` : null;
}

/** The event is saved by now, so a website that says no never loses it: staff are told where each part stands. */
async function postToSite(e: AppEvent): Promise<string> {
  const event: EventInput = {
    date: e.date, time: e.time, title: e.title, description: e.details, place: e.place, image: e.image, mapAddress: e.address, mapUrl: "",
    ...(e.kind === "volunteer" ? { button: "signup", link: "", buttonText: "", campaign: { kind: "existing", id: e.id } } : { button: "link", link: e.link, buttonText: e.button ?? LINK_BUTTON, campaign: null }),
  };
  try {
    const d = await api.saveWebsiteEvent((await api.websiteEvents()).version, "upcoming", undefined, event);
    return d.mode === "test" ? `${e.title} is saved, and on the website's private test list. Visitors can't see it yet.` : `${e.title} is saved, and on the website.`;
  } catch (x) {
    return `${e.title} is saved here, but it isn't on the website. ${eventError(x)} Add it there from Website events.`;
  }
}

/** The card as people will see it. Nothing on it can be pressed here. */
function Preview({ v }: { v: AppEventInput }) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : null, words = (x: string) => x.trim() || null;
  return (
    <div className="event-preview">
      <h3>How it will look</h3>
      <div className="event-wrap">
        <div className="event-cards">
          <article className={v.listing === "Featured" ? "event-card big" : "event-card"} aria-label="Preview of the event's card">
            <EventCardFace e={{
              kind: v.kind, name: v.title.trim() || "The event's name", start: day, end: v.endDate || day, time: words(v.time), place: words(v.place), address: words(v.address),
              cost: words(v.cost), who: words(v.who), bring: words(v.bring), know: words(v.know), details: words(v.details), image: v.image || null,
            }} />
          </article>
        </div>
      </div>
      <p className="hint">The street address, who it&rsquo;s for, what to bring and good to know are on the event&rsquo;s own page, under Details.</p>
    </div>
  );
}
