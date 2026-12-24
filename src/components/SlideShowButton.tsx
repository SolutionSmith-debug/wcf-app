/** Opens the presenter's view of a week's slides in a window of its own, so this page stays where it is. */
export function SlideShowButton({ week, label }: { week: number; label?: string }) {
  return (
    <a className="btn-line" href={`/resiliency/present?week=${week}`} target="_blank" rel="noreferrer">
      {label ?? <>Present<span className="sr-only"> the week {week} slides</span></>}<span className="sr-only"> (opens a new tab)</span>
    </a>
  );
}
