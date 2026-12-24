import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { SPONSOR_VIDEO_BYTES } from "../lib/donor-pages";
import {
  ALT_MAX, DOG_MAX, GIFT_MAX, POST_MAX, TITLE_MAX, extrasProblem, monthName, monthNow, type Feature, type SpaceKey, type StaffGroup, type WcfExtras,
} from "../lib/forum";
import type { NewWcfPost } from "../lib/forum-api";
import { PersonFind, whyFound } from "./PersonFind";
import { ready, type Ready } from "./pick-media";

/** What goes in "From WCF". */
const KINDS: { value: Feature | ""; label: string }[] = [
  { value: "", label: "News" }, { value: "spotlight", label: "A spotlight for the month" }, { value: "reward", label: "Something someone earned" },
];
/** Last month, this one and the next three. */
function months(): string[] {
  const [y, m] = monthNow().split("-").map(Number);
  return [-1, 0, 1, 2, 3].map((n) => new Date(Date.UTC(y, m - 1 + n, 15)).toISOString().slice(0, 7));
}

/**
 * A post from WCF in one space: the words, and what can go with them. In "From WCF" that is a spotlight on a dog or a person, or what
 * someone earned and what WCF sent them; in "The standard", one thing a dog should do. Any of them can have a photo or a video
 * (Seth and A.J., Dec 24 2026). A post about a person goes to that person first: the form says so before it is sent.
 * send gives back what went wrong, or null.
 */
