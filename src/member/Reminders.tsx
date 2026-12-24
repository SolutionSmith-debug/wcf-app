import type { DueReminder } from "../lib/handler";
import { longDay } from "./parts";

/** When a record is due, in words. */
export function dueWhen(r: DueReminder): string {
  if (r.days > 1) return `Due ${longDay(r.dueOn)}, in ${r.days} days`;
  if (r.days === 1) return `Due tomorrow, ${longDay(r.dueOn)}`;
  if (r.days === 0) return "Due today";
  if (r.days === -1) return `Was due yesterday, ${longDay(r.dueOn)}`;
  return `Was due ${longDay(r.dueOn)}, ${-r.days} days ago`;
}

/**
 * On My dog: dog records coming due (30 days ahead) or past due, from the next due dates handlers give with their records.
 * A newer record of the same kind ends the reminder. My steps lists the same ones under To do.
 */
export function DueReminders({ items }: { items: DueReminder[] | undefined }) {
  if (!items?.length) return null;
  const past = items.some((r) => r.days < 0);
  return (
    <section className="panel" aria-labelledby="due-h">
      <div className="panel-head"><h2 id="due-h">{past ? "Dog records due" : "Dog records coming due"}</h2></div>
      <ul className="due-list">
        {items.map((r) => (
          <li key={`${r.dog}-${r.what}-${r.dueOn}`} className={r.days < 0 ? "past" : undefined}>
            <strong>{r.dog}: {r.what}</strong>
            <span>{dueWhen(r)}</span>
          </li>
        ))}
      </ul>
      <p className="hint">When you have the new record, add it below with the date the next one is due. The reminder then goes away.</p>
    </section>
  );
}
