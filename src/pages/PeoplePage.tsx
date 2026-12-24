import { useState } from "react";
import { errorText } from "../lib/api";
import { api } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { useMyTrack } from "../lib/my-track";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { useKeepPlace } from "../lib/useKeepPlace";
import type { Block, PersonRow } from "../lib/types";
import { REVIEW_REASON } from "../components/AppAccount";
import { FirstRows } from "../components/FirstRows";
import { Hit, PersonFind, PhoneHit } from "../components/PersonFind";
import { PersonLink, Section } from "../components/Section";

/** People & Intake: find anyone, and see where new people are between the interest form and a cohort. */
export function PeoplePage() {
  // Intake is the Resiliency track's work. Someone on another track finds people here, and anyone can approve a volunteer's or
  // donor's account (Seth, Dec 23 2026: "Any admin in the web app should be able to approve a donor account").
  const { track } = useMyTrack();
  const intakeToo = !track || track === "resiliency";
  const intake = useData(() => (intakeToo ? api.intake() : Promise.resolve(null)), "intake");

  const d = intake.data;

  return (
    <>
      <div className="page-head">
        <h1>{intakeToo ? <>People &amp; Intake</> : "People"}</h1>
        <p className="fresh">{intakeToo ? "From the interest form to a cohort." : "Find anyone WCF has a record for."}{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
      </div>

      <PersonFind id="q" label="Find a person" none="Try the start of the first or last name, or the email." titled>
        {(p, name, q) => (
          <>
            <PersonLink id={p.id} name={name} />
            <span className="row-meta">
              {p.phone && <><PhoneHit phone={p.phone} q={q} /> · </>}
              {p.email && (p.by === "email" ? <Hit text={p.email} q={q} /> : p.email)}{p.email && (p.place || p.status) && " · "}
              {[p.place, p.status].filter(Boolean).join(" · ")}
            </span>
          </>
        )}
      </PersonFind>

      <AccountsToApprove signupsOnly={!intakeToo} />
      {intake.err && <p className="error" role="alert">{intake.err}</p>}
      {intakeToo && !d && !intake.err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <PeopleList id="invited" title="Invited to intake, not done yet" b={d.invited} when="Interest form" hint="Oldest first. These people filled the interest form but haven't taken the intake check-in." />
          <PeopleList id="interest" title={`New interest forms, last ${d.recentDays} days`} b={d.newInterest} when="Form" />
          <PeopleList id="intake" title={`Intake completed, last ${d.recentDays} days`} b={d.newIntake} when="Completed" />
          <PeopleList id="awaiting" title="Waiting for a cohort" b={d.awaitingCohort} when="Interest form" hint="Oldest first." />
        </>
      )}
    </>
  );
}

/** Nothing to approve here: the account already exists, or the address is somebody else's. */
const SETTLED = ["has_account", "email_in_use"];

/** Interest forms and sign-ups that couldn't be tied to one Contact safely, or only the sign-ups. Hidden when there are none. */
function AccountsToApprove({ signupsOnly }: { signupsOnly: boolean }) {
  const { data, reload } = useData(() => api.accountReview(), "accounts", { keep: true });
  const { list, used } = useKeepPlace<HTMLUListElement>(data);
  const [err, setErr] = useState<string | null>(null);
  const count = !data ? 0 : signupsOnly ? data.signups : data.count;
  if (!data || count === 0) return null;
  const rows = data.rows.filter((r) => !signupsOnly || r.from === "signup");
  const close = (id: string, i: number) => {
    setErr(null);
    api.closeReview(id).then(() => { used(i); reload(); }).catch((e) => setErr(errorText(e)));
  };
  return (
    <Section id="accounts" title="Accounts to approve" count={count}
      hint="These people couldn't be matched to one record safely, so they have no account yet. Open the record, check it's the right person, and approve the account there.">
      {err && <p className="error" role="alert">{err}</p>}
      <ul ref={list} className="rows">
        {rows.map((r, i) => (
          <li key={r.id}>
            <PersonLink id={r.name ? r.personId : null} name={r.name ?? "A record you can't open"} />
            <span className="row-meta">{r.from === "signup" ? "Signed up" : "Form"} {shortDate(r.at)}{r.typedName && <> as {r.typedName}</>}</span>
            <span className="row-note">{REVIEW_REASON[r.reason] ?? r.reason}</span>
            <div className="row-actions">
              {r.name && !SETTLED.includes(r.reason) && <a className="btn-line rec" href={`/person/${r.personId}`} onClick={onLink}>Check and approve<span className="sr-only"> {r.typedName ?? r.name}</span></a>}
              <button type="button" className="btn-line rec" onClick={() => close(r.id, i)}>No account needed<span className="sr-only"> for {r.typedName ?? r.name ?? "this record"}</span></button>
            </div>
          </li>
        ))}
      </ul>
      {count > rows.length && <p className="hint">Showing the oldest {rows.length}.</p>}
    </Section>
  );
}

function PeopleList({ id, title, b, when, hint }: { id: string; title: string; b: Block<PersonRow>; when: string; hint?: string }) {
  return (
    <Section id={id} title={title} count={b.count} available={b.available} hint={hint}>
      {b.rows.length === 0 ? <p className="empty">No one right now.</p> : (
        <FirstRows rows={b.rows} what="people">
          {(shown) => (
            <ul className="rows">
              {shown.map((r) => (
                <li key={r.personId + r.date}>
                  <PersonLink id={r.personId || null} name={r.name} />
                  <span className="row-meta">
                    {when} {shortDate(r.date)}{r.days !== null && r.days > 0 && <> · {r.days} day{r.days === 1 ? "" : "s"} ago</>}
                  </span>
                  {r.possibleDuplicate && <span className="tag">Possible duplicate: same name did the intake on another record</span>}
                </li>
              ))}
            </ul>
          )}
        </FirstRows>
      )}
    </Section>
  );
}
