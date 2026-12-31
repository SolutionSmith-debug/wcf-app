import "../styles/documents.css";
import { useState } from "react";
import { AddDocuments, DocumentRows, TakenOff, useSaid, type OnList } from "../components/Documents";
import { Filter } from "../components/Filter";
import { LoadError } from "../components/LoadError";
import { PageTabs } from "../components/PageTabs";
import { Section } from "../components/Section";
import { api } from "../lib/api";
import { docApi, docErrorText } from "../lib/documents-api";
import { DOC_TAB_NAMES, docTabsFor, matches, runsOut, withDog, type DocList, type DocTab } from "../lib/documents";
import { todayEt } from "../lib/format";
import { PART_TITLE } from "../lib/menu-parts";
import { useMyTrack } from "../lib/my-track";
import { useData } from "../lib/useData";

const HINT: Record<DocTab, string> = {
  dogs: "Every document WCF keeps on a dog: the same files as under Files on that dog in Salesforce. What handlers sent is on each dog's page.",
  resiliency: "What the program runs on: handouts, forms, agreements. Papers about one person stay on that person's record, so leave out anything with a participant's name, health or scores.",
  k9: "What the program runs on: forms, agreements, policies. A dog's own papers go under Dogs, and an applicant's stay with the application.",
  community: "Guides, forms, agreements and insurance for events and volunteers. Leave out anything about one volunteer or donor.",
};

/**
 * Documents for every dog and each program (Seth, Dec 31 2026: "Add and edit documents from the back office side for dogs and other programs").
 * Each program's are a page of their own, from its group in the menu. The dogs' and the service dog program's are two tabs of one.
 */
export function DocumentsPage({ tab }: { tab: DocTab | null }) {
  const { track } = useMyTrack(), on = tab ?? docTabsFor(track)[0] ?? "dogs", title = PART_TITLE[on === "resiliency" ? "documents" : on === "community" ? "communityDocuments" : "dogDocuments"];
  const tabs: DocTab[] = on === "dogs" || on === "k9" ? ["dogs", "k9"] : [];
  return (
    <>
      <div className="page-head">
        <h1>{title}</h1>
        <p className="fresh">Add a file, change what it says about it, or put a newer version in its place. The files are kept in Salesforce.</p>
      </div>
      {tabs.length > 0 && <PageTabs label={title} tabs={tabs.map((t) => ({ href: `/documents?tab=${t}`, label: DOC_TAB_NAMES[t], on: t === on }))} />}
      <Shelf key={on} tab={on} />
    </>
  );
}

function Shelf({ tab }: { tab: DocTab }) {
  const { data, err, retry } = useData(() => docApi.list(tab), `documents-${tab}`, { text: docErrorText });
  const dogs = useData(() => (tab === "dogs" ? api.dogs() : Promise.resolve(null)), `documents-dogs-${tab}`);
  const [changed, setChanged] = useState<DocList | null>(null), [said, say] = useSaid();
  const [typed, setTyped] = useState(""), [ending, setEnding] = useState(false);
  const d = changed ?? data;
  if (err && !d) return <LoadError err={err} retry={retry} />;
  if (!d) return <p className="empty">Loading…</p>;
  const names = dogs.data?.dogs ?? [], place = tab === "dogs" ? null : tab;
  const onList: OnList = (list, words) => {
    setChanged(place ? list : withDog(d, list, [...d.documents, ...d.off].find((x) => x.dogId === list.place)?.dogName ?? names.find((x) => x.id === list.place)?.name ?? null));
    say(words);
  };
  const today = todayEt(), soon = d.documents.filter((x) => runsOut(x.until, today)), rows = (ending && soon.length ? soon : d.documents).filter((x) => matches(x, typed));
  return (
    <>
      <Section id="documents" title={DOC_TAB_NAMES[tab]} count={rows.length} hint={HINT[tab]}>
        {said}
        {!place && dogs.err && <LoadError err={dogs.err} retry={dogs.retry} />}
        {d.mayChange && (place || names.length > 0) && <AddDocuments place={place} dogs={names} onList={onList} />}
        {d.documents.length > 5 && (
          <div className="field doc-find">
            <label htmlFor="doc-find">Find a document{place ? "" : " or a dog"}</label>
            <input id="doc-find" type="search" autoComplete="off" maxLength={80} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </div>
        )}
        {soon.length > 0 && (
          <Filter label="Show">
            <button type="button" className="chip" aria-pressed={!ending} onClick={() => setEnding(false)}>All ({d.documents.length})</button>
            <button type="button" className="chip" aria-pressed={ending} onClick={() => setEnding(true)}>Ran out, or soon ({soon.length})</button>
          </Filter>
        )}
        {rows.length ? <DocumentRows key={`${typed}-${ending}`} rows={rows} place={place} mayChange={d.mayChange} onList={onList} /> : <p className="empty">{d.documents.length ? "No document matches that." : "Nothing here yet."}</p>}
      </Section>
      <TakenOff rows={d.off} place={place} mayChange={d.mayChange} onList={onList} />
    </>
  );
}
