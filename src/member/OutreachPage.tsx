import "../styles/outreach.css";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { FirstRows } from "../components/FirstRows";
import { LinkCaution } from "../components/LinkCaution";
import { CONTACT_EMAIL } from "../legal/links";
import { ApiError } from "../lib/api";
import { onLink } from "../lib/router";
import {
  HAND_WORDS, OUTREACH_HOW, OUTREACH_KINDS, OUTREACH_MAX, OUTREACH_RESULTS, dayFrom, dueOk, howLabel, inputFrom, kindLabel, outreachProblems, resultLabel, sayCount,
  type MyOutreach, type MyTask, type OutreachDraft, type OutreachEntry, type OutreachField,
} from "../lib/volunteer-outreach";
import { memberApi, memberError } from "./api";
import { PoliciesCheck } from "./Events";
import { SupportNote } from "./forum-parts";
import { Check, Message, Wrong, fullDate, useAction, useMemberRead, wrongProps } from "./parts";

function outreachError(e: unknown): string {
  if (e instanceof ApiError) switch (e.code) {
    case "agree_first": return "WCF's volunteer policies changed. Reload this page, read them and agree, then save again.";
    case "task_gone": return "That task isn't on your list any more: it was finished or WCF took it back. Reload the page to see where things stand.";
    case "handled": return "WCF has followed up on that one, so it can't be changed here any more.";
    case "enough": return "That's the most you can record in one day. Try again tomorrow.";
    case "too_many": return "You have as many open tasks of your own as the list can hold. Finish one or take one off first.";
    case "from_wcf": return "That task is from WCF, so it can't be taken off here. Mark it done, or ask WCF about it.";
    case "not_named": return `This page isn't open for your account any more. Questions? Email ${CONTACT_EMAIL}.`;
    case "not_found": return "This page was open too long, or that one is gone. Reload the page and try again.";
    case "bad_request": return "Something in the form can't be saved. Check the days and the numbers, then try again.";
  }
  return memberError(e);
}

/**
 * "Outreach" (Seth, Dec 31 2026: "high-level volunteers with their own account where they can record outreach and task completion without
 * Salesforce"). Only for volunteers WCF named. Their tasks come first, then the form, then what they recorded. An inquiry WCF handed
 * over shows the person's number, address and message only while it is theirs.
 */
export function OutreachPage({ onEnd, program }: { onEnd: (why: string) => void; program: boolean }) {
  const r = useMemberRead(memberApi.outreach, onEnd);
  const [d, setD] = useState<MyOutreach | null>(null);
  useEffect(() => { if (r.data) setD(r.data); }, [r.data]);
  return (
    <>
      <h1>Outreach</h1>
      {!d && !r.problem && <p className="empty">Loading…</p>}
      {r.problem === "off" && <p className="notice-plain">This page isn&rsquo;t switched on here yet.</p>}
      {r.problem === "down" && !d && <p className="error" role="alert">We can&rsquo;t show your outreach right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>}
      {d && !d.named && (
        <section className="notice-plain" aria-label="Who this page is for">
          <p>This page is for volunteers who do outreach for WCF. WCF opens it for them.</p>
          <p className="after"><a className="go" href="/member/volunteer" onClick={onLink}>Other ways to volunteer</a></p>
        </section>
      )}
      {d?.named && (d.agreed ? <Mine d={d} setD={setD} program={program} /> : <Agree onDone={setD} />)}
    </>
  );
}

/** Before anything else, and again when the policies change. */
function Agree({ onDone }: { onDone: (d: MyOutreach) => void }) {
  const [on, setOn] = useState(false);
  const act = useAction(outreachError);
  const send = (e: FormEvent) => {
    e.preventDefault();
    if (!on) return act.setMsg({ ok: false, text: "Please read WCF's volunteer policies and check the box first." });
    void act.run(async () => onDone(await memberApi.agreeOutreach()));
  };
  return (
    <form className="panel" onSubmit={send} noValidate aria-labelledby="ov-agree">
      <div className="panel-head"><h2 id="ov-agree">Before you start</h2></div>
      <p>Thank you for doing outreach for WCF. Here you can record who you reached out to and check off your tasks.</p>
      <PoliciesCheck checked={on} onChange={(v) => { setOn(v); act.setMsg(null); }} />
      <Message near msg={act.msg} />
      <p className="form-actions"><button type="submit" className="btn-red" disabled={act.busy}>{act.busy ? "Saving…" : "Agree and start"}</button></p>
    </form>
  );
}

