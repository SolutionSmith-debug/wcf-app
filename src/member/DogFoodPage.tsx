import { DogFood } from "../components/DogFood";
import { CONTACT_EMAIL } from "../legal/links";
import type { HandlerInfo } from "../lib/handler";
import { memberApi } from "./api";

/** "Dog food", reached from My dog: what to feed by age, what's in a bag by its barcode, and what is never safe. */
export function DogFoodPage({ info, open }: { info: HandlerInfo | null; open: boolean }) {
  if (!info || (open && info.handler)) return <><h1>Dog food</h1>{info ? <DogFood lookUp={memberApi.dogFood} /> : <p className="empty">Loading…</p>}</>;
  return (
    <>
      <h1>Dog food</h1>
      <p className="notice-plain">
        {info.handler ? "The food guide isn’t open yet." : "This page is for service dog handlers. It opens once your dog is placed with you."} Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
      </p>
    </>
  );
}
