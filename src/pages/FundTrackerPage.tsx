import "../styles/finance.css";
import "../styles/donor-pages.css";
import { useState, type ReactNode } from "react";
import { FundUse } from "../components/FundUse";
import { Section } from "../components/Section";
import { useFirst } from "../components/FirstRows";
import { AsTable, Meters, Slab } from "../components/charts/parts";
import { PART_NAME, PARTS, STOPPED, percentOf, sponsorTotals, standing, totalOf, type Kind, type StaffFunds, type StaffReport, type StaffSponsors } from "../lib/donor-pages";
import { donorPagesError, getFunds, getSponsors } from "../lib/donor-pages-api";
import { etTime, money } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";
import { Filter } from "../components/Filter";

const KIND_MANY: Record<Kind, string> = { Dog: "Dogs", Program: "Programs", Event: "Events", Item: "Items" };
const FIGURES = "/donor-pages", LISTINGS = "/donor-pages?tab=sponsor";

/**
 * Finances > Use of funds: what donors sponsored against each goal, and how WCF used its money. Seth, Dec 23 2026: "We
 * should have that tracker built in for the super admin in the money management for the back office." For super admins
 * and the Donor pages role. Read only: everything is changed on Donor pages. The figures on how money was used come from
 * a filed source and are never added to, or compared with, Money received or QuickBooks.
 */
export function FundTrackerView() {
  const funds = useData<StaffFunds>(getFunds, "use-funds", { text: donorPagesError });
  const sponsors = useData<StaffSponsors>(getSponsors, "use-sponsors", { text: donorPagesError });
  const errs = [...new Set([funds.err, sponsors.err].filter((x) => x !== null))];
  return (
    <>
      {errs.map((e) => <p key={e} className="error" role="alert">{e}</p>)}
      {(!funds.data && !funds.err) || (!sponsors.data && !sponsors.err) ? <p className="empty">Loading…</p> : (
        <>
          {sponsors.data && <InShort s={sponsors.data} reports={funds.data?.reports ?? null} />}
          <Waiting s={sponsors.data} f={funds.data} />
          {sponsors.data && <Sponsored s={sponsors.data} />}
          {funds.data && <Used reports={funds.data.reports} />}
        </>
      )}
    </>
  );
}

/** The figures to lead with: the newest donors can read, or else the newest draft. */
const newest = (reports: StaffReport[]): StaffReport | null => reports.find((r) => r.status === "Published") ?? reports[0] ?? null;

function InShort({ s, reports }: { s: StaffSponsors; reports: StaffReport[] | null }) {
  const t = sponsorTotals(s.listings), r = reports && newest(reports);
  return (
    <Slab label="In short" figure={money(t.given)} text="given toward sponsorships so far"
      facts={[
        { figure: t.open, text: <>open to donors now{t.left > 0 && <>, with {money(t.left)} still to raise</>}</> },
        ...(r ? [{ figure: money(totalOf(r)), text: <>is what WCF spent in {r.period}{r.status === "Draft" && ". A draft: donors can\u2019t see it yet"}</> }] : []),
      ]} />
  );
}

