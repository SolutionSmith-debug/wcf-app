/** The digits of a phone number typed so far, without the country's 1. No area code starts with 1; the last four digits can. As in WCF_AppViews.search. */
export function phoneDigits(typed: string): string {
  const d = typed.replace(/\D/g, "");
  return d.startsWith("1") && (typed.trim().startsWith("+") || d.length > 4) ? d.slice(1) : d;
}
