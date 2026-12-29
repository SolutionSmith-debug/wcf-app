import { Filter } from "../components/Filter";
import "../styles/run-class.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { shortDate, timeOfDay } from "../lib/format";
import { FILE_MAX, PptxError, readPptx, type ReadDeck } from "../lib/pptx";
import { readPdfSlides } from "../lib/pdf-slides";
import { looksLikePdf } from "../lib/pdf-words";
import { navigate } from "../lib/router";
import { DECK_TITLE_MAX, NOTES_MAX, SLIDES_MAX, TEXT_MAX, TITLE_MAX, WEEKS, blankSlide, fit, type Deck, type Slide } from "../lib/run-class";
import { runApi, runErrorText, slidePicture } from "../lib/run-class-api";
import { ApiError } from "../lib/api";
import { Said } from "../components/Said";
import { SlideShowButton } from "../components/SlideShowButton";
import { SlideView } from "../components/SlideView";

interface Row extends Slide { key: number }
interface Draft { base: string | null; title: string; rows: Row[]; changed: boolean }
let keys = 0;
const rowOf = (s: Slide): Row => ({ ...s, key: ++keys });
const slideOf = ({ title, text, notes, picture, whole, hidden }: Row): Slide => ({ title, text, notes, picture, whole, hidden });
/** Changes not saved yet, by week, so moving around the app doesn't lose them. Gone when the tab closes. */
const drafts = new Map<number, Draft>();
const draftOf = (d: Deck): Draft => ({ base: d.version, title: d.title, rows: d.slides.map(rowOf), changed: false });

