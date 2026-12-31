import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DogPhoto, memberDogPhoto } from "../components/DogPhoto";
import { Filter } from "../components/Filter";
import { DogHead } from "../components/DogHead";
import { CONTACT_EMAIL } from "../legal/links";
import { ApiError } from "../lib/api";
import { typedAmount } from "../lib/format";
import {
  DOCUMENT_CATEGORIES, DUE_FOR_MAX, DUE_MAX_YEARS, MAX_DOC_BYTES, MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, NOTE_MAX, RECEIPT_CATEGORIES, VENDOR_MAX,
  QUARTERS, addYears, expenseFile, expensePeriod, money, pickDog, pickedRef, renamed, uploadKeys, type DogPick, type DueReminder, type HandlerDog, type HandlerInfo, type HandlerUpload, type HandlerUploads, type ReceiptGuess,
} from "../lib/handler";
import { onLink } from "../lib/router";
import { memberApi, memberError } from "./api";
import { Message, longDay, useAction, useMemberRead } from "./parts";
import { DogName } from "./DogName";
import { DueReminders } from "./Reminders";
import { guessType, sendFile, sendMedia, shrinkPhoto } from "./upload";
import { BUSY_EVENT } from "./useStaySignedIn";

const todayEt = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const dayAfter = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const KIND_LABEL: Record<HandlerUpload["kind"], string> = { photo: "Training photo", video: "Training video", receipt: "Receipt", document: "Dog record" };
const sizeText = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

/** The three things a handler sends. Only the one picked shows its form. */
const CHOICES = {
  train: { label: "Send a photo or video", heading: "train-h" },
  receipt: { label: "Add a receipt", heading: "receipt-h" },
  record: { label: "Add a dog record", heading: "record-h" },
};
type Choice = keyof typeof CHOICES;

/** A link here can open a form: #train-h, #receipt-h, #record-h, or #record-h-2 for the second record that is due. */
function fromHash(hash: string): { choice: Choice; place: number } | null {
  const m = /^#(train|receipt|record)-h(?:-(\d{1,3}))?$/.exec(hash);
  return m ? { choice: m[1] as Choice, place: Number(m[2] ?? 0) } : null;
}

/**
 * "My dog": dog handlers send training photos and videos, dog expense receipts and dog records, and see what they sent.
 * Receipts are read on this device (no outside service) to fill in the date, amount, store and category, which the
 * handler checks before saving and can correct later.
 */
export function DogPage({ info, patch = false, food = false, onEnd, onChanged }: { info: HandlerInfo | null; patch?: boolean; food?: boolean; onEnd: (why: string) => void; onChanged?: (info: HandlerInfo) => void }) {
  if (!info) return <><h1>My dog</h1><p className="empty">Loading…</p></>;
  if (!info.handler) {
    return (
      <>
        <h1>My dog</h1>
        <p className="notice-plain">This page is for service dog handlers. It opens once your dog is placed with you. Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
      </>
    );
  }
  return <HandlerPages info={info} patch={patch} food={food} onEnd={onEnd} onChanged={onChanged} />;
}

