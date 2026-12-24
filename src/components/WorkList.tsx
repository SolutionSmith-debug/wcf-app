import { ago, dueDate, TRACK_LABEL } from "../lib/format";
import { reasonWords, statusWords } from "../lib/followups";
import { onLink } from "../lib/router";
import type { WorkItem } from "../lib/types";

const PRI_LABEL = { 1: "Urgent", 2: "Soon", 3: "Normal" } as const;

export function WorkList({ items, empty }: { items: WorkItem[]; empty: string }) {
  if (items.length === 0) return <p className="empty">{empty}</p>;
  return (
    <ul className="work" aria-label="Work items, most urgent first">
      {items.map((i) => (
        <li key={i.id} className={`work-row p${i.priority}`}>
          <span className={`pri p${i.priority}`}>{PRI_LABEL[i.priority]}</span>
          <div className="work-main">
            {i.personId ? (
              <a className="work-name" href={`/person/${i.personId}#follow-up-${i.id}`} onClick={onLink}>{i.personName}</a>
            ) : (
              // Website and partner inquiries have no person page; they are worked on the community summary.
              i.track === "community"
                ? <a className="work-name" href="/summary/community" onClick={onLink}>{i.personName}</a>
                : <span className="work-name">{i.personName}</span>
            )}
            <span className="work-meta">
              {reasonWords(i.reason)} · <span className="track-chip">{TRACK_LABEL[i.track]}</span> · {i.ref}
            </span>
            <span className="work-next">{i.nextAction}</span>
          </div>
          <div className="work-side">
            <span className="status">{statusWords(i.status, true)}</span>
            <span className="age">Opened {ago(i.openedOn)}</span>
            {i.overdue && <span className="tag-overdue">Late</span>}
            <span className="owner">{i.mine ? "Yours" : i.assignedToName ? `Owner: ${i.assignedToName}` : "Unassigned"}</span>
            {i.followUpOn && <span className="age">Follow up {dueDate(i.followUpOn)}</span>}
            {i.lastUpdateBy && <span className="age">Last: {i.lastUpdateBy}, {ago(i.lastUpdateOn)}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}
