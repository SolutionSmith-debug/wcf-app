import { useDev } from "../../lib/development-api";
import { grantApi } from "../../lib/grant-answers-api";
import type { GrantFacts, LiveData, LiveSource, PublicReturns } from "../../lib/grant-live";

/** Everything on the page that updates by itself, each read on its own, so one that doesn't answer never holds up the other. */
export function useGrantLive(): { data: LiveData; reading: LiveSource[]; failed: string[]; again: () => void } {
  const facts = useDev<GrantFacts>(grantApi.facts, "ga-facts"), returns = useDev<PublicReturns>(grantApi.returns, "ga-returns");
  const wait = (s: LiveSource, x: { data: unknown; err: unknown }): LiveSource[] => (!x.data && !x.err ? [s] : []);
  return {
    data: { facts: facts.data, returns: returns.data },
    reading: [...wait("facts", facts), ...wait("returns", returns)],
    failed: [
      ...(facts.err ? ["the counts from Salesforce"] : []), ...(returns.err ? ["the public tax returns"] : []),
      // Parts Salesforce answered without.
      ...(facts.data && !facts.data.counts ? ["the people served"] : []), ...(facts.data && !facts.data.results ? ["the check-in results"] : []),
    ],
    again: () => { if (returns.err) returns.reload(); if (facts.err || !facts.data?.counts || !facts.data.results) facts.reload(); },
  };
}
