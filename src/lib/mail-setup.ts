// Which address each kind of email goes out from, shared by the Worker (worker/google-mail.ts) and Systems & Governance.
// Seth, Dec 24 2026: the program addresses "where they are applicable".

export const SENDER_KEYS = ["info", "resiliency", "k9", "community", "admin"] as const;
export type SenderKey = (typeof SENDER_KEYS)[number];

export const SENDER_USE: Record<SenderKey, string> = {
  info: "Accounts, codes, community notices, and high-risk or check-in follow-ups",
  resiliency: "Messages from Resiliency follow-ups",
  k9: "Messages from service dog follow-ups, one-on-one sessions and dog record reminders",
  community: "Messages from volunteer, donor and event follow-ups, and volunteer hours",
  admin: "Staff access changes, and storage and system alerts",
};

export interface MailSetup {
  /** off: Google's keys aren't in the app. ready: nobody has connected it yet. lapsed: someone has to connect it again. */
  state: "off" | "ready" | "ok" | "lapsed";
  /** Who can get real email from this app. */
  real: "nobody" | "admin" | "listed" | "everyone";
  senders: { key: SenderKey; address: string }[];
}
