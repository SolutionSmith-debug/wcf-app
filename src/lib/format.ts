const DAY = 86_400_000;

export function ago(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = Math.floor((Date.now() - t) / DAY);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 30) return `${d} days ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function shortDate(ymdOrIso: string | null): string {
  if (!ymdOrIso) return "";
  const t = Date.parse(ymdOrIso.length === 10 ? ymdOrIso + "T12:00:00" : ymdOrIso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function timeOfDay(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export const TRACK_LABEL: Record<string, string> = {
  resiliency: "Resiliency",
  k9: "Service dog",
  community: "Community",
};
