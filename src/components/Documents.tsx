import { useRef, useState, type ReactNode } from "react";
import { announce } from "../lib/announce";
import { ApiError } from "../lib/api";
import { docApi, docErrorText } from "../lib/documents-api";
import { DOC_ACCEPT, DOC_NAME_MAX, DOC_NOTE_MAX, MAX_FILE, kindsFor, nameFrom, opensHere, runsOut, sizeWords, typeWord, type DocDetails, type DocList, type DocVersion, type StaffDoc } from "../lib/documents";
import { shortDate, todayEt } from "../lib/format";
import { onLink } from "../lib/router";
import { PickFile } from "./events/PlanParts";
import { FirstRows } from "./FirstRows";
import { OpForm, type Field } from "./OpForm";
import { Section } from "./Section";

// The list of documents that one dog or one program has, and the forms to add, change and take off. The dog's page
// (DogDocuments.tsx) and the Documents page (DocumentsPage.tsx) both use it. The files are Salesforce Files (worker/documents.ts).

/** The answer to a change is the whole list of that dog or program. said: what to tell the person. */
export type OnList = (list: DocList, said: string) => void;

const detailFields = (place: string, name: boolean): Field[] => [
  ...(name ? [{ name: "name", label: "Name", kind: "text", max: DOC_NAME_MAX, required: true } satisfies Field] : []),
  { name: "kind", label: "What it is", kind: "select", options: kindsFor(place), required: true },
  { name: "on", label: "Date on the document", kind: "date" },
  { name: "until", label: "Good until", kind: "date", hint: "For a license, a shot record or an agreement that runs out." },
  { name: "note", label: "Note", kind: "text", max: DOC_NOTE_MAX },
];
const isPicture = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|heif)$/i.test(f.name);

/** Pick one file or several, say what they are, and they are added. place null: which dog is part of the form. */
export function AddDocuments({ place, dogs, onList }: { place: string | null; dogs?: { id: string; name: string }[]; onList: OnList }) {
  const [picked, setPicked] = useState<{ n: number; many: boolean; first: string } | null>(null);
  const [no, setNo] = useState("");
  const left = useRef<File[]>([]), added = useRef(0);
  const pick = (files: File[]) => {
    const big = files.filter((f) => f.size > MAX_FILE && !isPicture(f)), ok = files.filter((f) => !big.includes(f));
    setNo(big.length ? `${big.map((f) => f.name).join(", ")}: over 4.5 MB, so the app can't take ${big.length === 1 ? "it" : "them"}. Make ${big.length === 1 ? "it" : "them"} smaller, or add ${big.length === 1 ? "it" : "them"} in Salesforce.` : "");
    left.current = ok;
    added.current = 0;
    setPicked((was) => (ok.length ? { n: (was?.n ?? 0) + 1, many: ok.length > 1, first: ok[0].name } : null));
  };
  const run = async (b: Record<string, unknown>) => {
    const { dog, name, ...rest } = b as unknown as DocDetails & { dog?: string }, where = place ?? dog!;
    let list: DocList | null = null;
    const refused: string[] = [], tell = () => list && onList(list, added.current === 1 ? "1 document is added." : `${added.current} documents are added.`);
    // One by one. What is in stays in, so pressing again after trouble sends only the rest. A file the app can't take doesn't hold up the others.
    while (left.current.length) {
      const f = left.current[0];
      try {
        list = await docApi.add(where, { ...rest, name: picked!.many ? nameFrom(f.name) || "Document" : name }, f);
        added.current++;
      } catch (e) {
        if (!picked!.many || !(e instanceof ApiError) || !["bad_file", "too_big", "no_file", "bad_name"].includes(e.code)) { tell(); throw e; }
        refused.push(`${f.name}: ${docErrorText(e)}`);
      }
      left.current = left.current.slice(1);
    }
    setPicked(null);
    setNo(refused.join(" "));
    tell();
  };
  const wrong = (e: unknown) => `${picked?.many && left.current[0] ? `${left.current[0].name}: ` : ""}${docErrorText(e)}`;
  const files = left.current;
  return (
    <>
      {no && <p className="error" role="alert">{no}</p>}
      {!picked ? <p className="row-actions"><PickFile label="Add documents" accept={DOC_ACCEPT} many busy={false} onPick={pick} /></p> : (
        <div className="doc-form">
          <h3>{picked.many ? `Add ${files.length} documents` : "Add a document"}</h3>
          <p className="sent-meta">{files.map((f) => f.name).join(", ")}</p>
          {picked.many && <p className="hint">Each one gets its file&rsquo;s name. You can change a name afterwards. What you pick here goes on all of them.</p>}
          <OpForm key={picked.n} submit="Add" red text={wrong} run={run} initial={{ name: nameFrom(picked.first) }}
            fields={[...(place ? [] : [{ name: "dog", label: "Which dog", kind: "select", options: (dogs ?? []).map((d) => ({ value: d.id, label: d.name })), required: true } satisfies Field]), ...detailFields(place ?? "dogs", !picked.many)]} />
          <p className="row-actions"><button type="button" className="link-btn" onClick={() => { left.current = []; setPicked(null); }}>Cancel</button></p>
        </div>
      )}
    </>
  );
}