/** What is open on the page: one form at a time. */
type Open = { what: "new" | "task" } | { what: "record" | "done" | "back" | "drop"; ref: string } | { what: "change" | "remove"; ref: string } | null;

function Mine({ d, setD, program }: { d: MyOutreach; setD: (d: MyOutreach) => void; program: boolean }) {
  const [open, setOpen] = useState<Open>(null);
  const [said, setSaid] = useState<{ where: "tasks" | "records"; text: string } | null>(null);
  const [support, setSupport] = useState(0);
  const act = useAction(outreachError);
  const at = (what: NonNullable<Open>["what"], ref?: string): boolean => open?.what === what && (!("ref" in open) || open.ref === ref);
  const flip = (o: NonNullable<Open>) => { act.setMsg(null); setSaid(null); setOpen(at(o.what, "ref" in o ? o.ref : undefined) ? null : o); };
  const close = () => { act.setMsg(null); setOpen(null); };
  /** One save: the page as it now stands, the form closed, and what happened said where they are. */
  const save = (where: "tasks" | "records", work: () => Promise<MyOutreach>, words: string) => void act.run(async () => {
    const now = await work();
    setD(now);
    setOpen(null);
    setSaid({ where, text: words });
    if (now.support) setSupport((n) => n + 1);
  });
  const tell = (where: "tasks" | "records") => (said?.where === where ? <Message near msg={{ ok: true, text: said.text }} key={said.text + d.entries.length + d.tasks.length} /> : null);
  const form = { busy: act.busy, msg: act.msg, onCancel: close, today: d.today };
  const late = d.tasks.filter((t) => t.due !== null && t.due < d.today).length;

  return (
    <>
      <p>Record who you reached out to for WCF, and check off your tasks.</p>
      {support > 0 && <SupportNote key={support} asked={!program} />}

      <section className="panel" aria-labelledby="ov-todo">
        <div className="panel-head"><h2 id="ov-todo">Your tasks</h2>{d.tasks.length > 0 && <span className="count">{d.tasks.length} open{late > 0 && `, ${late} late`}</span>}</div>
        {tell("tasks")}
        {d.tasks.length === 0 ? <p className="empty">Nothing to do right now. New tasks from WCF show here.</p> : (
          <ul className="ov-tasks">
            {d.tasks.map((t) => (
              <li key={t.ref} className={t.inquiry ? "inq" : undefined}>
                <TaskWords t={t} today={d.today} />
                <div className="row-actions">
                  <button type="button" className={t.inquiry ? "btn-red" : "btn-line"} aria-expanded={at("record", t.ref)} onClick={() => flip({ what: "record", ref: t.ref })}>{at("record", t.ref) ? "Close" : "Record what happened"}<span className="sr-only">: {t.inquiry?.name ?? t.title}</span></button>
                  <button type="button" className="btn-line" aria-expanded={at("done", t.ref)} onClick={() => flip({ what: "done", ref: t.ref })}>{at("done", t.ref) ? "Close" : "Mark it done"}<span className="sr-only">: {t.inquiry?.name ?? t.title}</span></button>
                  {t.inquiry && <button type="button" className="btn-line" aria-expanded={at("back", t.ref)} onClick={() => flip({ what: "back", ref: t.ref })}>{at("back", t.ref) ? "Close" : "Give it back to WCF"}<span className="sr-only">: {t.inquiry.name}</span></button>}
                  {!t.fromWcf && <button type="button" className="btn-line" aria-expanded={at("drop", t.ref)} onClick={() => flip({ what: "drop", ref: t.ref })}>{at("drop", t.ref) ? "Close" : "Take it off"}<span className="sr-only">: {t.title}</span></button>}
                </div>
                {at("record", t.ref) && (
                  <RecordForm {...form} start={startFor(t, d.today)} task={t}
                    onSave={(v, finish) => save("tasks", () => memberApi.saveOutreach(inputFrom(v), { task: t.ref, finish, next: v.next || null }), finish ? "Saved, and the task is done. Thank you." : "Saved. The task stays on your list until you mark it done.")} />
                )}
                {at("done", t.ref) && <NoteForm {...form} label="Anything to add? (optional)" button="Mark it done" hint={t.inquiry ? "Their details leave your page, and WCF takes it from here." : undefined} onSave={(note) => save("tasks", () => memberApi.finishOutreachTask(t.ref, true, note), "Done. Thank you.")} />}
                {at("back", t.ref) && <NoteForm {...form} label="Anything WCF should know? (optional)" button="Give it back" hint="Their details leave your page, and WCF answers them." onSave={(note) => save("tasks", () => memberApi.giveBackInquiry(t.ref, note), "WCF has it back.")} />}
                {at("drop", t.ref) && <Sure {...form} words="Take this task off your list?" button="Take it off" onYes={() => save("tasks", () => memberApi.dropOutreachTask(t.ref), "The task is off your list.")} />}
              </li>
            ))}
          </ul>
        )}
        <div className="row-actions"><button type="button" className="btn-line" aria-expanded={at("task")} onClick={() => flip({ what: "task" })}>{at("task") ? "Close" : "Add a task of your own"}</button></div>
        {at("task") && <TaskForm {...form} onSave={(t) => save("tasks", () => memberApi.addOutreachTask(t), "The task is on your list.")} />}
        {d.done.length > 0 && (
          <details className="ov-done">
            <summary>What you finished ({(d.done.length + d.moreDone).toLocaleString("en-US")})</summary>
            <ul className="rows">
              {d.done.map((t) => (
                <li key={t.ref}>
                  <span className="row-main">{t.title}<span className="row-meta">{fullDate(t.doneOn)}{t.note && `. ${t.note}`}</span></span>
                  {!t.inquiry && <button type="button" className="link-btn" disabled={act.busy} onClick={() => save("tasks", () => memberApi.finishOutreachTask(t.ref, false, null), "The task is open again.")}>Open it again<span className="sr-only">: {t.title}</span></button>}
                </li>
              ))}
            </ul>
            {d.moreDone > 0 && <p className="hint">{d.moreDone.toLocaleString("en-US")} older {d.moreDone === 1 ? "one isn’t" : "ones aren’t"} listed.</p>}
          </details>
        )}
        {!open && <Message near msg={act.msg} />}
      </section>

      <section className="panel" aria-labelledby="ov-rec">
        <div className="panel-head"><h2 id="ov-rec">Your outreach</h2></div>
        <dl className="ov-totals">
          <div><dt>Last 30 days</dt><dd>{sayCount(d.totals.month)}</dd></div>
          <div><dt>This year</dt><dd>{sayCount(d.totals.year)}</dd></div>
        </dl>
        {tell("records")}
        <div className="row-actions"><button type="button" className={at("new") ? "btn-line" : "btn-red"} aria-expanded={at("new")} onClick={() => flip({ what: "new" })}>{at("new") ? "Close" : "Record outreach"}</button></div>
        {at("new") && <RecordForm {...form} start={blank(d.today)} onSave={(v) => save("records", () => memberApi.saveOutreach(inputFrom(v), { task: null, finish: false, next: v.next || null }), v.next ? "Saved. Going back to them is on your list of tasks." : "Saved. Thank you.")} />}
        {d.entries.length === 0 ? <p className="empty">Nothing recorded yet.</p> : (
          <FirstRows rows={d.entries} what="you recorded">
            {(shown) => (
              <ul className="ov-entries">
                {shown.map((e) => (
                  <li key={e.ref}>
                    <EntryWords e={e} />
                    {!e.handledOn && (
                      <div className="row-actions">
                        <button type="button" className="link-btn" aria-expanded={at("change", e.ref)} onClick={() => flip({ what: "change", ref: e.ref })}>{at("change", e.ref) ? "Close" : "Change"}<span className="sr-only"> {e.who}, {fullDate(e.day)}</span></button>
                        <button type="button" className="link-btn" aria-expanded={at("remove", e.ref)} onClick={() => flip({ what: "remove", ref: e.ref })}>{at("remove", e.ref) ? "Close" : "Take off"}<span className="sr-only"> {e.who}, {fullDate(e.day)}</span></button>
                      </div>
                    )}
                    {at("change", e.ref) && <RecordForm {...form} start={draftOf(e)} inquiry={e.inquiry} change onSave={(v) => save("records", () => memberApi.changeOutreach(e.ref, inputFrom(v)), "Your change is saved.")} />}
                    {at("remove", e.ref) && <Sure {...form} words="Take this off your record? It won’t count any more." button="Take it off" onYes={() => save("records", () => memberApi.removeOutreach(e.ref), "It’s off your record.")} />}
                  </li>
                ))}
              </ul>
            )}
          </FirstRows>
        )}
        {d.moreEntries > 0 && <p className="hint">These are the newest {d.entries.length}. {d.moreEntries.toLocaleString("en-US")} older {d.moreEntries === 1 ? "one isn’t" : "ones aren’t"} listed. WCF still has {d.moreEntries === 1 ? "it" : "them"}, and the totals count all of them.</p>}
        <p className="hint">WCF staff read what you write here, with your name. Nobody watches this page, so if someone is in danger, call 911.</p>
      </section>

      <section className="panel" aria-labelledby="ov-hours">
        <div className="panel-head"><h2 id="ov-hours">Your volunteer hours</h2></div>
        <p>The time you give counts too. Hours are logged on the Volunteer page. <a className="go" href="/member/volunteer" onClick={onLink}>Log your hours</a></p>
      </section>
    </>
  );
}

