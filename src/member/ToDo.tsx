import type { ReactNode } from "react";
import { mineSays } from "../lib/board-meetings";
import { onLink } from "../lib/router";
import type { Step } from "../lib/steps";
import type { MemberClass } from "../lib/types";
import { lessonHref, lessonName } from "../lib/workbook";
import { memberApi, memberError } from "./api";
import { dueText } from "./Attendance";
import { Message, longDay, useAction } from "./parts";
import { RateSession } from "./RateSession";
import { todayEt } from "../lib/format";
import { dueWhen } from "./Reminders";
import { whenEt } from "./TrainingPage";

type Session = NonNullable<MemberClass["cohort"]>["sessions"][number];

/**
 * My steps' one list of things to do, soonest first (src/lib/steps.ts decides what and in which order). `loading` holds it back until
 * everything has answered, so nothing moves under a thumb. `unsure` = something couldn't be read: the list never says it's empty then.
 */
export function ToDo({ steps, rate, loading, unsure, onRetry }: { steps: Step[]; rate?: Session; loading: boolean; unsure: boolean; onRetry: () => void }) {
  return (
    <section className="panel" aria-labelledby="todo-h">
      <div className="panel-head"><h2 id="todo-h">To do</h2></div>
      {loading ? <p className="empty">Loading…</p> : (
        <>
          {unsure && <p className="error" role="alert">We couldn&rsquo;t check everything just now. <button type="button" className="link-btn" onClick={onRetry}>Try again</button></p>}
          {steps.length === 0 && !unsure && <p className="empty">Nothing to do right now.</p>}
          {steps.length > 0 && <ul className="to-do">{steps.map((s) => <Item key={keyOf(s)} s={s} rate={rate} />)}</ul>}
        </>
      )}
    </section>
  );
}

function keyOf(s: Step): string {
  switch (s.kind) {
    case "feeding": return `feeding-${s.dog}`;
    case "record": return `record-${s.record.dog}-${s.record.what}-${s.due}`;
    case "makeup": return `makeup-${s.week}`;
    case "answer": return `answer-${s.side}-${s.n}`;
    case "board": return `board-${s.n}`;
    case "checkin": return `checkin-${s.label}`;
    case "session": case "notes": return `${s.kind}-${s.dog}-${s.at}`;
    case "booked": return `booked-${s.name}-${s.at}`;
    default: return s.kind;
  }
}

/** Also on a volunteer's Home (SupporterHome). */
export const outreachWords = (s: { due: string | null; agreed: boolean; count: number; late: number }): string =>
  !s.agreed ? "Read the volunteer policies first." : s.late > 0 ? `${s.late === s.count && s.count === 1 ? "It’s" : `${s.late} ${s.late === 1 ? "is" : "are"}`} past due.` : s.due ? `${s.count === 1 ? "Due" : "The next one is due"} ${longDay(s.due)}.` : "No due date.";

