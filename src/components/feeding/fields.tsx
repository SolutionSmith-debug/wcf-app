import { useId, useState, type ReactNode } from "react";
import { ApiError } from "../../lib/api";
import { FEEDING_NO, inLimit, isFeedingNo, limitWords, type Limit } from "../../lib/feeding";

/** Why a change was refused, or what `other` says about any other trouble. */
export const feedingError = (other: (e: unknown) => string) => (e: unknown): string =>
  (e instanceof ApiError && isFeedingNo(e.code) ? FEEDING_NO[e.code] : e instanceof ApiError && e.code === "bad_details" ? "Check the days and numbers you typed, then try again." : other(e));

/** What is in each box, as typed. A question answered yes or no holds "yes" or "no". */
export type Typed = Record<string, string>;
export const asTyped = (x: object): Typed => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v === null || v === undefined ? "" : v === true ? "yes" : v === false ? "no" : String(v)]));
/** A number as typed, commas and all. "" is null; anything else that isn't a number is NaN. */
export function typedNumber(s: string): number | null {
  const t = s.trim().replace(/,(?=\d{3}\b)/g, "");
  return t === "" ? null : /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
}
export const yesNo = (s: string): boolean | null => (s === "yes" ? true : s === "no" ? false : null);
/** The time on this person's own clock, "16:05". */
export const clockNow = (): string => { const d = new Date(), two = (n: number) => String(n).padStart(2, "0"); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const orNull = (s: string): string | null => s.trim() || null;

/** Every number box of a form: what they hold (null for one that is empty or wrong) and what is wrong with each. */
export function numbersIn<K extends string>(v: Typed, limits: Record<K, Limit>): { n: Record<K, number | null>; wrong: Typed } {
  const n = {} as Record<K, number | null>, wrong: Typed = {};
  for (const k of Object.keys(limits) as K[]) {
    const x = typedNumber(v[k] ?? ""), ok = x === null || inLimit(x, limits[k]);
    n[k] = ok ? x : null;
    if (!ok) wrong[k] = Number.isNaN(x) ? "Use numbers only." : limitWords(limits[k]);
  }
  return { n, wrong };
}

export interface Form { v: Typed; id: string; set: (k: string, to: string) => void; wrong: Typed; check: (w: Typed) => boolean }
/** A form's boxes. check() shows what is wrong beside each box, moves to the first, and says whether all is well. */
export function useForm(first: Typed): Form {
  const id = useId();
  const [v, setV] = useState(first), [wrong, setWrong] = useState<Typed>({});
  return {
    v, id, wrong,
    set: (k, to) => { setV((x) => ({ ...x, [k]: to })); if (wrong[k]) setWrong(({ [k]: _, ...rest }) => rest); },
    check: (w) => {
      setWrong(w);
      const first = Object.keys(w)[0];
      if (first) requestAnimationFrame(() => {
        const box = document.getElementById(`${id}-${first}`), folded = box?.closest("details");
        if (folded) folded.open = true;   // a box in a folded part can't be moved to
        box?.focus();
      });
      return !first;
    },
  };
}

function Box({ f, k, label, hint, wide, children }: { f: Form; k: string; label: ReactNode; hint?: ReactNode; wide?: boolean; children: (p: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }) {
  const id = `${f.id}-${k}`, w = f.wrong[k];
  return (
    <div className={wide ? "field feed-wide" : "field"}>
      <label htmlFor={id}>{label}</label>
      {hint && <p className="hint" id={`${id}-h`}>{hint}</p>}
      {w && <p className="field-error" id={`${id}-e`}><span aria-hidden="true">! </span>{w}</p>}
      {children({ id, "aria-invalid": w ? true : undefined, "aria-describedby": [w && `${id}-e`, hint && `${id}-h`].filter(Boolean).join(" ") || undefined })}
    </div>
  );
}
interface One { f: Form; k: string; label: ReactNode; hint?: ReactNode; wide?: boolean }
export const Num = ({ whole, holder, ...p }: One & { whole?: boolean; holder?: string }) => (
  <Box {...p}>{(a) => <input {...a} type="text" inputMode={whole ? "numeric" : "decimal"} autoComplete="off" maxLength={14} placeholder={holder} value={p.f.v[p.k] ?? ""} onChange={(e) => p.f.set(p.k, e.target.value)} />}</Box>
);
export const Words = ({ max, area, ...p }: One & { max: number; area?: boolean }) => (
  <Box {...p}>{(a) => (area
    ? <textarea {...a} rows={2} maxLength={max} value={p.f.v[p.k] ?? ""} onChange={(e) => p.f.set(p.k, e.target.value)} />
    : <input {...a} type="text" autoComplete="off" maxLength={max} value={p.f.v[p.k] ?? ""} onChange={(e) => p.f.set(p.k, e.target.value)} />)}</Box>
);
export const Day = ({ min, max, optional, ...p }: One & { min: string; max: string; optional?: boolean }) => (
  <Box {...p}>{(a) => <input {...a} type="date" required={!optional} min={min} max={max} value={p.f.v[p.k] ?? ""} onChange={(e) => p.f.set(p.k, e.target.value)} />}</Box>
);
/** blank: what the empty choice says; null when one is always picked. */
export const Pick = ({ from, blank = "Not filled in", ...p }: One & { from: readonly (string | readonly [string, string])[]; blank?: string | null }) => (
  <Box {...p}>{(a) => (
    <select {...a} value={p.f.v[p.k] ?? ""} onChange={(e) => p.f.set(p.k, e.target.value)}>
      {blank !== null && <option value="">{blank}</option>}
      {from.map((o) => { const [value, text] = typeof o === "string" ? [o, o] : o; return <option key={value} value={value}>{text}</option>; })}
    </select>
  )}</Box>
);
/** One answer of a few, each with its circle. */
export function OneOf<K extends string>({ f, k, label, hint, from }: { f: Form; k: string; label: ReactNode; hint?: ReactNode; from: readonly (readonly [K, ReactNode])[] }) {
  const id = `${f.id}-${k}`, w = f.wrong[k];
  return (
    <fieldset className="field feed-wide" aria-describedby={[w && `${id}-e`, hint && `${id}-h`].filter(Boolean).join(" ") || undefined}>
      <legend>{label}</legend>
      {hint && <p className="hint" id={`${id}-h`}>{hint}</p>}
      {w && <p className="field-error" id={`${id}-e`}><span aria-hidden="true">! </span>{w}</p>}
      <div className="radios">
        {from.map(([x, words], i) => <label key={x}><input id={i ? undefined : id} type="radio" name={id} checked={f.v[k] === x} onChange={() => f.set(k, x)} />{words}</label>)}
      </div>
    </fieldset>
  );
}
export const YesNo = ({ yes = "Yes", no = "No", ...p }: { f: Form; k: string; label: ReactNode; hint?: ReactNode; yes?: string; no?: string }) => <OneOf {...p} from={[["yes", yes], ["no", no]] as const} />;
export const Time = ({ ...p }: One) => (
  <Box {...p}>{(a) => <input {...a} type="time" value={p.f.v[p.k] ?? ""} onChange={(e) => p.f.set(p.k, e.target.value)} />}</Box>
);
/** One box to tick. It holds "yes" or "". */
export function Tick({ f, k, label }: { f: Form; k: string; label: ReactNode }) {
  const id = `${f.id}-${k}`, w = f.wrong[k];
  return (
    <div className="field feed-wide">
      {w && <p className="field-error" id={`${id}-e`}><span aria-hidden="true">! </span>{w}</p>}
      <label className="check" htmlFor={id}><input id={id} type="checkbox" aria-invalid={w ? true : undefined} aria-describedby={w ? `${id}-e` : undefined} checked={f.v[k] === "yes"} onChange={(e) => f.set(k, e.target.checked ? "yes" : "")} /> {label}</label>
    </div>
  );
}

// ── how amounts read ─────────────────────────────────────────────────────────

export const n0 = (n: number): string => Math.round(n).toLocaleString("en-US");
export const n1 = (n: number): string => (Math.round(n * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });
export const kcal = (n: number | null): string => (n === null ? "Not worked out" : `${n0(n)} calories`);
/** An amount in its own unit: whole from 100, one place from 10, two below. */
export const few = (n: number): string => (n >= 100 ? n0(n) : n >= 10 ? n1(n) : (Math.round(n * 100) / 100).toLocaleString("en-US"));
export const pct = (n: number | null): string => (n === null ? "Not worked out" : `${n1(n * 100)}%`);

export const Fact = ({ label, children, sub }: { label: string; children: ReactNode; sub?: ReactNode }) => <div><dt>{label}</dt><dd>{children}{sub && <span className="feed-sub">{sub}</span>}</dd></div>;

export const BODY = Array.from({ length: 9 }, (_, i) => [String(i + 1), i === 0 ? "1 (very thin)" : i === 8 ? "9 (very heavy)" : String(i + 1)] as const);