export function WcfPostForm({ space, name, topics, send }: {
  space: SpaceKey; name: string; topics: StaffGroup[]; send: (p: NewWcfPost, onProgress: (sent: number, all: number) => void, signal: AbortSignal) => Promise<string | null>;
}) {
  const id = useId();
  const [kind, setKind] = useState<Feature | "">("");
  const [f, setF] = useState({ title: "", month: monthNow(), dog: "", gift: "", alt: "", text: "", topic: "" });
  const [who, setWho] = useState<{ id: string; name: string } | null>(null);
  const [picked, setPicked] = useState<Ready | null>(null);
  const [busy, setBusy] = useState<"open" | "send" | null>(null);
  const [sent, setSent] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null), stop = useRef<AbortController | null>(null), said = useRef<HTMLParagraphElement>(null);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { if (err) said.current?.focus(); }, [err]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((now) => ({ ...now, [k]: e.target.value }));
  const left = POST_MAX - f.text.trim().length, titled = space.kind === "wcf" || space.kind === "standard";

  const drop = () => {
    setPicked(null);
    setF((now) => ({ ...now, alt: "" }));
    if (file.current) file.current.value = "";
  };
  const pick = async (x: File | undefined) => {
    setErr(null);
    setPicked(null);
    if (!x) return;
    setBusy("open");
    const r = await ready(x).catch(() => "That file can't be used. Choose another one.");
    setBusy(null);
    if (typeof r !== "string") return setPicked(r);
    drop();
    setErr(r);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const word = (s: string) => s.trim() || null;
    const extras: WcfExtras = {
      title: titled ? word(f.title) : null, feature: kind || null, month: kind === "spotlight" ? f.month : null, about: kind ? who?.id ?? null : null,
      dog: kind === "spotlight" ? word(f.dog) : null, gift: kind === "reward" ? word(f.gift) : null, alt: picked ? word(f.alt) : null,
    };
    const no = !f.text.trim() ? "Write something first." : left < 0 ? "That is too long." : extrasProblem(space.kind, extras, picked !== null);
    if (no) return setErr(no);
    setErr(null);
    setBusy("send");
    setSent(0);
    stop.current = new AbortController();
    const problem = await send({ text: f.text, topic: f.topic || null, extras, file: picked }, (n, all) => setSent(Math.floor((n / all) * 100)), stop.current.signal);
    setBusy(null);
    if (problem) return setErr(problem);
    drop();
    setKind("");
    setWho(null);
    setF({ title: "", month: monthNow(), dog: "", gift: "", alt: "", text: "", topic: "" });
  };

  return (
    <div className="forum-write wcf-post" role="group" aria-label={`Post to ${name} as WCF`}>
      {space.kind === "wcf" && (
        <fieldset className="field">
          <legend>What is it?</legend>
          <div className="radios">
            {KINDS.map((k) => <label key={k.value} className="check"><input type="radio" name={`${id}-k`} checked={kind === k.value} onChange={() => setKind(k.value)} /><span>{k.label}</span></label>)}
          </div>
        </fieldset>
      )}
      {kind && (
        <div className="field">
          <span className="wcf-label">{kind === "reward" ? "Who earned it?" : "Who is it about? Leave this empty for a dog."}</span>
          {who ? <p><strong>{who.name}</strong> <button type="button" className="link-btn" onClick={() => setWho(null)}>Change<span className="sr-only"> who it&rsquo;s about</span></button></p> : (
            <PersonFind id={`${id}-w`} label="Find the person" named="Find who the post is about" none="They need to be in a class, or to have finished one.">
              {(p, shown) => <><span className="open-who">{shown}<span className="row-meta">{[whyFound(p), p.place, p.status].filter(Boolean).join(" · ")}</span></span><button type="button" className="btn-line rec" aria-label={`Pick ${p.name}`} onClick={() => setWho({ id: p.id, name: p.name })}>Pick</button></>}
            </PersonFind>
          )}
          {who && <p className="notice-plain">Members see {who.name.split(" ")[0]}&rsquo;s first name and last initial. {who.name.split(" ")[0]} sees the whole post first, on My steps and in Community, and nobody else does until they say yes. If they say no, it never shows.</p>}
        </div>
      )}
      <form onSubmit={(e) => void submit(e)} className="wcf-fields" noValidate>
        {kind === "spotlight" && (
          <>
            <div className="field"><label htmlFor={`${id}-d`}>The dog&rsquo;s name{who ? " (optional)" : ""}</label><input id={`${id}-d`} type="text" maxLength={DOG_MAX} value={f.dog} onChange={set("dog")} /></div>
            <div className="field"><label htmlFor={`${id}-m`}>Month</label><select id={`${id}-m`} value={f.month} onChange={set("month")}>{months().map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select></div>
          </>
        )}
        {titled && (
          <div className="field">
            <label htmlFor={`${id}-t`}>{space.kind === "standard" ? "What the dog does" : kind ? "Title" : "Title (optional)"}</label>
            <input id={`${id}-t`} type="text" maxLength={TITLE_MAX} placeholder={space.kind === "standard" ? "Heel" : kind === "reward" ? "31 days in a row" : kind === "spotlight" ? "Dog of the month" : ""} value={f.title} onChange={set("title")} />
          </div>
        )}
        <div className="field">
          <label htmlFor={id}>{space.kind === "standard" ? "How it should look" : "What it says"}</label>
          <textarea id={id} rows={4} value={f.text} aria-describedby={`${id}-n`} onChange={set("text")} />
          <p className="hint" id={`${id}-n`}>{left >= 0 ? `${left.toLocaleString("en-US")} characters left.` : `${(-left).toLocaleString("en-US")} characters too long.`} Members see &ldquo;Warriors Choice Foundation&rdquo;, not your name.</p>
        </div>
        {kind === "reward" && <div className="field"><label htmlFor={`${id}-g`}>What WCF sent them</label><input id={`${id}-g`} type="text" maxLength={GIFT_MAX} placeholder="A box of steaks" value={f.gift} onChange={set("gift")} /></div>}
        {topics.length > 0 && (
          <div className="field forum-topic">
            <label htmlFor={`${id}-o`}>Topic</label>
            <select id={`${id}-o`} value={f.topic} onChange={set("topic")}><option value="">No topic</option>{topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </div>
        )}
        <div className="field">
          <label htmlFor={`${id}-f`}>Photo or video (optional)</label>
          <p className="hint" id={`${id}-fh`}>Only people who said yes to being in it. Videos: MP4 or MOV, up to {SPONSOR_VIDEO_BYTES / 1024 / 1024} MB. Where it was taken is left out before it&rsquo;s sent.</p>
          <input ref={file} id={`${id}-f`} type="file" accept="image/*,video/mp4,video/quicktime" aria-describedby={`${id}-fh`} disabled={busy !== null} onChange={(e) => void pick(e.target.files?.[0])} />
        </div>
        {busy === "open" && <p role="status">Getting it ready…</p>}
        {picked && (
          <>
            <img className="forum-photo" src={picked.preview} alt={picked.kind === "video" ? "A still from the video you chose" : "The photo you chose"} />
            <div className="field">
              <label htmlFor={`${id}-a`}>What it shows</label>
              <input id={`${id}-a`} type="text" maxLength={ALT_MAX} value={f.alt} aria-describedby={`${id}-ah`} onChange={set("alt")} />
              <p className="hint" id={`${id}-ah`}>For members who can&rsquo;t see it.{picked.kind === "video" ? " Say what someone would hear, too." : ""}</p>
            </div>
            <p><button type="button" className="link-btn" disabled={busy !== null} onClick={drop}>Take it off</button></p>
          </>
        )}
        {err && <p ref={said} tabIndex={-1} className="error" role="alert">{err}</p>}
        {busy === "send" && picked?.kind === "video" && <p><progress max={100} value={sent} aria-label="Sending the video" /> {sent < 100 ? `${sent}% sent` : "Checking it…"} <button type="button" className="link-btn" onClick={() => stop.current?.abort()}>Stop</button></p>}
        <div className="search-row"><button type="submit" className="btn-line" disabled={busy !== null || left < 0}>{busy === "send" ? "Sending…" : who && kind ? `Send it to ${who.name.split(" ")[0]} first` : "Post as WCF"}</button></div>
      </form>
    </div>
  );
}
