import { useEffect, useRef, useState, type ReactNode } from "react";
import { FILE_TYPES, MAX_FILE, fileType, maxOf, type Answer, type Block, type Group, type Note, type Question } from "../lib/form";
import type { AppWindow, ApplicationView } from "../lib/types";
import { memberApi, memberError } from "./api";

/** The form's own text: **bold** and [links](https://…), and nothing else. */
export function Rich({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(/\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    out.push(text.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1]) out.push(<strong key={at}>{m[1]}</strong>);
    else if (/^(https:|mailto:|tel:)/.test(m[3])) {
      out.push(m[3].startsWith("https:")
        ? <a key={at} href={m[3]} target="_blank" rel="noopener">{m[2]}<span className="sr-only"> (opens in a new tab)</span></a>
        : <a key={at} href={m[3]}>{m[2]}</a>);
    } else out.push(m[2]);
  }
  out.push(text.slice(at));
  return <>{out}</>;
}

const Blocks = ({ body }: { body: Block[] }) => (
  <>
    {body.map((b, i) => {
      if ("p" in b) return <p key={i}><Rich text={b.p} /></p>;
      const items = "list" in b ? b.list : b.steps;
      const lines = items.map((x, k) => <li key={k}><Rich text={x} /></li>);
      return "list" in b ? <ul key={i}>{lines}</ul> : <ol key={i}>{lines}</ol>;
    })}
  </>
);

export function NoteBox({ note }: { note: Note }) {
  const inside = <>{note.title && <h2>{note.title}</h2>}<Blocks body={note.body} /></>;
  // Long agreements scroll in their own box, which a keyboard has to be able to reach.
  return note.legal ? <div className="legal-text" tabIndex={0} role="region" aria-label={note.title ?? "Agreement"}>{inside}</div> : <div className="form-note">{inside}</div>;
}

interface FieldProps { q: Question; id: string; value: Answer | undefined; error?: string; onChange: (v: Answer | undefined) => void; children?: ReactNode }

/** One question, with its hint and what's wrong with the answer, if anything. */
export function Field({ q, id, value, error, onChange, children }: FieldProps) {
  const described = [q.hint && `${id}-h`, error && `${id}-e`].filter(Boolean).join(" ") || undefined;
  const optional = !q.required && q.type !== "agree" && q.type !== "fixed" && !/optional/i.test(q.label);
  const label = <><Rich text={q.label} />{optional && <span className="opt"> (optional)</span>}</>;
  const extra = (
    <>
      {q.hint && <p className="hint" id={`${id}-h`}><Rich text={q.hint} /></p>}
      {error && <p className="field-error" id={`${id}-e`}><span aria-hidden="true">! </span>{error}</p>}
    </>
  );
  const common = { id, "aria-describedby": described, "aria-invalid": error ? true : undefined, "aria-required": q.required || undefined };
  const text = typeof value === "string" ? value : "";

  if (q.type === "choice" || q.type === "multi") {
    const many = q.type === "multi", picked = Array.isArray(value) ? (value as string[]) : [];
    return (
      <fieldset className="field" aria-describedby={described}>
        <legend>{label}</legend>
        {extra}
        <div className={many ? "radios many" : "radios"}>
          {(q.options ?? []).map((o, i) => {
            const on = many ? picked.includes(o.v) : value === o.v;
            return (
              <label key={o.v} className={on ? "on" : undefined}>
                <input type={many ? "checkbox" : "radio"} name={id} id={i === 0 ? id : undefined} checked={on} aria-invalid={error ? true : undefined}
                  onChange={() => onChange(many ? (on ? picked.filter((v) => v !== o.v) : [...picked, o.v]) : o.v)} />
                {o.l}
              </label>
            );
          })}
        </div>
        {!many && !q.required && text && <button type="button" className="link-btn clear" onClick={() => onChange(undefined)}>Clear my answer<span className="sr-only"> to {q.label}</span></button>}
      </fieldset>
    );
  }
  if (q.type === "agree") {
    return (
      <div className="field">
        <label className="check">
          <input type="checkbox" {...common} checked={value === true} onChange={(e) => onChange(e.target.checked ? true : undefined)} />
          <span><Rich text={q.label} /></span>
        </label>
        {extra}
      </div>
    );
  }
  const set = (v: string) => onChange(v === "" ? undefined : v);
  const input = { ...common, autoComplete: q.auto ?? "off", value: text };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {extra}
      {q.type === "long" ? <textarea {...input} rows={5} maxLength={maxOf(q)} onChange={(e) => set(e.target.value)} />
        : q.type === "select" ? (
          <select {...input} onChange={(e) => set(e.target.value)}>
            <option value="">Choose one</option>
            {(q.options ?? []).map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
          </select>
        ) : (
          <input {...input} type={q.type === "email" || q.type === "tel" || q.type === "date" ? q.type : "text"} inputMode={q.type === "int" ? "numeric" : undefined}
            max={undefined} maxLength={q.type === "date" ? undefined : q.type === "int" ? 6 : maxOf(q)} onChange={(e) => set(e.target.value)} />
        )}
      {children}
    </div>
  );
}

