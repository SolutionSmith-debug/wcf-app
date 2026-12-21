import type { ReactNode } from "react";

/* Plain-language notices for the WCF staff app.
   Keep every statement true of the code: if the app starts collecting something new, or adds a
   cookie, a third party or a tracker, update the matching notice in the same change.
   Statements here were written for WCF's review; they are not legal advice. */

export const UPDATED = "December 21, 2026";
export const ORG = "Warriors Choice Foundation®";
export const CONTACT_EMAIL = "info@warriorschoice.org";
export const SITE = "https://warriorschoice.org";

export type LegalDoc = "privacy" | "terms" | "cookies" | "accessibility";
export const LEGAL_DOCS: { key: LegalDoc; label: string }[] = [
  { key: "privacy", label: "Privacy" },
  { key: "terms", label: "Terms of use" },
  { key: "cookies", label: "Cookies" },
  { key: "accessibility", label: "Accessibility" },
];

const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export const LEGAL: Record<LegalDoc, { title: string; body: ReactNode }> = {
  privacy: {
    title: "Privacy notice",
    body: (
      <>
        <p>
          This notice covers the WCF staff app (this website). {ORG} runs it for its own staff and
          authorized volunteers. It does not cover warriorschoice.org or WCF's forms, which have
          their own notices.
        </p>
        <h2>Where records live</h2>
        <p>
          People's records stay in WCF's Salesforce. This app shows them to you and saves the
          updates you make back to Salesforce. It does not keep its own copy of anyone's record.
          What you can see is decided by your Salesforce user, its profile and its permission sets.
        </p>
        <h2>What this app stores about staff</h2>
        <ul>
          <li>
            <strong>Your sign-in session</strong>: your Salesforce user ID and name, the Salesforce
            organization you signed in to, and the times you signed in and were last active. The
            Salesforce access keys for your session are stored encrypted. A session ends after 30
            minutes without activity, after 12 hours at most, or when you sign out, and is then
            deleted.
          </li>
          <li>
            <strong>An activity log</strong>: when you sign in or out and when you save an update,
            with the record's ID and whether it worked. The log never holds notes, assessment
            scores or other content of a record. Entries are deleted after 12 months. WCF's Salesforce
            admins can read it on the app's Systems &amp; Governance page.
          </li>
        </ul>
        <p>This app does not store your password. You sign in on Salesforce's own page.</p>
        <h2>What this app does not do</h2>
        <ul>
          <li>No advertising, no analytics or tracking tools, and no selling or sharing of data for marketing.</li>
          <li>No cookies other than the one sign-in cookie described in the <a href="/cookies">cookie notice</a>.</li>
          <li>No AI processing of records.</li>
        </ul>
        <h2>Services this app uses</h2>
        <ul>
          <li><strong>Salesforce</strong>: WCF's system of record and the sign-in provider.</li>
          <li><strong>Cloudflare</strong>: hosts the app and its session store.</li>
          <li>
            <strong>Adobe Fonts</strong>: serves WCF's brand typeface. Your browser asks Adobe for the
            font files, so Adobe receives your IP address and the page address for font licensing.
            No Adobe cookies are set.
          </li>
        </ul>
        <h2>Notes you write</h2>
        <p>
          Notes you save go onto the person's Salesforce record and can be read by other staff who
          have access to it. Write only what is needed to follow up.
        </p>
        <h2>Questions or requests</h2>
        <p>
          Ask about this notice, or ask to see or correct what the app holds about you, at <Mail />.
        </p>
      </>
    ),
  },
  terms: {
    title: "Terms of use",
    body: (
      <>
        <p>
          This app is for {ORG} staff and volunteers whom WCF has authorized. By signing in you
          agree to these terms.
        </p>
        <h2>Use</h2>
        <ul>
          <li>Use the app only for WCF work, and only with your own Salesforce login. Never share a login or let someone else use your session.</li>
          <li>Treat everything you see as confidential. Veterans' and first responders' information, including health and program details, stays inside WCF.</li>
          <li>Do not copy, export, photograph or forward records outside WCF's systems unless WCF has approved it.</li>
          <li>Sign out on shared devices. The app signs you out after 30 minutes without activity.</li>
          <li>Report a lost device, a suspected leak, or anything that looks wrong to a WCF Salesforce admin or <Mail /> straight away.</li>
        </ul>
        <h2>Records and accuracy</h2>
        <p>
          Salesforce is the official record. This app reads from it and writes to it. If the two
          ever disagree, Salesforce is correct, and you should tell an admin.
        </p>
        <h2>Monitoring</h2>
        <p>
          WCF keeps an activity log of sign-ins and saved updates (see the <a href="/privacy">privacy notice</a>).
          Salesforce keeps its own history of changes.
        </p>
        <h2>Access</h2>
        <p>
          WCF can change or remove anyone's access at any time, for example when a role changes or
          someone leaves. The app is provided as is and may change while it is being built.
        </p>
        <h2>Contact</h2>
        <p><Mail /></p>
      </>
    ),
  },
  cookies: {
    title: "Cookie notice",
    body: (
      <>
        <p>This app sets one cookie, and only after you sign in.</p>
        <table className="legal-table">
          <thead>
            <tr><th scope="col">Cookie</th><th scope="col">Purpose</th><th scope="col">How long</th></tr>
          </thead>
          <tbody>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_session</code></td>
              <td data-label="Purpose">Keeps you signed in. It holds a random code that points to your session. It cannot be read by scripts or sent to other websites.</td>
              <td data-label="How long">Until you sign out, 30 minutes without activity, or 12 hours, whichever comes first</td>
            </tr>
          </tbody>
        </table>
        <p>
          This cookie is strictly necessary for signing in, so the app does not ask for cookie
          consent. The app sets no analytics, advertising or third-party cookies. If that ever
          changes, the app will ask for your consent before setting them, and this notice will be
          updated first.
        </p>
        <p>
          Salesforce sets its own cookies on its sign-in page. Those are covered by Salesforce's
          notices.
        </p>
      </>
    ),
  },
  accessibility: {
    title: "Accessibility",
    body: (
      <>
        <p>
          WCF wants everyone on its team to be able to use this app. We aim to meet the Web Content
          Accessibility Guidelines (WCAG) 2.2 at level AA.
        </p>
        <h2>What we do</h2>
        <ul>
          <li>Every page works with a keyboard alone, with a visible focus outline and a "Skip to content" link.</li>
          <li>Buttons and form fields have clear text labels, and images have text alternatives.</li>
          <li>Text meets AA contrast in light and dark mode. Status is never shown by color alone.</li>
          <li>Pages work at 200% zoom and on phone screens.</li>
          <li>Each release is checked with automated accessibility tests in light and dark mode. Keyboard use was last checked on December 20, 2026.</li>
        </ul>
        <h2>Known gaps</h2>
        <p>
          The app is new and still being built, and it has not had a full manual review with
          screen readers yet. Some steps, such as opening a full application, happen in Salesforce,
          which has its own accessibility support.
        </p>
        <h2>Tell us about a problem</h2>
        <p>
          If something is hard to use, email <Mail /> with the page and what happened. We will reply
          and help you get the information another way while we fix it.
        </p>
      </>
    ),
  },
};
