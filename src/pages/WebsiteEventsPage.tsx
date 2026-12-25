import { useEffect, useId, useState, type FormEvent } from "react";
import { ApiError, api, errorText } from "../lib/api";
import { dueDate } from "../lib/format";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { Section } from "../components/Section";
import {
  EVENT_LIMITS, LINK_BUTTON, campaignNameFor, type EventInput, type EventList, type SignupCampaign, type SiteEvent, type SiteImage, type WebsiteEventsData,
} from "../lib/website-events";

/** What went wrong, in words staff can act on. */
export function eventError(e: unknown): string {
  if (!(e instanceof ApiError)) return errorText(e);
  const m: Record<string, string> = {
    website_not_set_up: "The website connection isn't set up yet. Ask whoever looks after the app.",
    website_refused: "The website refused the app's sign-in. Ask whoever looks after the app to check its website password.",
    website_missing: "The website doesn't have the event list the app was set up with. Ask whoever looks after the app.",
    website_unavailable: "The website didn't answer. Try again in a minute.",
    website_public_block: "The app is in test mode, but one of its event lists is public on the website. Nothing was changed. Ask whoever looks after the app.",
    website_filtered: "The website wouldn't keep the change as sent, so the app put the list back as it was. Ask whoever looks after the app.",
    website_format: "One of the website's event lists isn't in a shape the app can read safely, so nothing was changed. Ask whoever looks after the app.",
    changed: "The website's events changed since this page loaded. The lists below are up to date: check them and try again.",
    date_passed: "That date has passed. The website's upcoming list only shows events from today on. Change the date, or move it to past events.",
    take_down_first: "Take the event off the website first, then delete it.",
    too_many: "That list is full (100 events, or 300 past events). Delete or archive some first.",
    bad_title: `Give the event a title (up to ${EVENT_LIMITS.title} characters).`,
    bad_date: "Pick the event's date.",
    bad_time: `Say when it runs, like "1PM - 4PM" (up to ${EVENT_LIMITS.time} characters).`,
    bad_place: `Say where it is (up to ${EVENT_LIMITS.place} characters). "Location to be announced" is fine.`,
    bad_description: `Add a short description (up to ${EVENT_LIMITS.description} characters).`,
    bad_image: "Choose a picture from the website, or add a new one.",
    bad_map: "Check the map address.",
    bad_link: "The button link must be a full web address starting with https://.",
    bad_button: `Button words can be up to ${EVENT_LIMITS.buttonText} characters.`,
    bad_campaign: "Choose the sign-up campaign, or name a new one.",
    too_big: "That picture is too big (5 MB most).",
    bad_file: "Only JPEG or PNG pictures can be added.",
    bad_size: "That picture is too small for an event card (400 pixels wide at least).",
    no_file: "Choose a picture to add.",
    bad_alt: "The picture description is too long.",
  };
  return m[e.code] ?? errorText(e);
}

const LIST_NAMES: Record<EventList, string> = { upcoming: "on the website", past: "in past events", held: "taken down" };