/** Questions that repeat, such as one set per dog. */
export function GroupField({ g, id, rows, errors, onChange }: { g: Group; id: string; rows: Record<string, string>[]; errors: Map<string, string>; onChange: (rows: Record<string, string>[]) => void }) {
  // There is always one set to fill in. It only counts once something is typed.
  const shown = rows.length ? rows : [{}];
  // The button that was pressed goes away with its set, so the keyboard moves to the set now in its place, or the one before it.
  const box = useRef<HTMLDivElement>(null);
  const [removed, setRemoved] = useState<{ n: number } | null>(null);
  useEffect(() => {
    if (!removed) return;
    const sets = box.current?.querySelectorAll<HTMLElement>("fieldset.group-row");
    sets?.[Math.min(removed.n, sets.length - 1)]?.focus();
  }, [removed]);
  return (
    <div className="stack group" ref={box}>
      {shown.map((row, n) => (
        <fieldset key={n} className="group-row" tabIndex={-1}>
          <legend>{g.label} {n + 1}</legend>
          {g.items.map((q) => (
            <Field key={q.key} q={q} id={`${id}.${n}.${q.key}`} value={row[q.key]} error={errors.get(`${g.key}.${n}.${q.key}`)}
              onChange={(v) => onChange(shown.map((r, k) => {
                if (k !== n) return r;
                const { [q.key]: _old, ...rest } = r;
                return typeof v === "string" ? { ...rest, [q.key]: v } : rest;
              }))} />
          ))}
          {shown.length > 1 && <button type="button" className="btn-line" onClick={() => { onChange(shown.filter((_, k) => k !== n)); setRemoved({ n }); }}>Remove {g.label.toLowerCase()} {n + 1}</button>}
        </fieldset>
      ))}
      {shown.length < g.max && <button type="button" className="btn-line" onClick={() => onChange([...shown, {}])}>{g.add}</button>}
    </div>
  );
}

const KIND: Record<string, string> = { pdf: "PDF", jpg: "JPG photo", png: "PNG picture", doc: "Word document", docx: "Word document" };
const ENDINGS: Record<string, string> = { pdf: ".pdf,application/pdf", jpg: ".jpg,.jpeg,image/jpeg", png: ".png,image/png", doc: ".doc", docx: ".docx" };
const size = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

/** A phone photo is often bigger than we can take, so it is made smaller here before it is sent. */
async function smaller(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file);
  let out = file;
  for (let side = 3600; out.size > MAX_FILE && side > 900; side *= 0.75) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    out = await new Promise<Blob>((done) => c.toBlob((b) => done(b ?? out), "image/jpeg", 0.88));
  }
  img.close();
  return out;
}

export function FileField({ q, id, have, error, send, onDone }: {
  q: Question; id: string; have: ApplicationView["files"][number] | undefined; error?: string;
  /** Waits its turn behind anything still being saved. */
  send: <T>(work: (w: AppWindow) => Promise<T>) => Promise<T>;
  onDone: (v: ApplicationView) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const kinds = FILE_TYPES[q.accept ?? "any"];
  const wrong = problem ?? error;

  const run = async (doing: string, work: () => Promise<ApplicationView | string>) => {
    setBusy(doing);
    setProblem(null);
    try {
      const r = await work();
      if (typeof r === "string") setProblem(r);
      else onDone(r);
    } catch (e) {
      setProblem(memberError(e));
    } finally {
      setBusy(null);
    }
  };
  const add = (file: File) => run("Adding your file…", async () => {
    let blob: Blob = file;
    if (blob.size > MAX_FILE) {
      const head = fileType(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
      if (head === "jpg" || head === "png") blob = await smaller(blob);
      if (blob.size > MAX_FILE) return "That file is too big. Use one under 4.5 MB. A photo of the page, or a PDF saved at a smaller size, usually works.";
    }
    const type = fileType(new Uint8Array(await blob.arrayBuffer()));
    if (!type || !kinds.includes(type)) return "We can't use that kind of file here. Check the kinds listed under the question.";
    return send((w) => memberApi.addFile(q.key, blob, w));
  });

  return (
    <div className="field file">
      <label htmlFor={id}><Rich text={q.label} />{!q.required && <span className="opt"> (optional)</span>}</label>
      {q.hint && <p className="hint"><Rich text={q.hint} /></p>}
      <p className="hint" id={`${id}-h`}>{[...new Set(kinds.map((k) => KIND[k]))].join(", ")}. Up to 4.5 MB.</p>
      {wrong && <p className="field-error" id={`${id}-e`} role={problem ? "alert" : undefined}><span aria-hidden="true">! </span>{wrong}</p>}
      <p role="status" className={have || busy ? "file-have" : "sr-only"}>{busy ?? (have ? `Added: ${KIND[have.type] ?? "file"}, ${size(have.size)}` : "")}</p>
      <input id={id} type="file" accept={kinds.map((k) => ENDINGS[k]).join(",")} disabled={busy !== null} aria-describedby={wrong ? `${id}-h ${id}-e` : `${id}-h`} aria-invalid={wrong ? true : undefined}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void add(f);
        }} />
      {have && !busy && <button type="button" className="link-btn clear" onClick={() => void run("Removing your file…", () => send((w) => memberApi.removeFile(q.key, w)))}>Remove this file<span className="sr-only">: {q.label}</span></button>}
    </div>
  );
}
