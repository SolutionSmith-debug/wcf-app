import { useEffect, useRef, type ReactNode } from "react";
import { useMyTrack } from "../lib/my-track";
import { onLink } from "../lib/router";

interface SectionProps {
  id: string; title: string; count?: number; available?: boolean; hint?: string; closed?: string;
  /** Folds the panel shut, with this one line still showing under its title. A link to #<id> opens it. */
  fold?: ReactNode;
  children: ReactNode;
}

/** A titled panel with a count, and a plain "no access" message when Salesforce didn't share the data. */
export function Section(props: SectionProps) {
  const { id, title, count, available = true } = props;
  const box = useRef<HTMLDetailsElement>(null);
  // A link can end in #<section>: Home opens a page at the list where the work is.
  useEffect(() => {
    if (location.hash !== `#${id}`) return;
    if (box.current) box.current.open = true;
    document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [id]);
  const head = <h2 id={id}>{title}{count !== undefined && available && <span className="head-count"> ({count})</span>}</h2>;
  const body = (
    <>
      {props.hint && <p className="hint">{props.hint}</p>}
      {available ? props.children : <p className="empty">{props.closed ?? "Your Salesforce access doesn\u2019t include this list."}</p>}
    </>
  );
  if (props.fold && available) {
    return (
      <details ref={box} className="panel fold">
        <summary><span className="fold-head">{head}<span className="fold-said">{props.fold}</span></span></summary>
        <div className="fold-body">{body}</div>
      </details>
    );
  }
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-head">{head}</div>
      {body}
    </section>
  );
}

/** A link to a panel on the same page. A folded one opens first. */
export function JumpTo({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const go = (e: React.MouseEvent) => {
    const head = document.getElementById(id);
    if (!head) return;
    e.preventDefault();
    const box = head.closest("details");
    if (box) box.open = true;
    const stop = box?.querySelector("summary") ?? head;
    if (stop === head) head.tabIndex = -1;
    stop.focus({ preventScroll: true });
    head.scrollIntoView({ block: "start" });
  };
  return <a className={className} href={`#${id}`} onClick={go}>{children}</a>;
}

/** A person's name, in the cut frame (Seth, Dec 24 2026: "brand the name buttons with our cut rectangle"). */
export function PersonLink({ id, name }: { id: string | null; name: ReactNode }) {
  // Someone who only runs classes has no person page to open: their page on each person is in the class dashboard.
  const opens = useMyTrack().track !== "facilitator";
  return id && opens ? <a href={`/person/${id}`} className="link-btn plink" onClick={onLink}>{name}</a> : <span>{name}</span>;
}
