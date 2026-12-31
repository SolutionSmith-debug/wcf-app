import "../styles/person.css";
import { useMemo, useState } from "react";
import { ApiError, api, errorText } from "../lib/api";
import { shortDate, timeOfDay } from "../lib/format";
import { REMINDERS_MOST } from "../lib/invites";
import { STAGES, recentList, stageList, type StageKey } from "../lib/intake";
import { telHref } from "../lib/dog-tag";
import { useMyTrack } from "../lib/my-track";
import { onLink, restate } from "../lib/router";
import { standingWords } from "../lib/standing";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { useKeepPlace } from "../lib/useKeepPlace";
import type { IntakeData } from "../lib/types";
import { REVIEW_REASON } from "../components/AppAccount";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { Hit, PersonFind, PhoneHit } from "../components/PersonFind";
import { PersonLink, Section } from "../components/Section";

/**
 * Participants (Seth, Dec 31 2026: "People to participants"; the address stays /people): who is between the interest form and a class, each
 * person once. The search finds anyone, volunteers and donors too, so the page says so.
 */
export function PeoplePage({ stage }: { stage: StageKey | null }) {
  // Intake is the Resiliency track's work. Someone on another track finds people here, and anyone can approve a volunteer's or
  // donor's account (Seth, Dec 23 2026: "Any admin in the web app should be able to approve a donor account").
  const { track } = useMyTrack();
  const intakeToo = !track || track === "resiliency";
  const intake = useData(() => (intakeToo ? api.intake() : Promise.resolve(null)), "intake");
  const d = intake.data;

  return (
    <>
      <div className="page-head">
        <h1>Participants</h1>
        <p className="fresh">Find anyone WCF has a record for, volunteers and donors too{intakeToo && ", or see who is waiting for a class"}.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
      </div>

      <PersonFind id="q" label="Find a person" none="Try the start of the first or last name, or the email." titled>
        {(p, name, q) => (
          <>
            <PersonLink id={p.id} name={name} />
            <span className="row-meta">
              {p.phone && <><PhoneHit phone={p.phone} q={q} /> · </>}
              {p.email && (p.by === "email" ? <Hit text={p.email} q={q} /> : p.email)}{p.email && (p.place || p.status) && " · "}
              {[p.place, p.status && standingWords(p.status)].filter(Boolean).join(" · ")}
            </span>
          </>
        )}
      </PersonFind>

      <AccountsToApprove signupsOnly={!intakeToo} />
      {intakeToo && <ToCallList />}
      {intake.err && <LoadError err={intake.err} retry={intake.retry} />}
      {intakeToo && !d && !intake.err && <p className="empty">Loading…</p>}
      {d && <OnTheWay d={d} stage={stage} />}
      {d && <Recent d={d} />}
    </>
  );
}