function TaskWords({ t, today }: { t: MyTask; today: string }) {
  const late = t.due !== null && t.due < today, q = t.inquiry;
  return (
    <>
      <p className="ov-head">
        <strong>{t.title}</strong>
        {t.due && <span className={late ? "tag-overdue" : "tag"}>{late ? `Late: was due ${fullDate(t.due)}` : t.due === today ? "Due today" : `Due ${fullDate(t.due)}`}</span>}
      </p>
      <p className="row-meta">{t.fromWcf ? "From WCF" : "Your own"}{t.since && `, added ${fullDate(t.since)}`}</p>
      {t.details && <p className="details-text">{t.details}</p>}
      {q && (
        <div className="ov-inq">
          <p className="ov-who"><strong>{q.name}</strong> <span className="row-meta">{HAND_WORDS[q.reason]}{q.on && `, ${fullDate(q.on)}`}</span></p>
          {q.message && <blockquote className="details-text">{q.message}</blockquote>}
          <LinkCaution text={q.message} />
          <div className="row-actions">
            {q.phone && <a className="link-btn" href={`tel:${q.phone.replace(/[^\d+]/g, "")}`}><span className="sr-only">Call {q.name}, </span>{q.phone}</a>}
            {q.email && <a className="link-btn" href={`mailto:${q.email}`}><span className="sr-only">Email {q.name}, </span>{q.email}</a>}
          </div>
          {(q.noCall || q.noEmail) && <p className="hint">{q.noCall && q.noEmail ? "They asked WCF not to call or email." : q.noCall ? "They asked WCF not to call." : "They asked WCF not to email."}</p>}
          {!q.phone && !q.email && !q.noCall && !q.noEmail && <p className="hint">WCF has no phone number or email address for them.</p>}
          <p className="hint">Use this only to answer them for WCF. Keep it to yourself, and don&rsquo;t save their number or address anywhere else.</p>
        </div>
      )}
    </>
  );
}

