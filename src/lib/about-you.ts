// What a handler can put about themselves on their dog's emergency page (Seth, Dec 24 2026: structured forms for health and
// emergency details "relating to different disabilities", blood type, and anything else that would help).
// Each block is a part the handler ticks by itself (see TAG_PARTS in dog-tag.ts) and holds its own short questions, the ones
// first responders and seizure or diabetes plans commonly ask. OWN_FIELDS in WCF_MemberDogTag is the same list; a test compares them.
// WCF writes no medical advice here: the questions are WCF's, every answer is the handler's.

interface OwnField {
  key: string;
  /** The question the handler reads, and what a stranger reads before the answer (null = the block's title says it). */
  ask: string; say: string | null;
  hint?: string; max: number; kind?: "words" | "phone" | "year"; options?: readonly string[];
}
interface OwnBlock { key: string; label: string; title: string; hint: string | null; condition: boolean; fields: readonly OwnField[] }

const block = <K extends string>(key: K, label: string, title: string, hint: string | null, condition: boolean, fields: readonly OwnField[]) => ({ key, label, title, hint, condition, fields });

export const BLOOD_TYPES = ["O positive", "O negative", "A positive", "A negative", "B positive", "B negative", "AB positive", "AB negative"] as const;

export const OWN_BLOCKS = [
  block("born", "Year you were born", "Born", null, false, [{ key: "born", ask: "Year you were born", say: null, max: 4, kind: "year" }]),
  block("blood", "Your blood type", "Blood type", "Only if you’re sure. A hospital tests it again anyway.", false, [{ key: "blood", ask: "Your blood type", say: null, max: 11, options: BLOOD_TYPES }]),
  block("allergy", "Your allergies", "Allergies", null, false, [
    { key: "allergyWhat", ask: "What are you allergic to, and what happens?", say: null, hint: "Medicine, latex, food, stings.", max: 500, kind: "words" },
    { key: "allergyEpi", ask: "If you carry epinephrine (such as an EpiPen), where is it?", say: "Epinephrine", max: 200 },
  ]),
  block("meds", "Your medicines", "Medicines", null, false, [
    { key: "medsThinner", ask: "Do you take a blood thinner? Which one?", say: "Blood thinner", max: 200 },
    { key: "medsList", ask: "What else do you take?", say: null, hint: "Name and dose, one on each line.", max: 1000, kind: "words" },
  ]),
  block("devices", "Implants and equipment", "Implants and equipment", null, false, [
    { key: "devices", ask: "What do you have or use?", say: null, hint: "For example: pacemaker, insulin pump, shunt, metal implants, prosthesis, hearing aids, CPAP.", max: 500, kind: "words" },
  ]),
  block("doctor", "Your doctor or VA clinic", "Doctor", null, false, [
    { key: "doctorName", ask: "Doctor’s or clinic’s name", say: null, max: 80 },
    { key: "doctorPhone", ask: "Their phone number", say: null, max: 30, kind: "phone" },
  ]),
  block("seizure", "Seizures or epilepsy", "Seizures", null, true, [
    { key: "seizureLooks", ask: "What do your seizures look like, and how long do they usually last?", say: "What it looks like", max: 300, kind: "words" },
    { key: "seizureHelp", ask: "What should someone do?", say: "What to do", max: 300, kind: "words" },
    { key: "seizureMeds", ask: "If you carry rescue medicine, what is it and where?", say: "Rescue medicine", max: 200 },
    { key: "seizureCall", ask: "When should they call 911?", say: "Call 911 when", max: 200 },
  ]),
  block("diabetes", "Diabetes", "Diabetes", null, true, [
    { key: "diabetesType", ask: "Which type?", say: "Type", max: 12, options: ["Type 1", "Type 2", "Another type"] },
    { key: "diabetesInsulin", ask: "Do you take insulin or wear a pump?", say: "Insulin or pump", max: 200 },
    { key: "diabetesLow", ask: "What are the signs your sugar is low?", say: "Signs of low sugar", max: 300, kind: "words" },
    { key: "diabetesHelp", ask: "What helps, and where do you keep it?", say: "What helps", max: 300, kind: "words" },
  ]),
  block("heart", "Heart condition", "Heart condition", null, true, [
    { key: "heartWhat", ask: "What is it?", say: null, max: 200 },
    { key: "heartHelp", ask: "What should someone know or do?", say: "What to know", hint: "Such as medicine you carry and where it is.", max: 300, kind: "words" },
  ]),
  block("breath", "Asthma or breathing", "Breathing", null, true, [
    { key: "breathWhat", ask: "What is it?", say: null, max: 200 },
    { key: "breathHelp", ask: "Where is your inhaler or oxygen, and what helps?", say: "What helps", max: 300, kind: "words" },
  ]),
  block("tbi", "Brain injury or memory", "Brain injury or memory", null, true, [
    { key: "tbiSigns", ask: "How does it show?", say: "What you may see", hint: "Such as slow answers, confusion or trouble with balance.", max: 300, kind: "words" },
    { key: "tbiHelp", ask: "What helps?", say: "What helps", max: 300, kind: "words" },
  ]),
  block("ptsd", "PTSD or anxiety", "PTSD or anxiety", null, true, [
    { key: "ptsdSigns", ask: "What might someone see?", say: "What you may see", max: 300, kind: "words" },
    { key: "ptsdHelp", ask: "What helps?", say: "What helps", max: 300, kind: "words" },
    { key: "ptsdAvoid", ask: "What should they not do?", say: "Please don’t", hint: "Such as touching you from behind.", max: 300, kind: "words" },
  ]),
  block("hearing", "Deaf or hard of hearing", "Hearing", null, true, [{ key: "hearingHow", ask: "How should someone talk with you?", say: "How to talk with me", hint: "Such as ASL, writing it down, or facing you.", max: 300, kind: "words" }]),
  block("sight", "Blind or low vision", "Sight", null, true, [{ key: "sightHow", ask: "What can you see, and what helps?", say: "What to know", max: 300, kind: "words" }]),
  block("speech", "Speech", "Speech", null, true, [{ key: "speechHow", ask: "How do you speak or answer?", say: "How I answer", max: 300, kind: "words" }]),
  block("mobility", "Mobility, paralysis or limb loss", "Mobility", null, true, [
    { key: "mobilityWhat", ask: "What is it?", say: null, max: 200 },
    { key: "mobilityMove", ask: "How should someone move or lift you?", say: "Moving or lifting me", max: 300, kind: "words" },
  ]),
  block("other", "Another condition", "Another condition", null, true, [
    { key: "otherWhat", ask: "What is it?", say: null, max: 200 },
    { key: "otherHelp", ask: "What should someone know or do?", say: "What to know", max: 300, kind: "words" },
  ]),
  block("more", "Anything else about you", "Also good to know", "Such as your language, your faith, or where your advance directive is. Never your Social Security number or a code to your home.", false, [
    { key: "more", ask: "What else should someone know?", say: null, max: 1000, kind: "words" },
  ]),
] as const satisfies readonly OwnBlock[];
export type OwnPart = (typeof OWN_BLOCKS)[number]["key"];
export const ownBlocks: readonly (OwnBlock & { key: OwnPart })[] = OWN_BLOCKS;

/** The handler's answers, by field. A blank one isn't there. */
export type OwnAnswers = Record<string, string>;
export const ownFields = new Map<string, OwnField>(ownBlocks.flatMap((b) => b.fields.map((f) => [f.key, f] as const)));

/** Only the answers in the blocks picked. */
export const ownShown = (shows: readonly string[], own: OwnAnswers): OwnAnswers =>
  Object.fromEntries(ownBlocks.filter((b) => shows.includes(b.key)).flatMap((b) => b.fields.filter((f) => own[f.key]).map((f) => [f.key, own[f.key]])));

/** An answer that fits its question. (A phone number is checked where the others are.) */
export const ownFits = (f: OwnField, v: string): boolean =>
  v.length <= f.max && (!f.options || f.options.includes(v)) && (f.kind !== "year" || (/^(19|20)\d\d$/.test(v) && Number(v) <= new Date().getFullYear()));