/** Everyone between the interest form and a class. The step picked is in the address, so a link can open one. */
function OnTheWay({ d, stage }: { d: IntakeData; stage: StageKey | null }) {
  const { rows, counts, closed } = useMemo(() => stageList(d), [d]);
  // A step nobody is on has no button, unless it is the one the address asks for.
  const offered = counts.filter((c) => c.count > 0 || c.key === stage);
  const picked = offered.some((c) => c.key === stage) ? stage : null;
  const shown = picked ? rows.filter((r) => r.stage === picked) : rows;
  const said = (n: number, more: boolean) => `${n}${more ? "+" : ""}`;
  return (
    <Section id="waiting" title="On the way to a class" available={counts.length > 0} hint="Longest wait first, counted from the interest form.">
      {offered.length > 1 && (
        <Filter label="Show" wrap>
          <button type="button" className="chip" aria-pressed={!picked} onClick={() => restate("/people")}>Everyone ({said(rows.length, counts.some((c) => c.more))})</button>
          {offered.map((c) => (
            <button key={c.key} type="button" className="chip" aria-pressed={picked === c.key} onClick={() => restate(`/people?stage=${c.key}`)}>{c.label} ({said(c.count, c.more)})</button>
          ))}
        </Filter>
      )}
      {shown.length === 0 ? <p className="empty">No one right now.</p> : (
        <FirstRows key={picked ?? "all"} rows={shown} what="people">
          {(some) => (
            <ul className="rows stage-rows">
              {some.map((r) => {
                const s = STAGES.find((x) => x.key === r.stage)!;
                return (
                  <li key={r.personId + r.stage + r.name}>
                    <PersonLink id={r.personId || null} name={r.name} />
                    <span className="stage-wait">{r.days === null ? "No interest form date" : r.days <= 0 ? "Since today" : `${r.days} day${r.days === 1 ? "" : "s"}`}</span>
                    <span className="row-meta">{s.now}. Next: {s.next}.</span>
                    {r.possibleDuplicate && <span className="row-note"><span className="tag">Possible duplicate</span> Someone with the same name did the intake on another record.</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </FirstRows>
      )}
      {counts.some((c) => c.more) && <p className="hint">Only the {Math.max(...counts.map((c) => c.count))} longest waits of a step are listed.</p>}
      {closed.length > 0 && <p className="hint">Not shown, because your Salesforce access doesn&rsquo;t include them: {closed.join(", ")}.</p>}
    </Section>
  );
}

/** Interest forms and intakes that came in lately, folded: most of these people are in the list above already. */
function Recent({ d }: { d: IntakeData }) {
  const rows = useMemo(() => recentList(d), [d]);
  if (rows.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="recent">
      <details className="fold">
        <summary><h2 id="recent">New in the last {d.recentDays} days <span className="head-count">({rows.length})</span></h2></summary>
        <FirstRows rows={rows} what="people">
          {(some) => (
            <ul className="rows">
              {some.map((r) => (
                <li key={r.personId || r.name}>
                  <PersonLink id={r.personId || null} name={r.name} />
                  <span className="row-meta">{[r.form && `Interest form ${shortDate(r.form)}`, r.intake && `Intake done ${shortDate(r.intake)}`].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          )}
        </FirstRows>
      </details>
    </section>
  );
}

/**
 * Whoever had every daily reminder and still has no account (Seth, Dec 31 2026: "14 days, then staff call"). Everyone shows, because someone has
 * to act on each. Hidden when there is nobody.
 */
function ToCallList() {
  const { data, err: unread, reload } = useData(() => api.toCall(), "to-call", { keep: true, text: unreadText });
  const { list, used } = useKeepPlace<HTMLUListElement>(data);
  const [err, setErr] = useState<string | null>(null);
  if (!data && unread) return <p className="error" role="alert">Couldn&rsquo;t check who to call about their app account. {unread} <button type="button" className="link-btn" onClick={reload}>Try again</button></p>;
  if (!data || data.total === 0) return null;
  const called = (id: string, i: number) => {
    setErr(null);
    api.reminders(id, "called").then(() => { used(i); reload(); }).catch((e) => setErr(errorText(e)));
  };
  return (
    <Section id="to-call" title="Call them about their app account" count={data.total}
      hint={`These people were invited, got ${REMINDERS_MOST} reminders and still have no account. Call them, and send a new code from their page if they want one.`}>
      {err && <p className="error" role="alert">{err}</p>}
      <ul ref={list} className="rows">
        {data.rows.map((r, i) => (
          <li key={r.personId}>
            <PersonLink id={r.name ? r.personId : null} name={r.name ?? "A record you can't open"} />
            <span className="row-meta">Invited {shortDate(r.invited)}{r.name && !r.phone && !r.doNotContact && " · No phone number on file"}</span>
            {r.doNotContact && <span className="row-note">Marked do not contact in Salesforce. Don&rsquo;t call them.</span>}
            {r.name && (
              <div className="row-actions">
                {r.phone && <a className="link-btn" href={telHref(r.phone)}><span className="sr-only">Call {r.name}, </span>{r.phone}</a>}
                <button type="button" className="btn-line rec" onClick={() => called(r.personId, i)}>{r.doNotContact ? "Take off the list" : "Called"}<span className="sr-only">: {r.name}</span></button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {data.total > data.rows.length && <p className="hint">Showing the {data.rows.length} who have waited longest. The other {data.total - data.rows.length} show as these are done.</p>}
    </Section>
  );
}

/** Nothing to approve here: the account already exists, or the address is somebody else's. */
const SETTLED = ["has_account", "email_in_use"];

/** Where member accounts aren't switched on there is nobody to approve: that is not a list that couldn't be read. */
const unreadText = (e: unknown): string => (e instanceof ApiError && e.code === "not_set_up" ? "" : errorText(e));

/** Interest forms and sign-ups that couldn't be tied to one Contact safely, or only the sign-ups. Hidden when there are none. */
function AccountsToApprove({ signupsOnly }: { signupsOnly: boolean }) {
  const { data, err: unread, reload } = useData(() => api.accountReview(), "accounts", { keep: true, text: unreadText });
  const { list, used } = useKeepPlace<HTMLUListElement>(data);
  const [err, setErr] = useState<string | null>(null);
  const count = !data ? 0 : signupsOnly ? data.signups : data.count;
  // A list that couldn't be read says so: no panel at all would read as nobody waiting for an account.
  if (!data && unread) return <p className="error" role="alert">Couldn&rsquo;t check for accounts to approve. {unread} <button type="button" className="link-btn" onClick={reload}>Try again</button></p>;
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
