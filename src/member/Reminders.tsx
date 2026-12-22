import type { DueReminder } from "../lib/handler";
import { onLink } from "../lib/router";
import { longDay } from "./parts";

function when(r: DueReminder): string {
  if (r.days > 1) return `Due ${longDay(r.dueOn)}, in ${r.days} days`;
  if (r.days === 1) return `Due tomorrow, ${longDay(r.dueOn)}`;
  if (r.days === 0) return "Due today";
  if (r.days === -1) return `Was due yesterday, ${longDay(r.dueOn)}`;
  return `Was due ${longDay(r.dueOn)}, ${-r.days} days ago`;
}

/**
 * Dog records coming due (30 days ahead) or past due, from the next due dates handlers give with their records.
 * On My steps it links to My dog, where the new record is added; a newer record of the same kind ends the reminder.
 */
export function DueReminders({ items, link = false }: { items: DueReminder[] | undefined; link?: boolean }) {
  if (!items?.length) return null;
  const past = items.some((r) => r.days < 0);
  return (
    <section className="panel" aria-labelledby="due-h">
      <div className="panel-head"><h2 id="due-h">{past ? "Dog records due" : "Dog records coming due"}</h2></div>
      <ul className="due-list">
        {items.map((r) => (
          <li key={`${r.dog}-${r.what}-${r.dueOn}`} className={r.days < 0 ? "past" : undefined}>
            <strong>{r.dog}: {r.what}</strong>
            <span>{when(r)}</span>
          </li>
        ))}
      </ul>
      <p className="hint">{link
        ? "When you have the new record, add it on My dog with the date the next one is due. The reminder then goes away."
        : "When you have the new record, add it below with the date the next one is due. The reminder then goes away."}</p>
      {link && <p><a href="/member/dog" onClick={onLink} className="btn-line">Go to My dog</a></p>}
    </section>
  );
}
