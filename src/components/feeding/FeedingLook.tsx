import { useState, type ReactNode } from "react";
import { shortDate, todayEt } from "../../lib/format";
import { plusDays } from "../../lib/dog-health";
import { ASK_HINT, FEEDING_NO, NOTE_MAX, REVIEWS, VET_MAX, answerProblems, type FeedingBook, type PlanAnswer, type PlanSums, type Review, type Step } from "../../lib/feeding";
import { Section } from "../Section";
import type { Edit } from "./FeedingTracker";
import { Day, OneOf, Tick, Words, n0, orNull, useForm } from "./fields";

const DID: Record<Step["what"], string> = { Asked: "WCF was asked to look", Changed: "The plan was changed", Reviewed: "Looked at", "Changes needed": "Changes asked for", "On hold": "Put on hold" };
const last = (r: FeedingBook["review"]) => r.steps.find((s) => s.what === r.state) ?? null;
const agreed = (s: Step | null) => (s?.vet ? ` ${s.vet} agreed with it${s.vetOn ? ` on ${shortDate(s.vetOn)}` : ""}.` : "");

/** What came before, with what the plan said then. by shows for staff only: a handler's answer never has it. */
function Steps({ steps }: { steps: Step[] }) {
  return steps.length < 2 ? null : (
    <details className="more">
      <summary>What happened before</summary>
      <ul className="sent">
        {steps.map((s, i) => (
          <li key={i}>
            <p className="sent-head"><strong>{DID[s.what]}</strong> {shortDate(s.at)}{s.by && ` by ${s.by}`}</p>
            {s.kcal !== null && <p className="sent-meta">{s.what === "Changed" ? "Before that: " : ""}{n0(s.kcal)} calories a day{s.mainG !== null && `, ${n0(s.mainG)} g of the main food`}</p>}
            {s.vet && <p className="sent-meta">{s.vet}{s.vetOn && `, ${shortDate(s.vetOn)}`}</p>}
            {s.note && <p className="sent-note">{s.note}</p>}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** For the handler: what WCF said about the plan, and the button that asks for a look. Never who at WCF, and never when they will answer. */
export function HandlerLook({ book, edit }: { book: Pick<FeedingBook, "copy" | "review">; edit: Edit }) {
  const r = book.review, s = last(r), [asked, setAsked] = useState(false);
  const ask = (words: string) => (
    <>
      {asked && edit.said}
      <p className="row-actions"><button type="button" className="btn-line" disabled={edit.busy} onClick={() => { setAsked(true); void edit.save("ask", { copy: book.copy }, "Sent. What WCF says will show here."); }}>{words}</button></p>
      <p className="hint">{ASK_HINT}</p>
    </>
  );
  return (
    <Section id="look" title="WCF’s look at this plan">
      {r.state === "Reviewed" && s && <p><strong>WCF looked at this plan on {shortDate(s.at)}.</strong>{agreed(s)}</p>}
      {r.state === "Changes needed" && <p><strong>WCF asked you to change something.</strong> Fix the plan above, then ask again.</p>}
      {r.state === "On hold" && <p><strong>WCF put this plan on hold.</strong> It shows no amount until that is settled.</p>}
      {s?.note && <p className="sent-note">{s.note}</p>}
      {r.askedOn ? <p>You asked WCF to look on {shortDate(r.askedOn)}. What they say will show here. If it&rsquo;s urgent, call your vet.</p>
        : r.state === "Reviewed" ? null : r.state ? ask("Ask WCF to look again") : <><p>Nobody at WCF has looked at this plan.</p>{ask("Ask WCF to look at this plan")}</>}
      <Steps steps={r.steps} />
    </Section>
  );
}

const CHOICES: Record<Review, ReactNode> = { Reviewed: "Mark as reviewed", "Changes needed": "Ask for changes", "On hold": "Put it on hold" };
/**
 * For staff: the same, with who did it, and the form to answer. A review says which vet agreed: the app never decides that a plan
 * is right. whose: the handler's name, or null for WCF's own plan. save null = this staff member can't answer.
 */
export function StaffLook({ book, sums, whose, own, busy, said, save }: {
  book: Pick<FeedingBook, "review">; sums: PlanSums | null; whose: string | null; own: boolean; busy: boolean; said: ReactNode; save: ((a: PlanAnswer) => Promise<boolean>) | null;
}) {
  const r = book.review, s = last(r), today = todayEt(), f = useForm({ decision: "", note: "", vet: "", vetOn: "", label: "" }), pick = f.v.decision as Review | "";
  const send = () => {
    if (!pick) return void f.check({ decision: "Pick one." });
    const a: PlanAnswer = { decision: pick, note: orNull(f.v.note), vet: pick === "Reviewed" ? orNull(f.v.vet) : null, vetOn: pick === "Reviewed" ? orNull(f.v.vetOn) : null, label: pick === "Reviewed" && f.v.label === "yes" };
    if (f.check({ ...answerProblems(a, today) })) void save!(a).then((ok) => { if (ok) for (const k of ["decision", "note", "vet", "vetOn", "label"]) f.set(k, ""); });
  };
  const amount = sums?.state === "ready", hold = sums?.state === "on_hold";
  return (
    <Section id="look" title="WCF’s look at this plan">
      {r.askedOn && <p><strong>{whose ?? "Someone"} asked WCF to look on {shortDate(r.askedOn)}.</strong></p>}
      {r.state && s && <p><strong>{DID[r.state]}</strong> {shortDate(s.at)}{s.by && ` by ${s.by}`}.{agreed(s)}</p>}
      {s?.note && <p className="sent-note">{s.note}</p>}
      {!r.state && !r.askedOn && <p>Nobody at WCF has looked at this plan yet.</p>}
      <Steps steps={r.steps} />
      {own ? <p className="notice-plain">{FEEDING_NO.own_record}</p> : save && (
        <form className="stack feed-form feed-look" noValidate onSubmit={(e) => { e.preventDefault(); send(); }}>
          <OneOf f={f} k="decision" label="Your answer" from={REVIEWS.filter((x) => x !== "Reviewed" || amount || hold).map((x) => [x, CHOICES[x]] as const)}
            hint={amount || hold ? undefined : "A plan without an amount can’t be marked as reviewed."} />
          {pick === "Reviewed" && (
            <>
              <p className="hint">A review says that a vet agreed with these numbers. The app checks the math, not the dog.</p>
              <div className="feed-grid">
                <Words f={f} k="vet" label="Which vet agreed" max={VET_MAX} />
                <Day f={f} k="vetOn" label="Day the vet agreed" min={plusDays(today, -730)} max={today} />
              </div>
              <Tick f={f} k="label" label="I looked at the food’s own label, and it matches this plan" />
            </>
          )}
          {pick && <Words f={f} k="note" label={pick === "Reviewed" ? "Note (optional)" : "What has to change or happen"} hint={whose ? `${whose} reads this, without your name.` : "Staff read this."} max={NOTE_MAX} area />}
          {said}
          {pick && <p className="row-actions"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : CHOICES[pick]}</button></p>}
        </form>
      )}
    </Section>
  );
}
