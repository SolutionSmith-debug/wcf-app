import { LegalFooter } from "../components/LegalFooter";

const REASONS: Record<string, string> = {
  idle: "You were signed out after 30 minutes without activity.",
  expired: "Your sign-in reached its 12-hour limit. Sign in again to continue.",
  signin_required: "Salesforce asked for a fresh sign-in.",
  cancelled: "Sign-in was cancelled.",
  org: "That Salesforce account isn't part of WCF's Salesforce, or it's inactive.",
  salesforce: "Salesforce didn't complete the sign-in. Try again.",
  expired_state: "The sign-in took too long. Try again.",
  invalid: "The sign-in link wasn't valid. Try again.",
};

export function LoginPage({ reason, returnTo, whose }: { reason: string | null; returnTo: string; whose: string | null }) {
  const msg = reason ? REASONS[reason] ?? null : null;
  const href = `/auth/login?return=${encodeURIComponent(returnTo)}${whose ? `&for=${whose}` : ""}`;
  return (
    <main className="login" id="main">
      <div className="login-card">
        <img className="login-lock" src="/lockup-white.png" alt="Warriors Choice Foundation" width="220" height="138" />
        <div className="redbar" aria-hidden="true" />
        <h1>Team Room</h1>
        <p>Staff sign-in. Use the WCF Salesforce login you were given. If it is shared, you give your own last name and PIN next.</p>
        {msg && <p className="notice" role="status">{msg}</p>}
        {/* A plain link (full navigation), not fetch: the sign-in happens on Salesforce's own page. */}
        <a className="btn-red block" href={href}>Log in with Salesforce</a>
        <p className="fine">Type your password only on Salesforce&rsquo;s page. Its address ends in <strong>.salesforce.com</strong>. If it doesn&rsquo;t, close it. <a className="link-btn" href="/is-it-wcf">Is it really WCF?</a></p>
        <p className="fine">Trouble signing in? Ask a WCF Salesforce admin to check that your user is active and has the WCF App permission set.</p>
        <p className="fine">For authorized WCF staff and volunteers. Signing in means you agree to the <a href="/terms">terms of use</a>. See how the app handles data in the <a href="/privacy">privacy notice</a>.</p>
        <p className="fine">In a WCF program, or a volunteer or donor with an account? <a className="link-btn" href="/member/signin">Go to member sign-in</a></p>
        <LegalFooter dark />
      </div>
    </main>
  );
}
