import { useId, type RefObject } from "react";
import { SIGNATURE_MAX, cleanSignature } from "../../lib/volunteer-hours";

/** The name staff sign with. One for the whole Volunteers page, so a name typed once stays while they work. */
export interface Signing { name: string; set: (name: string) => void; own: boolean }

/**
 * The signature block (Seth, Dec 24 2026): a person's own sign-in has their name filled in; community relations share one
 * sign-in, so whoever is using it types theirs. missing: they pressed the button without a name.
 */
export function Signature({ s, missing, input }: { s: Signing; missing: boolean; input?: RefObject<HTMLInputElement | null> }) {
  const id = useId();
  return (
    <div className="field sign">
      <label htmlFor={id}>Signature</label>
      <input ref={input} id={id} className="sign-name" value={s.name} maxLength={SIGNATURE_MAX} autoComplete="off" spellCheck={false} aria-invalid={(missing && !cleanSignature(s.name)) || undefined} aria-describedby={`${id}-h`}
        onChange={(e) => s.set(e.target.value)} />
      <span className="hint" id={`${id}-h`}>{s.own ? "Your name, from your sign-in." : "Type your own first and last name."} It is printed on the volunteer&rsquo;s certificate.</span>
    </div>
  );
}
