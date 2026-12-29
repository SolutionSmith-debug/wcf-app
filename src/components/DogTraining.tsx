import type { ReactNode } from "react";
import { api } from "../lib/api";
import type { DogEvaluation, DogTraining as Training } from "../lib/dog-training";
import { shortDate, todayEt } from "../lib/format";
import { minutesText } from "../lib/practice";
import { clock, measuredText, placeText, weatherText } from "../lib/training-weather";
import { useData } from "../lib/useData";
import { FirstRows } from "./FirstRows";
import { LinkCaution } from "./LinkCaution";
import { LoadError } from "./LoadError";
import { PersonLink, Section } from "./Section";

const NO_ACCESS = "Your Salesforce access doesn’t include this part.";
const sessionsText = (n: number) => `${n.toLocaleString("en-US")} session${n === 1 ? "" : "s"}`;
const until = (d: string | null) => d && `${d < todayEt() ? "ran out" : "good until"} ${shortDate(d)}`;
const dots = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(" · ");

/** A dog's training record on its staff page (Seth, Dec 28 2026). It loads by itself, so trouble here never blanks the rest of the page. */
export function DogTraining({ id, name }: { id: string; name: string }) {
  const { data: t, err, retry } = useData(() => api.dogTraining(id), `dog-training-${id}`);
  return (
    <Section id="training" title="Training record" hint={`Evaluations, training and everything handlers logged for ${name}.`}>
      {err ? <LoadError err={err} retry={retry} /> : !t ? <p className="empty">Loading…</p> : <Record t={t} />}
    </Section>
  );
}

function Record({ t }: { t: Training }) {
  const { logged } = t;
  return (
    <>
      <dl className="dog-facts">
        <div><dt>Training logged</dt><dd>{logged.sessions ? `${minutesText(logged.minutes)} in ${sessionsText(logged.sessions)}` : "None yet"}</dd></div>
        <div><dt>First logged</dt><dd>{logged.first ? shortDate(logged.first) : "None yet"}</dd></div>
        <div><dt>Last logged</dt><dd>{logged.last ? shortDate(logged.last) : "None yet"}</dd></div>
      </dl>

      <Part title="Evaluations" rows={t.evaluations} none="No evaluations on record.">
        {(rows) => <FirstRows rows={rows} what="evaluations">{(shown) => <ul className="sent">{shown.map((e) => <Evaluation key={e.id} e={e} />)}</ul>}</FirstRows>}
      </Part>

      <Part title="Training the dog has had" rows={t.courses} none="No training records yet.">
        {(rows) => (
          <FirstRows rows={rows} what="records">{(shown) => (
            <ul className="sent">
              {shown.map((c) => (
                <li key={c.id}>
                  <p className="sent-head"><strong>{c.kind ?? "Training"}</strong>{c.hours !== null && ` · ${c.hours.toLocaleString("en-US")} hour${c.hours === 1 ? "" : "s"}`}</p>
                  <p className="sent-meta">
                    {dots([c.startedOn && shortDate(c.startedOn), c.endedOn && shortDate(c.endedOn)].filter(Boolean).join(" to ") || "No dates recorded", c.earned && `Earned: ${c.earned}${c.earnedOn ? `, ${shortDate(c.earnedOn)}` : ""}`, until(c.until))}
                    <InSalesforce url={c.url} what={c.kind ?? "Training"} />
                  </p>
                </li>
              ))}
            </ul>
          )}</FirstRows>
        )}
      </Part>

      <Part title="Commands" rows={t.levels} none="No handler has set how a command is going yet.">
        {(rows) => (
          <>
            <p className="hint">How often the dog does each one when asked. It is the handler&rsquo;s word, not a trainer&rsquo;s sign-off.</p>
            <table className="dtable">
              <caption className="sr-only">Commands, as the handler set them</caption>
              <thead><tr><th scope="col">Command</th><th scope="col">When asked</th><th scope="col">Set</th></tr></thead>
              <tbody>{rows.map((l) => <tr key={l.skill}><td data-label="Command">{l.skill}</td><td data-label="When asked">{l.percent}%</td><td data-label="Set">{shortDate(l.on)}{l.handlerName && ` by ${l.handlerName}`}</td></tr>)}</tbody>
            </table>
          </>
        )}
      </Part>

      <Part title="Handler training passed" rows={t.handlers} none="Not with a handler right now.">
        {(rows) => (
          <ul className="sent">
            {rows.map((h) => (
              <li key={h.personId}>
                <p className="sent-head"><PersonLink id={h.personId} name={h.name} /></p>
                {h.modules.length === 0 ? <p className="sent-meta">No modules passed yet.</p>
                  : h.modules.map((m) => <p key={m.n}>Module {m.n}: {m.title}<span className="sent-meta">{m.passedOn && ` · passed ${shortDate(m.passedOn)}`}{m.signedOn && ` · signed ${shortDate(m.signedOn)}`}</span></p>)}
              </li>
            ))}
          </ul>
        )}
      </Part>

      <Part title="Training log" rows={t.sessions} none="No training has been logged for this dog.">
        {(rows) => (
          <>
            {logged.sessions > rows.length && <p className="hint">The newest {rows.length.toLocaleString("en-US")} of {sessionsText(logged.sessions)}.</p>}
            <FirstRows rows={rows} what="sessions" first={5}>{(shown) => (
              <ul className="sent">
                {shown.map((s) => (
                  <li key={s.id}>
                    <p className="sent-head"><strong>{shortDate(s.on)}, {minutesText(s.minutes)}</strong>{s.skills.length > 0 && `: ${s.skills.join(", ")}`}</p>
                    {s.note && <p className="sent-note">{s.note}</p>}
                    <p className="sent-meta">{dots(s.handlerName && `Logged by ${s.handlerName}`, s.where && `${clock(s.where.time)} at ${placeText(s.where)}`)}</p>
                    <LinkCaution text={`${s.note ?? ""}\n${s.where ? placeText(s.where) : ""}`} staff />
                    {s.where?.weather && <p className="sent-meta">{weatherText(s.where.weather)}. {measuredText(s.where.weather, s.where.zone)}.</p>}
                  </li>
                ))}
              </ul>
            )}</FirstRows>
          </>
        )}
      </Part>
    </>
  );
}

/** One part of the record. null = Salesforce doesn't share it with this person, which is never shown as "none". */
function Part<T>({ title, rows, none, children }: { title: string; rows: T[] | null; none: string; children: (rows: T[]) => ReactNode }) {
  return <><h3>{title}</h3>{rows === null ? <p className="empty">{NO_ACCESS}</p> : rows.length === 0 ? <p className="empty">{none}</p> : children(rows)}</>;
}

function Evaluation({ e }: { e: DogEvaluation }) {
  return (
    <li>
      <p className="sent-head"><strong>{e.kind ?? "Evaluation"}</strong> <span className="tag">{e.result ?? "No result recorded"}</span></p>
      <p className="sent-meta">{dots(e.on ? shortDate(e.on) : "No date recorded", e.test, until(e.until))}<InSalesforce url={e.url} what={e.kind ?? "Evaluation"} /></p>
      {e.conditions && <p className="sent-note">Conditions: {e.conditions}</p>}
      <LinkCaution text={e.conditions} staff />
    </li>
  );
}

const InSalesforce = ({ url, what }: { url: string | null; what: string }) => url && (
  <> · <a className="link-btn" href={url} target="_blank" rel="noopener noreferrer">Open in Salesforce<span className="sr-only"> ({what}, opens in a new tab)</span></a></>
);
