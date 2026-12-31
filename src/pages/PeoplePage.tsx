import "../styles/person.css";
import { useMemo, useState } from "react";
import { ApiError, api, errorText } from "../lib/api";
import { telHref } from "../lib/dog-tag";
import { shortDate, timeOfDay, todayEt } from "../lib/format";
import { REMINDERS_MOST } from "../lib/invites";
import { useMyTrack } from "../lib/my-track";
import {
  ACCOUNTS, ACCOUNT_WORDS, CLOSED, RECENT_DAYS, STAGES, peoplePath, pick, recentList, rowWords, seats, withSteps, type Narrowed, type ParticipantsData,
} from "../lib/participants";
import { onLink, restate } from "../lib/router";
import { standingWords } from "../lib/standing";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { useKeepPlace } from "../lib/useKeepPlace";
import { REVIEW_REASON } from "../components/AppAccount";
import { Filter } from "../components/Filter";
import { FirstRows } from "../components/FirstRows";
import { InviteMany, type Invitable } from "../components/InviteMany";
import { Hit, PersonFind, PhoneHit } from "../components/PersonFind";
import { PersonLink, Section } from "../components/Section";

/**
 * Participants (Seth, Dec 31 2026: "People to participants", then "We also need to be able to see all participants in the Participants tab"; the
 * address stays /people): everyone who is or was in a program, each person once. The search finds anyone, volunteers and donors too, so the
 * page says so.
 */
export function PeoplePage(by: Narrowed) {
  // The list is the Resiliency track's work and leadership's. Someone on another track finds people here, and anyone can approve a volunteer's
  // or donor's account (Seth, Dec 23 2026: "Any admin in the web app should be able to approve a donor account").
  const { track } = useMyTrack();
  const listToo = !track || track === "resiliency";
  const list = useData(() => (listToo ? api.participants() : Promise.resolve(null)), "participants");
  const d = list.data;

  return (
    <>
      <div className="page-head">
        <h1>Participants</h1>
        <p className="fresh">Find anyone WCF has a record for, volunteers and donors too{listToo && ", or see every participant and where they stand"}.{d && <> Updated {timeOfDay(d.asOf)}.</>}</p>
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

      <AccountsToApprove signupsOnly={!listToo} />
      {listToo && <ToCallList />}
      {list.err && <LoadError err={list.err} retry={list.retry} />}
      {listToo && !d && !list.err && <p className="empty">Loading…</p>}
      {d && <Everyone d={d} reload={list.reload} {...by} />}
      {d && <Recent d={d} />}
    </>
  );
}

