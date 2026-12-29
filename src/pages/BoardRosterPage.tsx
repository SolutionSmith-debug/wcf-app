import { useState } from "react";
import { api, type BoardAnswer } from "../lib/api";
import { refusalText } from "../lib/refusals";
import { shortDate, timeOfDay } from "../lib/format";
import { LoadError } from "../components/LoadError";
import { useData } from "../lib/useData";
import { OFFICES, SEAT_TYPES, type AccessCheck, type Roster, type Seat } from "../lib/board-types";
import { Section } from "../components/Section";
import { OpButton, OpForm, type Field } from "../components/OpForm";
import { BoardNav } from "../components/Board";

const SEAT_FIELDS: Field[] = [
  { name: "name", label: "Name", kind: "text", max: 80, required: true },
  { name: "seatType", label: "Seat", kind: "select", options: SEAT_TYPES, required: true, hint: "Trustees and advisors don't vote." },
  { name: "office", label: "Office", kind: "select", options: OFFICES },
  { name: "committees", label: "Committees", kind: "text", max: 255 },
  { name: "termStart", label: "Term starts", kind: "date" },
  { name: "termEnd", label: "Term ends", kind: "date" },
  { name: "active", label: "Serving now", kind: "check" },
  { name: "verifiedBasis", label: "Verified against", kind: "text", max: 255, hint: "The minutes or filing that shows this seat. Only verified seats receive packets." },
  { name: "email", label: "Email for notices", kind: "email", max: 80 },
  { name: "userId", label: "Salesforce user Id (board-only login)", kind: "text", max: 18, hint: "Only once WCF gives this director a board-only login. Starts with 005." },
];

/** The verified roster: who receives packets, and whose board-only sign-in has been checked. Secretary and Chair. */
export function BoardRosterPage() {
  const { data, err, retry } = useData(() => api.boardRoster(), "roster", { keep: true, text: refusalText });
  const { data: me, err: meErr, retry: meRetry } = useData(() => api.boardMe(), "board-me", { keep: true, text: refusalText });
  const [fresh, setFresh] = useState<Roster | null>(null);
  const [adding, setAdding] = useState(false);
  const d = fresh ?? data;
  const take = (a: BoardAnswer) => { if ("roster" in a) setFresh(a.roster); };
  const head = (
    <div className="page-head">
      <h1>Board roster</h1>
      <p className="fresh">Only verified, active seats receive a packet. No share links.{d?.asOf && <> Updated {timeOfDay(d.asOf)}.</>}</p>
    </div>
  );
  if (err) return <>{head}<LoadError err={err} retry={retry} /></>;
  if (meErr) return <>{head}<LoadError err={meErr} retry={meRetry} /></>;
  if (!d || !me) return <>{head}<p className="empty">Loading…</p></>;
  const sec = me.secretary;
  return (
    <>
      {head}
      <BoardNav roles={me} here="roster" />
      {!me.directorsOpen && <p className="notice small">Directors&rsquo; own sign-in is switched off for the whole app. Until WCF opens it, directors get the packet the usual way and the Secretary enters their notes.</p>}
      {sec && (
        <div className="row-actions">
          <button type="button" className="btn-red" aria-expanded={adding} onClick={() => setAdding((x) => !x)}>{adding ? "Close the form" : "Add a seat"}</button>
        </div>
      )}
      {adding && <div className="panel"><OpForm fields={SEAT_FIELDS} initial={{ active: true }} submit="Add the seat" run={(b) => api.boardOp("seat", b)} onDone={(a) => { take(a); setAdding(false); }} /></div>}
      <Section id="seats" title="Seats" count={d.seats.length}>
        {d.seats.length === 0 ? <p className="empty">No seats yet.</p> : (
          <ul className="rows">
            {d.seats.map((s) => <SeatRow key={s.id} s={s} sec={sec} take={take} />)}
          </ul>
        )}
      </Section>
    </>
  );
}

function SeatRow({ s, sec, take }: { s: Seat; sec: boolean; take: (a: BoardAnswer) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <span className="work-name">{s.name}</span>
      <span className="row-meta">
        {s.seatType}{s.voting ? ", voting" : s.seatType === "Director" ? ", non-voting" : ""}{s.office !== "None" ? ` · ${s.office}` : ""}{s.committees ? ` · ${s.committees}` : ""}
        {s.termEnd ? ` · term to ${shortDate(s.termEnd)}` : ""}
      </span>
      <span className="status">{!s.active ? "Not serving" : s.verifiedOn ? "Verified" : "Not verified"}</span>
      <span className="row-meta row-note">
        {s.verifiedOn ? `Verified by ${s.verifiedBy ?? "the Secretary"} ${shortDate(s.verifiedOn)}${s.verifiedBasis ? ` against ${s.verifiedBasis}` : ""}.` : ""}
        {" "}{s.userId ? (s.accessVerifiedOn ? `Board-only sign-in checked ${shortDate(s.accessVerifiedOn)}.` : "Has a login; access not checked yet.") : "No login."}
      </span>
      {sec && <button type="button" className="btn-line rec" aria-expanded={open} onClick={() => setOpen((x) => !x)}>{open ? "Close" : "Manage"}</button>}
      {open && (
        <div className="row-form stack">
          <OpForm changedOnly initial={s} fixed={{ id: s.id }} fields={SEAT_FIELDS} submit="Save" run={(b) => api.boardOp("seat", b)} onDone={take} />
          {s.userId && <Access s={s} take={take} />}
        </div>
      )}
    </li>
  );
}

function Access({ s, take }: { s: Seat; take: (a: BoardAnswer) => void }) {
  const [check, setCheck] = useState<AccessCheck | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async () => {
    setMsg(null);
    try {
      setCheck(await api.boardAccess(s.id));
    } catch (e) {
      setMsg(refusalText(e));
    }
  };
  return (
    <div className="panel">
      <h3 className="sub-h">Board-only sign-in</h3>
      <p className="small">A director&rsquo;s login must reach the board area and nothing else (no staff or participant records) before it&rsquo;s turned on.</p>
      <div className="row-actions"><button type="button" className="btn-line" onClick={run}>Check access</button></div>
      {msg && <p className="error" role="alert">{msg}</p>}
      {check && (
        <div role="status">
          <p className={check.ok ? "ok" : "small"}>{check.ok ? "Board-only: nothing else is reachable." : "Not board-only yet:"}</p>
          {check.problems.length > 0 && <ul className="plain-list">{check.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
          <p className="row-meta">{[check.user, check.license, check.profile].filter(Boolean).join(" · ")}</p>
        </div>
      )}
      {check?.ok && !s.accessVerifiedOn && <OpButton label="Mark access checked" run={() => api.boardOp("seat-access", { id: s.id })} onDone={take} done="Checked. This director can sign in once WCF opens director sign-in." />}
      {s.accessVerifiedOn && <OpButton label="Turn off this director's sign-in" confirm="They lose access to the board area until checked again." run={() => api.boardOp("seat-revoke", { id: s.id })} onDone={take} done="Turned off." />}
    </div>
  );
}
