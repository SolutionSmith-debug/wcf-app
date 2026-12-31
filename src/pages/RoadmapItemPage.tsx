import "../styles/roadmap.css";
import { useState } from "react";
import { Adder } from "../components/events/PlanParts";
import { LoadError } from "../components/LoadError";
import { OpForm } from "../components/OpForm";
import { Day, NOTE, Out, Stands, UpdateForm, Waits, changedWords, roadFields } from "../components/RoadmapParts";
import { Said } from "../components/Said";
import { Section } from "../components/Section";
import { shortDate, timeOfDay } from "../lib/format";
import { ROAD, idsIn, itemHref, relationScore, roadField, type RoadChange, type RoadDetail, type RoadField, type RoadItem, type RoadKind, type RoadSave } from "../lib/roadmap";
import { roadApi, roadErrorText } from "../lib/roadmap-api";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";

/** One line of the roadmap: where it stands, the form that keeps it right, what it is connected to, and everything that ever changed. */
export function RoadmapItemPage({ id }: { id: string }) {
  const { data, err, retry } = useData(() => roadApi.one(id), id, { text: roadErrorText });
  // For what this line is connected to. If it can't be read, the page is whole without it.
  const { data: list } = useData(roadApi.list, "roadmap", { text: roadErrorText });
  const [now, setNow] = useState<RoadDetail | null>(null), [said, setSaid] = useState<string | null>(null);
  const d = now ?? data;
  if (!d) return <><h1>Executive roadmap</h1>{err ? <LoadError err={err} retry={retry} /> : <p className="empty">Loading…</p>}</>;
  const r = d.item, info = ROAD[r.kind], all = list?.items.map((x) => (x.id === r.id ? r : x)) ?? [];
  const saved = (x: RoadDetail, words: string) => { setNow(x); setSaid(words); };
  const rest = (f: RoadField) => !info.quick.includes(f.key);
  return (
    <>
      <div className="page-head">
        <h1>{r.values.title}</h1>
        <p className="fresh">{info.prefix !== null && <strong>{r.code}. </strong>}{info.one[0].toUpperCase() + info.one.slice(1)}{info.closed && ", for super admins only"}. {changedWords(r.changedOn, r.changedBy)}</p>
      </div>
      <Said text={said} />
      <Section id="stands" title="Where it stands">
        {r.off && <p className="notice">This was taken off the roadmap. Put it back before you change it.</p>}
        <p className="road-top"><Stands r={r} today={d.today} />{r.kind === "relationship" && relationScore(r.values) !== null && <span>Score {relationScore(r.values)}</span>}</p>
        {r.kind === "milestone" && list && <Waits r={r} ctx={{ today: d.today, all }} />}
        <Facts r={r} today={d.today} onCopied={() => setSaid("Copied. You can paste the caption now.")} />
      </Section>
      {!r.off && (
        <Section id="update" title="Update it">
          <UpdateForm r={r} all={all} onDone={(x) => saved(x, "Saved.")} />
          {info.fields.some(rest) && (
            <Adder label="Change the other details">
              {(close) => (
                <OpForm key={r.seen} fields={[...roadFields(r.kind, all, rest), NOTE]} initial={r.values} changedOnly submit="Save the details" red text={(e) => roadErrorText(e, r.kind)} onDone={(x: RoadDetail) => { close(); saved(x, "Saved."); }}
                  run={({ note, ...values }) => roadApi.save({ id: r.id, kind: r.kind, code: null, values: values as RoadSave["values"], note: (note as string | undefined) ?? null, seen: r.seen })} />
              )}
            </Adder>
          )}
        </Section>
      )}
      <Connected r={r} all={all} />
      <Section id="history" title="What changed" count={d.history.length}>
        <ol className="road-history">{d.history.map((h) => <Change key={h.id} h={h} kind={r.kind} />)}</ol>
      </Section>
      <OnOff key={r.seen} r={r} onDone={saved} />
    </>
  );
}

function Facts({ r, today, onCopied }: { r: RoadItem; today: string; onCopied: () => void }) {
  const fields = ROAD[r.kind].fields.filter((f) => f.key !== "title"), has = fields.filter((f) => r.values[f.key]), empty = fields.filter((f) => !r.values[f.key]);
  const brief = has.filter((f) => !["area", "link"].includes(f.type)), long = has.filter((f) => f.type === "area"), links = has.filter((f) => f.type === "link");
  return (
    <>
      {brief.length > 0 && <dl className="facts dates road-facts">{brief.map((f) => <div key={f.key}><dt>{f.label}</dt><dd>{f.type === "date" ? <Day day={r.values[f.key]} today={today} plain={f.key !== "due"} /> : f.type === "email" ? <a className="link-btn" href={`mailto:${r.values[f.key]}`}>{r.values[f.key]}</a> : r.values[f.key]}</dd></div>)}</dl>}
      {long.map((f) => (
        <div key={f.key} className="road-long">
          <h3>{f.label}</h3>
          <p>{r.values[f.key]}</p>
          {f.key === "caption" && <button type="button" className="btn-line" onClick={() => void navigator.clipboard?.writeText(r.values.caption!).then(onCopied)}>Copy the caption</button>}
        </div>
      ))}
      {links.length > 0 && <ul className="road-links">{links.map((f) => <li key={f.key}><Out href={r.values[f.key]!}>{f.label}</Out></li>)}</ul>}
      {empty.length > 0 && <p className="hint road-empty">Nothing yet for: {empty.map((f) => f.label.toLowerCase()).join(", ")}.</p>}
    </>
  );
}

