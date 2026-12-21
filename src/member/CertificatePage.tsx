import { useEffect, useId, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../legal/content";
import { onLink } from "../lib/router";
import type { BinderAddress, MemberCertificate } from "../lib/types";
import { memberApi, memberError } from "./api";
import { Message, fullDate, useAction, useMemberRead } from "./parts";

/** States, DC, territories and military mail: the same list Salesforce accepts. */
const STATES: [string, string][] = [
  ["AL", "Alabama"], ["AK", "Alaska"], ["AZ", "Arizona"], ["AR", "Arkansas"], ["CA", "California"], ["CO", "Colorado"],
  ["CT", "Connecticut"], ["DE", "Delaware"], ["DC", "District of Columbia"], ["FL", "Florida"], ["GA", "Georgia"], ["HI", "Hawaii"],
  ["ID", "Idaho"], ["IL", "Illinois"], ["IN", "Indiana"], ["IA", "Iowa"], ["KS", "Kansas"], ["KY", "Kentucky"], ["LA", "Louisiana"],
  ["ME", "Maine"], ["MD", "Maryland"], ["MA", "Massachusetts"], ["MI", "Michigan"], ["MN", "Minnesota"], ["MS", "Mississippi"],
  ["MO", "Missouri"], ["MT", "Montana"], ["NE", "Nebraska"], ["NV", "Nevada"], ["NH", "New Hampshire"], ["NJ", "New Jersey"],
  ["NM", "New Mexico"], ["NY", "New York"], ["NC", "North Carolina"], ["ND", "North Dakota"], ["OH", "Ohio"], ["OK", "Oklahoma"],
  ["OR", "Oregon"], ["PA", "Pennsylvania"], ["RI", "Rhode Island"], ["SC", "South Carolina"], ["SD", "South Dakota"],
  ["TN", "Tennessee"], ["TX", "Texas"], ["UT", "Utah"], ["VT", "Vermont"], ["VA", "Virginia"], ["WA", "Washington"],
  ["WV", "West Virginia"], ["WI", "Wisconsin"], ["WY", "Wyoming"], ["PR", "Puerto Rico"], ["GU", "Guam"],
  ["VI", "U.S. Virgin Islands"], ["AS", "American Samoa"], ["MP", "Northern Mariana Islands"],
  ["AA", "Armed Forces Americas (AA)"], ["AE", "Armed Forces Europe (AE)"], ["AP", "Armed Forces Pacific (AP)"],
];

/**
 * "Your certificate": the Certificate of Recognition once WCF has issued it, to look at and download as a PDF, and the
 * mailing address for the printed binder (this replaces the address page the certificate email links to).
 */
export function CertificatePage({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.certificate, onEnd);
  const [data, setData] = useState<MemberCertificate | null>(null);
  useEffect(() => { if (r.data) setData(r.data); }, [r.data]);
  const c = data?.certificate;
  return (
    <>
      <h1>Your certificate</h1>
      {!data && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "off" && <p className="notice-plain">Your account is ready. Your certificate will show here once you finish the course.</p>}
      {r.problem === "down" && (
        <p className="error" role="alert">We can&rsquo;t show your certificate right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {data && !c && (
        <>
          <p className="notice-plain">Your Certificate of Recognition will be here once you finish the course and WCF sends it to you.</p>
          <p><a href="/member/class" onClick={onLink}>See your class</a></p>
        </>
      )}
      {c && (
        <>
          <figure className="cert" aria-label="Certificate of Recognition">
            <span className="cert-corner" aria-hidden="true" />
            <img src="/certificate/lockup-dark.jpg" alt="Warriors Choice Foundation" width="573" height="360" className="cert-logo" />
            <p className="cert-title">Certificate of Recognition</p>
            <p className="cert-sub">WCF Resiliency Program</p>
            <p className="cert-to">This certificate is proudly presented to</p>
            <p className="cert-name">{c.name}</p>
            <span className="cert-rule" aria-hidden="true" />
            <p className="cert-body">for completing the Warriors Choice Foundation Resiliency Program with <strong>{c.cohort}</strong>.</p>
            <p className="cert-quote">&ldquo;We walk with you, NOT for you.&rdquo;</p>
            {c.completedOn && <p className="cert-date">Completed {fullDate(c.completedOn)}</p>}
          </figure>
          <p>
            <a className="btn-red" href="/api/member/certificate.pdf" download="WCF-Certificate-of-Recognition.pdf">
              Download your certificate<span className="sr-only"> (PDF)</span>
            </a>
          </p>
          <p className="hint">A PDF you can print or keep. It&rsquo;s the same certificate WCF emailed you.</p>
        </>
      )}
      {c && data?.binder && <Binder b={data.binder} onSaved={setData} />}
    </>
  );
}

function Binder({ b, onSaved }: { b: NonNullable<MemberCertificate["binder"]>; onSaved: (d: MemberCertificate) => void }) {
  const [editing, setEditing] = useState(b.status === "needed");
  const a = useAction(memberError);
  const save = (addr: BinderAddress) => void a.run(async () => {
    onSaved(await memberApi.binderAddress(addr));
    setEditing(false);
  }, "Thank you. Your address is saved, and your binder will be mailed there.");

  return (
    <section className="panel" aria-labelledby="binder-h">
      <div className="panel-head"><h2 id="binder-h">Your printed binder</h2></div>
      {b.status === "mailed" ? (
        <>
          <p>WCF mailed your printed binder{b.mailedOn ? ` on ${fullDate(b.mailedOn)}` : ""}.</p>
          <p className="hint">If it hasn&rsquo;t arrived within two weeks, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
        </>
      ) : (
        <>
          <p>
            {b.status === "needed"
              ? "WCF is mailing you a printed binder with your certificate. Check the address below so it reaches you."
              : "We have your address, and your binder will be mailed soon."}
          </p>
          <Message msg={a.msg} />
          {!editing && b.address && (
            <>
              <address className="addr">
                {b.address.street}<br />
                {b.address.street2 && <>{b.address.street2}<br /></>}
                {b.address.city}, {b.address.region} {b.address.postal}
              </address>
              <button type="button" className="btn-line" onClick={() => { a.setMsg(null); setEditing(true); }}>Change the address</button>
            </>
          )}
          {editing && <AddressForm start={b.address} busy={a.busy} onSave={save} onCancel={b.status === "ready" ? () => setEditing(false) : undefined} />}
          <p className="hint after">This updates the mailing address WCF has for you. Only U.S. addresses, including military mail.</p>
        </>
      )}
    </section>
  );
}

function AddressForm({ start, busy, onSave, onCancel }: { start: BinderAddress | null; busy: boolean; onSave: (a: BinderAddress) => void; onCancel?: () => void }) {
  const id = useId();
  const [v, setV] = useState<BinderAddress>(start ?? { street: "", street2: "", city: "", region: "", postal: "" });
  const set = (k: keyof BinderAddress) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(v);
  };
  return (
    <form className="stack" onSubmit={submit} aria-label="Mailing address for your binder">
      <div className="field">
        <label htmlFor={`${id}-s`}>Street address</label>
        <input id={`${id}-s`} name="address-line1" autoComplete="address-line1" required maxLength={120} value={v.street} onChange={set("street")} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-s2`}>Apartment, suite or unit <span className="muted">(if any)</span></label>
        <input id={`${id}-s2`} name="address-line2" autoComplete="address-line2" maxLength={120} value={v.street2} onChange={set("street2")} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-c`}>City</label>
        <input id={`${id}-c`} name="address-level2" autoComplete="address-level2" required maxLength={120} value={v.city} onChange={set("city")} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-r`}>State</label>
        <select id={`${id}-r`} name="address-level1" autoComplete="address-level1" required value={v.region} onChange={set("region")}>
          <option value="">Choose a state</option>
          {STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${id}-z`}>ZIP code</label>
        <input id={`${id}-z`} className="zip" name="postal-code" autoComplete="postal-code" inputMode="numeric" required maxLength={10} value={v.postal} onChange={set("postal")} />
      </div>
      <div className="after">
        <button type="submit" className="btn-red" disabled={busy}>Save address</button>
        {onCancel && <button type="button" className="link-btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
