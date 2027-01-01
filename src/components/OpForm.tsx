import { useId, useState, type FormEvent } from "react";
import { refusalText } from "../lib/refusals";
import { etInput, fromEtInput } from "../lib/format";
import { announce } from "../lib/announce";

/** One field of a small form. time fields are typed in Eastern time and sent as UTC. unticks: check boxes that were a yes to these words, so new words clear them. */
export type Field =
  | { name: string; label: string; kind: "text" | "url" | "email"; max: number; hint?: string; required?: boolean; unticks?: string[]; /** Offered while typing. Anything else can be typed too. */ list?: string[] }
  | { name: string; label: string; kind: "area"; max: number; rows?: number; hint?: string; required?: boolean; unticks?: string[] }
  | { name: string; label: string; kind: "date" | "time"; hint?: string; required?: boolean }
  | { name: string; label: string; kind: "number"; min: number; max: number; step?: number; hint?: string; required?: boolean }
  | { name: string; label: string; kind: "select"; options: readonly (string | { value: string; label: string })[]; hint?: string; required?: boolean }
  | { name: string; label: string; kind: "check"; hint?: string }
  | { name: string; label: string; kind: "pick"; options: { value: string; label: string }[]; hint?: string; required?: boolean };

type Value = string | boolean | string[];

function startValue(f: Field, v: unknown): Value {
  if (f.kind === "check") return v === true;
  if (f.kind === "pick") return Array.isArray(v) ? v.map(String) : [];
  if (v === null || v === undefined) return "";
  if (f.kind === "time") return etInput(String(v));
  return String(v);
}

function sendValue(f: Field, v: Value): unknown {
  if (f.kind === "check") return v === true;
  if (f.kind === "pick") return v;
  const s = String(v).trim();
  if (!s) return null;
  if (f.kind === "time") return fromEtInput(s);
  if (f.kind === "number") return Number(s);
  return s;
}

/**
 * A small form for one operation. Empty fields are sent as null (which clears them). fixed is sent as is (record ids).
 * The answer goes to onDone; a refusal is shown in plain words.
 */