/** Community & Events: the events on warriorschoice.org. Post, change, take down, move to past events and back. */
export function WebsiteEventsPage() {
  // Kept on screen while the lists load again: someone else's change must not empty a half-written form.
  const { data: loaded, err, reload, retry } = useData(() => api.websiteEvents(), "website-events", { keep: true });
  const [d, setD] = useState<WebsiteEventsData | null>(null);
  const [edit, setEdit] = useState<{ list: EventList; event: SiteEvent | null } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setD(loaded), [loaded]);

  // row = the event a row's button was for. A form open on another event, or on a new one, stays open with what was
  // typed in it: only the form's own save, or a button on that same event, closes it.
  const done = (next: WebsiteEventsData, text: string, row?: string) => {
    setD(next);
    setEdit((open) => (row !== undefined && open && open.event?.id !== row ? open : null));
    const later = next.flushed === false ? " Visitors may see the old list for a few minutes." : "";
    setMsg({ ok: true, text: (next.mode === "test" ? `Test list: ${text}` : text) + later });
  };
  const failed = (e: unknown) => {
    setMsg({ ok: false, text: eventError(e) });
    if (e instanceof ApiError && e.code === "changed") reload();
  };

  const head = (
    <div className="page-head">
      <h1>Website events</h1>
      <p className="fresh">The events on warriorschoice.org: the upcoming list on the home and Events pages, and Past Events.</p>
    </div>
  );
  if (err && !d) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (!d) return <>{head}<p className="empty">Loading…</p></>;

  const manage = d.canManage && d.mode !== "off";
  // When loading the lists again failed, say that instead of "the lists below are up to date".
  const note = err && !msg?.ok ? { ok: false, text: err } : msg;
  return (
    <>
      {head}
      {d.mode === "off" && <p className="notice-plain" role="status">The website connection isn&rsquo;t set up yet, so there is nothing to show.</p>}
      {d.mode === "test" && (
        <p className="notice-plain" role="status">
          <strong>Test mode.</strong> Changes here go to private test lists in WordPress that visitors can&rsquo;t see. The real
          website lists switch over when the app goes live.
        </p>
      )}
      {d.mode !== "off" && !d.canManage && (
        <p className="hint">You can see the website&rsquo;s events. Posting and changing them needs the WCF Website Events permission set in Salesforce.</p>
      )}
      {note && <p className={note.ok ? "notice-ok" : "error"} role={note.ok ? "status" : "alert"}>{note.text}</p>}
      {manage && !edit && (
        <button type="button" className="btn-red" onClick={() => { setMsg(null); setEdit({ list: "upcoming", event: null }); }}>Add an event</button>
      )}
      {manage && edit && (
        // A form of its own for each event: pressing Edit on another row while one is open must show that event,
        // never keep the first event's words and save them over the second.
        <EventForm key={edit.event?.id ?? "new"} data={d} list={edit.list} event={edit.event} onCancel={() => setEdit(null)}
          onSaved={(next, posted) => done(next, edit.event ? "Saved." : posted ? "Posted to the website." : "Saved. It isn't on the website yet.")}
          onError={failed} />
      )}
      {d.mode !== "off" && (
        <>
          <Section id="ev-upcoming" title="On the website" count={d.lists.upcoming.length}
            hint="Shown on the home page and the Events page, soonest first. The website hides an event by itself once its day has passed: move it to past events then.">
            <Rows d={d} list="upcoming" manage={manage} onEdit={(e) => setEdit({ list: "upcoming", event: e })} onDone={done} onError={failed} />
          </Section>
          <Section id="ev-past" title="Past events" count={d.lists.past.length} hint="Shown on the Previous Events page, newest first.">
            <Rows d={d} list="past" manage={manage} onEdit={(e) => setEdit({ list: "past", event: e })} onDone={done} onError={failed} />
          </Section>
          {d.canManage && (
            <Section id="ev-held" title="Taken down or not posted yet" count={d.lists.held.length}
              hint="Kept privately in WordPress: nobody outside WCF can see these. Post one again any time.">
              <Rows d={d} list="held" manage={manage} onEdit={(e) => setEdit({ list: "held", event: e })} onDone={done} onError={failed} />
            </Section>
          )}
        </>
      )}
    </>
  );
}

function Rows(props: {
  d: WebsiteEventsData; list: EventList; manage: boolean; onEdit: (e: SiteEvent) => void;
  onDone: (d: WebsiteEventsData, text: string, row?: string) => void; onError: (e: unknown) => void;
}) {
  const { d, list } = props;
  const rows = d.lists[list];
  if (rows.length === 0) {
    return <p className="empty">{list === "upcoming" ? "No upcoming events on the website." : list === "past" ? "No past events." : "Nothing here."}</p>;
  }
  return <ul className="ev-list">{rows.map((e) => <Row key={e.id} {...props} e={e} />)}</ul>;
}

