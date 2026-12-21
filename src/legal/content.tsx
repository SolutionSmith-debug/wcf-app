import type { ReactNode } from "react";
import { NOTICE_DATE } from "./version";

/* Plain-language notices for the WCF web app. Staff and members each have their own privacy notice
   and terms; the cookie and accessibility pages cover both.
   Keep every statement true of the code: if the app starts collecting something new, or adds a
   cookie, a third party or a tracker, update the matching notice in the same change, and the date in
   version.ts with it.
   Statements here were written for WCF's review; they are not legal advice. */

export const UPDATED = new Date(`${NOTICE_DATE}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
export const ORG = "Warriors Choice Foundation®";
export const CONTACT_EMAIL = "info@warriorschoice.org";
export const SITE = "https://warriorschoice.org";

export type LegalDoc = "privacy" | "terms" | "cookies" | "accessibility" | "member-privacy" | "member-terms";
const SHARED = [{ href: "/cookies", label: "Cookies" }, { href: "/accessibility", label: "Accessibility" }];
export const STAFF_DOCS = [{ href: "/privacy", label: "Privacy" }, { href: "/terms", label: "Terms of use" }, ...SHARED];
export const MEMBER_DOCS = [{ href: "/member/privacy", label: "Privacy" }, { href: "/member/terms", label: "Terms" }, ...SHARED];

const Mail = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export const LEGAL: Record<LegalDoc, { title: string; body: ReactNode }> = {
  privacy: {
    title: "Privacy notice",
    body: (
      <>
        <p>
          This notice covers the staff side of the WCF app (this website). {ORG} runs it for its own
          staff and authorized volunteers. People in WCF's programs have
          their <a href="/member/privacy">own privacy notice</a>. Neither covers warriorschoice.org or
          WCF's forms, which have their own notices.
        </p>
        <h2>Where records live</h2>
        <p>
          People's records stay in WCF's Salesforce. This app shows them to you and saves the
          updates you make back to Salesforce. It does not keep its own copy of anyone's record. For
          members with an app account it keeps only what signing in needs (see
          the <a href="/member/privacy">member notice</a>). Members' applications, saved drafts and
          uploads go to Salesforce too.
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
            <strong>An activity log</strong>: when you sign in or out, save an update, or invite someone to
            create an account, with the record's ID and whether it worked. The log never holds notes, assessment
            scores or other content of a record. Entries are deleted after 12 months. WCF's Salesforce
            admins can read it on the app's Systems &amp; Governance page.
          </li>
        </ul>
        <p>This app does not store your password. You sign in on Salesforce's own page.</p>
        <h2>What this app does not do</h2>
        <ul>
          <li>No advertising, no analytics or tracking tools, and no selling or sharing of data for marketing.</li>
          <li>No cookies other than the sign-in cookies described in the <a href="/cookies">cookie notice</a>.</li>
          <li>No AI processing of records.</li>
        </ul>
        <h2>Services this app uses</h2>
        <ul>
          <li><strong>Salesforce</strong>: WCF's system of record and the sign-in provider.</li>
          <li><strong>Cloudflare</strong>: hosts the app and its store of sessions, member sign-in records and the activity log.</li>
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
        <p>This app sets cookies only when you sign in or ask for an emailed code. Staff get the first one below. Members can get the other three.</p>
        <table className="legal-table">
          <thead>
            <tr><th scope="col">Cookie</th><th scope="col">Purpose</th><th scope="col">How long</th></tr>
          </thead>
          <tbody>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_session</code></td>
              <td data-label="Purpose">Keeps staff signed in.</td>
              <td data-label="How long">Until you sign out, 30 minutes without activity, or 12 hours, whichever comes first</td>
            </tr>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_member</code></td>
              <td data-label="Purpose">Keeps members signed in.</td>
              <td data-label="How long">Until you sign out, 30 minutes without activity, or 12 hours, whichever comes first</td>
            </tr>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_device</code></td>
              <td data-label="Purpose">Remembers that a member already typed an emailed code on this device, so the next sign-in needs only the password. Not set when you say the device is shared.</td>
              <td data-label="How long">90 days after your last sign-in here, or until you sign out on every device or reset your password</td>
            </tr>
            <tr>
              <td data-label="Cookie"><code>__Host-wcf_code</code></td>
              <td data-label="Purpose">Links this browser to the code we just emailed, so the code works nowhere else.</td>
              <td data-label="How long">15 minutes, or until the code is used</td>
            </tr>
          </tbody>
        </table>
        <p>
          Each cookie holds only a random code. Scripts can't read it, and it isn't sent to other
          websites. All of them are strictly necessary for signing in safely, so the app does not ask
          for cookie consent. The app sets no analytics, advertising or third-party cookies. If that ever
          changes, the app will ask for your consent before setting them, and this notice will be
          updated first.
        </p>
        <p>
          Salesforce sets its own cookies on its sign-in page, which only staff use, and Stripe sets its own on
          its payment page. Those are covered by Salesforce's and Stripe's notices.
        </p>
      </>
    ),
  },
  accessibility: {
    title: "Accessibility",
    body: (
      <>
        <p>
          WCF wants every member and everyone on its team to be able to use this app. We aim to meet the Web Content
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
          screen readers yet. Some steps, such as staff opening a full application, happen in Salesforce,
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
  "member-privacy": {
    title: "Privacy notice for members",
    body: (
      <>
        <p>
          This notice covers your WCF account on this website. {ORG} runs it for people in its
          programs. It does not cover warriorschoice.org or WCF's forms, which have their own notices.
        </p>
        <h2>The short version</h2>
        <ul>
          <li>You see your own information. Other members see only your first name and last initial: the people in your class (with your team), and, once you finish the course, other graduates.</li>
          <li>Your program records and applications stay in WCF's Salesforce. This website shows you your steps and your class, and does not keep a copy.</li>
          <li>We never store your password in a form anyone can read, including us.</li>
          <li>No ads, no tracking, and we never sell your information.</li>
        </ul>
        <h2>What your account keeps</h2>
        <ul>
          <li><strong>Your password</strong>, scrambled one way. It can be checked but not turned back into the password.</li>
          <li><strong>Your email address</strong>, also scrambled one way, so we can match it when you sign in. While an emailed code is running (15 minutes), the address is kept encrypted so the code can be sent again.</li>
          <li><strong>The ID of your record in Salesforce</strong>, so your account opens your record and no one else's.</li>
          <li><strong>Dates</strong>: when you created the account, last signed in and last changed your password, and which version of this notice you accepted.</li>
          <li><strong>Devices you signed in on</strong>, as random codes, for 90 days after you last used them. We don't record the kind of device or where it was.</li>
          <li><strong>An activity log</strong>: when your account was created, signed in to, signed out of or had its password changed, and when you sent or deleted an application, with your record's ID. Never your name, email address or answers. Entries are deleted after 12 months.</li>
          <li><strong>Counts of recent tries</strong>, so someone guessing passwords is slowed down. These use your email address and internet address, scrambled one way, and are deleted within two days.</li>
        </ul>
        <h2>If you apply for a service dog here</h2>
        <ul>
          <li><strong>Your answers and files</strong> are saved in WCF's Salesforce as you go, so you can stop and come back. An application you haven't sent stays there until you send it, delete it with "Delete my answers", or ask us to delete it. When you send it, it becomes part of your program record.</li>
          <li><strong>The "Your Health and Disability" part is your choice.</strong> You can leave any of it blank and still send your application. Those answers are kept apart from the rest of your application, for WCF's service dog staff and the admins who run Salesforce. They are left out of WCF's emails and summary reports.</li>
          <li><strong>Some other questions touch on health too</strong>, such as the conditions a dog would help with, your VA disability rating, and the medical forms you add. Those are part of the application itself, and WCF staff who work with applications can see them.</li>
          <li><strong>Files</strong>: cover any Social Security number before you add a file, such as on a DD-214. We don't need it.</li>
          <li><strong>Your signature</strong>: we keep the name you type, the date and time, and the internet address you signed from.</li>
          <li><strong>The fee</strong>: you pay on Stripe's own page, so we never see your full card number. We tell Stripe what the fee is and a code for your application, not your name or your answers. Stripe tells us that you paid, how much, a payment number, and the email address you typed there.</li>
        </ul>
        <h2>Who at WCF can see what</h2>
        <p>
          WCF staff who have access to your record in Salesforce can also see whether you have an
          account and when you last signed in. They can't see your password. Your pages here show
          your steps, and your class: its dates and meeting time, your own Zoom link, your team and
          when your check-ins are due. They don't show staff notes, assessment scores or attendance.
        </p>
        <h2>What other members see</h2>
        <p>
          Members can't turn this off. The people in your class see your first name, the first
          letter of your last name and your team, and you see theirs. Once your class finishes,
          everyone else who has finished the course sees your first name, last initial and the month
          your class started, and you see theirs. No member ever sees your full last name, email
          address, phone number, where you live, your answers or your scores. If you leave a class, or
          WCF takes you out of a program, you're no longer listed.
        </p>
        <p>
          When you send an application, WCF's service dog staff get an email with a copy of it and your
          files. Your answers in the "Your Health and Disability" part are not in that email.
        </p>
        <h2>Emails</h2>
        <p>
          We email you about your account: an invitation, a code, or a notice that your password
          changed. These emails don't name a program, in case someone else sees your phone. If you send
          an application, WCF's Salesforce emails you that it arrived and about your next steps, and
          those emails do name the program. Account email
          sending isn't switched on yet: account emails are held, encrypted, where a WCF admin can
          read them, and are deleted within two days. This notice will name the company that delivers
          them before real emails start.
        </p>
        <h2>Other services</h2>
        <ul>
          <li><strong>Salesforce</strong> holds WCF's program records.</li>
          <li><strong>Cloudflare</strong> hosts this website and the account information above.</li>
          <li><strong>Stripe</strong> takes card payments for application fees, on its own page and under its own <a href="https://stripe.com/privacy" target="_blank" rel="noopener">privacy policy<span className="sr-only"> (opens in a new tab)</span></a>.</li>
          <li><strong>Have I Been Pwned</strong> tells us if a new password has appeared in a known data leak. We send the first 5 characters of a scrambled version of the password. We never send the password, your email address or your name.</li>
          <li><strong>Zoom</strong> (your class) and <strong>Google Chat</strong> (your team) open in their own pages when you choose those links, under their own privacy notices. This website sends them nothing.</li>
          <li><strong>Adobe Fonts</strong> serves WCF's typeface. Your browser asks Adobe for the font files, so Adobe receives your internet address and the page address. No Adobe cookies are set.</li>
        </ul>
        <p>We don't use AI to process your records. Cookies are listed in the <a href="/cookies">cookie notice</a>.</p>
        <h2>Your choices</h2>
        <p>
          Email <Mail /> to see or correct your information, to close your account, or to ask about
          this notice. Closing your account deletes the account information above. WCF keeps its
          program records in Salesforce.
        </p>
      </>
    ),
  },
  "member-terms": {
    title: "Terms for members",
    body: (
      <>
        <p>These terms cover your WCF account on this website. By creating an account you agree to them.</p>
        <h2>This is not for emergencies</h2>
        <p>
          No one watches this website around the clock. If you or someone else is in danger, call 911.
          In a crisis, <a href="tel:988">call 988</a> and press 1, or <a href="sms:838255">text 838255</a>,
          for the Veterans Crisis Line, day or night. This website doesn't give medical advice.
        </p>
        <h2>Your account</h2>
        <ul>
          <li>You must be 18 or older.</li>
          <li>The account is for you alone. Don't share your password or let someone else use it.</li>
          <li>Never tell anyone a code we email you. WCF will never ask for it.</li>
          <li>On a shared or public device, check "This is a shared or public device" and sign out when you're done.</li>
          <li>If you think someone else got in, change your password, which signs out every device, and email <Mail />.</li>
        </ul>
        <h2>Other members</h2>
        <p>
          You'll see the first names and last initials of people in your class and, once you finish,
          of other graduates. Keep who took part to yourself. Don't share, copy or post these lists,
          and don't use them to contact anyone who hasn't agreed to hear from you.
        </p>
        <h2>What you see here</h2>
        <p>
          Your steps come from WCF's records and can take a while to catch up. If something looks
          wrong, email us and we'll check it. Having an account doesn't promise a place in a program.
        </p>
        <h2>Applying here</h2>
        <ul>
          <li>Give true and complete answers, and add only files you have the right to share.</li>
          <li>Your application is sent when you press the last button and any fee is paid, not before. Saved answers are not an application.</li>
          <li>The application itself has its own agreements. Read them before you sign.</li>
          <li>Applying, or paying the fee, doesn't promise that you'll be approved or matched with a dog.</li>
        </ul>
        <h2>Changes</h2>
        <p>
          The website is new and will change. WCF can pause or close an account that is misused. If
          these terms change in a way that matters to you, we'll tell you when you next sign in.
        </p>
        <h2>Contact</h2>
        <p><Mail /></p>
      </>
    ),
  },
};
