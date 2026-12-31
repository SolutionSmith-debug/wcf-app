import "../../styles/grants.css";
import { useState } from "react";
import { Adder } from "../events/PlanParts";
import { Filter } from "../Filter";
import { LoadError } from "../LoadError";
import { OpForm } from "../OpForm";
import { JumpTo, Section } from "../Section";
import { GRANT_PARTS, allAsText, isGap, needsCheck, rowsOf, yearKey, yearOf, yearsShown, type GrantAnswer, type GrantAnswerSave, type GrantRow } from "../../lib/grant-answers";
import { grantApi, grantErrorText } from "../../lib/grant-answers-api";
import { useData } from "../../lib/useData";
import { AnswerRow } from "./AnswerRow";
import { CopyButton } from "./CopyButton";
import { ownFields } from "./fields";
import { CountedToday, GrantsWon, YearFiguresTable } from "./Figures";

type Show = "all" | "gaps" | "check";
const SHOWS: { key: Show; label: string }[] = [{ key: "all", label: "Everything" }, { key: "gaps", label: "No answer yet" }, { key: "check", label: "Check first" }];

/** What grant forms ask WCF for, one line for each question, with a button that copies the answer (Seth, Dec 31 2026). */
export function GrantAnswers() {
  const { data, err, retry } = useData(grantApi.list, "grant-answers", { text: grantErrorText });
  const [now, setNow] = useState<GrantAnswer[] | null>(null);
  const [show, setShow] = useState<Show>("all"), [text, setText] = useState("");
  /** Questions without an answer that someone opened to answer. */
  const [opened, setOpened] = useState<string[]>([]);
  if (!data) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const answers = now ?? data.answers, { today } = data, rows = rowsOf(answers);
  const put = (a: GrantAnswer) => setNow([...answers.filter((x) => x.key !== a.key), a]);
  const drop = (key: string) => setNow(answers.filter((x) => x.key !== key));

  const years = answers.filter((a) => yearOf(a.key) !== null), byYear = (y: number) => years.find((a) => a.key === yearKey(y));
  const shownYears = yearsShown(today, years.filter((a) => a.answer).map((a) => yearOf(a.key)!));
  const yearGaps = shownYears.filter((y) => !byYear(y)?.answer).length, yearChecks = shownYears.filter((y) => byYear(y)?.answer && byYear(y)!.check).length;
  const inShow = (r: GrantRow, s: Show) => s === "all" || (s === "gaps" ? isGap(r) : needsCheck(r, today));
  const total = { all: rows.length + shownYears.length, gaps: rows.filter(isGap).length + yearGaps, check: rows.filter((r) => needsCheck(r, today)).length + yearChecks };
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = (...parts: (string | null | undefined)[]) => { const all = parts.join(" ").toLowerCase(); return words.every((w) => all.includes(w)); };
  const shown = rows.filter((r) => inShow(r, show) && found(r.label, r.hint, r.a?.answer));
  const yearsIn = words.length ? found("money by year revenue spending program administration fundraising net assets employees tax return 990") && show === "all" : show === "all" || (show === "gaps" ? yearGaps : yearChecks) > 0;
  const plain = show === "all" && !words.length;
  // On the whole page, a question nobody has answered is only its name at the end of its part, so the answers stand close together.
  const short = (r: GrantRow) => plain && isGap(r) && !r.a?.note && !opened.includes(r.key);
  const parts = GRANT_PARTS.map((p) => ({ ...p, rows: shown.filter((r) => r.part === p.key && !short(r)), bare: shown.filter((r) => r.part === p.key && short(r)) }))
    .filter((p) => p.rows.length + p.bare.length > 0 || (p.key === "money" && yearsIn));
  const given = rows.filter((r) => r.a?.answer).length;

  return (
    <>
      <section className="panel ga-top" aria-label="Find an answer">
        <p className="ga-how">Press Copy beside an answer, then paste it into the funder&rsquo;s form.</p>
        <div className="field ga-find">
          <label htmlFor="ga-find">Find a question or an answer</label>
          <input id="ga-find" type="search" autoComplete="off" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Filter label="Show" wrap>
          {SHOWS.map((s) => <button key={s.key} type="button" className="chip" aria-pressed={s.key === show} onClick={() => setShow(s.key)}>{s.label} ({total[s.key]})</button>)}
        </Filter>
        <nav className="ga-jump" aria-label="Parts of this page">
          {parts.map((p) => <JumpTo key={p.key} id={`ga-${p.key}`} className="link-btn">{p.title}</JumpTo>)}
        </nav>
        {given > 0 && <p className="ga-all"><CopyButton look="big" text={allAsText(answers, today)} what={`: ${given} answers and the money by year`}>Copy every answer</CopyButton></p>}
      </section>
      {parts.length === 0 && <p className="empty">{words.length ? "Nothing matches that." : show === "gaps" ? "Every question has an answer." : "Nothing has to be checked."}</p>}
      {parts.map((p) => (
        <Section key={`${p.key}-${plain}`} id={`ga-${p.key}`} title={p.title} hint={p.hint ?? undefined} fold={p.key === "each" && plain ? "Why the grant is needed, what it pays for, how much. Written fresh each time." : undefined}>
          {p.key === "money" && yearsIn && <YearFiguresTable years={shownYears} byYear={byYear} onSaved={put} />}
          {p.key === "results" && plain && <CountedToday today={today} />}
          {p.rows.length > 0 && <ul className="ga-list">{p.rows.map((r) => <AnswerRow key={r.key} r={r} today={today} start={opened.includes(r.key)} onSaved={put} onGone={drop} />)}</ul>}
          {p.bare.length > 0 && (
            <div className="ga-bare">
              <h3 className="sub-h">No answer yet</h3>
              <ul>{p.bare.map((r) => <li key={r.key}><button type="button" className="link-btn" onClick={() => setOpened([...opened, r.key])}><span className="sr-only">Answer: </span>{r.label}</button></li>)}</ul>
            </div>
          )}
          {p.key === "money" && plain && <GrantsWon />}
        </Section>
      ))}
      {plain && (
        <Section id="ga-add" title="Add a question" fold="For something a form asked that isn&rsquo;t here yet.">
          <Adder label="Add a question">
            {(close) => (
              <OpForm fields={ownFields} submit="Add it" red text={grantErrorText} initial={{ asOf: today }}
                run={(b) => grantApi.save({ ...(b as unknown as GrantAnswerSave), key: null, seen: null })} onDone={(d) => { close(); put(d.answer); }} />
            )}
          </Adder>
        </Section>
      )}
    </>
  );
}