/** Everyone in a program, each once. What it is narrowed to is in the address, so a link can open the people of one step, one class or without an account. */
function Everyone({ d, reload, stage, account, cohort }: { d: ParticipantsData; reload: () => void } & Narrowed) {
  const today = todayEt();
  const all = useMemo(() => withSteps(d.people, today), [d, today]);
  const by = { stage, account: d.accounts ? account : null, cohort };
  const shown = pick(all, by), className = cohort && all.flatMap((p) => seats(p)).find((c) => c.id?.slice(0, 15) === cohort.slice(0, 15))?.name;
  // Each number says how many that button would leave. A choice nobody is in has no button, unless it is the one the address asks for.
  const steps = STAGES.map((s) => ({ ...s, n: pick(all, { ...by, stage: s.key }).length })).filter((s) => s.n > 0 || s.key === stage);
  const accounts = ACCOUNTS.map((a) => ({ ...a, n: pick(all, { ...by, account: a.key }).length })).filter((a) => a.n > 0 || a.key === account);
  const go = (to: Partial<Narrowed>) => () => restate(peoplePath({ ...by, ...to }));
  const waits = STAGES.some((s) => s.key === stage && s.wait);
  // Who the invitation is for, as the list stood when it was opened. The filters and the list step aside until it's done.
  const [inviting, setInviting] = useState<Invitable[] | null>(null);
  if (inviting) return (
    <Section id="everyone" title="Invite to the app">
      <InviteMany list={inviting} onDone={(some) => { setInviting(null); if (some) reload(); }} />
    </Section>
  );
  return (
    <Section id="everyone" title="All participants" count={all.length}
      hint="Each person once: anyone who has or had an interest form, a class, a check-in, a service dog application or a placed dog. Volunteers and donors are found with the search above.">
      {cohort && <p>Only people in {className || "one class"}. <button type="button" className="link-btn" onClick={go({ cohort: null })}>Show every class</button></p>}
      <Filter label="Where they are" wrap>
        <button type="button" className="chip" aria-pressed={!stage} onClick={go({ stage: null })}>Everyone ({pick(all, { ...by, stage: null }).length})</button>
        {steps.map((s) => <button key={s.key} type="button" className="chip" aria-pressed={stage === s.key} onClick={go({ stage: s.key })}>{s.label} ({s.n})</button>)}
      </Filter>
      {d.accounts && (
        <Filter label="App account" wrap>
          <button type="button" className="chip" aria-pressed={!account} onClick={go({ account: null })}>Any ({pick(all, { ...by, account: null }).length})</button>
          {accounts.map((a) => <button key={a.key} type="button" className="chip" aria-pressed={account === a.key} onClick={go({ account: a.key })}>{a.label} ({a.n})</button>)}
        </Filter>
      )}
      {account === "none" && by.account && shown.length > 0 && (
        <p><button type="button" className="btn-red" onClick={() => setInviting(shown.map((r) => ({ id: r.personId, name: r.name, note: STAGES.find((s) => s.key === r.stage)!.label })))}>Invite {shown.length === 1 ? "this person" : `these ${shown.length} people`} to the app</button></p>
      )}
      <p className="hint">{waits ? "Longest wait first, counted from the interest form." : "In order of first name."}</p>
      {shown.length === 0 ? <p className="empty">No one right now.</p> : (
        <FirstRows key={peoplePath(by)} rows={shown} what="people">
          {(some) => (
            <ul className="rows stage-rows">
              {some.map((r) => {
                const next = STAGES.find((s) => s.key === r.stage)?.next;
                return (
                  <li key={r.personId}>
                    <PersonLink id={r.personId} name={r.name} />
                    {next && <span className="stage-wait">{r.days === null ? "No interest form date" : r.days === 0 ? "Since today" : `${r.days} day${r.days === 1 ? "" : "s"}`}</span>}
                    <span className="row-meta">{rowWords(r)}{next && ` Next: ${next}.`}</span>
                    {d.accounts && <span className="row-meta">{ACCOUNT_WORDS[r.account]}</span>}
                    {r.possibleDuplicate && <span className="row-note"><span className="tag">Possible duplicate</span> Someone with the same name did the intake on another record.</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </FirstRows>
      )}
      {d.more && <p className="hint">There are more people than this list holds. Find anyone who isn&rsquo;t here with the search above.</p>}
      {d.closed.length > 0 && <p className="hint">Not shown, because your Salesforce access doesn&rsquo;t include them: {d.closed.map((k) => CLOSED[k]).join(", ")}. Someone with nothing else on file isn&rsquo;t in this list.</p>}
    </Section>
  );
}

/** Interest forms and intakes that came in lately, folded: all of these people are in the list above already. */
function Recent({ d }: { d: ParticipantsData }) {
  const today = todayEt();
  const rows = useMemo(() => recentList(withSteps(d.people, today), today), [d, today]);
  if (rows.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="recent">
      <details className="fold">
        <summary><h2 id="recent">New in the last {RECENT_DAYS} days <span className="head-count">({rows.length})</span></h2></summary>
        <FirstRows rows={rows} what="people">
          {(some) => (
            <ul className="rows">
              {some.map((r) => (
                <li key={r.personId}>
                  <PersonLink id={r.personId} name={r.name} />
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
