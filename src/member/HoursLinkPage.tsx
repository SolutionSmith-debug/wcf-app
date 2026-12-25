import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError } from "../lib/api";
import { CONTACT_EMAIL } from "../legal/links";
import { linkToken } from "../lib/volunteer-hours";
import { HoursBook } from "./Hours";
import { linkHours, type HoursSource } from "./hours-api";
import { MemberFrame } from "./parts";

const tokenNow = () => linkToken(location.hash);

/** A volunteer's own link: their hours and certificate without an account. Nothing else about them is here. */
export function HoursLinkPage() {
  const [token, setToken] = useState(tokenNow);
  const [ended, setEnded] = useState(false);
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    const read = () => { setToken(tokenNow()); setEnded(false); setName(null); };
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const from = useMemo<HoursSource>(() => {
    const s = linkHours(token);
    return { ...s, read: async () => {
      try {
        const h = await s.read();
        setName(h.firstName);
        return h;
      } catch (e) {
        if (e instanceof ApiError && (e.code === "bad_link" || e.code === "link_ended")) setEnded(true);
        throw e;
      }
    } };
  }, [token]);
  const onEnd = useCallback(() => setEnded(true), []);
  return (
    <MemberFrame title="Volunteer hours" narrow>
      <h1>Your volunteer hours</h1>
      {ended || !token ? (
        <p className="notice-plain" role="alert">This link doesn&rsquo;t work any more, or part of it is missing. Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and WCF will send you a new one.</p>
      ) : (
        <>
          {name && <p>Hello {name}. Thank you for helping WCF. This link is yours alone, so please don&rsquo;t pass it on.</p>}
          <HoursBook key={token} from={from} onEnd={onEnd} />
        </>
      )}
    </MemberFrame>
  );
}
