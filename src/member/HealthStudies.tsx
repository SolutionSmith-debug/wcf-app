import { useCallback, useState } from "react";
import { HEALTH_NOTE, HEALTH_SUBJECTS, PEPTIDE_NOTE, PUBMED_TERMS, STUDY_KINDS, studyUrl, type HealthStudy, type HealthSubject } from "../lib/health-studies";
import { memberApi } from "./api";
import { OutLink, fullDate, useMemberRead } from "./parts";

/**
 * "Health studies" on Community: PubMed's newest studies on a subject (A.J. and Seth, Dec 28 2026). They show by themselves, so the
 * page says before the list that nobody at WCF has read them. It never sums a study up or says what to make of it.
 */
export function HealthStudies({ onEnd }: { onEnd: (why: string) => void }) {
  const [subject, setSubject] = useState<HealthSubject>(HEALTH_SUBJECTS[0].key);
  return (
    <section aria-labelledby="studies-h">
      <h2 id="studies-h">Health studies</h2>
      <div className="notice-plain" role="note" aria-label="Before you read">
        {HEALTH_NOTE.map((p) => <p key={p}>{p}</p>)}
      </div>
      <div className="chips" role="group" aria-label="Choose a subject">
        {HEALTH_SUBJECTS.map((s) => <button key={s.key} type="button" className="chip" aria-pressed={s.key === subject} onClick={() => setSubject(s.key)}>{s.label}</button>)}
      </div>
      {subject === "peptides" && <p className="notice-plain">{PEPTIDE_NOTE}</p>}
      <Studies key={subject} subject={subject} onEnd={onEnd} />
      <p className="hint">From PubMed, National Library of Medicine. <OutLink className="link-btn" href={PUBMED_TERMS}>PubMed&rsquo;s disclaimer and copyright notice</OutLink></p>
    </section>
  );
}

function Studies({ subject, onEnd }: { subject: HealthSubject; onEnd: (why: string) => void }) {
  const { data, problem, retry } = useMemberRead(useCallback(() => memberApi.healthStudies(subject), [subject]), onEnd);
  if (problem) return <p className="error" role="alert">We can&rsquo;t get the list from PubMed right now. <button type="button" className="link-btn" onClick={retry}>Try again</button></p>;
  if (!data) return <p className="empty" role="status">Loading…</p>;
  if (data.studies.length === 0) return <p className="empty">PubMed has nothing new on this right now.</p>;
  return <ul className="rows health-studies">{data.studies.map((s) => <Study key={s.id} s={s} />)}</ul>;
}

const Study = ({ s }: { s: HealthStudy }) => (
  <li>
    <strong>{s.title}</strong>
    {s.kind && <span className="tag">{STUDY_KINDS[s.kind]}</span>}
    <span className="row-meta">{[s.journal, s.added && `added ${fullDate(s.added)}`].filter(Boolean).join(", ")}</span>
    <OutLink className="link-btn" href={studyUrl(s.id)}>Read it on PubMed<span className="sr-only">: {s.title}</span></OutLink>
  </li>
);
