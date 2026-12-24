import { telHref, type ShownTag } from "../lib/dog-tag";
import "../styles/tag.css";

/** A dog's emergency page as whoever scans the patch sees it. The handler's preview draws the same thing. photo: a picture to show, once it has loaded. */
export function TagCard({ t, photo, preview = false }: { t: ShownTag; photo?: string | null; preview?: boolean }) {
  const H = preview ? "h3" : "h2", Title = preview ? "p" : "h1";
  const name = t.dogName ?? "This dog";
  return (
    <div className="tag-card">
      <Title className="tag-title">{t.dogName ? `${t.dogName} is a service dog` : "This is a service dog"}</Title>
      {t.owner && <p className="tag-owner">{t.dogName ?? "This dog"} works with {t.owner}.</p>}
      <p className="tag-911"><a className="btn-red" href="tel:911">Call 911</a> <span>if a person is hurt, sick or in danger. Do that first.</span></p>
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
      <p className="hint">The dog&rsquo;s owner wrote this. Warriors Choice Foundation hasn&rsquo;t checked it.</p>
    </div>
  );
}
