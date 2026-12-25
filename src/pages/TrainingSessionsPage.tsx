import { HandlerTrainingTabs } from "../components/HandlerTrainingTabs";
import { useFirst } from "../components/FirstRows";
import { PersonLink, Section } from "../components/Section";
import { ago, etTime } from "../lib/format";
import { onLink } from "../lib/router";
import { sessionOver, suitsText, type StaffSession } from "../lib/training-sessions";
import { sessionErrorText, sessionsApi } from "../lib/training-sessions-api";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";

/** One-on-one training for trainers: who is asking, what to write up, and what is coming up. */
export function TrainingSessionsPage() {
  const { data: d, err, retry } = useData(sessionsApi.list, "training-sessions", { text: sessionErrorText });
  const all = d?.sessions ?? [], set = all.filter((s) => s.status === "Scheduled");
  const asked = all.filter((s) => s.status === "Asked").sort((a, b) => (a.askedOn ?? "").localeCompare(b.askedOn ?? "")), write = set.filter((s) => sessionOver(s));
  const ahead = set.filter((s) => !sessionOver(s)).sort((a, b) => (a.startsAt ?? "").localeCompare(b.startsAt ?? ""));
  return (
    <>
      <div className="page-head">
        <h1>One-on-one sessions</h1>
        <p className="fresh">A handler and their dog on Zoom with a trainer, then notes for that dog in the handler&rsquo;s account.</p>
      </div>
      <HandlerTrainingTabs on="sessions" />
      {err && <LoadError err={err} retry={retry} />}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <>
          <Section id="asked" title="Waiting for a time" count={asked.length} hint="Longest wait first.">
            {asked.length === 0 ? <p className="empty">Nobody is waiting.</p> : (
              <ul className="rows">{asked.map((s) => <Row key={s.id} s={s} act="Set a time" meta={`Asked ${ago(s.askedOn)}. ${suitsText(s.days, s.times)}.${s.newTime ? " Needs a different time than the one set." : ""}`} />)}</ul>
            )}
          </Section>
          <Section id="write" title="Notes to write" count={write.length} hint="These sessions are over. The handler sees that the notes are on the way.">
            {write.length === 0 ? <p className="empty">Nothing to write up.</p> : (
              <ul className="rows">{write.map((s) => <Row key={s.id} s={s} act="Write notes" meta={`${etTime(s.startsAt)}${s.trainer ? `, with ${s.trainer}` : ""}`} />)}</ul>
            )}
          </Section>
          <Section id="ahead" title="Coming up" count={ahead.length}>
            {ahead.length === 0 ? <p className="empty">No sessions are set.</p> : (
              <ul className="rows">{ahead.map((s) => <Row key={s.id} s={s} act="Open" meta={`${etTime(s.startsAt)}, ${s.minutes} minutes${s.trainer ? `, with ${s.trainer}` : ""}`} />)}</ul>
            )}
          </Section>
          <Finished rows={all.filter((s) => s.status === "Done")} />
        </>
      )}
    </>
  );
}

function Finished({ rows }: { rows: StaffSession[] }) {
  const { shown, more } = useFirst(rows, "finished sessions", 10);
  return (
    <Section id="done" title="Notes shared" count={rows.length} hint="Newest first, up to 100.">
      {rows.length === 0 ? <p className="empty">None yet.</p> : (
        <>
          <ul className="rows">{shown.map((s) => <Row key={s.id} s={s} act="Open" meta={`${etTime(s.startsAt)}${s.trainer ? `, with ${s.trainer}` : ""}. ${s.seenOn ? "The handler has read them." : "Not read yet."}`} />)}</ul>
          {more}
        </>
      )}
    </Section>
  );
}

function Row({ s, act, meta }: { s: StaffSession; act: string; meta: string }) {
  return (
    <li>
      <PersonLink id={s.personId} name={s.person} />
      <span>{[s.dog, s.topics.join(", ")].filter(Boolean).join(": ")}</span>
      <span className="row-meta">{meta}</span>
      <a className="btn-line rec" href={`/training/one-on-one/${s.id}`} onClick={onLink}>{act}<span className="sr-only"> for {s.person}{s.dog ? ` and ${s.dog}` : ""}</span></a>
    </li>
  );
}