function Row(props: {
  d: WebsiteEventsData; list: EventList; e: SiteEvent; manage: boolean; onEdit: (e: SiteEvent) => void;
  onDone: (d: WebsiteEventsData, text: string, row?: string) => void; onError: (e: unknown) => void;
}) {
  const { d, list, e } = props;
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<"down" | "delete" | null>(null);
  const ended = list === "upcoming" && e.date !== "" && e.date < d.today;
  const campaign = e.campaignId ? d.campaigns.rows.find((c) => c.id === e.campaignId) : undefined;
  const run = async (work: () => Promise<WebsiteEventsData>, text: string) => {
    setBusy(true);
    try {
      props.onDone(await work(), text, e.id);
    } catch (x) {
      props.onError(x);
    } finally {
      setBusy(false);
      setAsk(null);
    }
  };
  const move = (to: EventList, text: string) => void run(() => api.moveWebsiteEvent(d.version, e.id, to), text);
  const name = <span className="sr-only"> {e.title}</span>;
  return (
    <li className="ev-row">
      {e.image ? <img className="ev-thumb" src={e.image} alt="" loading="lazy" width="96" height="54" /> : <span className="ev-thumb" aria-hidden="true" />}
      <div className="ev-body">
        <p className="ev-head"><strong>{e.date ? dueDate(e.date) : "No date"}</strong> · {e.title}{ended && <> <span className="tag">Ended: hidden from visitors</span></>}</p>
        <p className="ev-meta">{[e.time, e.place].filter(Boolean).join(" · ")}</p>
        <p className="ev-meta">
          {e.campaignId
            ? <>Volunteer sign-up{campaign ? <>: {campaign.name}{campaign.active ? "" : " (closed)"}</> : null}</>
            : e.link && e.link !== "#" ? <>Button &ldquo;{e.buttonText || LINK_BUTTON}&rdquo; goes to {hostOf(e.link)}</> : "No button link"}
        </p>
        {props.manage && ask && (
          <div className="ev-confirm" role="group" aria-label={ask === "down" ? "Confirm taking the event down" : "Confirm deleting the event"}>
            <p>{ask === "down"
              ? `Take "${e.title}" off the website?${e.campaignId ? " Its sign-up campaign closes too." : ""} You can post it again later.`
              : `Delete "${e.title}" for good?${e.campaignId ? " Its sign-up campaign stays in Salesforce." : ""}`}</p>
            <div className="row-actions">
              <button type="button" className="btn-stop" disabled={busy}
                onClick={() => ask === "down" ? move("held", "Taken off the website.") : void run(() => api.deleteWebsiteEvent(d.version, e.id), "Deleted.")}>
                {ask === "down" ? "Yes, take it down" : "Yes, delete it"}
              </button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => setAsk(null)}>Cancel</button>
            </div>
          </div>
        )}
        {props.manage && !ask && (
          <div className="row-actions">
            <button type="button" className="btn-line" disabled={busy} onClick={() => props.onEdit(e)}>Edit{name}</button>
            {list === "upcoming" && <button type="button" className="btn-line" disabled={busy} onClick={() => move("past", "Moved to past events.")}>Move to past events{name}</button>}
            {list === "upcoming" && <button type="button" className="btn-line" disabled={busy} onClick={() => setAsk("down")}>Take down{name}</button>}
            {list === "past" && e.date >= d.today && <button type="button" className="btn-line" disabled={busy} onClick={() => move("upcoming", "Back on the website's upcoming list.")}>Back to upcoming{name}</button>}
            {list === "past" && <button type="button" className="btn-line" disabled={busy} onClick={() => setAsk("down")}>Take down{name}</button>}
            {list === "held" && e.date >= d.today && <button type="button" className="btn-line" disabled={busy} onClick={() => move("upcoming", "Posted to the website.")}>Post to website{name}</button>}
            {list === "held" && <button type="button" className="btn-line" disabled={busy} onClick={() => move("past", "Added to past events.")}>Add to past events{name}</button>}
            {list === "held" && <button type="button" className="btn-line" disabled={busy} onClick={() => setAsk("delete")}>Delete{name}</button>}
          </div>
        )}
      </div>
    </li>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "another page";
  }
}

