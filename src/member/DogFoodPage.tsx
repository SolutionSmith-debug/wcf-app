import { DogFood } from "../components/DogFood";
import { DogHandbook } from "../components/DogHandbook";
import { PageTabs } from "../components/PageTabs";
import { CONTACT_EMAIL } from "../legal/links";
import type { HandlerInfo } from "../lib/handler";
import { onLink } from "../lib/router";
import { memberApi } from "./api";
import { useMemberRead } from "./parts";

/** "Dog food", reached from My dog: WCF's nutrition handbook, and the food guide where it is open (guide), with a food by its barcode. */
export function DogFoodPage({ info, guide, look, onEnd }: { info: HandlerInfo | null; guide: boolean; look: boolean; onEnd: (why: string) => void }) {
  const book = info?.handler === true && info.handbook === true, food = info?.handler === true && guide, both = book && food;
  return (
    <>
      <h1>Dog food</h1>
      {info?.handler && <p><a className="go" href="/member/dog-feeding" onClick={onLink}>Feeding tracker</a> <span className="muted">Work out portions, log each day and see what the food costs.</span></p>}
      {both && (
        <PageTabs label="Dog food" tabs={[
          { href: "/member/dog-food", label: "Handbook", on: !look },
          { href: "/member/dog-food?tab=look", label: "Look up a food", on: look },
        ]} />
      )}
      {!info ? <p className="empty">Loading…</p>
        : food && (look || !book) ? <DogFood lookUp={memberApi.dogFood} ages={!book} />
        : book ? <Handbook onEnd={onEnd} />
        : (
          <p className="notice-plain">
            {info.handler ? "The food guide isn’t open yet." : "This page is for service dog handlers. It opens once your dog is placed with you."} Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        )}
    </>
  );
}

function Handbook({ onEnd }: { onEnd: (why: string) => void }) {
  const { data, problem, retry } = useMemberRead(memberApi.handbook, onEnd);
  if (data) return <DogHandbook data={data} from="/api/member/handler/handbook" />;
  return problem ? <p className="error" role="alert">We can&rsquo;t show the handbook right now. <button type="button" className="link-btn" onClick={retry}>Try again</button></p> : <p className="empty">Loading…</p>;
}
