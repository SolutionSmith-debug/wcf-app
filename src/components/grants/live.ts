import type { GrantsData } from "../../lib/development";
import { devApi, receivedApi, useDev } from "../../lib/development-api";
import type { Received } from "../../lib/finance";
import { grantApi } from "../../lib/grant-answers-api";
import type { GrantFacts, LiveData, LiveSource, PublicReturns } from "../../lib/grant-live";

const NAMES: Record<LiveSource, string> = { facts: "the counts from Salesforce", returns: "the public tax returns", received: "the money received", won: "the grants won" };

/** Everything on the page that updates by itself, each read on its own, so one that doesn't answer never holds up the others. */
export function useGrantLive(): { data: LiveData; reading: LiveSource[]; failed: string[]; again: () => void } {
  const from = {
    facts: useDev<GrantFacts>(grantApi.facts, "ga-facts"), returns: useDev<PublicReturns>(grantApi.returns, "ga-returns"),
    received: useDev<Received>(receivedApi, "ga-received"), won: useDev<GrantsData>(devApi.grants, "ga-won"),
  };
  const all = Object.keys(from) as LiveSource[], lost = all.filter((s) => from[s].err);
  return {
    data: { facts: from.facts.data, returns: from.returns.data, received: from.received.data, won: from.won.data },
    reading: all.filter((s) => !from[s].data && !from[s].err),
    failed: [...lost.map((s) => NAMES[s]), ...(from.facts.data ? (["people", "volunteers", "board", "results"] as const).filter((k) => from.facts.data![k] === null).map((k) => PARTS[k]) : [])],
    again: () => lost.forEach((s) => from[s].reload()),
  };
}
/** Parts Salesforce answered without. */
const PARTS = { people: "the people served", volunteers: "the volunteer hours", board: "the directors", results: "the check-in results" } as const;
