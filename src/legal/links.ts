/* Who WCF is and where the notices are. Every page needs these, so they stay apart from the notices' text (content.tsx),
   which loads only when someone opens a notice. */

export const ORG = "Warriors Choice Foundation®";
export const CONTACT_EMAIL = "info@warriorschoice.org";
export const SITE = "https://warriorschoice.org";

import { REAL_WCF } from "../lib/real-wcf";
import { PHONE_ICON } from "../lib/phone-icon";

const SHARED = [REAL_WCF, { href: "/cookies", label: "Cookies" }, { href: "/accessibility", label: "Accessibility" }];
export const STAFF_DOCS = [{ href: "/privacy", label: "Privacy" }, { href: "/terms", label: "Terms of use" }, ...SHARED, { href: PHONE_ICON.staff, label: PHONE_ICON.label }];
export const MEMBER_DOCS = [{ href: "/member/privacy", label: "Privacy" }, { href: "/member/terms", label: "Terms" }, ...SHARED, { href: PHONE_ICON.member, label: PHONE_ICON.label }];
