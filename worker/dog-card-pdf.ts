// The service dog card (Seth and A.J., Dec 24 2026): what the law lets a business ask, to hand over instead of arguing.
// Two pages, front and back, each the size of a US business card (3.5 by 2 inches), so any print shop can take the file.
// The same for everyone: it names no person and no dog. The rules are the ADA's, as the Department of Justice states them at
// ada.gov/resources/service-animals-2010-requirements and ada.gov/resources/service-animals-faqs (both read Dec 24 2026).
// The law asks for no card, so it always says that it isn't proof.

import { Pages, wrapText, type Font } from "./pdf-pages";

const CARD = { w: 252, h: 144 }, EDGE = 12, WIDE = CARD.w - 2 * EDGE, INK = "#0D0D0D";

export function dogCardPdf(): Uint8Array {
  const p = new Pages(CARD);
  let y = 0;
  const side = (title: string) => {
    p.box("#DB0000", 0, CARD.h - 27, CARD.w, 27);
    p.text(title, "F2", 13, "#FFFFFF", EDGE, CARD.h - 18.5);
    y = CARD.h - 29;
  };
  const say = (s: string, font: Font = "F1", size = 7.2, after = 2.2, indent = 0) => {
    for (const line of wrapText(s, font, size, WIDE - indent)) p.text(line, font, size, INK, EDGE + indent, (y -= size * 1.2));
    y -= after;
  };

  side("Service dog: what you can ask");
  say("If it isn't obvious what the dog does, you may ask two questions:", "F2");
  say("1. Is the dog a service animal required because of a disability?");
  say("2. What work or task has the dog been trained to perform?", "F1", 7.2, 3.5);
  say("Please don't:", "F2");
  say("Ask about the person's disability. Ask for papers or an ID card for the dog. Ask the dog to show its task. Charge a pet fee. Refuse because of breed, allergies or fear of dogs.", "F1", 7.2, 3.5);
  say("Service dogs may go where the public goes, including places that serve food. Americans with Disabilities Act (ADA).");

  p.newPage();
  side("If someone stops you");
  say("1. Stay calm. Keep your dog close and under control.");
  say("2. Answer the two questions. You don't have to say more about your health.");
  say("3. Hand over this card and ask for a manager.");
  say("4. Still refused? Write down the place, the time and the names. Call the ADA Information Line: 800-514-0301.", "F1", 7.2, 3.5);
  say("You can be asked to take the dog out only if it's out of control and you don't act, or it isn't housebroken. You must still be offered service without the dog.", "F1", 7.2, 3.5);
  say("This card is information. The law doesn't require one, and it isn't proof that a dog is a service dog.", "F2", 6.6, 0);
  return p.finish({ title: "Service dog card", head: ["", ""], foot: "" });
}
