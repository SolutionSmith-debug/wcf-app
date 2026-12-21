/** On every member screen, signed in or not. 911 for immediate danger (A.J.'s review, Dec 21 2026). */
export function CrisisLine() {
  return (
    <aside className="crisis" aria-label="Crisis help">
      <strong>In crisis?</strong> <a href="tel:988">Call 988</a> and press 1, or <a href="sms:838255">text 838255</a>. Veterans Crisis Line, day or night.
      {" "}<strong>In immediate danger in the U.S.?</strong> <a href="tel:911">Call 911</a>.
    </aside>
  );
}
