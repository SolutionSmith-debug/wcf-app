import type { ReactNode } from "react";
import { Icon, type IconName } from "../components/Icon";
import { PageTabs } from "../components/PageTabs";
import { ICON_FILES, fromIcon } from "../lib/icon-side";
import { PHONE_ICON, phoneOf, type Phone } from "../lib/phone-icon";
import { PublicPage } from "./LegalPage";

/** A phone's own button, drawn beside its name. Decoration: the words say it all. */
const Key = ({ name }: { name: IconName }) => <span className="phone-key" aria-hidden="true"><Icon name={name} size={18} /></span>;
const Tap = ({ children }: { children: ReactNode }) => <strong>{children}</strong>;

/**
 * How to put WCF's icon on a phone's home screen. Public, so it can be read before signing in. The names of the buttons were checked on
 * Dec 29 2026 (iOS 26 and 27 in Safari, Chrome on Android, Samsung Internet): phone makers move them, so check again when someone gets stuck.
 */
export default function PhoneIconPage({ member, phone, signedIn }: { member: boolean; phone: Phone | null; signedIn: boolean }) {
  const show = phone ?? phoneOf(navigator.userAgent, navigator.maxTouchPoints) ?? "iphone";
  const name = ICON_FILES[member ? "member" : "staff"].name, here = member ? PHONE_ICON.member : PHONE_ICON.staff;
  // Any page of a side makes that side's icon, so this is the shortest address to type.
  const page = <strong className="wrap phone-address">{location.host}{member ? "/member" : ""}</strong>, opens = member ? "WCF" : "the Team Room";
  const signIn = <li>Tap the new icon. You may have to sign in the first time, even if you&rsquo;re signed in here.</li>;
  return (
    <PublicPage title={PHONE_ICON.label} member={member} reading={member} signedIn={signedIn}>
      <div className="phone-top">
        <figure className="phone-icon"><img src="/icon-192.png" alt="" width="72" height="72" /><figcaption>{name}</figcaption></figure>
        <p>
          Add this icon to your home screen and {opens} opens with one tap, in its own window. It&rsquo;s still this website, so there&rsquo;s nothing to
          get from an app store and nothing to update.
        </p>
      </div>
      {fromIcon() && <p className="notice-plain" role="status">You opened this from the icon, so it&rsquo;s already on this device.</p>}
      <PageTabs here label="Kind of phone" tabs={[
        { href: `${here}?phone=iphone`, label: "iPhone", on: show === "iphone" },
        { href: `${here}?phone=android`, label: "Android", on: show === "android" },
      ]} />
      {show === "iphone" ? (
        <section aria-labelledby="phone-h">
          <h2 id="phone-h">On an iPhone or iPad</h2>
          <ol className="phone-steps">
            <li>Open {opens} in <Tap>Safari</Tap>: {page}</li>
            <li>
              Tap <Tap>Share</Tap> <Key name="share" />
              <span className="hint">Don&rsquo;t see it? Tap the three lines <Key name="menu" /> or the three dots <Key name="dotsRow" /> beside the address, then <Tap>Share</Tap>.</span>
            </li>
            <li>
              Tap <Tap>Add to Home Screen</Tap> <Key name="plusBox" />
              <span className="hint">Not in the list? Scroll down, or tap <Tap>View More</Tap>.</span>
            </li>
            <li>If you see <Tap>Open as Web App</Tap>, leave it on. Tap <Tap>Add</Tap>.</li>
            {signIn}
          </ol>
        </section>
      ) : (
        <section aria-labelledby="phone-h">
          <h2 id="phone-h">On an Android phone</h2>
          <ol className="phone-steps">
            <li>Open {opens} in <Tap>Chrome</Tap>: {page}</li>
            <li>Tap the three dots <Key name="dotsUp" /> beside the address.</li>
            <li>
              Tap <Tap>Install and create shortcut</Tap>
              <span className="hint">Some phones call it <Tap>Add to Home screen</Tap> or <Tap>Install app</Tap>.</span>
            </li>
            <li>Tap <Tap>Install</Tap>. If it only asks for a name, tap <Tap>Add</Tap>.</li>
            {signIn}
          </ol>
          <h2>In Samsung&rsquo;s own browser</h2>
          <ol className="phone-steps">
            <li>Open the same address, then tap the three lines <Key name="menu" /></li>
            <li>Tap <Tap>Add page to</Tap>, then <Tap>Home screen</Tap>.</li>
            <li>Tap <Tap>Add</Tap>.</li>
            {signIn}
          </ol>
        </section>
      )}
      <h2>Good to know</h2>
      <ul className="phone-notes">
        <li>Your phone&rsquo;s menu may use slightly different words. Phone makers change them.</li>
        <li>Opened this from an email? It may be showing inside your email app, which can&rsquo;t add icons. Open it in {show === "iphone" ? "Safari" : "Chrome"} instead.</li>
        <li>Does anyone else use this phone? Sign out when you&rsquo;re done, because the icon opens WCF for whoever taps it.</li>
        <li>To take the icon off, press and hold it. That doesn&rsquo;t change your account.</li>
      </ul>
    </PublicPage>
  );
}
