import { onLink } from "../lib/router";

/** In place of a page this person's sign-in doesn't open (src/lib/page-access.ts). It says nothing about what is on it. */
export function NotYours() {
  return (
    <div className="panel" role="alert">
      <h1>This page isn&rsquo;t part of your sign-in</h1>
      <p>Nothing on it was opened. If you need it for your work, ask a WCF super admin. They can change what you open on Staff access, and it can take five minutes to show here.</p>
      <p><a className="go" href="/" onClick={onLink}>Go to Home</a></p>
    </div>
  );
}

/** Salesforce hasn't said who this person is, so a page that isn't everyone's stays closed for now. */
export function NotSaid({ checking, onRetry }: { checking: boolean; onRetry: () => void }) {
  if (checking) return <p className="empty" role="status">Checking that this page is yours to open…</p>;
  return (
    <div className="panel" role="alert">
      <h1>We can&rsquo;t open this page right now</h1>
      <p>Salesforce hasn&rsquo;t told the app what your sign-in opens. You&rsquo;re still signed in. Wait a minute, then try again.</p>
      <p><button type="button" className="btn-red" onClick={onRetry}>Try again</button></p>
    </div>
  );
}
