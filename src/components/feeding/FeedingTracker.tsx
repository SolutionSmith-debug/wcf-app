import "../../styles/feeding.css";
import type { ReactNode } from "react";
import type { FoodItem } from "../../lib/dog-foods";
import type { FeedingBook, FeedingChange, FeedingTab } from "../../lib/feeding";
import { PageTabs } from "../PageTabs";
import { FeedingLog } from "./FeedingLog";
import { FeedingPlanTab } from "./FeedingPlanTab";
import { FeedingReviewTab } from "./FeedingReview";
import { FeedingSupplies } from "./FeedingSupplies";

/** How a page saves one change. save says whether it worked, so a form knows to close; said is what to show beside the button. */
export interface Edit { busy: boolean; said: ReactNode; save: (what: FeedingChange, body: Record<string, unknown>, done: string) => Promise<boolean> }

const WORDS: Record<FeedingTab, string> = { log: "Daily log", plan: "Plan", review: "Over time", supplies: "Cost and supply" };
export const feedingHref = (base: string, t: FeedingTab): string => (t === "log" ? base : `${base}?tab=${t}`);

/**
 * One dog's feeding tracker, for its handler and for staff. edit null = read only. book without supplies = what a handler pays, which
 * only they see. base: the page's own address. look: what WCF said about the plan. record: where the PDF comes from; null = not from here.
 */
export function FeedingTracker({ name, book, foods, edit, tab, base, look, record, staff = false }: {
  name: string; book: Omit<FeedingBook, "supplies"> & { supplies?: FeedingBook["supplies"] }; foods: FoodItem[]; edit: Edit | null; tab: FeedingTab; base: string; look: ReactNode; record: string | null; staff?: boolean;
}) {
  const buys = book.supplies !== undefined && edit !== null, on = tab === "supplies" && !buys ? "log" : tab, tabs: FeedingTab[] = buys ? ["log", "plan", "review", "supplies"] : ["log", "plan", "review"];
  return (
    <>
      <PageTabs label="Feeding tracker" tabs={tabs.map((t) => ({ href: feedingHref(base, t), label: WORDS[t], on: t === on }))} />
      {on === "log" && <FeedingLog name={name} book={book} foods={foods} edit={edit} />}
      {on === "plan" && <FeedingPlanTab name={name} book={book} foods={foods} edit={edit} look={look} />}
      {on === "review" && <FeedingReviewTab name={name} book={book} record={record} />}
      {on === "supplies" && edit && <FeedingSupplies name={name} book={{ ...book, supplies: book.supplies ?? null }} foods={foods} edit={edit} staff={staff} />}
    </>
  );
}
