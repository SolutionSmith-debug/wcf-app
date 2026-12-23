import "../styles/todo.css";
import { useState } from "react";
import { ago, dueDate } from "../lib/format";
import { onLink } from "../lib/router";
import { TODO_AREAS, type TodoGroup, type TodoItem } from "../lib/todo";
import { WorkList } from "./WorkList";

/** One kind of work inside a track: what it is, how many, where it is done, and the rows (the first few until asked for all). */
export function TodoGroupView({ group: g, first }: { group: TodoGroup; first: number }) {
  const [all, setAll] = useState(false);
  const a = TODO_AREAS[g.area];
  const total = g.work.length + g.items.length;
  const shown = all ? total : first;
  return (
    <div className="todo-group">
      <div className="todo-head">
        <h3>{a.label} <span className="todo-n">({g.count})</span></h3>
        {g.area === "followups" ? null : <a href={a.href} onClick={onLink} className="see-all">Open {a.page}<span className="sr-only"> for {a.label.toLowerCase()}</span></a>}
      </div>
      {g.work.length > 0 && <WorkList items={g.work.slice(0, shown)} empty="" />}
      {g.items.length > 0 && (
        <ul className="todo-rows">
          {g.items.slice(0, shown).map((i) => <TodoRow key={`${i.area}:${i.id}`} item={i} />)}
        </ul>
      )}
      {total > first && (
        <button type="button" className="link-btn todo-more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${total}`}<span className="sr-only"> {a.label.toLowerCase()}</span>
        </button>
      )}
    </div>
  );
}

function TodoRow({ item: i }: { item: TodoItem }) {
  const outside = i.href.startsWith("https://");
  return (
    <li className="todo-row">
      <div className="work-main">
        {outside
          ? <a className="work-name" href={i.href} target="_blank" rel="noopener noreferrer">{i.title}<span className="sr-only"> (opens in Salesforce)</span></a>
          : <a className="work-name" href={i.href} onClick={onLink}>{i.title}</a>}
        {i.detail && <span className="work-meta">{i.detail}</span>}
      </div>
      <div className="todo-when">
        {i.late && <span className="tag-overdue">{i.due ? "Overdue" : "Late"}</span>}
        {i.due ? <span className="age">Due {dueDate(i.due)}</span> : i.since && <span className="age">{waiting(i.since)}</span>}
      </div>
    </li>
  );
}

/** "Waiting since today", "Waiting since 4 days ago" reads badly, so: "New today", "Waiting 4 days". */
function waiting(since: string): string {
  const t = ago(`${since}T12:00:00`);
  if (t === "today") return "New today";
  if (t === "yesterday") return "Since yesterday";
  return t.endsWith(" days ago") ? `Waiting ${t.slice(0, -4)}` : `Since ${t}`;
}
