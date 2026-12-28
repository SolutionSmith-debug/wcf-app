import { useState } from "react";
import { FirstRows } from "../components/FirstRows";
import { Filter } from "../components/Filter";
import { LabLines } from "../components/LabLines";
import { LinkCaution } from "../components/LinkCaution";
import { LoadError } from "../components/LoadError";
import { PersonLink, Section } from "../components/Section";
import { ApiError, api, errorText } from "../lib/api";
import { shortDate } from "../lib/format";
import { onLink } from "../lib/router";
import { useData } from "../lib/useData";

const labError = (e: unknown): string => {
  const code = e instanceof ApiError ? e.code : "";
  return code === "forbidden" ? "This is only for staff with the Blood work role, and never for your own results. A super admin can give the role on Staff access." : errorText(e);
};
const papersText = (n: number) => `${n} ${n === 1 ? "blood test" : "blood tests"}`;

/** Members' blood work, for the Blood work role (Seth, Dec 28 2026: a named role sees all of it). The list has no results in it. */
export function BloodWorkPage() {
  const { data, err, retry } = useData(api.labPeople, "blood-work", { text: labError });
  const [only, setOnly] = useState(false);
  const all = data?.people ?? [], rows = only ? all.filter((p) => p.outside > 0) : all;
  return (
    <>
      <div className="page-head"><h1>Blood work</h1><p className="fresh">Everyone who keeps their blood tests in the app. Members are told that staff with this role see them.</p></div>
      <p className="notice-plain">Outside means outside the range printed on that person&rsquo;s own paper. It isn&rsquo;t a diagnosis, and nobody has asked WCF to act on it. Each time you open someone&rsquo;s results, the activity log records that you looked.</p>
      {err ? <LoadError err={err} retry={retry} /> : !data ? <p className="empty">Loading…</p> : (
        <Section id="people" title="Members" count={rows.length}>
          {all.length > 0 && (
            <Filter label="Show">
              <button type="button" className="chip" aria-pressed={!only} onClick={() => setOnly(false)}>Everyone</button>
              <button type="button" className="chip" aria-pressed={only} onClick={() => setOnly(true)}>With results outside the range</button>
            </Filter>
          )}
          {rows.length === 0 ? <p className="empty">{all.length ? "Nobody right now." : "Nobody has added a blood test yet."}</p> : (
            <FirstRows key={String(only)} rows={rows} what="people">
              {(shown) => (
                <ul className="sent">
                  {shown.map((p) => (
                    <li key={p.id}>
                      <p className="sent-head"><a className="link-btn" href={`/blood-work/${p.id}`} onClick={onLink}>{p.name}</a></p>
                      <p className="sent-meta">{papersText(p.reports)}{p.lastOn && <> · latest {shortDate(p.lastOn)}</>} · {p.outside} of {p.tests} results outside the range</p>
                    </li>
                  ))}
                </ul>
              )}
            </FirstRows>
          )}
        </Section>
      )}
    </>
  );
}

/** One person's papers, newest open. View only. */
export function PersonBloodWorkPage({ id }: { id: string }) {
  const { data: d, err, retry } = useData(() => api.personLabs(id), `blood-work-${id}`, { text: labError });
  const dated = d?.reports.map((r) => ({ date: r.date, lines: r.lines })) ?? [];
  return (
    <>
      <div className="page-head"><h1>{d ? `${d.name}’s blood work` : "Blood work"}</h1><p className="fresh">What they saved, as they checked it against the paper. Typed or read numbers can be wrong.</p></div>
      {err ? <LoadError err={err} retry={retry} /> : !d ? <p className="empty">Loading…</p> : (
        <Section id="papers" title="Blood tests" count={d.reports.length}>
          <p className="row-actions"><PersonLink id={d.id} name={`${d.name}’s page`} /></p>
          {d.reports.length === 0 ? <p className="empty">None right now.</p> : (
            <FirstRows rows={d.reports} what="blood tests" first={6}>
              {(shown) => shown.map((r, i) => (
                <details key={r.id} className="more" open={i === 0}>
                  <summary>{shortDate(r.date)}{r.lab && ` · ${r.lab}`} · {r.lines.length} {r.lines.length === 1 ? "test" : "tests"}</summary>
                  <LabLines lines={r.lines} date={r.date} papers={dated} whose="person" caption={`Blood test, ${shortDate(r.date)}`} />
                </details>
              ))}
            </FirstRows>
          )}
          <LinkCaution text={d.reports.flatMap((r) => [r.lab ?? "", ...r.lines.flatMap((l) => [l.test, l.result ?? "", l.unit ?? ""])]).join(" ")} staff />
        </Section>
      )}
    </>
  );
}
