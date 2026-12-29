import { useEffect, useRef, useState } from "react";
import { ApiError, api, errorText } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { LoadError } from "./LoadError";
import { useData } from "../lib/useData";
import { UspsCheck } from "./UspsCheck";
import type { AfterCourseData, BinderRow, BindersData } from "../lib/types";
import { PersonLink, Section } from "./Section";

/**
 * Printed certificate binders on the Resiliency page: who still needs to give an address, which are ready to mail
 * (with the address they confirmed), and which went out lately. Marking one mailed can be undone for 30 days.
 */
export function Binders() {
  const { data: first, err, retry } = useData(() => api.binders(), "binders");
  const [d, setD] = useState<BindersData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (first) setD(first); }, [first]);
  useEffect(() => { if (msg) ref.current?.focus(); }, [msg]);

  const mark = async (r: BinderRow, status: "Mailed" | "Ready to Mail") => {
    setBusy(r.enrollmentId);
    setMsg(null);
    try {
      setD(await api.markBinder(r.enrollmentId, status));
      setMsg({ ok: true, text: status === "Mailed" ? `Saved: ${r.name}'s binder is marked mailed today.` : `Saved: ${r.name}'s binder is back on the list to mail.` });
    } catch (e) {
      setMsg({ ok: false, text: errorText(e) });
      if (e instanceof ApiError && e.code === "bad_state") api.binders().then(setD).catch(() => undefined);
    } finally {
      setBusy(null);
    }
  };

  const total = d ? d.needed.length + d.ready.length : undefined;
  return (
    <Section id="binders" title="Certificate binders to mail" count={total} available={!d || d.available}
      hint={d ? `Waiting for an address, ready to mail, and mailed in the last ${d.mailedDays} days.${d.asOf ? ` Updated ${timeOfDay(d.asOf)}.` : ""}` : undefined}>
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {msg && <p ref={ref} tabIndex={-1} className={msg.ok ? "notice-ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      {d && (
        <>
          <h3 className="sub-h">Ready to mail ({d.ready.length})</h3>
          {d.ready.length === 0 ? <p className="empty">Nothing to mail right now.</p> : (
            <ul className="rows">
              {d.ready.map((r) => (
                <li key={r.enrollmentId} className="binder-row">
                  <div>
                    <PersonLink id={r.personId} name={r.name} />
                    <span className="row-meta"> {[r.cohort, r.confirmedOn && `address confirmed ${shortDate(r.confirmedOn)}`].filter(Boolean).join(" · ")}</span>
                    {r.address.length > 0 ? <address className="env">{r.address.map((l, i) => <span key={i}>{l}<br /></span>)}</address> : <p className="empty">No address on the record.</p>}
                    {r.address.length > 0 && <UspsCheck enrollmentId={r.enrollmentId} name={r.name} />}
                  </div>
                  <button type="button" className="btn-line rec" disabled={busy !== null} onClick={() => void mark(r, "Mailed")}>
                    Mark mailed<span className="sr-only"> for {r.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <h3 className="sub-h">Waiting for an address ({d.needed.length})</h3>
          <p className="hint">They can confirm it on their certificate page in the app, or from the link in the certificate email.</p>
          {d.needed.length === 0 ? <p className="empty">No one is waiting.</p> : (
            <ul className="rows">
              {d.needed.map((r) => (
                <li key={r.enrollmentId}>
                  <PersonLink id={r.personId} name={r.name} />
                  <span className="row-meta">{[r.cohort, r.certificateOn && `certificate sent ${shortDate(r.certificateOn)}`, r.days !== null && `${r.days} day${r.days === 1 ? "" : "s"} waiting`].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          )}
          <h3 className="sub-h">Mailed lately ({d.mailed.length})</h3>
          {d.mailed.length === 0 ? <p className="empty">None in the last {d.mailedDays} days.</p> : (
            <ul className="rows">
              {d.mailed.map((r) => (
                <li key={r.enrollmentId}>
                  <PersonLink id={r.personId} name={r.name} />
                  <span className="row-meta">{[r.cohort, r.mailedOn && `mailed ${shortDate(r.mailedOn)}`].filter(Boolean).join(" · ")}</span>
                  <button type="button" className="link-btn" disabled={busy !== null} onClick={() => void mark(r, "Ready to Mail")}>
                    Undo<span className="sr-only">: {r.name}&rsquo;s binder was not mailed</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Section>
  );
}

const BINDER_TEXT: Record<string, string> = {
  "Address Needed": "Waiting for their address", "Ready to Mail": "Ready to mail", Mailed: "Mailed", "Not Needed": "Not needed",
};

/** On a person's page: their certificate and binder, and how each check-in compared with their start (category only, no scores). */
export function AfterCoursePanel({ personId }: { personId: string }) {
  const { data: d, err, retry } = useData<AfterCourseData>(() => api.afterCourse(personId), personId);
  // No retry means it was refused: someone who may not see this reads nothing about it, as when there is nothing to show.
  if (!d) return err && retry ? (
    <section className="panel" aria-labelledby="after-h">
      <div className="panel-head"><h2 id="after-h">After the course</h2></div>
      <LoadError err={err} retry={retry} />
    </section>
  ) : null;
  const cert = d.certificate.value;
  const rows = d.comparisons.rows;
  if (!cert?.certificateOn && rows.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="after-h">
      <div className="panel-head"><h2 id="after-h">After the course</h2></div>
      {cert?.certificateOn && (
        <dl className="facts">
          <div><dt>Certificate sent</dt><dd>{shortDate(cert.certificateOn)}</dd></div>
          {cert.binder && <div><dt>Printed binder</dt><dd>{BINDER_TEXT[cert.binder]}{cert.binder === "Mailed" && cert.mailedOn ? ` ${shortDate(cert.mailedOn)}` : ""}</dd></div>}
          {cert.cohort && <div><dt>Class</dt><dd>{cert.cohort}</dd></div>}
        </dl>
      )}
      {rows.length > 0 && (
        <>
          <h3 className="sub-h">Check-ins compared with their start</h3>
          <p className="hint">The category only. &ldquo;Reach out&rdquo; and &ldquo;Holding steady&rdquo; also open a check-in follow-up.</p>
          <ul className="rows">
            {rows.map((r, i) => (
              <li key={i}>
                <span className="step-label">{r.label}</span>
                <span className="row-meta">{[r.on && shortDate(r.on), r.result, r.emailedOn ? `email sent ${shortDate(r.emailedOn)}` : "no email sent"].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
