/**
 * What a member reads after a high-risk check-in. Seth, Dec 29 2026: "approved as written", so never change a word without a
 * new yes (test/member-checkin.test.ts holds them). It says someone from WCF will reach out, so it shows only when the answers
 * meet the rule that makes that follow-up in Salesforce, and it never says when.
 */
export function SupportWords() {
  return (
    <p className="notice-plain ck-support" role="status">
      Thank you for being honest with us. It sounds like things are hard right now, and you don&rsquo;t have to wait to talk to someone.
      {" "}<a href="tel:988">Call 988</a> and press 1, or <a href="sms:838255">text 838255</a>, any time. If anyone is in immediate danger,
      {" "}<a href="tel:911">call 911</a>. Someone from WCF will also reach out to you. WCF is not a crisis service.
    </p>
  );
}