function HandlerPages({ info, patch, food, onEnd, onChanged }: { info: HandlerInfo; patch: boolean; food: boolean; onEnd: (why: string) => void; onChanged?: (info: HandlerInfo) => void }) {
  const { dogs } = info;
  const mediaOpen = info.mediaOpen !== false;
  const r = useMemberRead(memberApi.uploads, onEnd);
  const [list, setList] = useState<HandlerUploads | null>(null);
  useEffect(() => { if (r.data) setList(r.data); }, [r.data]);
  const added = useCallback(() => {
    r.retry();
    // A new or fixed dog record can end or move a reminder; the menu's handler check carries them.
    if (onChanged) memberApi.handler().then(onChanged).catch(() => undefined);
  }, [r, onChanged]);
  const reload = () => { if (onChanged) memberApi.handler().then(onChanged).catch(() => undefined); };
  const [first] = useState(() => fromHash(location.hash));
  const [open, setOpen] = useState<Choice | null>(first?.choice ?? null);
  const [sending, setSending] = useState(false);
  // The record form starts over (n) for each reminder's button; what was typed stays when the form is only closed and opened.
  const [form, setForm] = useState<{ n: number; replaces: DueReminder | null }>(() => ({ n: 0, replaces: (first?.place && info.reminders?.[first.place - 1]) || null }));
  const [picks, setPicks] = useState(first ? 1 : 0);
  const show = (c: Choice | null, r: DueReminder | null = null) => {
    setOpen(c);
    if (c === "record" && (r || form.replaces)) setForm({ n: form.n + 1, replaces: r });
    setPicks((n) => n + 1);
  };
  // The form opens below the buttons, so move to it.
  useEffect(() => {
    const h = picks && open ? document.getElementById(CHOICES[open].heading) : null;
    h?.focus({ preventScroll: true });
    h?.scrollIntoView({ block: "start" });
  }, [picks]);
  // A photo or video on its way stays in view, whatever else is opened.
  const shown = (c: Choice) => open === c || (c === "train" && sending);
  return (
    <>
      <h1>My dog</h1>
      <div className="dog-photos">{dogs.map((d, i) => (
        <DogName key={i} dog={d} onSaved={(name) => { onChanged?.(renamed(info, d.ref, name)); r.retry(); }}>
          {(button) => <DogPhoto key={d.name} url={memberDogPhoto(d.ref)} name={d.name} has={d.photo} beside={button} onSaved={reload} />}
        </DogName>
      ))}</div>
      <p className="lede-sub">Send WCF your training photos and videos, dog expense receipts and dog records.</p>
      {patch && <p><a className="go" href="/member/dog-emergency" onClick={onLink}>Emergency patch, insurance and training record</a></p>}
      <p><a className="go" href="/member/dog-health" onClick={onLink}>Health and travel</a> <span className="muted">Heats, shots, lab results, DNA and travel papers.</span></p>
      {(food || info.handbook) && <p><a className="go" href="/member/dog-food" onClick={onLink}>Dog food</a> <span className="muted">{info.handbook ? "WCF’s handbook: how much to feed, puppies, supplements and the daily schedule." : "What to feed by age, and what’s in a bag by its barcode."}</span></p>}
      <p><a className="go" href="/member/dog-feeding" onClick={onLink}>Feeding tracker</a> <span className="muted">Work out portions, log each day and see what the food costs.</span></p>
      <DueReminders items={info.reminders} onAdd={(due) => show("record", due)} />
      <ul className="dog-btns" aria-label="What do you want to do?">
        {(Object.keys(CHOICES) as Choice[]).map((c) => (
          <li key={c}><button type="button" className="dog-btn" aria-expanded={shown(c)} onClick={() => show(open === c ? null : c)}><DogHead />{CHOICES[c].label}</button></li>
        ))}
      </ul>
      <div hidden={!shown("train")}>{mediaOpen ? <SendTraining dogs={dogs} onAdded={added} onSending={setSending} /> : <TrainingClosed />}</div>
      <div hidden={!shown("receipt")}><AddReceipt dogs={dogs} onAdded={added} /></div>
      <div hidden={!shown("record")}><AddRecord key={form.n} dogs={dogs} replaces={form.replaces} onAdded={added} /></div>
      {!list && !r.problem && <p className="empty">Loading what you&rsquo;ve sent…</p>}
      {r.problem && (
        <p className="error" role="alert">We can&rsquo;t show what you&rsquo;ve sent right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>
      )}
      {list && <Totals t={list.totals} />}
      {list && list.totals.years.length > 0 && <TaxReport t={list.totals} items={list.uploads} />}
      {list && <Sent items={list.uploads} missing={list.missing} onChanged={added} />}
      <p className="hint after">Photos and videos are kept in WCF&rsquo;s app storage. Receipts and records are kept in WCF&rsquo;s records under your name. Something wrong? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </>
  );
}

// ── shared fields ────────────────────────────────────────────────────────────

function Field({ label, hint, children, id }: { label: string; hint?: string; id: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <p className="hint" id={`${id}-h`}>{hint}</p>}
      {children}
    </div>
  );
}

/** The dog a form is for, as the ref to send, and how the picker changes it. start: the name of the dog to begin with. */
function useDog(dogs: HandlerDog[], start?: string): [string, (ref: string) => void] {
  const [pick, setPick] = useState<DogPick | null>(() => pickDog(dogs, dogs.find((d) => d.name === start)?.ref ?? ""));
  // A dog renamed while a form is open is still the dog picked: its ref stays until the dogs are read again.
  useEffect(() => {
    const now = pick && pickDog(dogs, pick.ref);
    if (now && now.name !== pick.name) setPick(now);
  }, [dogs, pick]);
  return [pickedRef(dogs, pick), (ref) => setPick(pickDog(dogs, ref))];
}