function EntryWords({ e }: { e: OutreachEntry }) {
  return (
    <>
      <p className="ov-head"><strong>{e.who}</strong> <span className="tag">{resultLabel(e.result)}</span></p>
      <p className="row-meta">{[fullDate(e.day), howLabel(e.how), kindLabel(e.kind), e.people && `about ${e.people.toLocaleString("en-US")} ${e.people === 1 ? "person" : "people"}`].filter(Boolean).join(" · ")}</p>
      {e.task && <p className="row-meta">For the task: {e.task}</p>}
      {e.notes && <p className="details-text">{e.notes}</p>}
      {e.wants && <p className="ov-ask">{e.handledOn ? <>WCF followed up on {fullDate(e.handledOn)}.</> : <>You asked WCF to follow up: {e.reach}</>}</p>}
    </>
  );
}

// ── forms ────────────────────────────────────────────────────────────────────

const blank = (today: string): OutreachDraft => ({ day: today, how: null, kind: null, who: "", people: "", result: null, notes: "", wants: false, reach: "", next: "" });
const draftOf = (e: OutreachEntry): OutreachDraft => ({ day: e.day, how: e.how, kind: e.kind, who: e.who, people: e.people === null ? "" : String(e.people), result: e.result, notes: e.notes ?? "", wants: e.wants, reach: e.reach ?? "", next: "" });
/** A form opened from a task starts with whom it is about, when the task says so. */
const startFor = (t: MyTask, today: string): OutreachDraft => ({
  ...blank(today), ...(t.inquiry ? { who: t.inquiry.name.slice(0, OUTREACH_MAX.who), kind: "person" as const } : /^Go back to ./.test(t.title) ? { who: t.title.slice(11) } : {}),
});