// ── the add / change form ────────────────────────────────────────────────────

function EventForm(props: {
  data: WebsiteEventsData; list: EventList; event: SiteEvent | null;
  onCancel: () => void; onSaved: (d: WebsiteEventsData, posted: boolean) => void; onError: (e: unknown) => void;
}) {
  const { data: d, event: ev } = props;
  const uid = useId();
  const f = (n: string) => `${uid}-${n}`;
  const [title, setTitle] = useState(ev?.title ?? "");
  const [date, setDate] = useState(ev?.date ?? "");
  const [time, setTime] = useState(ev?.time ?? "");
  const [place, setPlace] = useState(ev?.place ?? "");
  const [mapAddress, setMapAddress] = useState("");
  const [keepMap, setKeepMap] = useState(Boolean(ev?.mapUrl));
  const [description, setDescription] = useState(ev?.description ?? "");
  const [image, setImage] = useState(ev?.image ?? "");
  const [button, setButton] = useState<"signup" | "link">(ev ? (ev.campaignId ? "signup" : "link") : "signup");
  const [link, setLink] = useState(ev && !ev.campaignId && ev.link !== "#" ? ev.link : "");
  const [buttonText, setButtonText] = useState(ev && !ev.campaignId ? ev.buttonText : LINK_BUTTON);
  const [campaign, setCampaign] = useState<string>(ev?.campaignId ?? "new");
  const [campaignName, setCampaignName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const campaigns: SignupCampaign[] = d.campaigns.rows;
  const known = ev?.campaignId && !campaigns.some((c) => c.id === ev.campaignId)
    ? [{ id: ev.campaignId, name: "The campaign this event links to now", startDate: null, active: false }, ...campaigns]
    : campaigns;

  const submit = async (list: EventList, posted: boolean) => {
    setProblem(null);
    const input: EventInput = {
      title, date, time, place, description, image,
      mapAddress: mapAddress.trim(), mapUrl: keepMap && ev ? ev.mapUrl : "",
      button, link: link.trim(), buttonText: buttonText.trim(),
      campaign: button !== "signup" ? null
        : campaign === "new" ? { kind: "new", name: campaignName.trim() || campaignNameFor(title, date) } : { kind: "existing", id: campaign },
    };
    setBusy(true);
    try {
      props.onSaved(await api.saveWebsiteEvent(d.version, list, ev?.id, input), posted);
    } catch (e) {
      // A campaign was made before the website said no: use it next time rather than make another.
      if (e instanceof ApiError && typeof e.body.campaignId === "string") setCampaign(e.body.campaignId);
      setProblem(eventError(e));
      if (e instanceof ApiError && e.code === "changed") props.onError(e);
    } finally {
      setBusy(false);
    }
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(props.list, props.list === "upcoming");
  };

  return (
    <form className="panel ev-form" onSubmit={onSubmit} aria-labelledby={f("h")}>
      <div className="panel-head"><h2 id={f("h")}>{ev ? "Change event" : "Add an event"}</h2></div>
      {ev && <p className="hint">This event is {LIST_NAMES[props.list]}. Saving changes it there.</p>}
      <div className="ev-fields">
        <div className="field">
          <label htmlFor={f("title")}>Title</label>
          <input id={f("title")} value={title} maxLength={EVENT_LIMITS.title} required onChange={(x) => setTitle(x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("date")}>Date</label>
          <input id={f("date")} type="date" value={date} required onChange={(x) => setDate(x.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={f("time")}>Time</label>
          <input id={f("time")} value={time} maxLength={EVENT_LIMITS.time} required aria-describedby={f("time-h")} onChange={(x) => setTime(x.target.value)} />
          <span className="hint" id={f("time-h")}>As visitors should read it, like &ldquo;1PM - 4PM&rdquo;.</span>
        </div>
        <div className="field">
          <label htmlFor={f("place")}>Place</label>
          <input id={f("place")} value={place} maxLength={EVENT_LIMITS.place} required aria-describedby={f("place-h")} onChange={(x) => setPlace(x.target.value)} />
          <span className="hint" id={f("place-h")}>&ldquo;Location to be announced&rdquo; is fine.</span>
        </div>
        <div className="field">
          <label htmlFor={f("map")}>Address for the map <span className="hint-inline">(optional)</span></label>
          <input id={f("map")} value={mapAddress} maxLength={EVENT_LIMITS.mapAddress} aria-describedby={f("map-h")} autoComplete="off" onChange={(x) => setMapAddress(x.target.value)} />
          <span className="hint" id={f("map-h")}>{ev?.mapUrl ? "Leave empty to keep the current map." : "Shows a Google map in the event's details."}</span>
          {ev?.mapUrl && !mapAddress && (
            <label className="check"><input type="checkbox" checked={keepMap} onChange={(x) => setKeepMap(x.target.checked)} /> Keep the current map</label>
          )}
        </div>
        <div className="field">
          <label htmlFor={f("desc")}>Description</label>
          <textarea id={f("desc")} rows={4} value={description} maxLength={EVENT_LIMITS.description} required onChange={(x) => setDescription(x.target.value)} />
        </div>
      </div>

      <Picture value={image} onChange={setImage} />

      <fieldset className="ev-button">
        <legend>The event&rsquo;s button</legend>
        <label className="answer"><input type="radio" name={f("btn")} checked={button === "signup"} onChange={() => setButton("signup")} /> Volunteer sign-up (tracked in Salesforce)</label>
        <label className="answer"><input type="radio" name={f("btn")} checked={button === "link"} onChange={() => setButton("link")} /> A link to another page (tickets, more information)</label>
        {button === "signup" && (
          <div className="field">
            <label htmlFor={f("camp")}>Sign-up campaign</label>
            {!d.campaigns.available && <span className="hint">Salesforce didn&rsquo;t share its sign-up campaigns, so only a new one can be made.</span>}
            <select id={f("camp")} value={campaign} onChange={(x) => setCampaign(x.target.value)}>
              <option value="new">Make a new sign-up campaign</option>
              {known.map((c) => <option key={c.id} value={c.id}>{c.name}{c.active ? "" : " (closed)"}</option>)}
            </select>
            {campaign === "new" && (
              <>
                <label htmlFor={f("cname")}>New campaign&rsquo;s name</label>
                <input id={f("cname")} value={campaignName} maxLength={EVENT_LIMITS.campaignName} placeholder={title && date ? campaignNameFor(title, date) : "Event name - 3/24/27"}
                  aria-describedby={f("cname-h")} onChange={(x) => setCampaignName(x.target.value)} />
                <span className="hint" id={f("cname-h")}>Leave empty to use the title and date. People who sign up on the website are added to it.</span>
              </>
            )}
          </div>
        )}
        {button === "link" && (
          <>
            <div className="field">
              <label htmlFor={f("link")}>Web address</label>
              <input id={f("link")} type="url" inputMode="url" value={link} maxLength={EVENT_LIMITS.url} placeholder="https://" onChange={(x) => setLink(x.target.value)} />
            </div>
            <div className="field">
              <label htmlFor={f("btext")}>Button words</label>
              <input id={f("btext")} value={buttonText} maxLength={EVENT_LIMITS.buttonText} onChange={(x) => setButtonText(x.target.value)} />
            </div>
          </>
        )}
      </fieldset>

      <Preview title={title} date={date} time={time} place={place} image={image} />

      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="row-actions">
        {ev ? (
          <button type="submit" className="btn-red" disabled={busy}>Save changes</button>
        ) : (
          <>
            <button type="submit" className="btn-red" disabled={busy}>{d.mode === "live" ? "Post to website" : "Post (test list)"}</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => void submit("held", false)}>Save without posting</button>
          </>
        )}
        <button type="button" className="btn-line" disabled={busy} onClick={props.onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** An event's picture: one already on the website, or a new one added from here. optional = the event can do without one. */
export function Picture(props: { value: string; onChange: (url: string) => void; optional?: boolean }) {
  const uid = useId();
  const [images, setImages] = useState<SiteImage[] | null>(null);
  const [open, setOpen] = useState(false);
  const [alt, setAlt] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const show = async () => {
    setOpen(true);
    setProblem(null);
    if (images) return;
    try {
      setImages((await api.websiteImages()).images);
    } catch (e) {
      setProblem(eventError(e));
    }
  };
  const add = async () => {
    if (!file) {
      setProblem(eventError(new ApiError(400, "no_file")));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const { image } = await api.uploadWebsiteImage(file, alt.trim());
      setImages((x) => [image, ...(x ?? [])]);
      props.onChange(image.url);
      setFile(null);
      setAlt("");
    } catch (e) {
      setProblem(eventError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <fieldset className="ev-picture">
      <legend>Picture</legend>
      {props.value ? <img className="ev-chosen" src={props.value} alt="The picture chosen for this event" /> : <p className="hint">No picture chosen yet.</p>}
      {!open && (
        <div className="row-actions">
          <button type="button" className="btn-line" onClick={() => void show()}>{props.value ? "Choose a different picture" : "Choose a picture"}</button>
          {props.optional && props.value && <button type="button" className="btn-line" onClick={() => props.onChange("")}>No picture</button>}
        </div>
      )}
      {open && (
        <>
          {!images && !problem && <p className="empty">Loading the website&rsquo;s pictures…</p>}
          {images && images.length > 0 && (
            <div className="ev-grid" role="radiogroup" aria-label="The website's newest pictures">
              {images.map((img) => (
                <label key={img.id} className="ev-pick">
                  <input type="radio" name={`${uid}-pic`} checked={props.value === img.url} onChange={() => props.onChange(img.url)} />
                  <img src={img.thumb} alt={img.alt || "Picture with no description"} loading="lazy" />
                </label>
              ))}
            </div>
          )}
          <div className="field">
            <label htmlFor={`${uid}-file`}>Or add a new picture (JPEG or PNG, 5 MB most)</label>
            <input id={`${uid}-file`} type="file" accept="image/jpeg,image/png" onChange={(x) => setFile(x.target.files?.[0] ?? null)} />
          </div>
          <div className="field">
            <label htmlFor={`${uid}-alt`}>Describe the new picture <span className="hint-inline">(for people who can&rsquo;t see it)</span></label>
            <input id={`${uid}-alt`} value={alt} maxLength={200} onChange={(x) => setAlt(x.target.value)} />
          </div>
          <div className="row-actions">
            <button type="button" className="btn-line" disabled={busy || !file} onClick={() => void add()}>Add to the website&rsquo;s pictures</button>
            <button type="button" className="btn-line" onClick={() => setOpen(false)}>Done</button>
          </div>
        </>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
    </fieldset>
  );
}

/** Roughly how the card looks on the website. */
function Preview(p: { title: string; date: string; time: string; place: string; image: string }) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? new Date(`${p.date}T12:00:00Z`) : null;
  const opt = (o: Intl.DateTimeFormatOptions) => (d ? d.toLocaleDateString("en-US", { timeZone: "UTC", ...o }).toUpperCase() : "");
  return (
    <div className="ev-preview-wrap">
      <p className="hint">How the card looks on the website:</p>
      <div className="ev-preview" aria-hidden="true">
        <div className="ev-preview-pic">
          {p.image ? <img src={p.image} alt="" /> : null}
          {d && <span className="ev-badge"><span>{opt({ month: "short" })}</span><b>{d.getUTCDate()}</b><span>{opt({ weekday: "short" })}</span></span>}
        </div>
        <div className="ev-preview-text">
          <b>{p.title || "Event title"}</b>
          <span>{p.time || "Time"}</span>
          <span>{p.place || "Place"}</span>
        </div>
      </div>
    </div>
  );
}