function DogField({ dogs, value, onChange }: { dogs: HandlerDog[]; value: string; onChange: (v: string) => void }) {
  const id = useId();
  if (dogs.length < 2) return null;
  return (
    <Field label="Which dog" id={id}>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {dogs.map((d) => <option key={d.ref} value={d.ref}>{d.name}</option>)}
      </select>
    </Field>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field label={label} id={id}>
      <input id={id} type="date" required max={todayEt()} min="2000-01-01" value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

function NoteField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field label={label} id={id} hint={`Optional. Up to ${NOTE_MAX} characters.`}>
      <textarea id={id} rows={3} maxLength={NOTE_MAX} aria-describedby={`${id}-h`} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

/**
 * When the next record of this kind is due (a rabies shot, a license), and what is due. Both optional. The quick buttons
 * count from the date on the record; the handler can type any date instead.
 */
const BAD_AMOUNT = "Type the amount in dollars and cents, like 45.00.";
const DUE_TOO_SOON = "The next due date must be after the date on the record.";
const dueTooSoon = (date: string, due: string): boolean => due !== "" && due <= date;

function DueFields({ date, due, dueFor, onDue, onDueFor }: {
  date: string; due: string; dueFor: string; onDue: (v: string) => void; onDueFor: (v: string) => void;
}) {
  const id = useId(), forId = useId();
  const okDate = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const min = okDate ? dayAfter(date) : "2000-01-01";
  return (
    <fieldset className="due-fields">
      <legend>When is the next one due?</legend>
      <p className="hint">Optional. For shots and licenses that need renewing. WCF reminds you 30 days before.</p>
      <Field label="Next due date" id={id}>
        <input id={id} type="date" min={min} max={addYears(todayEt(), DUE_MAX_YEARS)} value={due} onChange={(e) => onDue(e.target.value)} />
      </Field>
      {okDate && (
        <div className="quick" role="group" aria-label="Fill in the next due date">
          <button type="button" className="btn-line" onClick={() => onDue(addYears(date, 1))}>1 year after the record date</button>
          <button type="button" className="btn-line" onClick={() => onDue(addYears(date, 3))}>3 years after the record date</button>
          {due && <button type="button" className="btn-line" onClick={() => onDue("")}>Clear the date</button>}
        </div>
      )}
      <Field label="What’s due" id={forId} hint="Optional. For example: rabies shot, county dog license.">
        <input id={forId} type="text" maxLength={DUE_FOR_MAX} autoComplete="off" aria-describedby={`${forId}-h`} value={dueFor} onChange={(e) => onDueFor(e.target.value)} />
      </Field>
    </fieldset>
  );
}

function CategoryField({ label, options, value, onChange }: { label: string; options: readonly string[]; value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <Field label={label} id={id}>
      <select id={id} required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose one</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </Field>
  );
}

/** Keeps the sign-out timer from running out while a long upload is going. */
function useBusy(busy: boolean) {
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    const t = window.setInterval(() => window.dispatchEvent(new Event(BUSY_EVENT)), 60_000);
    return () => { window.removeEventListener("beforeunload", warn); window.clearInterval(t); };
  }, [busy]);
}

// ── training photos and videos ───────────────────────────────────────────────

/** Storage for photos and videos is full (or not set up yet): say so before anyone picks a file. */
function TrainingClosed() {
  return (
    <section className="panel" aria-labelledby="train-h">
      <div className="panel-head"><h2 id="train-h" tabIndex={-1}>Send a photo or video</h2></div>
      <p className="notice-plain">Photos and videos can&rsquo;t be sent right now. WCF knows and is working on it. You can still add receipts and dog records.</p>
    </section>
  );
}

