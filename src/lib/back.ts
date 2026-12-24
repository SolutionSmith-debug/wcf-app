/** Where a person's page goes back to: the page they were opened from, or People when it was opened by its address. */
const NAMES: [path: RegExp, label: string][] = [
  [/^\/$/, "Home"], [/^\/people$/, "People"], [/^\/work$/, "Everything waiting"], [/^\/summary/, "Summaries"], [/^\/resiliency$/, "Resiliency"],
  [/^\/resiliency\/next$/, "Next class"], [/^\/service-dog$/, "Service Dog"], [/^\/volunteers$/, "Volunteers"], [/^\/approvals$/, "Approvals"],
];

export function backTo(state: unknown): { href: string; label: string } {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from !== "string" || !/^\/(?!\/)/.test(from)) return { href: "/people", label: "People" };
  const path = from.split("?")[0];
  return { href: from, label: NAMES.find(([re]) => re.test(path))?.[1] ?? "Back" };
}