interface FormProps { busy: boolean; msg: { ok: boolean; text: string } | null; onCancel: () => void; today: string }

/** A question with one answer. */
function Pick<K extends string>({ legend, options, value, wrong, onPick }: { legend: string; options: readonly { key: K; label: string }[]; value: K | null; wrong?: string; onPick: (k: K) => void }) {
  const id = useId();
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      <Wrong id={id} text={wrong} />
      <div className="radios">
        {options.map((o) => (
          <label key={o.key} className={value === o.key ? "on" : ""}>
            <input type="radio" name={id} {...wrongProps(id, wrong)} checked={value === o.key} onChange={() => onPick(o.key)} />{o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Actions({ busy, msg, onCancel, button, stop = false }: FormProps & { button: string; stop?: boolean }) {
  return (
    <>
      <Message near msg={msg} />
      <div className="row-actions">
        <button type="submit" className={stop ? "btn-stop" : "btn-red"} disabled={busy}>{busy ? "Saving…" : button}</button>
        <button type="button" className="link-btn" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </>
  );
}

/** inquiry: someone WCF handed over, so WCF has their phone and email already, and a volunteer shouldn't type those into a record that stays. */
function RecordForm({ start, task, inquiry = !!task?.inquiry, change = false, onSave, ...f }: FormProps & { start: OutreachDraft; task?: MyTask; inquiry?: boolean; change?: boolean; onSave: (v: OutreachDraft, finish: boolean) => void }) {
  const [v, setV] = useState(start);
  const [finish, setFinish] = useState(false);
  const [wrong, setWrong] = useState<Partial<Record<OutreachField, string>>>({});
  const form = useRef<HTMLFormElement>(null), move = useRef(false), id = useId();
  useEffect(() => { form.current?.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (move.current) { move.current = false; form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); } }, [wrong]);
  const set = <K extends keyof OutreachDraft>(k: K, x: OutreachDraft[K]) => { setV((was) => ({ ...was, [k]: x })); setWrong((w) => ({ ...w, [k]: undefined })); };
  const send = (e: FormEvent) => {
    e.preventDefault();
    const found = outreachProblems(v, f.today);
    if (found.reach && inquiry) found.reach = "Say what would help WCF, like the best time to call.";
    move.current = true;
    setWrong(found);
    if (Object.keys(found).length === 0) onSave(v, finish);
  };
  const box = (k: "who" | "people" | "day" | "reach" | "next") => ({ id: `${id}-${k}`, value: v[k], onChange: (e: { target: { value: string } }) => set(k, e.target.value) });
  return (
    <form ref={form} className="ov-form" onSubmit={send} noValidate aria-label={change ? "Change what you recorded" : "Record outreach"}>
      <Pick legend="How did you reach out?" options={OUTREACH_HOW} value={v.how} wrong={wrong.how} onPick={(k) => set("how", k)} />
      {!task?.inquiry && <Pick legend="Who was it?" options={OUTREACH_KINDS} value={v.kind} wrong={wrong.kind} onPick={(k) => set("kind", k)} />}
      <div className="ov-pair">
        <Field id={`${id}-who`} label={v.kind === "public" ? "What was it?" : "Their name"} hint={v.kind === "public" ? "Like: Table at the spring fair" : v.kind === "person" ? undefined : "The business, group or agency"} wrong={wrong.who}>
          {(p) => <input {...p} {...box("who")} type="text" autoComplete="off" maxLength={OUTREACH_MAX.who} />}
        </Field>
        <Field id={`${id}-day`} label="What day?" wrong={wrong.day}>{(p) => <input {...p} {...box("day")} type="date" max={f.today} min={dayFrom(f.today, -OUTREACH_MAX.backDays)} />}</Field>
        {!task?.inquiry && <Field id={`${id}-people`} label="How many people did you talk with? (optional)" hint="About is fine" wrong={wrong.people}>{(p) => <input {...p} {...box("people")} type="text" inputMode="numeric" autoComplete="off" maxLength={5} />}</Field>}
      </div>
      <Pick legend="How did it go?" options={OUTREACH_RESULTS} value={v.result} wrong={wrong.result} onPick={(k) => set("result", k)} />
      <Field id={`${id}-notes`} label="Notes (optional)" hint="What they said, and what you left with them. Leave out health details, and anything about someone in a WCF program.">
        {(p) => <textarea {...p} id={`${id}-notes`} rows={4} maxLength={OUTREACH_MAX.notes} value={v.notes} onChange={(e) => set("notes", e.target.value)} />}
      </Field>
      <Check checked={v.wants} onChange={(on) => { set("wants", on); setWrong((w) => ({ ...w, reach: undefined })); }}>WCF should follow up on this</Check>
      {v.wants && <Field id={`${id}-reach`} label={inquiry ? "What should WCF know before we reach out?" : "Who should WCF ask for, and how can we reach them?"}
        hint={inquiry ? "Like: mornings are best. WCF already has their details" : "Like: the owner, mornings, and a phone number"} wrong={wrong.reach}>{(p) => <input {...p} {...box("reach")} type="text" autoComplete="off" maxLength={OUTREACH_MAX.reach} />}</Field>}
      {!change && !task?.inquiry && <Field id={`${id}-next`} label="Going back to them? Pick a day (optional)" hint="It goes on your list of tasks" wrong={wrong.next}>{(p) => <input {...p} {...box("next")} type="date" min={f.today} />}</Field>}
      {task && <Check checked={finish} onChange={setFinish}>{task.inquiry ? "I’m done with this one. Their details leave my page." : "This finishes the task"}</Check>}
      <Actions {...f} button={change ? "Save the change" : "Save"} />
    </form>
  );
}
function Field({ id, label, hint, wrong, children }: { id: string; label: string; hint?: string; wrong?: string; children: (p: ReturnType<typeof wrongProps>) => ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <p className="hint" id={`${id}-h`}>{hint}</p>}
      <Wrong id={id} text={wrong} />
      {children(wrongProps(id, wrong, hint && `${id}-h`))}
    </div>
  );
}

function TaskForm({ onSave, ...f }: FormProps & { onSave: (t: { title: string; details: string | null; due: string | null }) => void }) {
  const [title, setTitle] = useState(""), [details, setDetails] = useState(""), [due, setDue] = useState("");
  const [wrong, setWrong] = useState<{ title?: string; due?: string }>({});
  const id = useId(), first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  const send = (e: FormEvent) => {
    e.preventDefault();
    const w = { ...(title.trim() ? {} : { title: "Say what there is to do." }), ...(!due || dueOk(due, f.today) ? {} : { due: "Pick a day from today on." }) };
    setWrong(w);
    if (w.title) return first.current?.focus();
    if (!w.due) onSave({ title: title.trim(), details: details.trim() || null, due: due || null });
  };
  return (
    <form className="ov-form" onSubmit={send} noValidate aria-label="Add a task">
      <Field id={`${id}-t`} label="What is there to do?" wrong={wrong.title}>{(p) => <input ref={first} {...p} id={`${id}-t`} type="text" autoComplete="off" maxLength={OUTREACH_MAX.title} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field>
      <Field id={`${id}-d`} label="Details (optional)">{(p) => <textarea {...p} id={`${id}-d`} rows={3} maxLength={OUTREACH_MAX.details} value={details} onChange={(e) => setDetails(e.target.value)} />}</Field>
      <Field id={`${id}-w`} label="By when? (optional)" wrong={wrong.due}>{(p) => <input {...p} id={`${id}-w`} type="date" min={f.today} value={due} onChange={(e) => setDue(e.target.value)} />}</Field>
      <Actions {...f} button="Add it" />
    </form>
  );
}

function NoteForm({ label, button, hint, onSave, ...f }: FormProps & { label: string; button: string; hint?: string; onSave: (note: string | null) => void }) {
  const [note, setNote] = useState("");
  const id = useId(), box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  return (
    <form className="ov-form" onSubmit={(e) => { e.preventDefault(); onSave(note.trim() || null); }} noValidate aria-label={button}>
      <Field id={id} label={label} hint={hint}>{(p) => <textarea ref={box} {...p} id={id} rows={2} maxLength={OUTREACH_MAX.note} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <Actions {...f} button={button} />
    </form>
  );
}
function Sure({ words, button, onYes, ...f }: FormProps & { words: string; button: string; onYes: () => void }) {
  return (
    <form className="ov-form" onSubmit={(e) => { e.preventDefault(); onYes(); }} aria-label={button}>
      <p>{words}</p>
      <Actions {...f} button={button} stop />
    </form>
  );
}