function SendTraining({ dogs, onAdded, onSending }: { dogs: HandlerDog[]; onAdded: () => void; onSending: (on: boolean) => void }) {
  const [dog, setDog] = useDog(dogs);
  const [date, setDate] = useState(todayEt());
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<{ n: number; of: number; name: string; pct: number; waiting?: boolean } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const stop = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const fileId = useId();
  useBusy(progress !== null);
  useEffect(() => () => stop.current?.abort(), []);

  // What went is taken off the list, so pressing Send again doesn't send it twice.
  const keep = (rest: File[]) => {
    setFiles(rest);
    const list = new DataTransfer();
    for (const f of rest) list.items.add(f);
    if (input.current) input.current.files = list.files;
  };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!files.length) return setMsg({ ok: false, text: "Choose at least one photo or video." });
    setMsg(null);
    const ctl = new AbortController();
    stop.current = ctl;
    onSending(true);
    let sent = 0, at = "";
    try {
      // A file that can't go is named before anything is sent, not after the ones ahead of it.
      for (const f of files) {
        at = f.name;
        const type = guessType(f);
        if (!type.startsWith("video/") && !type.startsWith("image/")) throw new ApiError(400, "bad_file");
        if (type.startsWith("video/") && f.size > MAX_VIDEO_BYTES) throw new ApiError(413, "too_big");
      }
      for (const [i, f] of files.entries()) {
        at = f.name;
        const type = guessType(f);
        const video = type.startsWith("video/");
        setProgress({ n: i + 1, of: files.length, name: f.name, pct: 0 });
        let blob: Blob = f, sendType = type;
        if (!video) {
          const small = await shrinkPhoto(f, 2560);
          if (small) { blob = small.blob; sendType = "image/jpeg"; }
          if (blob.size > MAX_PHOTO_BYTES) throw new ApiError(413, "too_big");
        }
        await sendMedia(blob, sendType, { kind: video ? "video" : "photo", dog, date, note, name: f.name }, (s, total) => {
          setProgress({ n: i + 1, of: files.length, name: f.name, pct: Math.floor((s / total) * 100) });
        }, ctl.signal, (waiting) => setProgress((x) => x && { ...x, waiting }));
        sent++;
      }
      setMsg({ ok: true, text: sent === 1 ? "Sent. Thank you!" : `All ${sent} sent. Thank you!` });
      setFiles([]);
      setNote("");
      if (input.current) input.current.value = "";
    } catch (err) {
      const stopped = err instanceof DOMException && err.name === "AbortError";
      const before = sent ? `${sent} of ${files.length} sent. Only the rest are still chosen. ` : "";
      const which = files.length > 1 && err instanceof ApiError && (err.code === "bad_file" || err.code === "too_big") ? `${at}: ` : "";
      setMsg({ ok: stopped, text: stopped ? `${before}Stopped.` : `${before}${which}${memberError(err)}` });
      if (sent) keep(files.slice(sent));
    } finally {
      setProgress(null);
      stop.current = null;
      onSending(false);
      if (sent) onAdded();
    }
  };

  return (
    <section className="panel" aria-labelledby="train-h">
      <div className="panel-head"><h2 id="train-h" tabIndex={-1}>Send a photo or video</h2></div>
      <form className="stack" onSubmit={(e) => void send(e)} noValidate>
        <Field label="Photos or videos" id={fileId} hint="Videos up to 500 MB each. Photos are made smaller before they're sent.">
          <input ref={input} id={fileId} type="file" multiple accept="image/jpeg,image/png,image/heic,image/heif,video/mp4,video/quicktime,.mov,.mp4,.heic"
            aria-describedby={`${fileId}-h`} disabled={progress !== null} onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 20))} />
        </Field>
        {files.length > 0 && (
          <>
            <DogField dogs={dogs} value={dog} onChange={setDog} />
            <DateField label="Day of the training" value={date} onChange={setDate} />
            <NoteField label="What you worked on" value={note} onChange={setNote} />
          </>
        )}
        {progress ? (
          <div className="sending">
            <label htmlFor={`${fileId}-p`}>Sending {progress.of > 1 ? `${progress.n} of ${progress.of}: ` : ""}{progress.name}</label>
            <progress id={`${fileId}-p`} max={100} value={progress.pct}>{progress.pct}%</progress>
            <p className="hint" aria-live="polite">{progress.waiting ? "The connection dropped. Trying again by itself, so keep this page open." : `${progress.pct}%. Keep this page open until it says sent.`}</p>
            <button type="button" className="btn-line" onClick={() => stop.current?.abort()}>Stop sending</button>
          </div>
        ) : files.length > 0 && (
          <button type="submit" className="btn-red">Send photo or video</button>
        )}
        <Message msg={msg} near />
      </form>
      <p className="hint">This doesn&rsquo;t log training. <a className="link-btn" href="/member/practice" onClick={onLink}>Log your minutes</a></p>
      <p className="hint">Videos can show where they were filmed. If that matters to you, film somewhere you don&rsquo;t mind WCF seeing.</p>
    </section>
  );
}

// ── receipts ─────────────────────────────────────────────────────────────────

interface ReceiptForm { category: string; date: string; amount: string; vendor: string; note: string }
const blankReceipt = (): ReceiptForm => ({ category: "", date: todayEt(), amount: "", vendor: "", note: "" });

