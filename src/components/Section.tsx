import { useEffect, type ReactNode } from "react";
import { onLink } from "../lib/router";

/** A titled panel with a count, and a plain "no access" message when Salesforce didn't share the data. */
export function Section(props: { id: string; title: string; count?: number; available?: boolean; hint?: string; closed?: string; children: ReactNode }) {
  const { id, title, count, available = true } = props;
  // A link can end in #<section>: My work opens a page at the list where the work is.
  useEffect(() => {
    if (location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [id]);
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-head">
        <h2 id={id}>{title}{count !== undefined && available && <span className="head-count"> ({count})</span>}</h2>
      </div>
      {props.hint && <p className="hint">{props.hint}</p>}
      {available ? props.children : <p className="empty">{props.closed ?? "Your Salesforce access doesn\u2019t include this list."}</p>}
    </section>
  );
}

export function PersonLink({ id, name }: { id: string | null; name: ReactNode }) {
  return id ? <a href={`/person/${id}`} className="plink" onClick={onLink}>{name}</a> : <span>{name}</span>;
}
