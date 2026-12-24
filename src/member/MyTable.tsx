import { useEffect, useId, useState, type FormEvent } from "react";
import { PLAN_MAX as MAX, type MyTable } from "../lib/event-plan";
import type { MemberEvent } from "../lib/member-events";
import { memberApi, memberError, tablePhotoUrl } from "./api";
import { Avatar, Check, Message, longDay, useAction, useMemberRead } from "./parts";
import "../styles/event-plan.css";

/**
 * Their own table at a WCF event, once staff show tables to guests: where they sit, the people there who chose to share, and
 * their own card. Nothing shows when there is no table, and nothing says that someone at the table chose not to share.
 * only = one event's page: just the table for that event.
 */
export function MyTables({ onEnd, only }: { onEnd: (why: string) => void; only?: MemberEvent }) {
  const r = useMemberRead(memberApi.tables, onEnd);
  const [tables, setTables] = useState<MyTable[]>([]);
  useEffect(() => { if (r.data) setTables(r.data.tables); }, [r.data]);
  const saved = (t: MyTable, was: MyTable) => setTables((l) => l.map((x) => (x === was ? t : x)));
  // Each list has refs of its own, so an event page finds its table by the name and day it goes by in the app.
  const show = only ? tables.filter((t) => t.name === only.name && t.start === only.start) : tables;
  return <>{show.map((t) => <TablePanel key={`${t.name} ${t.start}`} t={t} onSaved={(x) => saved(x, t)} />)}</>;
}

function TablePanel({ t, onSaved }: { t: MyTable; onSaved: (t: MyTable) => void }) {
  const [edit, setEdit] = useState(false);
  const act = useAction(memberError), id = useId();
  const state = t.sharing === "share" ? `The people at your table can see your card${t.sharePhoto ? " and your photo" : ""}.` : t.sharing === "private" ? "Your card is private. Only WCF staff can see it." : "";
  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <div className="panel-head"><h2 id={`${id}-h`}>Your table</h2></div>
      <p className="my-seat">{t.table}{t.seat !== null && `, seat ${t.seat}`}</p>
      <p>{[t.name, t.start && longDay(t.start), t.time, t.place].filter(Boolean).join(" · ")}</p>
      <Message msg={act.msg} />
      {t.people.length > 0 && (
        <>
          <h3>At your table</h3>
          <ul className="table-mates">
            {t.people.map((p, i) => (
              <li key={i}>
                <Avatar name={p.name} src={p.photo && tablePhotoUrl(p.photo)} />
                <div><p><strong>{p.name}</strong></p>{p.headline && <p>{p.headline}</p>}{p.bio && <p>{p.bio}</p>}</div>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Your card</h3>
      {t.sharing === "asked" && !edit && <p>Tell the people at your table a little about you. It&rsquo;s up to you, and they see nothing unless you say so.</p>}
      {!edit && (t.headline || t.bio) && <p>{t.headline && <strong>{t.headline}</strong>}{t.headline && t.bio && <br />}{t.bio}</p>}
      {!edit && state && <p>{state}</p>}
      {edit ? <CardForm t={t} busy={act.busy} onCancel={() => setEdit(false)} onSave={(card) => void act.run(async () => { onSaved((await memberApi.saveCard(t.ref, card)).table); setEdit(false); }, card.share ? "Saved. The people at your table can see your card." : "Saved. Your card is private.")} />
        : <p><button type="button" className="btn-line" onClick={() => { act.setMsg(null); setEdit(true); }}>{t.sharing === "asked" ? "Write my card" : "Change my card"}</button></p>}
    </section>
  );
}

function CardForm({ t, busy, onSave, onCancel }: { t: MyTable; busy: boolean; onSave: (c: { headline: string; bio: string; share: boolean; photo: boolean }) => void; onCancel: () => void }) {
  const [headline, setHeadline] = useState(t.headline ?? ""), [bio, setBio] = useState(t.bio ?? "");
  const [share, setShare] = useState(t.sharing === "share"), [photo, setPhoto] = useState(t.sharePhoto), id = useId();
  const send = (e: FormEvent) => { e.preventDefault(); onSave({ headline, bio, share, photo: share && photo }); };
  return (
    <form className="ep-card" onSubmit={send}>
      <div className="field">
        <label htmlFor={`${id}-line`}>Who you are, in a line <span className="hint-inline">(optional)</span></label>
        <input id={`${id}-line`} value={headline} maxLength={MAX.headline} onChange={(e) => setHeadline(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-bio`}>A few words about you <span className="hint-inline">(optional)</span></label>
        <textarea id={`${id}-bio`} rows={4} value={bio} maxLength={MAX.bio} aria-describedby={`${id}-bio-h`} onChange={(e) => setBio(e.target.value)} />
        <span className="hint" id={`${id}-bio-h`}>Your work, your interests, what you&rsquo;d like to talk about. Share only what you&rsquo;re happy for the table to know.</span>
      </div>
      <Check checked={share} onChange={(v) => { setShare(v); if (!v) setPhoto(false); }}>Show my card to the people at my table, with my first name and last initial</Check>
      {share && <Check checked={photo} onChange={setPhoto}>Show them my profile photo too</Check>}
      <p className="hint">WCF staff can read your card either way. You can change this any time.</p>
      <p className="event-do"><button type="submit" className="btn-red" disabled={busy}>{busy ? "Saving…" : "Save"}</button><button type="button" className="link-btn" onClick={onCancel}>Cancel</button></p>
    </form>
  );
}