function AddReceipt({ dogs, onAdded }: { dogs: HandlerDog[]; onAdded: () => void }) {
  const [dog, setDog] = useDog(dogs);
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);
  const [form, setForm] = useState<ReceiptForm>(blankReceipt());
  const [guess, setGuess] = useState<ReceiptGuess | null>(null);
  const [status, setStatus] = useState("");
  const [reading, setReading] = useState(false);
  const a = useAction(memberError);
  const input = useRef<HTMLInputElement>(null);
  const fileId = useId(), amtId = useId(), vendorId = useId();
  const set = (k: keyof ReceiptForm) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const pick = async (f: File | undefined) => {
    a.setMsg(null);
    setGuess(null);
    setFile(null);
    setForm(blankReceipt());
    if (!f) return;
    const type = guessType(f);
    if (type !== "application/pdf" && !type.startsWith("image/")) return a.setMsg({ ok: false, text: memberError(new ApiError(400, "bad_file")) });
    setReading(true);
    try {
      // Reading it only saves typing. If the reader can't download (a weak signal, or the app was updated while this page
      // sat open), the receipt is still added and the person types the details.
      const read = await import("./receipt-reader").then((m) => m.readReceipt, () => async (): Promise<ReceiptGuess> => ({}));
      let g: ReceiptGuess = {};
      if (type === "application/pdf") {
        if (f.size > MAX_DOC_BYTES) throw new ApiError(413, "too_big");
        setFile({ blob: f, name: f.name });
        g = await read({ pdf: f }, setStatus).catch(() => ({}));
      } else {
        const small = await shrinkPhoto(f, 2000);
        const blob = small?.blob ?? f;
        if (blob.size > MAX_DOC_BYTES) throw new ApiError(413, "too_big");
        setFile({ blob, name: small ? f.name.replace(/\.\w+$/, "") + ".jpg" : f.name });
        if (small) g = await read({ picture: small.canvas }, setStatus).catch(() => ({}));
      }
      setGuess(g);
      setForm((x) => ({
        ...x,
        ...(g.date ? { date: g.date } : {}), ...(g.amount !== undefined ? { amount: g.amount.toFixed(2) } : {}),
        ...(g.vendor ? { vendor: g.vendor } : {}), ...(g.category ? { category: g.category } : {}),
      }));
      const found = [g.amount !== undefined && "amount", g.date && "date", g.vendor && "store", g.category && "category"].filter(Boolean);
      setStatus(found.length ? `We filled in the ${found.join(", ")} from your receipt. Check each one and fix anything that's wrong.` : "We couldn't read this receipt. Please type the details.");
    } catch (e) {
      setFile(null);
      setStatus("");
      a.setMsg({ ok: false, text: memberError(e) });
    } finally {
      setReading(false);
    }
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!file) return a.setMsg({ ok: false, text: memberError(new ApiError(400, "no_file")) });
    const amount = typedAmount(form.amount);
    if (Number.isNaN(amount)) return a.setMsg({ ok: false, text: BAD_AMOUNT });
    const autofilled = !!guess && Object.keys(guess).length > 0;
    const changed = autofilled && (
      (guess.amount !== undefined && Math.abs(guess.amount - amount) > 0.001) || (guess.date !== undefined && guess.date !== form.date)
      || (guess.vendor !== undefined && guess.vendor !== form.vendor.trim()) || (guess.category !== undefined && guess.category !== form.category)
    );
    void a.run(async () => {
      await sendFile({
        kind: "receipt", dog, category: form.category, date: form.date, amount: amount.toFixed(2),
        vendor: form.vendor, note: form.note, autofilled: autofilled ? "1" : "0", changed: changed ? "1" : "0",
      }, file.blob, file.name);
      setFile(null);
      setGuess(null);
      setForm(blankReceipt());
      setStatus("");
      if (input.current) input.current.value = "";
      onAdded();
    }, "Receipt saved. It's added to your totals below.");
  };

  return (
    <section className="panel" aria-labelledby="receipt-h">
      <div className="panel-head"><h2 id="receipt-h" tabIndex={-1}>Add a receipt</h2></div>
      <form className="stack" onSubmit={save} noValidate>
        <Field label="Photo or PDF of the receipt" id={fileId} hint="We read it on this device to fill in the details below. Up to 4.5 MB.">
          <input ref={input} id={fileId} type="file" accept="image/jpeg,image/png,image/heic,image/heif,application/pdf,.pdf,.heic" aria-describedby={`${fileId}-h`}
            disabled={reading || a.busy} onChange={(e) => void pick(e.target.files?.[0])} />
        </Field>
        <p className="hint" role="status" aria-live="polite">{reading ? status || "Reading your receipt…" : status}</p>
        {file && !reading && (
          <>
            <DogField dogs={dogs} value={dog} onChange={setDog} />
            <Field label="Amount paid" id={amtId} hint="The total, in dollars.">
              <input id={amtId} type="text" inputMode="decimal" required aria-describedby={`${amtId}-h`} autoComplete="off" value={form.amount} onChange={(e) => set("amount")(e.target.value)} />
            </Field>
            <DateField label="Date on the receipt" value={form.date} onChange={set("date")} />
            <Field label="Store or business" id={vendorId} hint="Optional, but the IRS can ask who you paid.">
              <input id={vendorId} type="text" maxLength={VENDOR_MAX} aria-describedby={`${vendorId}-h`} autoComplete="off" value={form.vendor} onChange={(e) => set("vendor")(e.target.value)} />
            </Field>
            <CategoryField label="What it was for" options={RECEIPT_CATEGORIES} value={form.category} onChange={set("category")} />
            <NoteField label="Note" value={form.note} onChange={set("note")} />
            <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Saving…" : "Save receipt"}</button>
          </>
        )}
        <Message msg={a.msg} near />
      </form>
    </section>
  );
}

