import { HANDBOOK_FILES, type DogHandbook as Handbook, type HandbookFile } from "../lib/dog-handbook";
import { LessonNotes } from "./LessonNotes";

const FILES: Record<HandbookFile, string> = { pdf: "Download the handbook (PDF)", xlsx: "Download the feeding tracker (Excel)" };

/** WCF's nutrition and feeding handbook, part by part, with its files on top. from: where the files are. For handlers and staff. */
export function DogHandbook({ data, from }: { data: Handbook; from: string }) {
  if (!data.book) return <p className="empty">The handbook isn&rsquo;t here yet.</p>;
  const files = HANDBOOK_FILES.filter((f) => data.files.includes(f));
  return (
    <div className="handbook">
      <p>WCF&rsquo;s nutrition and feeding handbook for working dogs. Press a part to open it.</p>
      {files.length > 0 && <p className="row-actions">{files.map((f) => <a key={f} className="btn-line" href={`${from}/${f}`} download>{FILES[f]}</a>)}</p>}
      {data.book.steps.map((s, i) => (
        <details key={i} className="panel fold" open={i === 0}>
          <summary><span className="fold-head"><h2>{i + 1}. {s.title}</h2></span></summary>
          <div className="fold-body ls-notes"><LessonNotes notes={s.notes} top={3} /></div>
        </details>
      ))}
    </div>
  );
}