const Open = ({ place, d, v, children }: { place: string; d: StaffDoc; v?: DocVersion; children: ReactNode }) => (
  <a className="link-btn" href={docApi.fileUrl(place, d.doc, v?.version)} target="_blank" rel="noopener noreferrer">{children}<span className="sr-only"> {d.name}{v && v.addedAt ? `, the version from ${shortDate(v.addedAt)}` : ""} (opens in a new tab)</span></a>
);
const added = (v: DocVersion): string => [`${typeWord(v.type)}${v.size === null ? "" : `, ${sizeWords(v.size)}`}`, v.addedAt && `added ${shortDate(v.addedAt)}${v.addedBy ? ` by ${v.addedBy}` : ""}`].filter(Boolean).join(" · ");

function Row({ d, place, dogLink, mayChange, today, onList }: { d: StaffDoc; place: string; dogLink: boolean; mayChange: boolean; today: string; onList: OnList }) {
  const [step, setStep] = useState<"edit" | "off" | "earlier" | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const flip = (s: typeof step) => { setErr(""); setStep(step === s ? null : s); };
  const tap = async (work: Promise<DocList>, said: string) => {
    setBusy(true);
    setErr("");
    try {
      onList(await work, said);
      setStep(null);
    } catch (e) {
      setErr(docErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  const out = runsOut(d.until, today), may = mayChange && !d.under;
  return (
    <li>
      <div className="doc-head">
        <p className="sent-head"><strong>{d.name}</strong>{d.kind && <> <span className="tag">{d.kind}</span></>}{out && <> <span className={out === "out" ? "tag tag-overdue" : "tag"}>{out === "out" ? "Ran out" : "Runs out soon"}</span></>}</p>
        {dogLink && d.dogId && <a className="go" href={`/service-dog/dogs/${d.dogId}#documents`} onClick={onLink}>{d.dogName ?? "The dog"}</a>}
      </div>
      {(d.on || d.until) && <p className="sent-meta">{[d.on && `Dated ${shortDate(d.on)}`, d.until && `Good until ${shortDate(d.until)}`].filter(Boolean).join(" · ")}</p>}
      <p className="sent-meta">{added(d)}</p>
      {d.under && <p className="sent-meta">It is on this dog&rsquo;s {d.under.toLowerCase()} record in Salesforce, and changed there.</p>}
      {d.note && <p className="sent-note">{d.note}</p>}
      <div className="row-actions">
        {opensHere(d) && <Open place={place} d={d}>Open</Open>}
        {(!opensHere(d) || d.under) && d.fileUrl && <a className="link-btn" href={d.fileUrl} target="_blank" rel="noopener noreferrer">Open in Salesforce<span className="sr-only"> ({d.name}, opens in a new tab)</span></a>}
        {may && <button type="button" className="link-btn" aria-expanded={step === "edit"} disabled={busy} onClick={() => flip("edit")}>Change<span className="sr-only"> {d.name}</span></button>}
        {may && <PickFile label={busy ? "Saving…" : "Add a newer version"} what={d.name} accept={DOC_ACCEPT} busy={busy} onPick={(l) => void tap(docApi.newer(place, d.doc, d.seen, l[0]), `The newer version of ${d.name} is in. The earlier one is kept.`)} />}
        {d.earlier.length > 0 && <button type="button" className="link-btn" aria-expanded={step === "earlier"} onClick={() => flip("earlier")}>Earlier versions ({d.earlier.length})<span className="sr-only"> of {d.name}</span></button>}
        {may && step !== "off" && <button type="button" className="link-btn" disabled={busy} onClick={() => flip("off")}>Take off<span className="sr-only"> {d.name}</span></button>}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {step === "off" && (
        <>
          <p className="hint">{d.dogId ? "It comes off this dog here and in Salesforce." : "It comes off this list."} The file is kept, and you can put it back.</p>
          <div className="row-actions">
            <button type="button" className="btn-stop" disabled={busy} onClick={() => void tap(docApi.off(place, d.doc), `${d.name} is taken off. You can put it back under Taken off.`)}>Yes, take it off</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setStep(null)}>Keep it</button>
          </div>
        </>
      )}
      {step === "earlier" && <ul className="doc-old" aria-label={`Earlier versions of ${d.name}`}>{d.earlier.map((v) => <li key={v.version}><span>{added(v)}</span>{opensHere(v) && <Open place={place} d={d} v={v}>Open</Open>}</li>)}</ul>}
      {step === "edit" && (
        <div className="doc-form">
          <OpForm fields={detailFields(place, true)} initial={d} submit="Save" text={docErrorText} run={(b) => docApi.save(place, d.doc, d.seen, b as unknown as DocDetails)} onDone={(l) => { setStep(null); onList(l, "Saved."); }} />
          <p className="row-actions"><button type="button" className="link-btn" onClick={() => setStep(null)}>Cancel</button></p>
        </div>
      )}
    </li>
  );
}

/** The documents themselves. place null: every dog's, each with its own dog. */
export function DocumentRows({ rows, place, mayChange, onList }: { rows: StaffDoc[]; place: string | null; mayChange: boolean; onList: OnList }) {
  const today = todayEt();
  return <FirstRows rows={rows} what="documents">{(shown) => <ul className="sent">{shown.map((d) => <Row key={`${d.doc}-${d.dogId}`} d={d} place={place ?? d.dogId!} dogLink={!place} mayChange={mayChange} today={today} onList={onList} />)}</ul>}</FirstRows>;
}

/** What was taken off, folded shut. Nothing shows when there is none. */
export function TakenOff({ rows, place, mayChange, onList }: { rows: StaffDoc[]; place: string | null; mayChange: boolean; onList: OnList }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  if (!rows.length) return null;
  const back = async (d: StaffDoc) => {
    setBusy(true);
    setErr("");
    try {
      onList(await docApi.back(place ?? d.dogId!, d.doc), `${d.name} is back.`);
    } catch (e) {
      setErr(docErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section id="taken-off" title="Taken off" count={rows.length} fold="The files are kept, and can be put back.">
      {err && <p className="error" role="alert">{err}</p>}
      <FirstRows rows={rows} what="documents">
        {(shown) => (
          <ul className="sent">
            {shown.map((d) => (
              <li key={`${d.doc}-${d.dogId}`}>
                <p className="sent-head"><strong>{d.name}</strong>{!place && d.dogName && ` · ${d.dogName}`}</p>
                <p className="sent-meta">{d.offAt ? `Taken off ${shortDate(d.offAt)}${d.offBy ? ` by ${d.offBy}` : ""}` : "Taken off in Salesforce"}</p>
                <div className="row-actions">
                  {opensHere(d) && <Open place={place ?? d.dogId!} d={d}>Open</Open>}
                  {mayChange && <button type="button" className="link-btn" disabled={busy} onClick={() => void back(d)}>Put it back<span className="sr-only">: {d.name}</span></button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </FirstRows>
    </Section>
  );
}

/** What just happened, on the page and for a screen reader. */
export function useSaid(): [ReactNode, (text: string) => void] {
  const [said, setSaid] = useState("");
  return [said && <p className="notice-ok">{said}</p>, (text) => { setSaid(text); announce(text); }];
}
