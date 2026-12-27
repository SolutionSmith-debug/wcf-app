import type { ReactNode } from "react";
import { monthName, type Feature } from "../lib/forum";

/** What a post from WCF carries, whoever is reading: who is a member's "Avery B." or, for staff, the whole name. */
export interface Featured { title: string | null; feature: Feature | null; month: string | null; who: string | null; dog: string | null; gift: string | null }

export const featureLabel = (f: Feature, month: string | null): string => (f === "spotlight" ? `Spotlight${month ? `, ${monthName(month)}` : ""}` : "Earned it");

/** The line that says what it is, then its title. Above the words of a post from WCF (Seth and A.J., Dec 24 2026). face = the photo of the person it is about, beside their name. */
export function PostTitle({ p, face = null }: { p: Featured; face?: ReactNode }) {
  return (
    <>
      {p.feature && <p className="feature-label">{featureLabel(p.feature, p.month)}</p>}
      {p.title && <h3 className="feature-title">{p.title}</h3>}
      {p.feature && (p.who || p.dog) && <p className="feature-who">{face}{[p.who, p.dog].filter(Boolean).join(" and ")}</p>}
    </>
  );
}

/** What someone earned: under the words. */
export const PostGift = ({ gift }: { gift: string | null }) => (gift ? <p className="feature-gift"><span>WCF sent</span> <strong>{gift}</strong></p> : null);
