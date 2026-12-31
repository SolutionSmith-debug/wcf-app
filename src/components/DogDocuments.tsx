import "../styles/documents.css";
import { useState } from "react";
import type { StaffPaper } from "../lib/dog-health";
import { docApi, docErrorText } from "../lib/documents-api";
import type { DocList, DogRecord } from "../lib/documents";
import { shortDate, todayEt } from "../lib/format";
import { useData } from "../lib/useData";
import { AddDocuments, DocumentRows, TakenOff, useSaid, type OnList } from "./Documents";
import { FirstRows } from "./FirstRows";
import { LabLines } from "./LabLines";
import { LoadError } from "./LoadError";
import { JumpTo, Section } from "./Section";

/** The papers on one dog's page: the documents WCF keeps, what its handlers sent, and the shots and vet visits typed into Salesforce. */
export function DogDocuments({ id, name, papers }: { id: string; name: string; papers: StaffPaper[] }) {
  const { data, err, retry } = useData(() => docApi.list(id), `documents-${id}`, { text: docErrorText });
  const [changed, setChanged] = useState<DocList | null>(null), [said, say] = useSaid();
  const d = changed ?? data;
  const onList: OnList = (list, words) => { setChanged(list); say(words); };
  return (
    <>
      <Section id="documents" title="Documents" count={d?.documents.length} hint={`The same files as under Files on ${name} in Salesforce. Add, change or take one off in either place and it is the same in both.`}>
        {err && !d ? <LoadError err={err} retry={retry} /> : !d ? <p className="empty">Loading…</p> : (
          <>
            {said}
            {d.mayChange && <AddDocuments place={id} onList={onList} />}
            {d.documents.length ? <DocumentRows rows={d.documents} place={id} mayChange={d.mayChange} onList={onList} /> : <p className="empty">Nothing here yet.</p>}
          </>
        )}
      </Section>
      {d && <TakenOff rows={d.off} place={id} mayChange={d.mayChange} onList={onList} />}
      <Papers id={id} papers={papers} ours={d?.documents.map((x) => x.kind) ?? []} />
      {d && <OnRecord shots={d.shots} visits={d.visits} />}
    </>
  );
}

// ── what handlers sent ───────────────────────────────────────────────────────

const GROUPS: { id: string; title: string; kinds: string[] | null; none: string }[] = [
  { id: "labs", title: "Lab results", kinds: ["Lab result"], none: "No handler has sent a lab result yet." },
  { id: "shots", title: "Shots and licenses", kinds: ["Vaccination record", "License or registration"], none: "No handler has sent a shot record or a license yet." },
  { id: "travel", title: "Travel papers", kinds: ["Travel form"], none: "No handler has sent travel papers yet." },
  { id: "other", title: "Other records from handlers", kinds: null, none: "" },
];
function Papers({ id, papers, ours }: { id: string; papers: StaffPaper[]; ours: (string | null)[] }) {
  const named = GROUPS.flatMap((g) => g.kinds ?? []);
  return (
    <>
      {GROUPS.map((g) => {
        const rows = papers.filter((p) => (g.kinds ? g.kinds.includes(p.category) : !named.includes(p.category))), more = ours.filter((k) => k && g.kinds?.includes(k)).length;
        if (!g.kinds && !rows.length) return null;
        return (
          <Section key={g.id} id={g.id} title={g.title} count={rows.length} hint={g.id === "labs" ? "What the handler read from the paper, with the range printed on it." : "Sent by handlers."}>
            {rows.length === 0 ? <p className="empty">{g.none}</p> : <FirstRows rows={rows} what="records">{(shown) => <ul className="sent">{shown.map((p) => <Paper key={p.id} id={id} p={p} papers={rows} />)}</ul>}</FirstRows>}
            {more > 0 && <p className="row-actions"><span>{more === 1 ? "WCF keeps one of these too." : `WCF keeps ${more} of these too.`}</span><JumpTo id="documents" className="link-btn">See Documents</JumpTo></p>}
          </Section>
        );
      })}
    </>
  );
}

function Paper({ id, p, papers }: { id: string; p: StaffPaper; papers: StaffPaper[] }) {
  const title = p.dueFor ? `${p.category}: ${p.dueFor}` : p.category;
  return (
    <li>
      <p className="sent-head"><strong>{title}</strong>{p.date && ` · ${shortDate(p.date)}`}</p>
      <p className="sent-meta">{p.handlerName && `Sent by ${p.handlerName}`}{p.dueOn && ` · ${p.dueOn < todayEt() ? "was due" : "next due"} ${shortDate(p.dueOn)}`}</p>
      {p.note && <p className="sent-note">{p.note}</p>}
      {(p.docId || p.fileUrl) && (
        <div className="row-actions">
          {p.docId && <a className="link-btn" href={docApi.fileUrl(id, p.docId)} target="_blank" rel="noopener noreferrer">Open<span className="sr-only"> {title} (opens in a new tab)</span></a>}
          {p.fileUrl && <a className="link-btn" href={p.fileUrl} target="_blank" rel="noopener noreferrer">Open in Salesforce<span className="sr-only"> ({title}, opens in a new tab)</span></a>}
        </div>
      )}
      {p.category === "Lab result" && (p.tests.length > 0
        ? <LabLines lines={p.tests} date={p.date} papers={papers.map((x) => ({ date: x.date, lines: x.tests }))} whose="dog" caption={`Lab result${p.date ? `, ${shortDate(p.date)}` : ""}`} />
        : <p className="sent-meta">The results aren&rsquo;t filled in yet.</p>)}
    </li>
  );
}

// ── what Salesforce has typed in ─────────────────────────────────────────────

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Shots, dewormings and vet visits on the dog's Salesforce record. Read only: they are typed and changed there. */
function OnRecord({ shots, visits }: { shots: DogRecord[] | null; visits: DogRecord[] | null }) {
  const none = !shots && !visits;
  return (
    <Section id="on-record" title="Shots and vet visits on record" available={!none} closed="Your Salesforce access doesn&rsquo;t include these records."
      fold={[shots && count(shots.length, "shot or deworming", "shots and dewormings"), visits && count(visits.length, "vet visit", "vet visits")].filter(Boolean).join(", ") + ", typed into Salesforce."}>
      {shots && (shots.length ? <Records rows={shots} title="Shots and dewormings" first="What" on="Given" due="Due again" /> : <p className="empty">No shots are typed in yet.</p>)}
      {visits && (visits.length ? <Records rows={visits} title="Vet visits" first="Reason" on="Visit" due="Follow-up" /> : <p className="empty">No vet visits are typed in yet.</p>)}
      <p className="hint">These are changed on the dog&rsquo;s record in Salesforce.</p>
    </Section>
  );
}
const Records = ({ rows, title, first, on, due }: { rows: DogRecord[]; title: string; first: string; on: string; due: string }) => (
  <>
    <h3>{title}</h3>
    <FirstRows rows={rows} what="records">
      {(shown) => (
        <table className="dtable">
          <caption className="sr-only">{title}</caption>
          <thead><tr><th scope="col">{first}</th><th scope="col">{on}</th><th scope="col">{due}</th></tr></thead>
          <tbody>{shown.map((r) => <tr key={r.id}><td data-label={first}>{r.what ?? "Not recorded"}</td><td data-label={on}>{r.on ? shortDate(r.on) : "Not recorded"}</td><td data-label={due}>{r.due ? shortDate(r.due) : "Not recorded"}</td></tr>)}</tbody>
        </table>
      )}
    </FirstRows>
  </>
);
