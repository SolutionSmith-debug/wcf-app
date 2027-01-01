import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  BOOKING_HOW_LABEL, BOOKING_LENGTHS, BOOKING_MAX, BOOKING_TRACK_LABEL, BOOKING_WHO, BOOKING_WHO_LABEL, isTrack, tracksIn, tracksText, whoCovered, whoIn,
  type BookingHow, type BookingSetup, type BookingTrack, type BookingWho, type KindForm, type StaffKind,
} from "../../lib/booking";
import { bookingsApi, calendarError, momentIn } from "../../lib/calendar-api";
import { todayEt } from "../../lib/format";
import { awayText } from "../../lib/schedule";
import { useData } from "../../lib/useData";
import { LoadError } from "../LoadError";
import { Said } from "../Said";
import { Section } from "../Section";

/**
 * What members can ask for, and the times nobody takes calls. Any admin sets up the kinds; whoever works with a track's bookings can close
 * times for it. Who takes calls, and when, is each person's own (My hours). Salesforce checks all of it again.
 */
export function BookingSetupTab() {
  const { data, err, retry } = useData(bookingsApi.setup, "booking-setup", { text: calendarError });
  const [s, setS] = useState<BookingSetup | null>(null), [edit, setEdit] = useState<string | null>(null), [said, setSaid] = useState<string | null>(null);
  useEffect(() => { if (data) setS(data); }, [data]);
  if (!s) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const saved = (next: BookingSetup, text: string) => { setS(next); setEdit(null); setSaid(text); };
  return (
    <>
      <Said text={said} />
      <Section id="kinds" title="What members can book" count={s.kinds.length} hint={s.admin ? "Members pick one of these and say which times of the week work for them. When each of you takes calls is under My hours." : "An admin sets these up."}>
        {s.kinds.length === 0 && edit !== "new" && <p className="empty">Nothing yet, so members can&rsquo;t book anything.</p>}
        {s.kinds.length > 0 && (
          <ul className="booked staff">
            {s.kinds.map((k) => (
              <li key={k.id}>
                {edit === k.id ? <KindEditor kind={k} tracks={s.tracks} onSaved={saved} onCancel={() => setEdit(null)} /> : (
                  <>
                    <h3>{k.name}{!k.on && <span className="tag">Off</span>}</h3>
                    {k.about && <p>{k.about}</p>}
                    <p className="row-meta">{k.minutes} minutes. {BOOKING_HOW_LABEL[k.how]}. {k.who.map((w) => `${BOOKING_WHO_LABEL[w]}. `)}{tracksText(k.tracks)} bookings.</p>
                    {s.admin && k.tracks.every((t) => s.tracks.includes(t)) && <p className="row-actions"><button type="button" className="btn-line" onClick={() => { setSaid(null); setEdit(k.id); }}>Change<span className="sr-only"> {k.name}</span></button></p>}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {s.admin && (edit === "new" ? <KindEditor kind={null} tracks={s.tracks} onSaved={saved} onCancel={() => setEdit(null)} />
          : <p><button type="button" className="btn-line" onClick={() => { setSaid(null); setEdit("new"); }}>Add something to book</button></p>)}
      </Section>
      <Closed s={s} onSaved={saved} />
    </>
  );
}

function KindEditor({ kind, tracks, onSaved, onCancel }: { kind: StaffKind | null; tracks: BookingTrack[]; onSaved: (s: BookingSetup, text: string) => void; onCancel: () => void }) {
  const id = useId(), first = useRef<HTMLInputElement>(null);
  const [f, setF] = useState<KindForm>(kind ?? { name: "", about: "", tracks: [], who: [], how: "phone", minutes: 30, on: true });
  const [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null);
  useEffect(() => first.current?.focus(), []);
  const set = (part: Partial<KindForm>) => { setBad(null); setF((x) => ({ ...x, ...part })); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const name = f.name.trim();
    const teams = tracksIn(f.tracks), who = whoIn(f.who);
    if (!name) return setBad("Give it a name.");
    if (!teams || !who) return setBad(teams ? "Pick who can book it." : "Pick whose bookings these are.");
    setBusy(true);
    setBad(null);
    try {
      const { about, how, minutes, on } = f;
      onSaved(await bookingsApi.kind(kind?.id ?? null, kind?.rev ?? null, { name, about: about.trim(), tracks: teams, who, how, minutes, on }), kind ? `${name} is saved. Bookings made before stay as they are.` : `${name} is added.`);
    } catch (x) {
      setBad(calendarError(x));
      setBusy(false);
    }
  };
  return (
    <form className="stack cal-form" onSubmit={(e) => void submit(e)} noValidate aria-label={kind ? `Change ${kind.name}` : "Add something to book"}>
      <div className="field">
        <label htmlFor={`${id}-n`}>Name</label>
        <p className="hint" id={`${id}-nh`}>Members see this. For example: Talk about your application.</p>
        <input ref={first} id={`${id}-n`} type="text" maxLength={BOOKING_MAX.name} value={f.name} disabled={busy} aria-required="true" aria-describedby={`${id}-nh`} onChange={(e) => set({ name: e.target.value })} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-a`}>What it&rsquo;s for <span className="opt">(optional)</span></label>
        <textarea id={`${id}-a`} rows={2} maxLength={BOOKING_MAX.about} value={f.about} disabled={busy} onChange={(e) => set({ about: e.target.value })} />
      </div>
      <div className="cal-two">
        <Ticks legend="Whose bookings" hint="Pick one team or more. Each of them sees these bookings, also the ones asked for before." busy={busy} label={BOOKING_TRACK_LABEL} all={tracks} picked={f.tracks} onPick={(x) => set({ tracks: x })} />
        <Ticks legend="Who can book it" hint="Pick one or more. People in a program includes dog handlers." busy={busy} label={BOOKING_WHO_LABEL} all={BOOKING_WHO} picked={f.who} covered={whoCovered} onPick={(x: BookingWho[]) => set({ who: x })} />
        <div className="field">
          <label htmlFor={`${id}-m`}>How long</label>
          <select id={`${id}-m`} value={f.minutes} disabled={busy} onChange={(e) => set({ minutes: Number(e.target.value) })}>{BOOKING_LENGTHS.map((m) => <option key={m} value={m}>{m} minutes</option>)}</select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-h`}>How you talk</label>
          <select id={`${id}-h`} value={f.how} disabled={busy} onChange={(e) => set({ how: e.target.value as BookingHow })}><option value="phone">WCF calls them</option><option value="zoom">Zoom</option></select>
        </div>
      </div>
      <label className="check"><input type="checkbox" checked={f.on} disabled={busy} onChange={(e) => set({ on: e.target.checked })} /><span>Members can ask for this now</span></label>
      {bad && <p className="error" role="alert">{bad}</p>}
      <p className="row-actions">
        <button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : kind ? "Save" : "Add it"}</button>
        <button type="button" className="btn-line" disabled={busy} onClick={onCancel}>Cancel</button>
      </p>
    </form>
  );
}
/** One or several of a list. covered: part of something else that is picked, so it shows as picked and can't be taken off by itself. */
function Ticks<T extends string>({ legend, hint, busy, label, all, picked, covered, onPick }: { legend: string; hint: string; busy: boolean; label: Record<T, string>; all: readonly T[]; picked: T[]; covered?: (x: T, picked: readonly T[]) => boolean; onPick: (x: T[]) => void }) {
  const id = useId();
  return (
    <fieldset className="hours" aria-describedby={id}>
      <legend>{legend}</legend>
      <p className="hint" id={id}>{hint}</p>
      <div className="takes">
        {all.map((x) => {
          const part = covered?.(x, picked) ?? false;
          return <label key={x} className="check"><input type="checkbox" checked={part || picked.includes(x)} disabled={busy || part} onChange={(e) => onPick(e.target.checked ? [...picked, x] : picked.filter((y) => y !== x))} /><span>{label[x]}</span></label>;
        })}
      </div>
    </fieldset>
  );
}

function Closed({ s, onSaved }: { s: BookingSetup; onSaved: (s: BookingSetup, text: string) => void }) {
  const id = useId(), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [bad, setBad] = useState<string | null>(null);
  const [from, setFrom] = useState(`${todayEt()}T09:00`), [to, setTo] = useState(`${todayEt()}T17:00`), [track, setTrack] = useState<BookingTrack | "">(s.admin ? "" : s.tracks[0] ?? ""), [reason, setReason] = useState("");
  const press = async (work: () => Promise<{ next: BookingSetup; text: string }>) => {
    setBusy(true);
    setBad(null);
    try {
      const r = await work();
      setOpen(false);
      setReason("");
      onSaved(r.next, r.text);
    } catch (x) { setBad(calendarError(x)); } finally { setBusy(false); }
  };
  const close = (e: FormEvent) => {
    e.preventDefault();
    const startsAt = momentIn(from), endsAt = momentIn(to);
    if (!startsAt || !endsAt) return setBad("Fill in when it starts and ends.");
    if (endsAt <= startsAt) return setBad("It ends before it starts.");
    void press(async () => {
      const next = await bookingsApi.close({ startsAt, endsAt, track: track || null, reason: reason.trim() });
      return { next, text: `No calls are offered during that time now.${next.booked ? ` ${next.booked === 1 ? "One is" : `${next.booked} are`} already set in it: change or cancel ${next.booked === 1 ? "it" : "them"} under Bookings.` : ""}` };
    });
  };
  return (
    <Section id="closed" title="Closed times" count={s.closed.length} hint="Holidays and other days with no calls for a whole team. They’re left out of the times offered when someone sets a call. Your own days off go under My hours.">
      {s.closed.length === 0 ? <p className="empty">No times are closed.</p> : (
        <ul className="booked staff">
          {s.closed.map((c) => (
            <li key={c.id}>
              <p><strong>{awayText(c)}</strong></p>
              <p className="row-meta">{c.track ? `${BOOKING_TRACK_LABEL[c.track]} bookings.` : "All bookings."}{c.reason ? ` ${c.reason}.` : ""}</p>
              {(c.track ? s.tracks.includes(c.track) : s.admin) && <p className="row-actions"><button type="button" className="btn-line" disabled={busy} onClick={() => void press(async () => ({ next: await bookingsApi.reopen(c.id), text: "That time is open again." }))}>Open it again<span className="sr-only">: {awayText(c)}</span></button></p>}
            </li>
          ))}
        </ul>
      )}
      {bad && !open && <p className="error" role="alert">{bad}</p>}
      {(s.admin || s.tracks.length > 0) && (open ? (
        <form className="stack cal-form" onSubmit={close} noValidate aria-label="Close a time">
          <div className="cal-two">
            <div className="field"><label htmlFor={`${id}-f`}>From <span className="opt">(Eastern time)</span></label><input id={`${id}-f`} type="datetime-local" value={from} disabled={busy} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="field"><label htmlFor={`${id}-t`}>To <span className="opt">(Eastern time)</span></label><input id={`${id}-t`} type="datetime-local" value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} /></div>
            <div className="field">
              <label htmlFor={`${id}-w`}>Which bookings</label>
              <select id={`${id}-w`} value={track} disabled={busy} onChange={(e) => setTrack(isTrack(e.target.value) ? e.target.value : "")}>
                {s.admin && <option value="">All of them</option>}
                {s.tracks.map((t) => <option key={t} value={t}>{BOOKING_TRACK_LABEL[t]}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor={`${id}-r`}>Why <span className="opt">(optional, staff only)</span></label><input id={`${id}-r`} type="text" maxLength={BOOKING_MAX.reason} value={reason} disabled={busy} onChange={(e) => setReason(e.target.value)} /></div>
          </div>
          {bad && <p className="error" role="alert">{bad}</p>}
          <p className="row-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Closing…" : "Close this time"}</button><button type="button" className="btn-line" disabled={busy} onClick={() => setOpen(false)}>Cancel</button></p>
        </form>
      ) : <p><button type="button" className="btn-line" onClick={() => { setBad(null); setOpen(true); }}>Close a time</button></p>)}
    </Section>
  );
}