// ── dog records ──────────────────────────────────────────────────────────────

/** replaces: the record that is due, so the new one starts as the same kind for the same dog. A reminder ends only when those match. */
function AddRecord({ dogs, replaces, onAdded }: { dogs: HandlerDog[]; replaces: DueReminder | null; onAdded: () => void }) {
  const [dog, setDog] = useDog(dogs, replaces?.dog);
  const [category, setCategory] = useState(replaces?.category ?? "");
  const [date, setDate] = useState(todayEt());
  const [due, setDue] = useState("");
  const [dueFor, setDueFor] = useState(replaces?.dueFor ?? "");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saved, setSaved] = useState(false);
  const a = useAction(memberError);
  const input = useRef<HTMLInputElement>(null);
  const fileId = useId();

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!file) return a.setMsg({ ok: false, text: memberError(new ApiError(400, "no_file")) });
    if (dueTooSoon(date, due)) return a.setMsg({ ok: false, text: DUE_TOO_SOON });
    void a.run(async () => {
      const type = guessType(file);
      if (type !== "application/pdf" && !type.startsWith("image/")) throw new ApiError(400, "bad_file");
      const small = type.startsWith("image/") ? await shrinkPhoto(file, 2560) : null;
      const blob = small?.blob ?? file;
      if (blob.size > MAX_DOC_BYTES) throw new ApiError(413, "too_big");
      await sendFile({ kind: "document", dog, category, date, note, due, dueFor }, blob, small ? file.name.replace(/\.\w+$/, "") + ".jpg" : file.name);
      setFile(null);
      setCategory("");
      setDue("");
      setDueFor("");
      setNote("");
      setSaved(true);
      if (input.current) input.current.value = "";
      onAdded();
    }, "Record saved.");
  };

  return (
    <section className="panel" aria-labelledby="record-h">
      <div className="panel-head"><h2 id="record-h" tabIndex={-1}>Add a dog record</h2></div>
      <form className="stack" onSubmit={save} noValidate>
        {replaces && !saved
          ? <p>For {replaces.dog}: <strong>{replaces.what}</strong>. The kind of record is filled in for you. Add the date on it and when the next one is due.</p>
          : <p className="hint">Vet visits, vaccinations, prescriptions, licenses and the like.</p>}
        <Field label="Photo or PDF of the record" id={fileId} hint="Up to 4.5 MB.">
          <input ref={input} id={fileId} type="file" accept="image/jpeg,image/png,image/heic,image/heif,application/pdf,.pdf,.heic" aria-describedby={`${fileId}-h`}
            disabled={a.busy} onChange={(e) => { a.setMsg(null); setFile(e.target.files?.[0] ?? null); }} />
        </Field>
        {file && (
          <>
            <DogField dogs={dogs} value={dog} onChange={setDog} />
            <CategoryField label="What it is" options={DOCUMENT_CATEGORIES} value={category} onChange={setCategory} />
            <DateField label="Date on the record" value={date} onChange={setDate} />
            <DueFields date={date} due={due} dueFor={dueFor} onDue={setDue} onDueFor={setDueFor} />
            <NoteField label="Note" value={note} onChange={setNote} />
            <button type="submit" className="btn-red" disabled={a.busy}>{a.busy ? "Saving…" : "Save record"}</button>
          </>
        )}
        <Message msg={a.msg} near />
      </form>
    </section>
  );
}

// ── totals and what they sent ────────────────────────────────────────────────

