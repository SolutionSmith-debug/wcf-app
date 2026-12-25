import { ownBlocks } from "../lib/about-you";
import { telHref, type ShownTag } from "../lib/dog-tag";
import "../styles/tag.css";

/** A dog's emergency page as whoever scans the patch sees it. The handler's preview draws the same thing. photo: a picture to show, once it has loaded. */
export function TagCard({ t, photo, preview = false }: { t: ShownTag; photo?: string | null; preview?: boolean }) {
  const H = preview ? "h3" : "h2", Title = preview ? "p" : "h1";
  const name = t.dogName ?? "This dog", o = t.own;
  const about = ownBlocks.filter((b) => b.key !== "born" && b.fields.some((f) => o[f.key]));
  return (
    <div className="tag-card">
      <Title className="tag-title">{t.dogName ? `${t.dogName} is a service dog` : "This is a service dog"}</Title>
      {t.person && <p className="tag-owner">{name} works with <strong>{t.person}</strong>.</p>}
      <p className="tag-911"><a className="btn-red" href="tel:911">Call 911</a> <span>if a person is hurt, sick or in danger. Do that first.</span></p>
      {(about.length > 0 || o.born) && (
        <section>
          <H>About {t.person ?? "the handler"}</H>
          {o.born && <p>Born {o.born}</p>}
          <dl className="tag-about">
            {about.map((b) => (
              <div key={b.key}>
                <dt>{b.title}</dt>
                {b.fields.filter((f) => o[f.key]).map((f) => (
                  <dd key={f.key} className="tag-words">{f.kind === "phone" ? <a className="btn-line" href={telHref(o[f.key])}>Call {o[f.key]}</a> : <>{f.say && <strong>{f.say}: </strong>}{o[f.key]}</>}</dd>
                ))}
              </div>
            ))}
          </dl>
        </section>
      )}
      {photo && <img className="tag-photo" src={photo} alt={t.dogName ?? "The dog"} />}
      {t.kin && (
        <section>
          <H>Who to call</H>
          <p><strong>{t.kin.name ?? "Next of kin"}</strong>{t.kin.relation && `, ${t.kin.relation.toLowerCase()}`}</p>
          <p><a className="btn-line" href={telHref(t.kin.phone)}>Call {t.kin.phone}</a></p>
        </section>
      )}
      {t.care && <section><H>What to do with {t.dogName ?? "the dog"}</H><p className="tag-words">{t.care}</p></section>}
      {t.health && <section><H>{name}&rsquo;s allergies and medicine</H><p className="tag-words">{t.health}</p></section>}
      {t.vet && (
        <section>
          <H>{name}&rsquo;s vet</H>
          {t.vet.name && <p><strong>{t.vet.name}</strong></p>}
          {t.vet.phone && <p><a className="btn-line" href={telHref(t.vet.phone)}>Call {t.vet.phone}</a></p>}
        </section>
      )}
      <p className="hint">The dog&rsquo;s handler wrote this. Warriors Choice Foundation hasn&rsquo;t checked it.</p>
    </div>
  );
}
