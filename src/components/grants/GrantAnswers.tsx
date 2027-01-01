import "../../styles/grants.css";
import { useState } from "react";
import { Adder } from "../events/PlanParts";
import { Filter } from "../Filter";
import { LoadError } from "../LoadError";
import { OpForm } from "../OpForm";
import { JumpTo, Section } from "../Section";
import { GRANT_PARTS, allAsText, bestOf, isConfirmed, isGap, needsCheck, rowsOf, toConfirm, yearKey, yearsShown, type GrantAnswer, type GrantAnswerSave, type GrantRow } from "../../lib/grant-answers";
import { grantApi, grantErrorText } from "../../lib/grant-answers-api";
import { onLink } from "../../lib/router";
import { liveParts, yearFigures, yearsKept } from "../../lib/grant-live";
import { useData } from "../../lib/useData";
import { AnswerRow } from "./AnswerRow";
import { CopyButton } from "./CopyButton";
import { ownFields } from "./fields";
import { CountedNow, YearFiguresTable, type YearShown } from "./Figures";
import { useGrantLive } from "./live";

type Show = "all" | "gaps" | "check" | "confirm";
const SHOWS: { key: Show; label: string; none: string }[] = [
  { key: "all", label: "Everything", none: "" }, { key: "gaps", label: "No answer yet", none: "Every question has an answer." },
  { key: "check", label: "Check first", none: "Nothing has to be checked." }, { key: "confirm", label: "To confirm", none: "Everything typed by hand was confirmed in the last six months." },
];

