// The dog food guide: what to feed at each age, what a bag's label works out to, foods that are never safe, and a food looked up by
// its barcode. Shared by the Worker (worker/dog-food.ts) and the page (src/components/DogFood.tsx). No browser or Worker globals here.
//
// Every line comes from the sources below, read Dec 28 2026. Nothing here is written by a vet for WCF, so a handler sees it only where
// DOG_FOOD is "1", and the page always says to ask their vet. Never name a brand to buy, an amount for one dog, or a dose.

export const FOOD_SOURCES = [
  { name: "Merck Veterinary Manual: feeding practices", url: "https://www.merckvetmanual.com/management-and-nutrition/nutrition-small-animals/feeding-practices-in-small-animals" },
  { name: "FDA: complete and balanced pet food", url: "https://www.fda.gov/animal-veterinary/animal-health-literacy/complete-and-balanced-pet-food" },
  { name: "AAFCO minimums, in the Canadian Veterinary Journal", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6190176/table/t1-cvj_11_1181" },
  { name: "ASPCA: foods to avoid", url: "https://www.aspca.org/pet-care/animal-poison-control/people-foods-avoid-feeding-your-pets" },
] as const;

/** ASPCA Animal Poison Control, from its own page. They may charge for the call. */
export const POISON_LINE = { name: "ASPCA Animal Poison Control", phone: "(888) 426-4435", tel: "+18884264435" } as const;

export interface AgeGuide { id: string; label: string; meals: string; food: string; watch: string[] }
export const AGES: AgeGuide[] = [
  { id: "young", label: "Under 6 months", meals: "3 meals a day", food: "Food labeled for growth or for all life stages.",
    watch: ["Weigh your puppy every week. Slow, steady growth is the goal, not fast growth.", "If your dog will be 70 pounds or more grown, the label should say it covers growth of large size dogs.", "Don't add calcium, phosphorus or vitamin D to a complete food unless your vet tells you to. It can do harm."] },
  { id: "puppy", label: "6 to 12 months", meals: "2 meals a day", food: "Stay on growth food until your dog is done growing: 8 to 12 months for small and medium dogs, 10 to 16 months for large ones.",
    watch: ["Your vet can tell you when to switch to adult food. It is usually near 90% of adult weight.", "Keep weighing. A puppy that is too heavy puts more load on its joints."] },
  { id: "adult", label: "Adult", meals: "2 measured meals a day", food: "Food labeled complete and balanced for adult maintenance or for all life stages.",
    watch: ["Measure each meal. Leaving food out all day leads to extra weight.", "Keep treats, training treats too, under 10% of the day's calories.", "The amount on the bag is a starting point. Change it by your dog's weight and shape."] },
  { id: "working", label: "Working hard", meals: "About a third before work, the rest after", food: "Dogs that work hard need more calories and more fat than a dog at rest.",
    watch: ["Give your dog a rest after work before the bigger meal.", "Plan water breaks. Don't wait until your dog looks thirsty."] },
  { id: "senior", label: "Senior", meals: "2 measured meals a day", food: "There is no single senior food. Some older dogs need more protein, not less.",
    watch: ["Check weight and shape often. Losing weight or muscle is a reason to call your vet.", "A dog with kidney, heart or other disease may need a special diet. Your vet picks it."] },
  { id: "mother", label: "Pregnant or nursing", meals: "More, smaller meals as needed", food: "Growth food from the start of the pregnancy, but not one made for large breed puppies.",
    watch: ["Feed the usual amount for the first two thirds, then 20% to 30% more in the last third.", "While nursing she can need 2 to 4 times her usual food.", "Don't add calcium unless your vet tells you to."] },
];

export const NEVER_FOODS = [
  "Chocolate, coffee and anything with caffeine", "Grapes and raisins", "Onions, garlic and chives", "Xylitol, a sweetener in sugar-free gum, candy and some peanut butter",
  "Macadamia nuts", "Alcohol and raw yeast dough", "Cooked or raw bones", "Raw or undercooked meat and eggs", "Very salty foods",
];

// ── a bag's label ────────────────────────────────────────────────────────────

/** AAFCO minimums, as percent of dry matter. */
export const MINIMUMS = { protein: { growth: 22.5, adult: 18 }, fat: { growth: 8.5, adult: 5.5 } } as const;
/** A label's percent with the water taken out, so a can and a bag compare. */
export const dryMatter = (percent: number, moisture: number): number => Math.round((percent / (100 - moisture)) * 1000) / 10;
export type Meets = "both" | "adult" | "neither";
export const meets = (k: keyof typeof MINIMUMS, dry: number): Meets => (dry >= MINIMUMS[k].growth ? "both" : dry >= MINIMUMS[k].adult ? "adult" : "neither");
export const MEETS_WORDS: Record<Meets, string> = { both: "Meets the minimum for puppies and adults", adult: "Meets the minimum for adults, not for puppies", neither: "Below the minimum for adults" };
/** What is wrong with the numbers from a label, or null. */
export function labelProblem(protein: number | null, fat: number | null, moisture: number | null): string | null {
  if ([protein, fat, moisture].some((n) => n === null || n < 0 || n > 100)) return "Type the three percents from the label, each from 0 to 100.";
  if (moisture! > 90) return "Check the moisture. Even canned food is under 90%.";
  return protein! + fat! + moisture! > 100 ? "Those add up to more than 100%. Check them against the label." : null;
}

// ── one food, by its barcode ─────────────────────────────────────────────────

/** The digits under the bars, if they are a real product code: 8, 12, 13 or 14 of them with the right last digit. */
export function productCode(x: string): string | null {
  const s = x.replace(/[\s-]/g, "");
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return null;
  const sum = [...s.slice(0, -1)].reverse().reduce((n, c, i) => n + Number(c) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(s.at(-1)) ? s : null;
}

/** From Open Pet Food Facts, which anyone can edit. Percents are as the label gives them. */
export interface DogFoodFacts { code: string; name: string; brand: string | null; ingredients: string | null; protein: number | null; fat: number | null; fiber: number | null; moisture: number | null; ash: number | null; url: string }
export interface DogFoodAnswer { food: DogFoodFacts | null }