export function OpForm<T>(props: {
  fields: Field[];
  /** Starting values by field name (a record from the server will do). */
  initial?: object;
  fixed?: Record<string, unknown>;
  submit: string;
  run: (body: Record<string, unknown>) => Promise<T>;
  onDone?: (answer: T) => void;
  done?: string;
  /** Only send fields that changed from initial. */
  changedOnly?: boolean;
  disabled?: boolean;
  red?: boolean;
  /** Fields and button on one line (one short field). */
  inline?: boolean;
  /** How to word a refusal (refusalText by default). */
  text?: (e: unknown) => string;
  /** What to say before anything is sent, when the boxes don't add up together (one of two is needed). */
  check?: (body: Record<string, unknown>) => string | null;
  /** Empties the boxes after a save, for a form used again and again: one answer is never left standing for the next person. */
  fresh?: boolean;
}) {
  const base = useId();
  const init = (props.initial ?? {}) as Record<string, unknown>;
  const start = (): Record<string, Value> => Object.fromEntries(props.fields.map((f) => [f.name, startValue(f, init[f.name])]));
  const [vals, setVals] = useState<Record<string, Value>>(start);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: string, v: Value) => {
    const f = props.fields.find((x) => x.name === k), unticks = f && "unticks" in f ? f.unticks : undefined;
    setVals((x) => ({ ...x, ...Object.fromEntries((unticks ?? []).map((t) => [t, false])), [k]: v }));
  };

  const go = async (e: FormEvent) => {
    e.preventDefault();
    const missing = props.fields.find((f) => f.kind !== "check" && "required" in f && f.required && (Array.isArray(vals[f.name]) ? !(vals[f.name] as string[]).length : !String(vals[f.name]).trim()));
    if (missing) {
      setMsg({ ok: false, text: `Fill in "${missing.label}".` });
      return;
    }
    const body: Record<string, unknown> = { ...props.fixed };
    for (const f of props.fields) {
      const v = sendValue(f, vals[f.name]);
      if (props.changedOnly && JSON.stringify(v) === JSON.stringify(sendValue(f, startValue(f, init[f.name])))) continue;
      if (f.kind === "time" && String(vals[f.name]).trim() && v === null) {
        setMsg({ ok: false, text: `"${f.label}" isn't a full date and time.` });
        return;
      }
      body[f.name] = v;
    }
    const wrong = props.check?.(body);
    if (wrong) {
      setMsg({ ok: false, text: wrong });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const r = await props.run(body);
      setMsg({ ok: true, text: props.done ?? "Saved." });
      if (props.fresh) setVals(start());
      announce(props.done ?? "Saved.");
      props.onDone?.(r);
    } catch (x) {
      setMsg({ ok: false, text: (props.text ?? refusalText)(x) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={props.inline ? "op-form inline" : "stack op-form"} onSubmit={go} noValidate>
      {props.fields.map((f, k) => {
        const id = `${base}-${k}`;
        const hint = f.hint ? `${id}-h` : undefined;
        const v = vals[f.name];
        if (f.kind === "check") {
          return (
            <div key={f.name}>
              <label className="check" htmlFor={id}>
                <input id={id} type="checkbox" checked={v === true} onChange={(e) => set(f.name, e.target.checked)} aria-describedby={hint} disabled={props.disabled} />
                <span>{f.label}</span>
              </label>
              {f.hint && <p className="hint" id={hint}>{f.hint}</p>}
            </div>
          );
        }
        if (f.kind === "pick") {
          const on = v as string[];
          return (
            <fieldset key={f.name} className="pick">
              <legend>{f.label}{f.required && <span className="sr-only"> (required)</span>}</legend>
              {f.hint && <p className="hint">{f.hint}</p>}
              {f.options.length === 0 && <p className="empty">Nobody to pick yet.</p>}
              {f.options.map((o, j) => (
                <label key={o.value} className="check" htmlFor={`${id}-${j}`}>
                  <input id={`${id}-${j}`} type="checkbox" checked={on.includes(o.value)} disabled={props.disabled}
                    onChange={(e) => set(f.name, e.target.checked ? [...on, o.value] : on.filter((x) => x !== o.value))} />
                  <span>{o.label}</span>
                </label>
              ))}
            </fieldset>
          );
        }
        const common = { id, value: String(v), disabled: props.disabled, "aria-describedby": hint, "aria-required": f.required || undefined };
        return (
          <div key={f.name} className="field">
            <label htmlFor={id}>{f.label}{f.required ? "" : <span className="opt"> (optional)</span>}{f.kind === "time" && <span className="opt"> (Eastern time)</span>}</label>
            {f.hint && <p className="hint" id={hint}>{f.hint}</p>}
            {f.kind === "area" ? <textarea {...common} rows={f.rows ?? 4} maxLength={f.max} onChange={(e) => set(f.name, e.target.value)} />
              : f.kind === "select" ? (
                <select {...common} onChange={(e) => set(f.name, e.target.value)}>
                  <option value="">Choose</option>
                  {f.options.map((o) => typeof o === "string" ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              )
              : f.kind === "number" ? <input {...common} type="number" inputMode="decimal" min={f.min} max={f.max} step={f.step ?? 1} onChange={(e) => set(f.name, e.target.value)} />
              : f.kind === "date" ? <input {...common} type="date" onChange={(e) => set(f.name, e.target.value)} />
              : f.kind === "time" ? <input {...common} type="datetime-local" onChange={(e) => set(f.name, e.target.value)} />
              : <input {...common} type={f.kind === "url" ? "url" : f.kind === "email" ? "email" : "text"} maxLength={"max" in f ? f.max : undefined} list={"list" in f && f.list?.length ? `${id}-l` : undefined} onChange={(e) => set(f.name, e.target.value)} />}
            {"list" in f && f.list && f.list.length > 0 && <datalist id={`${id}-l`}>{f.list.map((x) => <option key={x} value={x} />)}</datalist>}
          </div>
        );
      })}
      {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
      <button type="submit" className={props.red ? "btn-red" : "btn-line"} disabled={busy || props.disabled}>{props.submit}</button>
    </form>
  );
}

/** A single button that runs one operation, with its answer or refusal beside it. */
export function OpButton<T>(props: { label: string; run: () => Promise<T>; onDone?: (answer: T) => void; done?: string; red?: boolean; disabled?: boolean; confirm?: string; /** How to word a refusal (refusalText by default). */ text?: (e: unknown) => string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const go = async () => {
    if (props.confirm && !asking) {
      setAsking(true);
      return;
    }
    setAsking(false);
    setBusy(true);
    setMsg(null);
    try {
      const r = await props.run();
      setMsg({ ok: true, text: props.done ?? "Done." });
      announce(props.done ?? "Done.");
      props.onDone?.(r);
    } catch (x) {
      setMsg({ ok: false, text: (props.text ?? refusalText)(x) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="op-btn">
      {asking && <p className="small" role="status">{props.confirm}</p>}
      <div className="row-actions">
        <button type="button" className={props.red ? "btn-red" : "btn-line"} onClick={go} disabled={busy || props.disabled}>{asking ? `Yes, ${props.label.charAt(0).toLowerCase()}${props.label.slice(1)}` : props.label}</button>
        {asking && <button type="button" className="btn-line" onClick={() => setAsking(false)}>Cancel</button>}
      </div>
      {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.text}</p>}
    </div>
  );
}
