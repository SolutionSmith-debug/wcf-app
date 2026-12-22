import { useState } from "react";
import { api, errorText } from "../lib/api";
import type { AddressCheck, AddressVerdict } from "../lib/tools-types";

const SAYS: Record<AddressVerdict, string> = {
  match: "USPS delivers to this address as written.",
  corrected: "USPS delivers here, but writes the address a little differently. Use USPS's version on the envelope. If the record is wrong, fix it in Salesforce.",
  missing_unit: "USPS says this building needs an apartment or suite number. Check with them before mailing.",
  bad_unit: "USPS doesn't know that apartment or suite number. Check with them before mailing.",
  not_found: "USPS can't match this address. Check with them before mailing.",
};

/**
 * Check a ready-to-mail binder's address with USPS. Only the address goes to USPS (never a name). Nothing is saved:
 * staff fix the Contact in Salesforce if USPS's version is right and the record isn't.
 */
export function UspsCheck({ enrollmentId, name }: { enrollmentId: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<AddressCheck | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const check = async () => {
    setBusy(true);
    setErr(null);
    try {
      setR(await api.checkAddress(enrollmentId));
    } catch (e) {
      setR(null);
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="usps">
      <button type="button" className="link-btn" onClick={() => void check()} disabled={busy}>
        {busy ? "Checking with USPS…" : r ? "Check again with USPS" : "Check address with USPS"}<span className="sr-only">: {name}</span>
      </button>
      <div role="status">
        {r && (
          <div className={`usps-result${r.verdict === "match" ? " is-ok" : ""}`}>
            <p>{SAYS[r.verdict]}</p>
            {r.usps && r.verdict !== "match" && (
              <>
                <p className="usps-h">USPS&rsquo;s version</p>
                <address className="env">{r.usps.map((l, i) => <span key={i}>{l}<br /></span>)}</address>
              </>
            )}
            {r.notes.map((n) => <p key={n} className="hint">{n}</p>)}
          </div>
        )}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
    </div>
  );
}