/** Lines that name this one, and the ones it names. */
function Connected({ r, all }: { r: RoadItem; all: RoadItem[] }) {
  const on = all.filter((x) => !x.off && x.id !== r.id), code = r.code.toUpperCase(), same = (a: RoadItem) => a.values.title?.toLowerCase() === r.values.title?.toLowerCase();
  const names = (x: RoadItem, key: string) => idsIn(x.values[key]).some((c) => c.toUpperCase() === code);
  const mine = (key: string) => { const want = idsIn(r.values[key]).map((c) => c.toUpperCase()); return on.filter((x) => (x.kind === "milestone" || x.kind === "decision") && want.includes(x.code.toUpperCase())); };
  const groups: [string, RoadItem[]][] = r.kind === "milestone" ? [
    ["It waits on", mine("needs")], ["These wait on it", on.filter((x) => x.kind === "milestone" && names(x, "needs"))], ["Decisions about it", on.filter((x) => x.kind === "decision" && names(x, "milestones"))], ["Relationships that help it", on.filter((x) => x.kind === "relationship" && names(x, "milestones"))],
  ] : r.kind === "decision" ? [["Milestones it is about", mine("milestones")], ["Milestones that wait on it", on.filter((x) => x.kind === "milestone" && names(x, "needs"))]]
    : r.kind === "relationship" ? [["Milestones it helps", mine("milestones")], ["Signals about it", on.filter((x) => x.kind === "signal" && same(x))]]
      : r.kind === "signal" ? [["The relationship", on.filter((x) => x.kind === "relationship" && same(x))]] : [];
  const shown = groups.filter(([, rows]) => rows.length > 0);
  if (!shown.length) return null;
  return (
    <Section id="connected" title="Connected to this">
      {shown.map(([title, rows]) => (
        <div key={title} className="road-long"><h3>{title}</h3><ul className="road-list">{rows.map((x) => <li key={x.id}><a className="go" href={itemHref(x.id)} onClick={onLink}>{ROAD[x.kind].prefix !== null && `${x.code}: `}{x.kind === "signal" ? x.values.finding?.slice(0, 120) ?? x.values.title : x.values.title}</a></li>)}</ul></div>
      ))}
    </Section>
  );
}

const WHAT: Record<RoadChange["what"], string> = { add: "Added", change: "Changed", off: "Taken off the roadmap", back: "Put back on the roadmap" };
function Change({ h, kind }: { h: RoadChange; kind: RoadKind }) {
  const say = (key: string, v: string | null) => (v === null ? "nothing" : roadField(kind, key)?.type === "date" ? shortDate(v) : v);
  return (
    <li>
      <p><strong>{h.what === "change" && !h.fields.length ? "Note" : WHAT[h.what]}</strong>{h.workbook && " from a workbook"}, {shortDate(h.on)}, {timeOfDay(h.on)}{h.by && ` by ${h.by}`}</p>
      {h.note && <p className="road-note">{h.note}</p>}
      {h.fields.length > 0 && <dl>{h.fields.map((f) => <div key={f.key}><dt>{roadField(kind, f.key)?.label}</dt><dd><span className="road-was">Was: {say(f.key, f.was)}</span><span>Now: {say(f.key, f.now)}</span></dd></div>)}</dl>}
    </li>
  );
}

function OnOff({ r, onDone }: { r: RoadItem; onDone: (d: RoadDetail, words: string) => void }) {
  const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  const go = (off: boolean) => {
    setBusy(true);
    setErr(null);
    roadApi.off(r.id, off, r.seen).then((d) => onDone(d, off ? "It's off the roadmap. Its history stays, and you can put it back." : "It's back on the roadmap.")).catch((e: unknown) => { setErr(roadErrorText(e)); setBusy(false); });
  };
  return (
    <Section id="off" title={r.off ? "Put it back" : "Take it off the roadmap"} hint={r.off ? undefined : "For something that no longer belongs here. If the work was called off, set its status instead, so people can see that."}>
      {r.off ? <button type="button" className="btn-red" disabled={busy} onClick={() => go(false)}>Put it back on the roadmap</button>
        : !sure ? <button type="button" className="btn-line" onClick={() => setSure(true)}>Take it off</button> : (
          <div className="road-sure" role="group" aria-label="Take this off the roadmap">
            <p>Take this off the roadmap? Nothing is deleted.</p>
            <button type="button" className="btn-stop" disabled={busy} onClick={() => go(true)}>Yes, take it off</button>
            <button type="button" className="btn-line" disabled={busy} onClick={() => setSure(false)}>Keep it</button>
          </div>
        )}
      {err && <p className="error" role="alert">{err}</p>}
    </Section>
  );
}