const FILE_NO: Record<string, string> = {
  too_big: "That file is over 100 MB. In PowerPoint, use File, Compress Pictures, then try again.",
  old_format: "That's an older PowerPoint file, or one with a password. Open it in PowerPoint and save it as a .pptx without a password.",
  no_slides: "There are no slides in that file.",
  bad_pdf: "That PDF couldn't be read. Save it from PowerPoint again, then try once more.",
  locked_pdf: "That PDF has a password. Save it again without one.",
  bad_file: "That file couldn't be read. Make sure it's a PDF or a PowerPoint file ending in .pptx. From Google Slides, use File, Download, Microsoft PowerPoint.",
};
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One week's slides: bring in a PowerPoint, change any slide and its notes, save. Every class uses the same set. */
export function ClassSlidesPage({ week }: { week: number }) {
  const [deck, setDeck] = useState<Deck | null>(null), [d, setD] = useState<Draft | null>(null), [at, setAt] = useState(0);
  const [err, setErr] = useState<string | null>(null), [problem, setProblem] = useState<ReactNode>(null), [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [clash, setClash] = useState(false);

  useEffect(() => {
    let live = true;
    runApi.deck(week).then((x) => { if (live) { setDeck(x); setD(drafts.get(week) ?? draftOf(x)); } }).catch((e) => live && setErr(runErrorText(e)));
    return () => { live = false; };
  }, [week]);
  useEffect(() => { if (d) { if (d.changed) drafts.set(week, d); else drafts.delete(week); } }, [d, week]);
  const unsaved = !!d?.changed;
  useEffect(() => {
    if (!unsaved) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [unsaved]);

  const change = (f: (x: Draft) => Partial<Draft>) => { setSaid(null); setD((x) => x && { ...x, ...f(x), changed: true }); };
  const edit = (key: number, v: Partial<Slide>) => change((x) => ({ rows: x.rows.map((r) => (r.key === key ? { ...r, ...v } : r)) }));
  const put = (rows: Row[], i: number) => { change(() => ({ rows })); setAt(Math.min(Math.max(i, 0), Math.max(0, rows.length - 1))); };

  const save = async (base = d!.base) => {
    const sent = d!;
    setBusy(true);
    setProblem(null);
    try {
      const x = await runApi.save(week, { base, title: sent.title, slides: sent.rows.map(slideOf) });
      setDeck(x);
      // Anything typed while it was saving is still a change.
      setD((was) => was && { ...was, base: x.version, changed: was.rows !== sent.rows || was.title !== sent.title });
      setClash(false);
      setSaid(`Saved. ${plural(x.slides.length, "slide")} for week ${week}, ready for every class.`);
    } catch (e) {
      const changed = e instanceof ApiError && e.code === "changed";
      setClash(changed);
      if (!changed) setProblem(runErrorText(e));
    } finally { setBusy(false); }
  };
  const theirs = async (keepMine: boolean) => {
    setBusy(true);
    try {
      const x = await runApi.deck(week);
      setDeck(x);
      if (keepMine) return await save(x.version);
      setD(draftOf(x));
      setAt(0);
      setClash(false);
    } catch (e) { setProblem(runErrorText(e)); } finally { setBusy(false); }
  };
  const earlier = async (id: string, on: string | null) => {
    setProblem(null);
    try {
      const x = await runApi.deck(week, id);
      change(() => ({ title: x.title, rows: x.slides.map(rowOf) }));
      setAt(0);
      setSaid(`These are the slides from ${shortDate(on)}. Save to use them again, or undo to go back.`);
    } catch (e) { setProblem(runErrorText(e)); }
  };

  const row = d?.rows[at];
  // How many slides there are right now, for a step that finishes later (a PowerPoint's pictures take a while to go up).
  const count = useRef(0);
  count.current = d?.rows.length ?? 0;
  return (
    <>
      <div className="page-head no-print">
        <h1>Week {week} slides</h1>
        <p className="fresh">Every class uses these.{deck?.savedOn && <> Last changed {shortDate(deck.savedOn)}, {timeOfDay(deck.savedOn)}{deck.by && ` by ${deck.by}`}.</>}</p>
      </div>
      <Filter label="Week" className="no-print">
        {Array.from({ length: WEEKS }, (_, i) => i + 1).map((w) => <button key={w} type="button" className="chip" aria-pressed={w === week} onClick={() => navigate(`/resiliency/slides?week=${w}`)}>Week {w}{drafts.has(w) && w !== week ? " (not saved)" : ""}</button>)}
      </Filter>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p className="empty">Loading…</p>}
      {d && (
        <div className="no-print">
          <div className="slides-bar">
            <button type="button" className="btn-red" disabled={!unsaved || busy} onClick={() => void save()}>{busy ? "Saving…" : "Save the slides"}</button>
            {unsaved && deck && <button type="button" className="btn-line" disabled={busy} onClick={() => { setD(draftOf(deck)); setAt(0); setClash(false); setSaid("Your changes were undone."); }}>Undo my changes</button>}
            {!unsaved && d.rows.length > 0 && <><SlideShowButton week={week} label="Present" /><button type="button" className="btn-line" onClick={() => window.print()}>Print with notes</button></>}
            <span className="muted" role="status">{unsaved ? "Not saved yet" : ""}</span>
          </div>
          {clash && (
            <div className="error" role="alert">
              <p>Someone else saved this week&rsquo;s slides after you opened them. Yours aren&rsquo;t saved yet.</p>
              <p className="form-actions"><button type="button" className="btn-line" disabled={busy} onClick={() => void theirs(true)}>Save mine anyway</button><button type="button" className="btn-line" disabled={busy} onClick={() => void theirs(false)}>Drop mine and open theirs</button></p>
              <p className="muted small">If you save yours, theirs stays in the earlier versions at the bottom of this page.</p>
            </div>
          )}
          {problem && <p className="error" role="alert">{problem}</p>}
          <Said text={said} />
          <Bring week={week} have={d.rows.length} onSlides={(s, keep, name) => {
            // This runs once the pictures are up, which can be a minute after the file was picked. So the new slides go after the
            // slides as they are now: anything typed, added or deleted meanwhile stays.
            const added = s.map(rowOf);
            change((x) => ({ rows: [...(keep ? x.rows : []), ...added], title: x.title && keep ? x.title : x.title || name.slice(0, DECK_TITLE_MAX) }));
            setAt(keep ? count.current : 0);
          }} />
          {(d.rows.length > 0 || unsaved) && <TitleField value={d.title} week={week} onChange={(title) => change(() => ({ title }))} />}
          <div className="slides-edit">
            <SlideList rows={d.rows} at={at} pick={setAt} add={() => put([...d.rows.slice(0, at + 1), rowOf(blankSlide()), ...d.rows.slice(at + 1)], d.rows.length ? at + 1 : 0)} />
            {row && (
              <EditSlide key={row.key} week={week} row={row} n={at + 1} of={d.rows.length} onChange={(v) => edit(row.key, v)}
                onMove={(by) => { const rows = [...d.rows]; rows.splice(at, 1); rows.splice(at + by, 0, row); put(rows, at + by); }}
                onCopy={() => put([...d.rows.slice(0, at + 1), rowOf(slideOf(row)), ...d.rows.slice(at + 1)], at + 1)}
                onDelete={() => { put(d.rows.filter((r) => r.key !== row.key), at); setSaid(`Slide ${at + 1} is out. Nothing changes for classes until you save.`); }} />
            )}
          </div>
          {deck && deck.earlier.length > 0 && (
            <details className="panel">
              <summary>Earlier versions ({deck.earlier.length})</summary>
              <ul className="rows">
                {deck.earlier.map((v) => (
                  <li key={v.id}><span className="row-meta">{[v.on && `${shortDate(v.on)}, ${timeOfDay(v.on)}`, v.by, plural(v.slides, "slide")].filter(Boolean).join(" · ")}</span>
                    <button type="button" className="btn-line" disabled={unsaved} onClick={() => void earlier(v.id, v.on)}>Open<span className="sr-only"> the version from {shortDate(v.on)}</span></button></li>
                ))}
              </ul>
              {unsaved && <p className="hint">Save or undo your changes before opening an earlier version.</p>}
            </details>
          )}
        </div>
      )}
      {d && <Printed week={week} d={d} />}
    </>
  );
}

function TitleField({ value, week, onChange }: { value: string; week: number; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field slides-title">
      <label htmlFor={id}>What week {week} is about</label>
      <input id={id} type="text" maxLength={DECK_TITLE_MAX} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function SlideList({ rows, at, pick, add }: { rows: Row[]; at: number; pick: (i: number) => void; add: () => void }) {
  return (
    <div className="slides-list">
      <ol aria-label="Slides">
        {rows.map((r, i) => (
          <li key={r.key}>
            <button type="button" aria-current={i === at ? "true" : undefined} onClick={() => pick(i)} className={r.hidden ? "cut is-hidden" : "cut"}>
              <span className="slides-n">{i + 1}</span>
              <span className="slides-mini" aria-hidden="true" inert><SlideView slide={r} /></span>
              <span className="sr-only">{r.title || "No title"}</span>
              {r.hidden && <span className="tag">Hidden</span>}
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn-line" disabled={rows.length >= SLIDES_MAX} onClick={add}>{rows.length ? "Add a slide after this one" : "Start with a blank slide"}</button>
    </div>
  );
}

function EditSlide({ week, row: r, n, of, onChange, onMove, onCopy, onDelete }: {
  week: number; row: Row; n: number; of: number; onChange: (v: Partial<Slide>) => void; onMove: (by: number) => void; onCopy: () => void; onDelete: () => void;
}) {
  const id = useId(), file = useRef<HTMLInputElement>(null);
  const [pic, setPic] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const whole = r.whole && !!r.picture, tooMuch = !whole && fit(r.text, !!r.picture).tooMuch;
  const choose = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    setPic(null);
    try {
      const jpeg = await slidePicture(f);
      if (jpeg) onChange({ picture: await runApi.picture(week, jpeg) });
      else setPic("That picture can't be opened here. Try a JPG or PNG.");
    } catch (e) { setPic(runErrorText(e)); } finally { setBusy(false); if (file.current) file.current.value = ""; }
  };
  return (
    <section className="panel slides-one" aria-label={`Slide ${n} of ${of}`}>
      <div className="slides-tools">
        <h2>Slide {n} of {of}</h2>
        <button type="button" className="btn-line" disabled={n === 1} onClick={() => onMove(-1)}>Move up</button>
        <button type="button" className="btn-line" disabled={n === of} onClick={() => onMove(1)}>Move down</button>
        <button type="button" className="btn-line" disabled={of >= SLIDES_MAX} onClick={onCopy}>Copy</button>
        <button type="button" className="btn-line" onClick={onDelete}>Delete</button>
      </div>
      <SlideView slide={r} n={n} label={`How slide ${n} looks`} />
      <div className="field"><label htmlFor={`${id}-t`}>Title</label><input id={`${id}-t`} type="text" maxLength={TITLE_MAX} value={r.title} onChange={(e) => onChange({ title: e.target.value })} /></div>
      <div className="field">
        <label htmlFor={`${id}-b`}>{whole ? "Words in the picture" : "On the slide"}</label>
        <textarea id={`${id}-b`} rows={5} maxLength={TEXT_MAX} value={r.text} aria-describedby={`${id}-bh`} onChange={(e) => onChange({ text: e.target.value })} />
        <span className="hint" id={`${id}-bh`}>{whole ? "For screen readers only, so changing them doesn\u2019t change the slide. To change the slide, change your own file and bring in a new PDF." : "One point on each line. Start a line with two spaces to put it under the one above."}</span>
        {tooMuch && <span className="slides-warn" role="status">That&rsquo;s a lot for one slide. Some of it won&rsquo;t fit: move part of it to a new slide or to your notes.</span>}
      </div>
      <div className="field">
        <label htmlFor={`${id}-n`}>Your notes</label>
        <textarea id={`${id}-n`} rows={5} maxLength={NOTES_MAX} value={r.notes} aria-describedby={`${id}-nh`} onChange={(e) => onChange({ notes: e.target.value })} />
        <span className="hint" id={`${id}-nh`}>Only whoever presents sees these. Leave out anything about a person in the class.</span>
      </div>
      <div className="field">
        <label htmlFor={`${id}-p`}>{r.picture ? "Change the picture" : "Add a picture"}</label>
        <input ref={file} id={`${id}-p`} type="file" accept="image/*" disabled={busy} onChange={(e) => void choose(e.target.files?.[0])} />
        {busy && <span className="hint" role="status">Adding the picture…</span>}
        {pic && <span className="error" role="alert">{pic}</span>}
        {r.picture && <button type="button" className="link-btn slides-off" onClick={() => onChange({ picture: null, whole: false })}>Take the picture off</button>}
      </div>
      {r.picture && <label className="check"><input type="checkbox" checked={r.whole} onChange={(e) => onChange({ whole: e.target.checked })} /><span>The picture fills the whole slide</span></label>}
      <label className="check"><input type="checkbox" checked={r.hidden} onChange={(e) => onChange({ hidden: e.target.checked })} /><span>Hide this slide when presenting</span></label>
    </section>
  );
}

/** Bringing in slides. The file is read here in the browser. A PDF keeps its look: each page is saved as a picture. From a PowerPoint only the words, notes and pictures are saved. */
function Bring({ week, have, onSlides }: { week: number; have: number; onSlides: (s: Slide[], keep: boolean, name: string) => void }) {
  const id = useId(), file = useRef<HTMLInputElement>(null);
  const [read, setRead] = useState<{ deck: ReadDeck; name: string } | null>(null), [doing, setDoing] = useState<string | null>(null), [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ n: number; left: { slide: number; what: string }[]; more: number } | null>(null);
  const use = async (r: { deck: ReadDeck; name: string }, keep: boolean) => {
    const slides: Slide[] = [], left = [...r.deck.left], room = SLIDES_MAX - (keep ? have : 0), from = r.deck.slides.slice(0, room), pics = from.filter((s) => s.picture).length;
    let k = 0;
    setErr(null);
    try {
      for (const [i, { picture, ...s }] of from.entries()) {
        let saved: string | null = null;
        if (picture) {
          setDoing(`Adding picture ${++k} of ${pics}…`);
          const jpeg = await slidePicture(new Blob([picture.bytes as BlobPart]));
          if (jpeg) saved = await runApi.picture(week, jpeg);
          else left.push({ slide: i + 1, what: "a picture this browser couldn't open" });
        }
        slides.push({ ...s, picture: saved });
      }
      onSlides(slides, keep, r.name);
      setDone({ n: slides.length, left: left.sort((a, b) => a.slide - b.slide), more: r.deck.more + r.deck.slides.length - from.length });
      setRead(null);
    } catch (e) { setErr(`${runErrorText(e)} Nothing was changed.`); } finally { setDoing(null); }
  };
  const open = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    setDone(null);
    setRead(null);
    setDoing("Reading the file…");
    try {
      if (f.size > FILE_MAX) throw new PptxError("too_big");
      const bytes = new Uint8Array(await f.arrayBuffer());
      const deck = looksLikePdf(bytes) ? await readPdfSlides(bytes, (n, of) => setDoing(`Reading page ${n} of ${of}…`)) : await readPptx(bytes);
      const r = { deck, name: f.name.replace(/\.(pptx|pdf)$/i, "").replace(/[_-]+/g, " ").trim() };
      if (have) { setRead(r); setDoing(null); } else await use(r, false);
    } catch (e) {
      setErr(FILE_NO[e instanceof PptxError ? e.code : "bad_file"]);
      setDoing(null);
    } finally { if (file.current) file.current.value = ""; }
  };
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>{have ? "Bring in other slides" : "Bring in your slides"}</h2></div>
      <div className="field">
        <label htmlFor={id}>Choose a PDF or a .pptx file</label>
        <input ref={file} id={id} type="file" accept=".pdf,application/pdf,.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" disabled={!!doing} aria-describedby={`${id}-d`} onChange={(e) => void open(e.target.files?.[0])} />
        <span className="hint" id={`${id}-d`}>A PDF keeps your slides as they look: in PowerPoint, use File, Export, PDF. In Google Slides, use File, Download, PDF. Speaker notes don&rsquo;t come with it, so add them here. A PowerPoint file brings the words, notes and one picture a slide, in WCF&rsquo;s look. Keep your original file either way.</span>
      </div>
      {doing && <p role="status">{doing}</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {read && !doing && (
        <div className="run-ask" role="group" aria-label="What to do with the new slides">
          <p>That file has {plural(read.deck.slides.length, "slide")}. Week {week} already has {have}.</p>
          <p className="form-actions">
            <button type="button" className="btn-line" onClick={() => void use(read, false)}>Use them instead</button>
            <button type="button" className="btn-line" disabled={have >= SLIDES_MAX} onClick={() => void use(read, true)}>Add them at the end</button>
            <button type="button" className="link-btn" onClick={() => setRead(null)}>Cancel</button>
          </p>
        </div>
      )}
      {done && (
        <div role="status" className="notice-ok">
          <p>{plural(done.n, "slide")} came over. Look through them, then save.</p>
          {done.more > 0 && <p>{plural(done.more, "slide")} didn&rsquo;t fit: a week holds up to {SLIDES_MAX}.</p>}
          {done.left.length > 0 && <details><summary>{plural(done.left.length, "thing")} didn&rsquo;t come over</summary><ul>{done.left.map((l, i) => <li key={i}>Slide {l.slide}: {l.what}</li>)}</ul></details>}
        </div>
      )}
    </section>
  );
}

/** On paper: every slide with its notes, a backup for the night the internet is down. */
function Printed({ week, d }: { week: number; d: Draft }) {
  return (
    <div className="slides-print" aria-hidden="true">
      <p><strong>Week {week}{d.title && `: ${d.title}`}</strong></p>
      {d.rows.map((r, i) => <div key={r.key}><SlideView slide={r} n={i + 1} /><p>{r.hidden && "(Hidden slide) "}{r.notes || "No notes."}</p></div>)}
    </div>
  );
}
