import { useCallback, useEffect, useState } from "react";
import { TagCard } from "../components/TagCard";
import { CONTACT_EMAIL } from "../legal/links";
import { ApiError, send } from "../lib/api";
import { TAG_CODE, type ShownTag } from "../lib/dog-tag";

type State = { kind: "loading" } | { kind: "none" } | { kind: "down" } | { kind: "open"; tag: ShownTag };
const codeNow = () => location.hash.slice(1).toLowerCase();
const ask = (path: string, code: string) => ({ url: `/api/tag/${path}`, init: { method: "POST", body: JSON.stringify({ code }) } });

/** The dog's photo as a data: address: the code goes in the request's body, so an <img> can't fetch it by itself. */
async function loadPhoto(code: string): Promise<string | null> {
  const { url, init } = ask("photo", code);
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", "X-WCF-App": "1" } });
  if (!res.ok) return null;
  const blob = await res.blob();
  return new Promise((done) => {
    const r = new FileReader();
    r.onload = () => done(typeof r.result === "string" ? r.result : null);
    r.onerror = () => done(null);
    r.readAsDataURL(blob);
  });
}

/**
 * What opens when someone scans the code on a dog's vest patch: no sign-in, nothing else of the app, and as little to
 * download as possible, because whoever holds the phone may have a poor signal. Words first; the photo follows.
 */
export default function TagPage() {
  const [code, setCode] = useState(codeNow);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [photo, setPhoto] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    document.title = "Service dog · WCF";
    const on = () => setCode(codeNow());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  useEffect(() => {
    let live = true;
    setState({ kind: "loading" });
    setPhoto(null);
    if (!TAG_CODE.test(code)) return setState({ kind: "none" });
    const { url, init } = ask("open", code);
    send<ShownTag>(url, init).then((tag) => {
      if (!live) return;
      setState({ kind: "open", tag });
      if (tag.photo) loadPhoto(code).then((p) => { if (live) setPhoto(p); }).catch(() => undefined);
    }).catch((e: unknown) => { if (live) setState({ kind: e instanceof ApiError && e.status === 404 ? "none" : "down" }); });
    return () => { live = false; };
  }, [code, n]);
  const retry = useCallback(() => setN((x) => x + 1), []);
  return (
    <div className="tag-page">
      <header className="top"><span className="brand"><img src="/brand-white.png" alt="Warriors Choice Foundation" width="292" height="38" /></span></header>
      <div className="redbar" aria-hidden="true" />
      <main id="main" aria-busy={state.kind === "loading"}>
        {state.kind === "loading" && <p className="empty" role="status">Loading&hellip;</p>}
        {state.kind === "open" && <TagCard t={state.tag} photo={photo} />}
        {(state.kind === "none" || state.kind === "down") && (
          <div className="tag-card">
            <h1 className="tag-title">{state.kind === "none" ? "This page isn’t available" : "This page didn’t load"}</h1>
            <p className="tag-911"><a className="btn-red" href="tel:911">Call 911</a> <span>if a person is hurt, sick or in danger.</span></p>
            {state.kind === "down" && <p><button type="button" className="btn-line" onClick={retry}>Try again</button></p>}
            <p>Found a dog? Stay with it if you can. Any vet can scan it for a microchip and find its owner. You can also email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
          </div>
        )}
      </main>
    </div>
  );
}
