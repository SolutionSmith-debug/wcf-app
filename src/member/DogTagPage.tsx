import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { memberDogPhoto } from "../components/DogPhoto";
import { Section } from "../components/Section";
import { TagCard } from "../components/TagCard";
import { ApiError } from "../lib/api";
import { ownBlocks, type OwnAnswers } from "../lib/about-you";
import {
  INSURER_MAX, NO_TEXT, POLICY_MAX, TAG_LIMITS, TAG_PARTS, TAG_TERMS, isUseful, shownTag, tagUrl, type DogInsurance, type MemberTags, type TagDog, type TagPart, type TagText,
} from "../lib/dog-tag";
import { onLink } from "../lib/router";
import { memberApi, memberError } from "./api";
import { patchSvg, savePatchPng, savePatchSvg } from "./dog-patch";
import { Check, Message, useAction, useMemberRead } from "./parts";

/**
 * "Emergency patch": what opens when someone scans the code on the dog's vest, picked part by part with nothing ticked to
 * start; taking the page down, or ending a lost patch for good; and, never on that page, the handler's insurance, the dog's
 * training record and the service dog card.
 */
export function DogTagPage({ open, onEnd }: { open: boolean; onEnd: (why: string) => void }) {
  return (
    <>
      <h1>Emergency patch</h1>
      {open ? <Dogs onEnd={onEnd} /> : <p className="notice-plain">Emergency patches aren&rsquo;t open yet.</p>}
    </>
  );
}

