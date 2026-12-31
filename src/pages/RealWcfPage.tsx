import { CONTACT_EMAIL } from "../legal/links";
import { REAL_WCF } from "../lib/real-wcf";
import { PublicPage } from "./LegalPage";

/**
 * How to tell WCF from someone pretending to be WCF, for members and staff (Seth, Dec 24 2026: "our users are as insulated from phishing
 * attacks as possible. Same with the back office"). Public, and not a notice: nobody accepts it. Every line has to stay true of the emails
 * in worker/mail.ts and of how staff sign in. It never says a sender's address proves anything, because one can be faked.
 */
export default function RealWcfPage({ signedIn }: { signedIn: boolean }) {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;
  return (
    <PublicPage title={REAL_WCF.label} reading signedIn={signedIn}>
      <div className="legal-body">
        <p>
          Someone may pretend to be WCF to get your password, a code or your money. If anything seems off, stop. Don&rsquo;t answer and don&rsquo;t open the link.
          Write a new email to {mail} and ask.
        </p>
        <h2>WCF never asks you to</h2>
        <ul>
          <li>Tell anyone your password or a code, by email, text, phone or message.</li>
          <li>Send a card number, bank details or Social Security number by email, text or message.</li>
          <li>Pay with gift cards, cryptocurrency or a money transfer app because something is urgent.</li>
          <li>Install a program, or let someone control your computer, to get into your account.</li>
        </ul>
        <h2>Before you type a password or a code</h2>
        <ul>
          <li>The safest way in is your own bookmark, your own icon for this website, or typing its address yourself.</li>
          <li>An email about your WCF account can have a button. It only ever opens this website. Look at the address at the top of your browser before you type anything, because a fake email can have a button too.</li>
          <li>Our emails with a code say the one address to type it at. Check that it matches the top of your browser.</li>
          <li>Opened from an icon on your phone, WCF may show no address. That icon only opens the website you made it on, so make it from the real one.</li>
          <li>A name or address in &ldquo;From&rdquo; can be faked, so it doesn&rsquo;t prove an email is from WCF.</li>
          <li>If a code comes and you didn&rsquo;t ask for one, don&rsquo;t type it anywhere. The one exception is WCF&rsquo;s invitation to create your account, and the daily reminder about it: type that code only on this website.</li>
        </ul>
        <h2>For members, volunteers and donors</h2>
        <ul>
          <li>Add a passkey on your Account page. It works only on WCF&rsquo;s real website, so a fake page can&rsquo;t take it.</li>
          <li>An address in someone&rsquo;s post or message isn&rsquo;t checked by WCF. If one looks wrong, use Report.</li>
          <li>If you typed your password on a page you&rsquo;re not sure about, choose a new one now. That signs out every device. Then email {mail}. <a className="link-btn" href="/member/reset">Choose a new password</a></li>
        </ul>
        <h2>For staff</h2>
        <ul>
          <li>Type your Salesforce password only on a page whose address ends in <strong>.salesforce.com</strong>, just before the first slash. Your password manager won&rsquo;t fill it in on a fake one: if it doesn&rsquo;t offer, stop.</li>
          <li>After Salesforce, the Team Room may ask for your last name and the PIN you set. Type that PIN only there, on the app&rsquo;s own address. Nobody at WCF will ask you for it by email, text or phone.</li>
          <li>Sign in with a passkey, a security key, or your computer&rsquo;s fingerprint or PIN when Salesforce or Google offers it. A fake page can pass on a code, but not these.</li>
          <li>Never approve a sign-in or allow an AI agent you didn&rsquo;t start yourself.</li>
          <li>A file from an applicant, a member or a vendor should just open. If it asks you to sign in, download something or turn something on, close it.</li>
          <li>If someone emails to change where WCF sends money, or asks for people&rsquo;s records, call them on a number you already have before doing anything.</li>
          <li>If you typed your password on a wrong page or allowed something you shouldn&rsquo;t have, change the password and tell a WCF admin right away. Fast matters more than sure, and nobody is in trouble for telling.</li>
        </ul>
      </div>
    </PublicPage>
  );
}
