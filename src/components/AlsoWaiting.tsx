import "../styles/todo.css";
import { onLink } from "../lib/router";
import { TODO_AREAS, todoSections } from "../lib/todo";
import { useTodo } from "../lib/useTodo";

/** Home: the kinds of work waiting on this person besides follow-ups, one line each. Nothing waiting, nothing shown. */
export function AlsoWaiting() {
  const { data, shop } = useTodo();
  if (!data) return null;
  const rows = todoSections(data, shop, "yours").flatMap((s) => s.groups.filter((g) => g.area !== "followups").map((g) => ({ ...g, track: s.track, label: s.label })));
  if (rows.length === 0) return null;
  return (
    <section className="panel" aria-labelledby="also">
      <div className="panel-head">
        <h2 id="also">Also waiting on you</h2>
        <a href="/work" onClick={onLink} className="see-all">See everything</a>
      </div>
      <ul className="todo-lines">
        {rows.map((r) => (
          <li key={r.area}>
            <a href={`/work?track=${r.track}`} onClick={onLink}>
              <span className="todo-count">{r.count}</span>
              <span className="todo-what">{TODO_AREAS[r.area].label}</span>
              <span className="todo-track-name">{r.label}</span>
              {r.late > 0 && <span className="tag-overdue">{r.late} overdue</span>}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
