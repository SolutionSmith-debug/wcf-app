import { useState } from "react";
import { api } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { navigate } from "../lib/router";
import { useData } from "../lib/useData";
import type { Block, PersonRow } from "../lib/types";
import { PersonLink, Section } from "../components/Section";

/** People & Intake: find anyone, and see where new people are between the interest form and a cohort. */
export function PeoplePage({ q }: { q: string }) {
  const [text, setText] = useState(q);
  const intake = useData(() => api.intake(), "intake");
  const found = useData(() => (q.length >= 2 ? api.people(q) : Promise.resolve(null)), `q:${q}`);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    navigate(t ? `/people?q=${encodeURIComponent(t)}` : "/people");
  };
  const d = intake.data;

  return (
    <>
      <div className="page-head">
        <h1>People &amp; Intake</h1>
        <p className="fresh">From the interest form to a cohort.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
      </div>

      <form className="search" role="search" onSubmit={submit}>
        <label htmlFor="q">Find a person</label>
        <div className="search-row">
          <input id="q" type="search" value={text} maxLength={80} autoComplete="off" placeholder="Name, email or phone" onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn-line">Search</button>
        </div>
      </form>

      {q.length >= 2 && (
        <Section id="results" title={`Results for "${q}"`} count={found.data?.people.length}>
          {found.err && <p className="error" role="alert">{found.err}</p>}
          {!found.data && !found.err && <p className="empty">Searching…</p>}
          {found.data && found.data.people.length === 0 && <p className="empty">No one found. Try part of the name, or the email.</p>}
          {found.data && found.data.people.length > 0 && (
            <ul className="rows">
              {found.data.people.map((p) => (
                <li key={p.id}>
                  <PersonLink id={p.id} name={p.name} />
                  <span className="row-meta">{[p.email, p.place, p.status].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          )}
          {found.data && found.data.people.length === 25 && <p className="hint">Showing the first 25. Add more of the name to narrow it down.</p>}
        </Section>
      )}

      {intake.err && <p className="error" role="alert">{intake.err}</p>}
      {!d && !intake.err && <p className="empty">Loading…</p>}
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

function PeopleList({ id, title, b, when, hint }: { id: string; title: string; b: Block<PersonRow>; when: string; hint?: string }) {
  return (
    <Section id={id} title={title} count={b.count} available={b.available} hint={hint}>
      {b.rows.length === 0 ? <p className="empty">No one right now.</p> : (
        <ul className="rows">
          {b.rows.map((r) => (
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
    </Section>
  );
}
