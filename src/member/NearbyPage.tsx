import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import type { MemberNearby, NearbyPlace } from "../lib/types";
import { memberApi, memberError } from "./api";
import { Message, OutLink, useAction } from "./parts";

/** VA's own finder. No ZIP in the link: it would sit in the browser's history. */
const VA_FINDER = "https://www.va.gov/find-locations/";
const VET_CENTER_LINE = { show: "877-927-8387", tel: "+18779278387" };

/**
 * "Help near you": Vet Centers and VA health care near a ZIP code, from VA's public facility directory.
 * The ZIP is sent for this one search and kept nowhere, not even in the browser's form history (autocomplete off).
 * These are VA's places, not WCF's, so nothing here promises anything on WCF's behalf.
 */
export function NearbyPage({ onEnd }: { onEnd: (why: string) => void }) {
  const id = useId();
  const [zip, setZip] = useState("");
  const [found, setFound] = useState<MemberNearby | null>(null);
  const [vaDown, setVaDown] = useState(false);
  const results = useRef<HTMLHeadingElement>(null);
  const { busy, msg, setMsg, run } = useAction(nearbyError);
  // New results: move to them, so a screen reader hears they arrived.
  useEffect(() => { if (found) results.current?.focus(); }, [found]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\s*\d{5}(-?\d{4})?\s*$/.test(zip)) {
      setFound(null);
      setVaDown(false);
      setMsg({ ok: false, text: nearbyError(new ApiError(400, "bad_zip")) });
      return;
    }
    void run(async () => {
      setFound(null);
      setVaDown(false);
      try {
        setFound(await memberApi.nearby(zip.trim()));
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return onEnd(err.code);
        if (err instanceof ApiError && (err.code === "va_off" || err.code === "va_unavailable")) setVaDown(true);
        throw err;
      }
    });
  };

  return (
    <>
      <h1>Help near you</h1>
      <p>Find Vet Centers and VA health care near a ZIP code. These are VA places, not part of WCF.</p>

      <form onSubmit={submit} className="stack" noValidate>
        <div className="field">
          <label htmlFor={`${id}-zip`}>ZIP code</label>
          <p className="hint" id={`${id}-zip-h`}>Yours, or anywhere you want to look. We use it for this search only and don&rsquo;t keep it.</p>
          <div className="field-row">
            <input id={`${id}-zip`} className="zip" name="zip" type="text" inputMode="numeric" autoComplete="off" maxLength={10} required
              aria-describedby={`${id}-zip-h`} value={zip} onChange={(e) => setZip(e.target.value)} />
            <button type="submit" className="btn-red" disabled={busy}>{busy ? "Looking…" : "Find places"}</button>
          </div>
        </div>
        <Message msg={msg} />
      </form>

      {vaDown && (
        <p className="notice-plain"><OutLink className="go" href={VA_FINDER}>Search VA&rsquo;s own location finder</OutLink></p>
      )}

      {found && (
        <>
          <h2 ref={results} tabIndex={-1} className="sr-only">Places near that ZIP code</h2>
          <PlaceList title="Vet Centers" places={found.vetCenters} radius={found.radiusMiles} what="Vet Centers"
            about="Free, private counseling for eligible veterans, service members (including Guard and Reserve) and their families, in a non-medical setting." />
          <PlaceList title="VA health care" places={found.health} radius={found.radiusMiles} what="VA health care places"
            about="VA medical centers and clinics." />
          <p className="small muted">
            From VA&rsquo;s facility directory. Distances are in a straight line from the middle of the ZIP code. Check hours with the
            place before you go, or see more on VA&rsquo;s location finder. <OutLink className="link-btn" href={VA_FINDER}>Open VA&rsquo;s location finder</OutLink>
          </p>
        </>
      )}

      <section className="panel" aria-labelledby={`${id}-call-h`}>
        <div className="panel-head"><h2 id={`${id}-call-h`}>Vet Center Call Center</h2></div>
        <p>
          Talk about your military experience or the move to life after it, and get connected to your nearest Vet Center.
          Free and confidential, day or night: <a href={`tel:${VET_CENTER_LINE.tel}`}>{VET_CENTER_LINE.show}</a>.
        </p>
      </section>
    </>
  );
}

function PlaceList({ title, about, places, radius, what }: { title: string; about: string; places: NearbyPlace[]; radius: number; what: string }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>{title}</h2></div>
      <p className="small">{about}</p>
      {places.length === 0
        ? <p className="empty">No {what} within {radius} miles. Try another ZIP code, or search on VA.gov. <OutLink className="go" href={VA_FINDER}>Search VA.gov</OutLink></p>
        : <ul className="places">{places.map((p, i) => <Place key={`${p.name}-${i}`} p={p} />)}</ul>}
    </section>
  );
}

const STATUS_TEXT: Record<NearbyPlace["status"], string> = {
  normal: "",
  limited: "VA says hours are limited right now.",
  notice: "VA has a notice for this place.",
  moved: "VA says this place is at a temporary location right now. Call before you go.",
  virtual: "VA says care here is by phone or video right now. Call before you go.",
};

function Place({ p }: { p: NearbyPlace }) {
  const where = p.address ? `${p.address.street}, ${p.address.city}, ${p.address.state} ${p.address.zip}`.trim() : null;
  return (
    <li>
      <h3>{p.name}</h3>
      {(p.label || p.miles !== null) && (
        <p className="small muted">{[p.label, p.miles !== null ? `about ${p.miles} mile${p.miles === 1 ? "" : "s"} away` : null].filter(Boolean).join(" · ")}</p>
      )}
      {p.status !== "normal" && (
        <p className="notice-plain small"><strong>{STATUS_TEXT[p.status]}</strong>{p.statusNote ? ` ${p.statusNote}` : ""}</p>
      )}
      {p.address && <p className="place-addr">{p.address.street}<br />{p.address.city}, {p.address.state} {p.address.zip}</p>}
      <p className="place-links">
        {p.phone && <a className="link-btn" href={`tel:+1${p.phone.replace(/ x\d+$/, "").replace(/\D/g, "")}`}>Call {p.phone}</a>}
        {where && <OutLink className="link-btn" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(where)}`} what="Google Maps, opens in a new tab">Directions</OutLink>}
        {p.website && <OutLink className="link-btn" href={p.website} what="VA.gov, opens in a new tab">Hours and services</OutLink>}
      </p>
    </li>
  );
}

function nearbyError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "bad_zip": return "Type a 5-digit ZIP code, like 33458.";
      case "unknown_zip": return "We couldn't find places for that ZIP code. It may be for PO boxes only. Try the ZIP code of the town nearby.";
      case "va_off": return "This search isn't switched on yet.";
      case "va_unavailable": return "VA's directory isn't answering right now. Try again in a few minutes.";
    }
  }
  return memberError(e);
}