function Totals({ t }: { t: HandlerUploads["totals"] }) {
  const past = t.years.filter((y) => y.year !== t.year);
  return (
    <section className="panel" aria-labelledby="totals-h">
      <div className="panel-head"><h2 id="totals-h">Your dog expenses</h2></div>
      {t.yearCount === 0 && past.length === 0 ? (
        <p>No receipts yet. Each receipt you add is counted here.</p>
      ) : (
        <>
          <dl className="totals">
            <div><dt>{t.year} so far</dt><dd>{money(t.yearTotal)}</dd></div>
            <div><dt>This month</dt><dd>{money(t.monthTotal)}</dd></div>
            <div><dt>Receipts in {t.year}</dt><dd>{t.yearCount}</dd></div>
          </dl>
          {t.byCategory.length > 0 && (
            <table className="dtable">
              <caption className="sr-only">{t.year} by what it was for</caption>
              <thead><tr><th scope="col">What it was for ({t.year})</th><th scope="col">Receipts</th><th scope="col">Total</th></tr></thead>
              <tbody>
                {t.byCategory.map((c) => (
                  <tr key={c.category}><td data-label="For">{c.category}</td><td data-label="Receipts">{c.count}</td><td data-label="Total">{money(c.total)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
          {past.length > 0 && <p className="hint after">Earlier years: {past.map((y) => `${y.year}, ${money(y.total)} (${y.count} receipt${y.count === 1 ? "" : "s"})`).join("; ")}.</p>}
        </>
      )}
    </section>
  );
}

/** The same receipts as a PDF for the handler's taxes: a whole year, or one quarter of it. Only what has receipts can be picked. */
function TaxReport({ t, items }: { t: HandlerUploads["totals"]; items: HandlerUpload[] }) {
  const [year, setYear] = useState(t.years[0].year);
  const [quarter, setQuarter] = useState(0);
  const y = t.years.find((x) => x.year === year) ?? t.years[0];
  const q = quarter && y.quarters[quarter - 1].count ? quarter : 0;
  const p = expensePeriod(q ? `${y.year}-q${q}` : String(y.year))!;
  const sum = q ? y.quarters[q - 1] : y;
  const noStore = items.filter((u) => u.kind === "receipt" && u.date && u.date >= p.from && u.date <= p.to && !u.vendor).length;
  return (
    <section className="panel" aria-labelledby="tax-h">
      <div className="panel-head"><h2 id="tax-h">Report for your taxes</h2></div>
      <p>A PDF of your dog expenses to keep or give your tax preparer. It lists each receipt with the store, what it was for, your note and the amount.</p>
      {t.years.length > 1 && (
        <Filter label="Year" wrap>
          {t.years.map((x) => <button key={x.year} type="button" className="chip" aria-pressed={x.year === y.year} onClick={() => setYear(x.year)}>{x.year}</button>)}
        </Filter>
      )}
      <Filter label="Covers" wrap>
        <button type="button" className="chip" aria-pressed={q === 0} onClick={() => setQuarter(0)}>All of {y.year}</button>
        {QUARTERS.map((name, i) => y.quarters[i].count > 0 && (
          <button key={name} type="button" className="chip" aria-pressed={q === i + 1} onClick={() => setQuarter(i + 1)}>{name}</button>
        ))}
      </Filter>
      <p aria-live="polite">{sum.count} receipt{sum.count === 1 ? "" : "s"}, {money(sum.total)}.</p>
      {noStore > 0 && <p className="hint">{noStore === 1 ? "1 receipt has" : `${noStore} receipts have`} no store name. The IRS can ask who you paid, so add it with Fix details below.</p>}
      <p className="after">
        <a className="btn-red" href={`/api/member/handler/expenses/${p.key}.pdf`} download={expenseFile(p.key)}>
          Download report<span className="sr-only">, {q ? `${QUARTERS[q - 1]} ` : ""}{y.year} (PDF)</span>
        </a>
      </p>
      <p className="hint">{p.to >= todayEt() && "This period isn\u2019t over, so download it again when it is. "}WCF can&rsquo;t give tax advice. Ask your tax preparer what you can deduct.</p>
    </section>
  );
}

function Sent({ items, missing, onChanged }: { items: HandlerUpload[]; missing: number; onChanged: () => void }) {
  const keys = uploadKeys(items);
  return (
    <section className="panel" aria-labelledby="sent-h">
      <div className="panel-head"><h2 id="sent-h">What you&rsquo;ve sent</h2></div>
      {items.length === 0 ? <p>Nothing yet.</p> : (
        <ul className="sent">
          {items.map((u, i) => <SentItem key={keys[i]} u={u} onChanged={onChanged} />)}
        </ul>
      )}
      {missing > 0 && <p className="hint">These are the newest {items.length}. {missing.toLocaleString("en-US")} older {missing === 1 ? "one isn\u2019t" : "ones aren\u2019t"} listed here. WCF still has {missing === 1 ? "it" : "them"}.</p>}
      <p className="hint">You can take something back until WCF has looked at it.</p>
    </section>
  );
}

function SentItem({ u, onChanged }: { u: HandlerUpload; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const a = useAction(memberError);
  const fileUrl = `/api/member/handler/uploads/${encodeURIComponent(u.ref)}/file`;
  const headId = useId();
  const title = [KIND_LABEL[u.kind], u.category].filter(Boolean).join(": ");
  return (
    <li aria-labelledby={headId}>
      <p className="sent-head" id={headId}><strong>{title}</strong>{u.date && <> · {longDay(u.date)}</>}</p>
      <p className="sent-meta">
        {u.amount !== null && <>{money(u.amount)}{u.vendor ? ` at ${u.vendor}` : ""} · </>}
        {u.dog && <>{u.dog} · </>}
        {u.fileName} ({sizeText(u.size)})
      </p>
      {u.dueOn && <p className="sent-meta">Next due {longDay(u.dueOn)}{u.dueFor ? ` (${u.dueFor})` : ""}</p>}
      {u.note && <p className="sent-note">{u.note}</p>}
      <Message msg={a.msg} />
      {editing ? (
        <Amend u={u} onDone={(saved) => { setEditing(false); if (saved) onChanged(); }} />
      ) : (
        <div className="row-actions">
          <a className="btn-line" href={fileUrl} target="_blank" rel="noopener">View<span className="sr-only"> {title} (opens in a new tab)</span></a>
          {(u.kind === "receipt" || u.kind === "document") && <button type="button" className="btn-line" onClick={() => setEditing(true)}>Fix details<span className="sr-only"> of {title}</span></button>}
          {u.canRemove && !sure && <button type="button" className="btn-line" onClick={() => setSure(true)}>Take back<span className="sr-only"> {title}</span></button>}
          {u.canRemove && sure && (
            <>
              <button type="button" className="btn-stop" disabled={a.busy} onClick={() => void a.run(async () => { await memberApi.removeUpload(u.ref); onChanged(); })}>Yes, take it back</button>
              <button type="button" className="btn-line" onClick={() => setSure(false)}>Keep it</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function Amend({ u, onDone }: { u: HandlerUpload; onDone: (saved: boolean) => void }) {
  const receipt = u.kind === "receipt";
  const [category, setCategory] = useState(u.category ?? "");
  const [date, setDate] = useState(u.date ?? todayEt());
  const [amount, setAmount] = useState(u.amount !== null ? u.amount.toFixed(2) : "");
  const [vendor, setVendor] = useState(u.vendor ?? "");
  const [due, setDue] = useState(u.dueOn ?? "");
  const [dueFor, setDueFor] = useState(u.dueFor ?? "");
  const [note, setNote] = useState(u.note ?? "");
  const a = useAction(memberError);
  const amtId = useId(), vendorId = useId();
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (receipt && Number.isNaN(typedAmount(amount))) return a.setMsg({ ok: false, text: BAD_AMOUNT });
    if (!receipt && dueTooSoon(date, due)) return a.setMsg({ ok: false, text: DUE_TOO_SOON });
    void a.run(async () => {
      await memberApi.amendUpload(u.ref, {
        kind: u.kind, category, date, note,
        ...(receipt ? { amount: typedAmount(amount), vendor } : { due, dueFor }),
      });
      onDone(true);
    });
  };
  return (
    <form className="stack amend" onSubmit={save} noValidate>
      <Message msg={a.msg} />
      {receipt && (
        <Field label="Amount paid" id={amtId}>
          <input id={amtId} type="text" inputMode="decimal" required autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      )}
      <DateField label={receipt ? "Date on the receipt" : "Date on the record"} value={date} onChange={setDate} />
      {receipt && (
        <Field label="Store or business" id={vendorId} hint="Optional, but the IRS can ask who you paid.">
          <input id={vendorId} type="text" maxLength={VENDOR_MAX} aria-describedby={`${vendorId}-h`} autoComplete="off" value={vendor} onChange={(e) => setVendor(e.target.value)} />
        </Field>
      )}
      <CategoryField label={receipt ? "What it was for" : "What it is"} options={receipt ? RECEIPT_CATEGORIES : DOCUMENT_CATEGORIES} value={category} onChange={setCategory} />
      {!receipt && <DueFields date={date} due={due} dueFor={dueFor} onDue={setDue} onDueFor={setDueFor} />}
      <NoteField label="Note" value={note} onChange={setNote} />
      <div className="row-actions">
        <button type="submit" className="btn-red" disabled={a.busy}>Save changes</button>
        <button type="button" className="btn-line" onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  );
}