/** The facts about WCF that grant forms ask for: some count themselves, and the rest say when someone last confirmed them (Seth, Dec 31 2026). */
export function GrantAnswers() {
  const { data, err, retry } = useData(grantApi.list, "grant-answers", { text: grantErrorText }), { data: from, reading, failed, again } = useGrantLive();
  const [now, setNow] = useState<GrantAnswer[] | null>(null);
  const [show, setShow] = useState<Show>("all"), [text, setText] = useState("");
  /** Questions without an answer that someone opened to answer. */
  const [opened, setOpened] = useState<string[]>([]);
  if (!data) return err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>;
  const answers = now ?? data.answers, { today } = data, live = liveParts(answers, from, reading, today), rows = rowsOf(answers, live);
  const put = (a: GrantAnswer) => setNow([...answers.filter((x) => x.key !== a.key), a]);
  const drop = (key: string) => setNow(answers.filter((x) => x.key !== key));

  const years = yearsShown(today, yearsKept(answers, from.returns)).map((year): YearShown => {
    const a = answers.find((x) => x.key === yearKey(year));
    return { year, a, ...yearFigures(a, from.returns?.returns.find((r) => r.year === year)), off: live.off[yearKey(year)] ?? [] };
  });
  const yearCheck = (y: YearShown) => y.off.length > 0 || (!!y.a?.answer && y.a.check);
  const yearIn: Record<Show, (y: YearShown) => boolean> = { all: () => true, gaps: (y) => !y.f, check: yearCheck, confirm: (y) => !!y.a?.answer && !yearCheck(y) && !isConfirmed(y.a, today) };
  const rowIn: Record<Show, (r: GrantRow) => boolean> = { all: () => true, gaps: isGap, check: needsCheck, confirm: (r) => toConfirm(r, today) };
  const total = (s: Show) => rows.filter(rowIn[s]).length + years.filter(yearIn[s]).length;
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = (...parts: (string | null | undefined)[]) => { const all = parts.join(" ").toLowerCase(); return words.every((w) => all.includes(w)); };
  const shown = rows.filter((r) => rowIn[show](r) && found(r.label, r.hint, r.a?.answer, r.live?.answer));
  const yearsHere = words.length > 0 && !found("money by year revenue spending program administration fundraising employees tax return 990") ? [] : years.filter(yearIn[show]);
  const plain = show === "all" && !words.length;
  // On the whole page, a question nobody has answered is only its name at the end of its part, so the answers stand close together.
  const short = (r: GrantRow) => plain && isGap(r) && !r.a?.note && !opened.includes(r.key);
  const parts = GRANT_PARTS.map((p) => ({ ...p, rows: shown.filter((r) => r.part === p.key && !short(r)), bare: shown.filter((r) => r.part === p.key && short(r)) }))
    .filter((p) => p.rows.length + p.bare.length > 0 || (p.key === "money" && yearsHere.length > 0));
  const given = rows.filter((r) => bestOf(r)).length, counted = Object.keys(live.live).length;

  return (
    <>
      <section className="panel ga-top" aria-label="Find a fact">
        <p className="ga-how">What grant forms ask about WCF, kept up to date here. Press Copy to use one.</p>
        {counted > 0 && <p className="ga-how"><b>{counted} answers update by themselves</b>, and so do the counts and the money by year. The rest are typed by hand and say when someone last confirmed them.</p>}
        {failed.length > 0 && <p className="error" role="alert">Couldn&rsquo;t be read just now: {failed.join(", ")}. <button type="button" className="link-btn" onClick={again}>Try again</button></p>}
        <div className="field ga-find">
          <label htmlFor="ga-find">Find a question or an answer</label>
          <input id="ga-find" type="search" autoComplete="off" maxLength={60} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Filter label="Show" wrap>
          {SHOWS.map((s) => <button key={s.key} type="button" className="chip" aria-pressed={s.key === show} onClick={() => setShow(s.key)}>{s.label} ({total(s.key)})</button>)}
        </Filter>
        <nav className="ga-jump" aria-label="Parts of this page">
          {parts.map((p) => <JumpTo key={p.key} id={`ga-${p.key}`} className="link-btn">{p.title}</JumpTo>)}
        </nav>
        {given > 0 && <p className="ga-all"><CopyButton look="big" text={allAsText(rows, years.map((y) => ({ year: y.year, f: y.f, check: yearCheck(y) })))} what={`: ${given} answers and the money by year`}>Copy every answer</CopyButton></p>}
      </section>
      {parts.length === 0 && <p className="empty">{words.length ? "Nothing matches that." : SHOWS.find((s) => s.key === show)!.none}</p>}
      {parts.map((p) => (
        <Section key={`${p.key}-${plain}`} id={`ga-${p.key}`} title={p.title} hint={p.hint ?? undefined}>
          {p.key === "money" && yearsHere.length > 0 && <YearFiguresTable years={yearsHere} today={today} onSaved={put} />}
          {p.key === "results" && plain && from.facts && <CountedNow facts={from.facts} />}
          {p.key === "results" && plain && <p className="ga-see">What changed for people in the Resiliency Program has a tab of its own, with a one-page PDF to attach. <a className="go" href="/development/grants/results" onClick={onLink}>Open Resiliency results</a></p>}
          {p.rows.length > 0 && <ul className="ga-list">{p.rows.map((r) => <AnswerRow key={r.key} r={r} today={today} start={opened.includes(r.key)} onSaved={put} onGone={drop} />)}</ul>}
          {p.bare.length > 0 && (
            <div className="ga-bare">
              <h3 className="sub-h">No answer yet</h3>
              <ul>{p.bare.map((r) => <li key={r.key}><button type="button" className="link-btn" onClick={() => setOpened([...opened, r.key])}><span className="sr-only">Add: </span>{r.label}</button></li>)}</ul>
            </div>
          )}
        </Section>
      ))}
      {plain && (
        <Section id="ga-add" title="Add a question" fold="For something grant forms ask that isn&rsquo;t here yet.">
          <Adder label="Add a question">
            {(close) => (
              <OpForm fields={ownFields} submit="Add it" red text={grantErrorText} initial={{ asOf: today }}
                run={(b) => { const s = b as unknown as GrantAnswerSave; return grantApi.save({ ...s, confirmed: !!s.answer && !s.check, key: null, seen: null }); }} onDone={(d) => { close(); put(d.answer); }} />
            )}
          </Adder>
        </Section>
      )}
    </>
  );
}