/** What someone should look at. Each line links to the page where it is dealt with. */
function Waiting({ s, f }: { s: StaffSponsors | null; f: StaffFunds | null }) {
  const items: { key: string; what: ReactNode; why: string; href: string; go: string }[] = [];
  if (f && f.reports.length === 0) items.push({ key: "none", what: "How WCF used its money", why: "No figures yet. Donors read that they are being prepared.", href: FIGURES, go: "Add figures" });
  for (const r of f?.reports ?? []) {
    if (r.status === "Draft") items.push({ key: r.id, what: `The ${r.period} figures`, why: "A draft. Donors can\u2019t see them until someone publishes them and writes down who approved them.", href: FIGURES, go: "Check the figures" });
  }
  if (s) {
    for (const l of sponsorTotals(s.listings).stopped) items.push({ key: l.id, what: l.title, why: STOPPED[l.stopped!], href: LISTINGS, go: "Open sponsorships" });
    const drafts = s.listings.filter((l) => l.status === "Draft");
    if (drafts.length === 1) items.push({ key: "drafts", what: drafts[0].title, why: "Still a draft. Donors can\u2019t see it until someone opens it to them.", href: LISTINGS, go: "Open sponsorships" });
    if (drafts.length > 1) items.push({ key: "drafts", what: `${drafts.length} sponsorships`, why: "Still drafts. Donors can\u2019t see them until someone opens them.", href: LISTINGS, go: "Open sponsorships" });
    if (!s.forms.dog || !s.forms.other) items.push({ key: "form", what: "WCF\u2019s donation form", why: `It can\u2019t take a sponsorship${s.forms.dog ? " for a program, an event or an item" : s.forms.other ? " for a dog" : ""} yet, so donors get a button that emails WCF instead.`, href: LISTINGS, go: "Open sponsorships" });
  }
  if (items.length === 0) return null;
  return (
    <Section id="use-waiting" title="Waiting on someone" count={items.length}>
      <ul className="use-waiting">
        {items.map((x) => (
          <li key={x.key}>
            <div><b>{x.what}</b><p className="row-meta">{x.why}</p></div>
            <a className="go" href={x.href} onClick={onLink}>{x.go}<span className="sr-only">: {x.what}</span></a>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Sponsored({ s }: { s: StaffSponsors }) {
  const t = sponsorTotals(s.listings);
  const { shown, more } = useFirst(t.offered, "sponsorships", 12);
  return (
    <Section id="use-sponsors" title="Sponsorships" count={t.offered.length} hint="What donors gave toward each dog, program, event and item. Website gifts, less refunds and added card fees, plus the checks and cash staff typed in.">
      {t.offered.length === 0 ? <p className="empty">Nothing has been offered to donors yet. <a className="go" href={LISTINGS} onClick={onLink}>Add something to sponsor</a></p> : (
        <>
          {t.byKind.length > 1 && <p className="giv-read">{t.byKind.map((k, i) => <span key={k.kind}>{i > 0 && ", "}{i > 0 ? KIND_MANY[k.kind].toLowerCase() : KIND_MANY[k.kind]} <b>{money(k.given)}</b></span>)}.</p>}
          <Meters rows={shown.map((l) => ({
            key: l.id, share: l.goal ? l.raised / l.goal : 0,
            name: <>{l.title}{standing(l) !== "Open to donors" && <> <span className="tag">{standing(l)}</span></>}</>,
            figure: money(l.raised), note: l.goal ? `of ${money(l.goal)}` : "no goal set",
          }))} />
          {more}
          <AsTable caption="Every sponsorship donors were offered" head={["Sponsorship", "Kind", "Where it stands", "What a gift pays for", "Given", "Goal"]}
            rows={t.offered.map((l) => ({ key: l.id, cells: [l.title, l.kind, standing(l), l.purpose ?? "", money(l.raised), l.goal ? money(l.goal) : "None"] }))} />
          <p className="hint use-change">Totals only: this page never shows who gave. <a className="go" href={LISTINGS} onClick={onLink}>Change these on Donor pages</a></p>
        </>
      )}
    </Section>
  );
}

function Used({ reports }: { reports: StaffReport[] }) {
  const first = newest(reports);
  const [id, setId] = useState<string | null>(null);
  const r = reports.find((x) => x.id === id) ?? first;
  if (!r) return null;
  const part = (x: StaffReport, p: (typeof PARTS)[number]) => x.parts.find((y) => y.part === p)?.amount ?? 0;
  return (
    <Section id="use-money" title="How WCF used its money" hint="From WCF&rsquo;s own final figures, such as its filed tax return. They cover whole years and count costs differently, so don&rsquo;t compare them with Money received or Spending.">
      {reports.length > 1 && (
        <Filter label="Year">
          {reports.map((x) => <button key={x.id} type="button" className="chip" aria-pressed={x.id === r.id} onClick={() => setId(x.id)}>{x.period}{x.status === "Draft" && " (draft)"}</button>)}
        </Filter>
      )}
      <p className="notice-plain" aria-live="polite">
        {r.status === "Published" ? <>Donors can read the {r.period} figures{r.publishedAt && <>, published {etTime(r.publishedAt)}</>}.{r.approval && <> Approval: {r.approval}</>}</>
          : <>The {r.period} figures are a draft. Donors can&rsquo;t see them.</>}
      </p>
      <FundUse r={r} level={3} />
      {reports.length > 1 && (
        <AsTable caption="Every set of figures, newest first" head={["Period", "Spent", ...PARTS.map((p) => PART_NAME[p]), "Donors see it"]}
          rows={reports.map((x) => ({ key: x.id, cells: [x.period, money(totalOf(x)), ...PARTS.map((p) => `${money(part(x, p))} (${percentOf(part(x, p), totalOf(x))})`), x.status === "Published" ? "Yes" : "No, a draft"] }))} />
      )}
      <p className="hint use-change"><a className="go" href={FIGURES} onClick={onLink}>Change these on Donor pages</a></p>
    </Section>
  );
}
