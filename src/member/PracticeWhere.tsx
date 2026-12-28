// "Where you trained" on the Practice log: the start time and the place, and the weather there from the nearest weather
// station (Seth and A.J., Dec 28 2026). Optional, and seen before anything is saved.
import { useId, type KeyboardEvent } from "react";
import { todayEt } from "../lib/format";
import { NO_WEATHER, PLACE_MAX, PLACE_NAME_MAX, WEATHER_DAYS, isTime, measuredText, weatherText, type PracticeWhere, type WhereFound } from "../lib/training-weather";
import { memberApi, memberError } from "./api";
import { Message, useAction } from "./parts";

/** What is on the form. got is only for the day, time and place it was looked up for: a change to any of them clears it. */
export interface WhereForm { time: string; typed: string; name: string; got: WhereFound | null }
export const NO_WHERE: WhereForm = { time: "", typed: "", name: "", got: null };

/** Where the browser says they are, to about 100 yards: enough for the weather, and the rest never leaves the browser. */
const here = () => new Promise<{ lat: number; lng: number }>((ok, no) => {
  const failed = () => no(new Error("location"));
  if (!navigator.geolocation) return failed();
  const round = (x: number) => Math.round(x * 1000) / 1000;
  navigator.geolocation.getCurrentPosition((p) => ok({ lat: round(p.coords.latitude), lng: round(p.coords.longitude) }), failed, { timeout: 15_000, maximumAge: 60_000 });
});

const errorText = (e: unknown) => (e instanceof Error && e.message === "location" ? "We couldn't get your location from this browser. Type the address or ZIP code instead." : memberError(e));

export function WhereFields({ date, form, onChange, onClose }: { date: string; form: WhereForm; onChange: (f: WhereForm) => void; onClose: () => void }) {
  const a = useAction(errorText);
  const timeId = useId(), placeId = useId(), nameId = useId();
  const change = (f: Partial<WhereForm>) => { a.setMsg(null); onChange({ ...form, got: null, ...f }); };
  const find = (browser: boolean) => {
    if (!isTime(form.time)) return a.setMsg({ ok: false, text: "Type the time you started first." });
    if (!browser && !form.typed.trim()) return a.setMsg({ ok: false, text: "Type a street address or a ZIP code first." });
    void a.run(async () => {
      const got = await memberApi.practiceWhere({ date, time: form.time, ...(browser ? await here() : { place: form.typed.trim() }) });
      onChange({ ...form, typed: browser ? "" : form.typed, got });
    });
  };
  return (
    <div className="where" role="group" aria-label="Where you trained">
      <div className="field">
        <label htmlFor={timeId}>Time you started</label>
        <input id={timeId} type="time" className="short" autoFocus disabled={a.busy} value={form.time} onChange={(e) => change({ time: e.target.value.slice(0, 5) })} />
      </div>
      <div className="field">
        <label htmlFor={placeId}>Where you were</label>
        <p className="hint" id={`${placeId}-h`}>A street address with the city and state, or a ZIP code. The weather is there for the last {WEATHER_DAYS} days.</p>
        <input id={placeId} type="text" maxLength={PLACE_MAX} autoComplete="off" disabled={a.busy} aria-describedby={`${placeId}-h`} value={form.typed} onChange={(e) => change({ typed: e.target.value })}
          onKeyDown={(e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); find(false); } }} />
      </div>
      <div className="row-actions">
        <button type="button" className="btn-line" disabled={a.busy} onClick={() => find(false)}>{a.busy ? "Looking…" : "Get the weather"}</button>
        <button type="button" className="btn-line" disabled={a.busy} onClick={() => find(true)}>{date === todayEt() ? "Use where I am now" : "It was where I am now"}</button>
      </div>
      <Message msg={a.msg} near />
      {form.got && (
        <div className="where-got" role="status">
          <Conditions w={form.got.where} />
          {form.got.why && <p className="hint">{NO_WEATHER[form.got.why]}</p>}
        </div>
      )}
      {form.got && (
        <div className="field">
          <label htmlFor={nameId}>What the place is</label>
          <p className="hint" id={`${nameId}-h`}>Optional, such as &ldquo;Hardware store&rdquo; or &ldquo;City park&rdquo;.</p>
          <input id={nameId} type="text" maxLength={PLACE_NAME_MAX} autoComplete="off" aria-describedby={`${nameId}-h`} value={form.name} onChange={(e) => onChange({ ...form, name: e.target.value })} />
        </div>
      )}
      <p className="day-line"><button type="button" className="link-btn" disabled={a.busy} onClick={onClose}>Leave the place out</button></p>
    </div>
  );
}

/** The place and the weather, on the form and in the list. */
export function Conditions({ w }: { w: PracticeWhere }) {
  return (
    <>
      <p className="where-place"><strong>{w.name ?? w.place}</strong>{w.name && <> · {w.place}</>}</p>
      {w.weather && <><p>{weatherText(w.weather)}</p><p className="sent-meta">{measuredText(w.weather, w.zone)}</p></>}
    </>
  );
}
