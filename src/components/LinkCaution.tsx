import { hasOtherSite } from "../lib/web-address";

/** Under someone else's words when they hold a web address: what a fake page asks for. Never says anything about who wrote them. */
export function LinkCaution({ text, staff = false }: { text: string | null | undefined; staff?: boolean }) {
  if (!hasOtherSite(text)) return null;
  return (
    <p className="hint link-caution">
      {staff
        ? "This has a web address WCF hasn’t checked. Don’t sign in, download anything or type a code on a page it opens."
        : "This has a web address WCF hasn’t checked. Don’t type your WCF password, a code or a card number on a page it opens."}
    </p>
  );
}
