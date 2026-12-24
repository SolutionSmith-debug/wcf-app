import { newRecordLabel, type DueReminder } from "../lib/handler";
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
 * Each has a button that opens the record form with what it is already filled in.
 */
export function DueReminders({ items, onAdd }: { items: DueReminder[] | undefined; onAdd: (r: DueReminder) => void }) {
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
            <button type="button" className="btn-line" onClick={() => onAdd(r)}>{newRecordLabel(r.what)}{items.length > 1 && <span className="sr-only"> for {r.dog}</span>}</button>
          </li>
        ))}
      </ul>
      <p className="hint">The reminder goes away once you add the new record.</p>
    </section>
  );
}