export function Item({ s, rate }: { s: Step; rate?: Session }) {
  switch (s.kind) {
    case "message": return (
      <Row title={s.count === 1 ? "Read your message from WCF" : `Read your ${s.count} messages from WCF`} detail="WCF wrote to you.">
        <Go href="/member/from-wcf" about="from WCF">Read</Go>
      </Row>
    );
    case "place": return (
      <Row title="A class has a place held for you" detail={`Starts ${longDay(s.start)}${s.dayTime ? `, ${s.dayTime}` : ""}. Tell us if you can make it.`}>
        <Go href="/member/class#dates-h" about="the place held for you">Answer</Go>
      </Row>
    );
    case "about": return (
      <Row title={s.count === 1 ? "Read what WCF would like to post about you" : `Read ${s.count} posts WCF would like to share about you`} detail="Nobody in the community sees it unless you say yes.">
        <Go href="/member/community" about="what WCF wrote about you">Read</Go>
      </Row>
    );
    case "answer": return (
      <Row title={s.count === 1 ? "WCF answered your question" : `WCF answered ${s.count} of your questions`} detail={`In your ${lessonName(s.side, s.n)} workbook.`}>
        <Go href={`${lessonHref(s.side, s.n)}${s.side === "dogs" ? "#book-h" : ""}`} about={`in ${lessonName(s.side, s.n)}`}>Read</Go>
      </Row>
    );
    case "feeding": return (
      <Row title={`${s.dog}’s food was recalled`} detail="Don’t feed it. Open the plan and pick another food.">
        <Go href="/member/dog-feeding?tab=plan" about={`${s.dog}’s feeding plan`}>Open</Go>
      </Row>
    );
    case "record": {
      const late = s.record.days < 0, name = `${s.record.dog}: ${s.record.what}`;
      return (
        <Row title={name} detail={dueWhen(s.record)} late={late}>
          {late && <Go href={`/member/dog#record-h-${s.place}`} about={name}>Add the new record</Go>}
        </Row>
      );
    }
    case "makeup": return <Makeup s={s} />;
    case "checkin": return (
      <Row title={s.label} detail={s.due ? `Open. Due ${longDay(s.due)}` : "Open"}>
        <Go href="/member/checkin" about={s.label}>Fill it in</Go>
      </Row>
    );
    case "buddy": return (
      <Row title={`Talk with ${s.who}`} detail={`Your battle buddy call, about five minutes. By ${longDay(s.due)}`}>
        <Go href="/member/class#buddy-h" about="your battle buddy">Open</Go>
      </Row>
    );
    case "board": {
      const b = mineSays(s.what), late = s.due !== null && s.due < todayEt() && s.what.kind !== "now";
      return (
        <Row title={b.title} detail={s.due ? `${b.detail} ${s.what.kind === "plan" ? "It is" : late ? "It was due" : "Due"} ${longDay(s.due)}.` : b.detail} late={late}>
          <Go href={b.href} about={b.title}>{b.go}</Go>
        </Row>
      );
    }
    case "zoom": return (
      <Row title="Test your Zoom" detail="Before your first class, on the device you’ll use. About two minutes.">
        <Go href="/member/class#zoom-h" about="the Zoom test">Start</Go>
      </Row>
    );
    case "quiz": {
      const more = s.more > 0 ? ` ${s.more} more after it.` : "";
      return (
        <Row title={`Week ${s.week} quiz`} detail={s.needed ? `Ready.${more} Your certificate comes once your weekly checks are done.` : `Weekly check, ready.${more}`}>
          <Go href={`/member/checks/${s.week}`} about={`the Week ${s.week} quiz`}>Start</Go>
        </Row>
      );
    }
    case "rate": return rate ? (
      <li>
        <div className="to-do-what"><strong>How was week {s.week}{s.title ? `, ${s.title}` : ""}?</strong><span>One tap. Your rating doesn&rsquo;t carry your name.</span></div>
        <RateSession s={rate} asked />
      </li>
    ) : null;
    case "module": {
      const name = `Module ${s.n}: ${s.title}`;
      return (
        <Row title={name} detail={s.todo === "sign" ? "You passed. Sign the acknowledgment to finish it." : s.todo === "again" ? "The quiz is ready for another try." : "Your next training module."}>
          <Go href={`/member/training/${s.n}${s.todo === "again" ? "?tab=quiz" : ""}`} about={name}>{s.todo === "sign" ? "Sign" : s.todo === "again" ? "Try again" : "Open"}</Go>
        </Row>
      );
    }
    case "session": return (
      <Row title={`One-on-one training with ${s.dog}`} detail={`${whenEt(s.at)}, on Zoom. Have ${s.dog} with you.`}>
        <Go href="/member/one-on-one" about={`one-on-one training with ${s.dog}`}>Open</Go>
      </Row>
    );
    case "booked": return (
      <Row title={!s.off ? s.name : s.at ? `WCF called off: ${s.name}` : `No time yet: ${s.name}`}
        detail={s.off ? (s.at ? `It was set for ${whenEt(s.at)}. You can ask for another time.` : "WCF couldn’t set a time. Ask again with other times.") : `${whenEt(s.at)}. ${s.how === "phone" ? `${s.who ? `${s.who} from WCF` : "WCF"} will call you.` : `It’s on Zoom${s.who ? ` with ${s.who} from WCF` : ""}.`}`}>
        <Go href="/member/book" about={s.name}>{s.off ? "Ask again" : "Open"}</Go>
      </Row>
    );
    case "notes": return (
      <Row title={`Read your trainer’s notes for ${s.dog}`} detail={s.at ? `From your session on ${whenEt(s.at).split(" at ")[0]}.` : "From your one-on-one session."}>
        <Go href="/member/one-on-one#notes-h" about={`the notes for ${s.dog}`}>Read</Go>
      </Row>
    );
    case "outreach": return (
      <Row title={s.agreed ? `Your outreach for WCF: ${s.count === 1 ? "1 task" : `${s.count} tasks`}` : "Get started with outreach for WCF"} detail={outreachWords(s)} late={s.late > 0}>
        <Go href="/member/outreach" about="your outreach">Open</Go>
      </Row>
    );
    case "photo": return (
      <Row title="Add your photo" detail="So WCF staff and the people in your class know who you are.">
        <Go href="/member/photo" about="your photo">Add</Go>
      </Row>
    );
  }
}

function Row({ title, detail, late = false, children }: { title: string; detail: string; late?: boolean; children?: ReactNode }) {
  return (
    <li className={late ? "late" : undefined}>
      <div className="to-do-what"><strong>{title}</strong><span>{detail}</span></div>
      {children}
    </li>
  );
}

function Go({ href, about, children }: { href: string; about: string; children: string }) {
  return <a className="btn-line" href={href} onClick={onLink}>{children}<span className="sr-only">, {about}</span></a>;
}

/** The link to a make-up is only ever in email, so the button sends that email again. */
function Makeup({ s }: { s: Extract<Step, { kind: "makeup" }> }) {
  const { busy, msg, run } = useAction(memberError);
  const until = dueText(s.until);
  const detail = [
    until ? `Open until ${until}.` : "Open now.",
    s.required && "Please don’t skip this one: the rest of the class builds on Week 1.",
    s.watchedEnough && "You’ve watched the session. The worksheet is still to do.",
  ].filter(Boolean).join(" ");
  return (
    <li>
      <div className="to-do-what"><strong>Week {s.week} make-up</strong><span>{detail}</span></div>
      <button type="button" className="btn-line" disabled={busy}
        onClick={() => void run(() => memberApi.makeupLink(s.week), "We emailed your make-up link. Check your inbox and spam folder.")}>
        {busy ? "Sending…" : "Email me my link"}<span className="sr-only"> for the Week {s.week} make-up</span>
      </button>
      <Message msg={msg} />
    </li>
  );
}