function Dogs({ onEnd }: { onEnd: (why: string) => void }) {
  const r = useMemberRead(memberApi.dogTags, onEnd);
  const [tags, setTags] = useState<MemberTags | null>(null);
  useEffect(() => { if (r.data) setTags(r.data); }, [r.data]);
  const [at, setAt] = useState(0);
  const pick = useId();
  if (r.problem === "off") return <p className="notice-plain">Emergency patches aren&rsquo;t open yet.</p>;
  if (r.problem) return <p className="error" role="alert">We can&rsquo;t show this right now. <button type="button" className="link-btn" onClick={r.retry}>Try again</button></p>;
  if (!tags) return <p className="empty">Loading&hellip;</p>;
  const dog = tags.dogs[at] ?? tags.dogs[0];
  if (!dog) return <p className="notice-plain">This page is for service dog handlers. It opens once your dog is placed with you.</p>;
  return (
    <>
      <p className="lede-sub">A patch on your dog&rsquo;s vest carries a code. If you&rsquo;re hurt or can&rsquo;t speak, someone scans it and sees what to do with {dog.name} and who to call.</p>
      {tags.dogs.length > 1 && (
        <div className="field">
          <label htmlFor={pick}>Which dog</label>
          <select id={pick} value={at} onChange={(e) => setAt(Number(e.target.value))}>{tags.dogs.map((d, i) => <option key={i} value={i}>{d.name}</option>)}</select>
        </div>
      )}
      <OneDog key={at} dog={dog} fullName={tags.fullName} onTags={setTags} />
    </>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

function OneDog({ dog, fullName, onTags }: { dog: TagDog; fullName: string | null; onTags: (t: MemberTags) => void }) {
  const p = dog.page, up = p?.up === true;
  const [shows, setShows] = useState<TagPart[]>(p?.shows ?? []);
  const [text, setText] = useState<TagText>(() => (p ? pickText(p) : NO_TEXT));
  const [own, setOwn] = useState<OwnAnswers>(p?.own ?? {});
  const [agree, setAgree] = useState(false);
  const [losing, setLosing] = useState(false);
  const form = useAction(memberError), status = useAction(memberError);
  const busy = form.busy || status.busy;
  const all = { ...text, own };
  const seen = shownTag(shows, all, dog, fullName);
  // New words since they last agreed: a page that is up keeps showing what it did, and needs their yes before it shows more.
  const ask = !up || p?.agreed !== TAG_TERMS.version;
  const put = (k: keyof TagText) => (v: string) => setText((t) => ({ ...t, [k]: v || null }));
  const tick = (k: TagPart) => (on: boolean) => setShows((s) => TAG_PARTS.map((x) => x.key).filter((x) => (x === k ? on : s.includes(x))));
  const save = () => memberApi.saveDogTag(dog.ref, shows, all);
  const start = () => memberApi.startDogTag(dog.ref, TAG_TERMS.version);
  const answer = (k: string) => (v: string) => setOwn(({ [k]: _, ...rest }) => (v ? { ...rest, [k]: v } : rest));
  const change = (what: "stop" | "lost", done: string) => void status.run(async () => {
    const tags = await memberApi.changeDogTag(what, dog.ref).catch(async (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) throw e;
      // The answer can be lost on the way after the page came down, so look before saying it didn't work.
      const now = await memberApi.dogTags().catch(() => { throw e; });
      onTags(now);
      const page = now.dogs.find((x) => x.name === dog.name)?.page;
      if (what === "stop" ? page?.up : page?.code === p?.code) throw e;
      return now;
    });
    onTags(tags);
    setLosing(false);
    setAgree(false);
  }, done);
  const send = (e: FormEvent) => {
    e.preventDefault();
    void form.run(async () => {
      if (up && ask) await start();
      const saved = await save();
      onTags(up ? saved : await start());
    }, up ? "Saved. The page shows this now." : "Your page is up. The patch below opens it.");
  };
  const fields: Partial<Record<TagPart, ReactNode>> = {
    care: <Words label={`What should someone do with ${dog.name}?`} hint="For example: who can hold the leash, where the dog should go if you go to a hospital, how the dog acts with strangers. Your own health has its own place below." max={TAG_LIMITS.care} rows={5} value={text.care} onChange={put("care")} />,
    health: <Words label={`${dog.name}’s allergies and medicine`} hint="The dog’s only, never yours." max={TAG_LIMITS.health} rows={3} value={text.health} onChange={put("health")} />,
    kin: (
      <>
        <Line label="Their name" max={TAG_LIMITS.kinName} value={text.kinName} onChange={put("kinName")} />
        <Line label="How you know them" hint="For example: spouse, brother, friend." max={TAG_LIMITS.kinRelation} value={text.kinRelation} onChange={put("kinRelation")} />
        <Line label="Their phone number" type="tel" max={TAG_LIMITS.kinPhone} value={text.kinPhone} onChange={put("kinPhone")} />
      </>
    ),
    vet: (
      <>
        <Line label="Vet’s name" max={TAG_LIMITS.vetName} value={text.vetName} onChange={put("vetName")} />
        <Line label="Vet’s phone number" type="tel" max={TAG_LIMITS.vetPhone} value={text.vetPhone} onChange={put("vetPhone")} />
      </>
    ),
  };
  for (const b of ownBlocks) fields[b.key] = b.fields.map((f) =>
    f.options ? <Pick key={f.key} label={f.ask} options={f.options} value={own[f.key] ?? null} onChange={answer(f.key)} />
    : f.kind === "words" ? <Words key={f.key} label={f.ask} hint={f.hint} max={f.max} rows={3} value={own[f.key] ?? null} onChange={answer(f.key)} />
    : <Line key={f.key} label={f.ask} hint={f.hint} type={f.kind === "phone" ? "tel" : "text"} numeric={f.kind === "year"} max={f.max} value={own[f.key] ?? null} onChange={answer(f.key)} />);
  const conditions = new Set<TagPart>(ownBlocks.filter((b) => b.condition).map((b) => b.key));
  const aboutYou = new Set<TagPart>(["person", ...ownBlocks.filter((b) => !b.condition && b.key !== "more").map((b) => b.key)]);
  const groups: [string, (k: TagPart) => boolean][] = [
    ["Your dog, and who to call", (k) => !aboutYou.has(k) && !conditions.has(k) && k !== "more"],
    ["About you", (k) => aboutYou.has(k)],
    ["Your health conditions and disabilities", (k) => conditions.has(k)],
    ["Anything else", (k) => k === "more"],
  ];
  return (
    <>
      <section className="panel" aria-labelledby="tag-now-h">
        <div className="panel-head"><h2 id="tag-now-h">{up ? "Your page is up" : "Your page is down"}</h2></div>
        {up && p ? (
          <p>Anyone who scans the patch can read it. {p.times === 0 ? "Nobody has opened it yet." : `Opened ${p.times === 1 ? "once" : `${p.times.toLocaleString("en-US")} times`}, last on ${p.last ? when(p.last) : "an unknown day"}. Your own scans count too.`}</p>
        ) : <p>Nobody can see anything about you or {dog.name}, even with the patch.</p>}
        <Message msg={status.msg} near />
        {p?.code && !losing && (
          <div className="tag-actions">
            {up && <button type="button" className="btn-stop" disabled={busy} onClick={() => change("stop", "Your page is down. The same patch works again if you put it back up.")}>Take the page down</button>}
            <button type="button" className="btn-line" disabled={busy} onClick={() => setLosing(true)}>I lost the patch</button>
          </div>
        )}
        {losing && (
          <div role="group" aria-label="I lost the patch">
            <p><strong>This ends the lost patch for good.</strong> Your page comes down now, and that patch never works again, even if you find it. You&rsquo;ll need to print a new one.</p>
            <div className="tag-actions">
              <button type="button" className="btn-stop" disabled={busy} onClick={() => change("lost", "The lost patch no longer works. Put your page back up when you have a new patch.")}>End the lost patch</button>
              <button type="button" className="btn-line" disabled={busy} onClick={() => setLosing(false)}>Keep it</button>
            </div>
          </div>
        )}
      </section>

      <form className="panel" onSubmit={send} aria-labelledby="tag-form-h">
        <div className="panel-head"><h2 id="tag-form-h">Pick what a stranger sees</h2></div>
        <p className="hint">Tick only what you&rsquo;re fine with anyone reading, your own health included. Leave the rest blank. Your address and insurance are never on the page.</p>
        {groups.map(([title, has]) => (
          <div key={title} role="group" aria-label={title}>
            <h3 className="tag-group">{title}</h3>
            {TAG_PARTS.filter((x) => has(x.key)).map((x) => (
              <div key={x.key} className="tag-part">
                <Check checked={shows.includes(x.key)} onChange={tick(x.key)}>{x.label}</Check>
                {x.hint && <p className="hint">{x.hint}</p>}
                {shows.includes(x.key) && fields[x.key]}
              </div>
            ))}
          </div>
        ))}
        <div className="tag-preview" role="group" aria-labelledby="tag-see-h">
          <h2 id="tag-see-h">What a stranger sees</h2>
          {isUseful(seen) ? <TagCard t={seen} photo={seen.photo ? memberDogPhoto(dog.ref) : null} preview /> : <p>Tick and fill in what to do with your dog, who to call, or something about your health first. Without one of them the page can&rsquo;t help anyone.</p>}
          {shows.includes("photo") && !dog.photo && <p className="hint">{dog.name} has no photo yet. <a className="link-btn" href="/member/dog" onClick={onLink}>Add one on My dog</a></p>}
        </div>
        {ask && (
          <>
            <h2>{up ? "Read this before you save" : "Before you put it up"}</h2>
            <ul className="tag-terms">{TAG_TERMS.points.map((s) => <li key={s}>{s}</li>)}</ul>
            <Check checked={agree} onChange={setAgree}>I understand, and I want this page up.</Check>
          </>
        )}
        <Message msg={form.msg} near />
        <div className="tag-actions">
          <button type="submit" className="btn-red" disabled={busy || !isUseful(seen) || (ask && !agree)}>{form.busy ? "Saving…" : up ? "Save and update the page" : "Put my page up"}</button>
          {!up && <button type="button" className="btn-line" disabled={busy} onClick={() => void form.run(async () => onTags(await save()), "Saved. Your page is still down.")}>Save for later</button>}
        </div>
      </form>

      {p?.code && <Patch code={p.code} up={up} />}
      <Insurance dog={dog} onTags={onTags} />
      <section className="panel" aria-labelledby="tag-record-h">
        <div className="panel-head"><h2 id="tag-record-h">After an incident</h2></div>
        <p>A PDF you can hand to police, animal control or your insurance company: {dog.name}&rsquo;s training and sign-offs, shots, your insurance, and every practice you&rsquo;ve logged. It has your full name on it. Nobody else can open it from here.</p>
        <p className="hint">Think about asking a lawyer before you hand it over.</p>
        <p><a className="btn-line" href={`/api/member/dog-emergency/record/${encodeURIComponent(dog.ref)}.pdf`} download="WCF-dog-training-record.pdf">Download {dog.name}&rsquo;s training record</a></p>
      </section>
      <section className="panel" aria-labelledby="tag-card-h">
        <div className="panel-head"><h2 id="tag-card-h">Service dog card</h2></div>
        <p>A card that says what a business can and can&rsquo;t ask, and on the back, what to do if someone stops you. It has no names on it. Any print shop can print it as a two-sided business card, 3.5 by 2 inches.</p>
        <p className="hint">The law doesn&rsquo;t require a card, and this one isn&rsquo;t proof that your dog is a service dog.</p>
        <p><a className="btn-line" href="/api/member/dog-emergency/card.pdf" download="WCF-service-dog-card.pdf">Download the card</a></p>
      </section>
    </>
  );
}

const pickText = (t: TagText): TagText => ({ care: t.care, health: t.health, kinName: t.kinName, kinRelation: t.kinRelation, kinPhone: t.kinPhone, vetName: t.vetName, vetPhone: t.vetPhone });

function Patch({ code, up }: { code: string; up: boolean }) {
  const url = tagUrl(location.origin, code);
  const a = useAction(() => "We couldn’t make the picture in this browser. Use the SVG file instead.");
  return (
    <section className="panel" aria-labelledby="tag-patch-h">
      <div className="panel-head"><h2 id="tag-patch-h">Your patch</h2></div>
      <div className="tag-patch" role="img" aria-label="The patch: In case of emergency, a QR code, Scan me" dangerouslySetInnerHTML={{ __html: patchSvg(url) }} />
      <p>{up ? <a className="go" href={url} target="_blank" rel="noopener noreferrer">Open your page the way a scan does<span className="sr-only"> (opens in a new tab)</span></a> : "It opens nothing while your page is down."}</p>
      <p className="hint">Don&rsquo;t have it printed yet. WCF will tell you when the web address is final. Until then, a printed patch could stop working.</p>
      <Message msg={a.msg} near />
      <div className="tag-actions">
        <button type="button" className="btn-line" disabled={a.busy} onClick={() => void a.run(() => savePatchPng(url))}>Download as PNG</button>
        <button type="button" className="btn-line" onClick={() => savePatchSvg(url)}>Download as SVG</button>
      </div>
    </section>
  );
}

function Insurance({ dog, onTags }: { dog: TagDog; onTags: (t: MemberTags) => void }) {
  const [v, setV] = useState<DogInsurance>(dog.insurance ?? { insurer: null, policy: null, phone: null, ends: null });
  const a = useAction(memberError), ends = useId();
  const put = (k: keyof DogInsurance) => (s: string) => setV((x) => ({ ...x, [k]: s || null }));
  return (
    <Section id="insurance" title="Your insurance" fold={dog.insurance?.insurer ? `${dog.insurance.insurer}. Never on the page.` : "Not filled in. Never on the page."}>
      <p>Your umbrella or liability insurance, in case {dog.name} is ever in an incident. It goes on the training record below.</p>
      <form onSubmit={(e) => { e.preventDefault(); void a.run(async () => onTags(await memberApi.saveDogInsurance(dog.ref, v)), "Saved."); }}>
        <Line label="Insurance company" max={INSURER_MAX} value={v.insurer} onChange={put("insurer")} />
        <Line label="Policy number" max={POLICY_MAX} value={v.policy} onChange={put("policy")} />
        <Line label="Their phone number" type="tel" max={30} value={v.phone} onChange={put("phone")} />
        <div className="field"><label htmlFor={ends}>Policy ends</label><input id={ends} type="date" min="2000-01-01" value={v.ends ?? ""} onChange={(e) => put("ends")(e.target.value)} /></div>
        <Message msg={a.msg} near />
        <p><button type="submit" className="btn-line" disabled={a.busy}>{a.busy ? "Saving…" : "Save insurance"}</button></p>
      </form>
      <p>Add the policy itself, and a reminder before it ends, as a dog record on My dog. Choose &ldquo;Insurance&rdquo;. <a className="go" href="/member/dog#record-h" onClick={onLink}>Add a dog record</a></p>
    </Section>
  );
}

function Line({ label, hint, max, type = "text", numeric = false, value, onChange }: { label: string; hint?: string; max: number; type?: "text" | "tel"; numeric?: boolean; value: string | null; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {hint && <p className="hint" id={`${id}-h`}>{hint}</p>}
      <input id={id} type={type} inputMode={numeric ? "numeric" : undefined} maxLength={max} autoComplete="off" aria-describedby={hint ? `${id}-h` : undefined} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
function Pick({ label, options, value, onChange }: { label: string; options: readonly string[]; value: string | null; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
        <option value="">Pick one</option>
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  );
}
function Words({ label, hint, max, rows, value, onChange }: { label: string; hint?: string; max: number; rows: number; value: string | null; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <p className="hint" id={`${id}-h`}>{hint && `${hint} `}Up to {max.toLocaleString("en-US")} characters.</p>
      <textarea id={id} rows={rows} maxLength={max} aria-describedby={`${id}-h`} value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
