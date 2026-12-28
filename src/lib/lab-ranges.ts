// Published ranges, shown only where a paper prints none of its own, and always with their source. They are never compared with a
// result: another lab's machine and method can make the same blood read differently.
//
// Dogs: Merck Veterinary Manual, "Hematology (Complete Blood Count) Reference Ranges" and "Serum Biochemical Analysis Reference
// Ranges". Its AST range (13 to 15) looks like a misprint, so it is left out.
// People: American Board of Internal Medicine, "ABIM Laboratory Test Reference Ranges", January 2026. Adults.
// All read Dec 28 2026.

import { testKey, type LabLine } from "./labs";

export type Whose = "dog" | "person";
export const RANGE_SOURCE: Record<Whose, { name: string; url: string }> = {
  dog: { name: "Merck Veterinary Manual", url: "https://www.merckvetmanual.com/multimedia/table/hematology-complete-blood-count-reference-ranges" },
  person: { name: "American Board of Internal Medicine", url: "https://www.abim.org/Media/bfijryql/laboratory-reference-ranges.pdf" },
};

/** [names it goes by, the range in words, its unit] */
type Row = [names: string, range: string, unit: string];

const K = "×10³/µL", M = "×10⁶/µL";
const DOG: Row[] = [
  ["Hematocrit|HCT|PCV|Packed cell volume", "35 to 57", "%"],
  ["Hemoglobin|HGB|Hb", "11.9 to 18.9", "g/dL"],
  ["Red blood cell count|Red blood cells|RBC", "4.95 to 7.87", M],
  ["Reticulocytes|Reticulocyte count", "0 to 1.0", "%"],
  ["Mean corpuscular volume|MCV", "66 to 77", "fL"],
  ["Mean corpuscular hemoglobin|MCH", "21.0 to 26.2", "pg"],
  ["Mean corpuscular hemoglobin concentration|MCHC", "32.0 to 36.3", "g/dL"],
  ["Platelets|Platelet count|PLT", "211 to 621", K],
  ["Mean platelet volume|MPV", "6.1 to 10.1", "fL"],
  ["White blood cell count|White blood cells|WBC", "5.0 to 14.1", K],
  ["Neutrophils|Segmented neutrophils", "58 to 85", "%"], ["Neutrophils|Absolute neutrophils|Neutrophils absolute", "2.9 to 12.0", K],
  ["Lymphocytes", "8 to 21", "%"], ["Lymphocytes|Absolute lymphocytes|Lymphocytes absolute", "0.4 to 2.9", K],
  ["Monocytes", "2 to 10", "%"], ["Monocytes|Absolute monocytes|Monocytes absolute", "0.1 to 1.4", K],
  ["Eosinophils", "0 to 9", "%"], ["Eosinophils|Absolute eosinophils|Eosinophils absolute", "0 to 1.3", K],
  ["Basophils", "0 to 1", "%"], ["Basophils|Absolute basophils|Basophils absolute", "0 to 0.14", K],
  ["Fibrinogen", "150 to 300", "mg/dL"],
  ["ALT|ALT (SGPT)|Alanine aminotransferase", "10 to 109", "U/L"],
  ["Amylase", "226 to 1,063", "U/L"],
  ["Alkaline phosphatase|ALP|Alk phos", "1 to 114", "U/L"],
  ["Creatine kinase|CK|CPK", "52 to 368", "U/L"],
  ["Lactate dehydrogenase|LDH", "0 to 236", "U/L"],
  ["Bicarbonate|TCO2", "17 to 24", "mEq/L"],
  ["Bilirubin|Total bilirubin|Bilirubin total", "0 to 0.3", "mg/dL"],
  ["Calcium", "9.1 to 11.7", "mg/dL"],
  ["Chloride", "110 to 124", "mEq/L"],
  ["Cholesterol|Total cholesterol", "135 to 278", "mg/dL"],
  ["Creatinine", "0.5 to 1.7", "mg/dL"],
  ["Glucose", "76 to 119", "mg/dL"],
  ["Magnesium", "1.6 to 2.4", "mg/dL"],
  ["Phosphorus", "2.9 to 5.3", "mg/dL"],
  ["Potassium", "3.9 to 5.1", "mEq/L"],
  ["Total protein|Protein total", "5.4 to 7.5", "g/dL"],
  ["Albumin", "2.3 to 3.1", "g/dL"],
  ["Globulin|Globulins", "2.7 to 4.4", "g/dL"],
  ["Sodium", "142 to 152", "mEq/L"],
  ["Urea nitrogen|Blood urea nitrogen|BUN", "8 to 28", "mg/dL"],
];
const PERSON: Row[] = [
  ["White blood cell count|White blood cells|WBC|Leukocyte count", "4.0 to 11.0", K],
  ["Red blood cell count|Red blood cells|RBC", "4.2 to 5.9", M],
  ["Hemoglobin|HGB|Hb", "Women 12 to 16, men 14 to 18", "g/dL"],
  ["Hematocrit|HCT", "Women 37 to 47, men 42 to 50", "%"],
  ["Mean corpuscular volume|MCV", "80 to 98", "fL"],
  ["Mean corpuscular hemoglobin|MCH", "28 to 32", "pg"],
  ["Mean corpuscular hemoglobin concentration|MCHC", "33 to 36", "g/dL"],
  ["Red cell distribution width|RDW", "9.0 to 14.5", "%"],
  ["Platelets|Platelet count|PLT", "150 to 450", K],
  ["Neutrophils|Segmented neutrophils", "50 to 70", "%"],
  ["Lymphocytes", "30 to 45", "%"], ["Monocytes", "0 to 6", "%"], ["Eosinophils", "0 to 3", "%"], ["Basophils", "0 to 1", "%"],
  ["Glucose, fasting|Fasting glucose", "70 to 99", "mg/dL"],
  ["Sodium", "136 to 145", "mEq/L"], ["Potassium", "3.5 to 5.0", "mEq/L"], ["Chloride", "98 to 106", "mEq/L"], ["Bicarbonate|Carbon dioxide|CO2", "23 to 28", "mEq/L"],
  ["Calcium", "8.6 to 10.2", "mg/dL"],
  ["Urea nitrogen|Blood urea nitrogen|BUN", "8 to 20", "mg/dL"],
  ["Creatinine", "Women 0.50 to 1.10, men 0.70 to 1.30", "mg/dL"],
  ["Total protein|Protein total", "5.5 to 9.0", "g/dL"], ["Albumin", "3.5 to 5.5", "g/dL"], ["Globulin", "2.0 to 3.5", "g/dL"],
  ["Bilirubin|Total bilirubin|Bilirubin total", "0.3 to 1.0", "mg/dL"],
  ["Alkaline phosphatase|ALP|Alk phos", "30 to 120", "U/L"],
  ["ALT|ALT (SGPT)|Alanine aminotransferase", "10 to 40", "U/L"], ["AST|AST (SGOT)|Aspartate aminotransferase", "10 to 40", "U/L"],
  ["GGT|Gamma glutamyl transferase", "Women 8 to 40, men 9 to 50", "U/L"],
  ["Lactate dehydrogenase|LDH", "80 to 225", "U/L"],
  ["Creatine kinase|CK|CPK", "Women 30 to 135, men 55 to 170", "U/L"],
  ["Cholesterol|Total cholesterol|Cholesterol total", "Desirable: under 200", "mg/dL"],
  ["LDL|LDL cholesterol|LDL calculated", "Optimal: under 100", "mg/dL"],
  ["HDL|HDL cholesterol", "Low: women under 50, men under 40", "mg/dL"],
  ["Triglycerides", "Normal: under 150", "mg/dL"],
  ["Hemoglobin A1c|HbA1c|A1c", "4.0 to 5.6", "%"],
  ["TSH|Thyroid stimulating hormone", "0.5 to 4.0", "µU/mL"], ["Free T4|T4 free|Thyroxine free", "0.8 to 1.8", "ng/dL"], ["Free T3|T3 free|Triiodothyronine free", "2.3 to 4.2", "pg/mL"],
  ["Testosterone|Testosterone total|Total testosterone", "Women 18 to 54, men 291 to 1,100", "ng/dL"],
  ["Vitamin D|Vitamin D 25-hydroxy|25-hydroxyvitamin D|Vitamin D 25-OH", "30 to 60", "ng/mL"],
  ["Vitamin B12|B12", "200 to 800", "pg/mL"], ["Folate|Folic acid", "1.8 to 9.0", "ng/mL"],
  ["Ferritin", "Women 24 to 307, men 24 to 336", "ng/mL"], ["Iron", "50 to 150", "µg/dL"], ["TIBC|Total iron binding capacity", "250 to 310", "µg/dL"], ["Transferrin saturation|Iron saturation", "20 to 50", "%"],
  ["C-reactive protein|CRP", "Up to 0.8", "mg/dL"],
  ["ESR|Sed rate|Erythrocyte sedimentation rate", "Women 0 to 20, men 0 to 15", "mm/hr"],
  ["Uric acid", "3.0 to 7.0", "mg/dL"], ["Magnesium", "1.6 to 2.6", "mg/dL"], ["Phosphorus", "3.0 to 4.5", "mg/dL"],
  ["Homocysteine", "5 to 15", "µmol/L"],
];

/** One name for units that are the same amount: K/µL, 10^3/µL and 10^9/L; mEq/L and mmol/L for salts with one charge. */
export function unitOf(u: string): string {
  const s = u.toLowerCase().replace(/µ|μ/g, "u").replace(/³/g, "3").replace(/⁶/g, "6").replace(/⁹/g, "9").replace(/mcl/g, "ul").replace(/mcg/g, "ug").replace(/[\s×^*]/g, "").replace(/^x(?=10)/, "").replace(/^10e(?=\d)/, "10").replace(/^thousand\//, "k/").replace(/^million\//, "m/");
  if (["k/ul", "103/ul", "109/l"].includes(s)) return "k/ul";
  if (["m/ul", "106/ul", "1012/l"].includes(s)) return "m/ul";
  return s === "iu/l" ? "u/l" : s === "uiu/ml" || s === "miu/l" || s === "mu/l" ? "uu/ml" : s;
}
/** One charge each, so these two units are the same number. Not so for calcium or magnesium. */
const ONE_CHARGE = new Set(["sodium", "potassium", "chloride", "bicarbonate", "carbondioxide", "co2", "tco2"]);

const index = (rows: Row[]): Map<string, Row[]> => {
  const m = new Map<string, Row[]>();
  for (const r of rows) for (const n of r[0].split("|")) m.set(testKey(n), [...(m.get(testKey(n)) ?? []), r]);
  return m;
};
const BY: Record<Whose, Map<string, Row[]>> = { dog: index(DOG), person: index(PERSON) };

/** The published range for a line, in words. null when there is none, or when the paper's unit is another one or isn't given. */
export function published(whose: Whose, l: Pick<LabLine, "test" | "unit">): string | null {
  if (!l.unit) return null;
  const key = testKey(l.test), unit = unitOf(l.unit), alt = ONE_CHARGE.has(key) && unit === "mmol/l" ? "meq/l" : unit;
  const hit = BY[whose].get(key)?.find((r) => unitOf(r[2]) === alt);
  return hit ? `${hit[1]}${hit[2] === "%" ? "%" : ` ${hit[2]}`}` : null;
}
/** Names offered while typing. */
export const KNOWN_TESTS: Record<Whose, string[]> = { dog: [...new Set(DOG.map((r) => r[0].split("|")[0]))], person: [...new Set(PERSON.map((r) => r[0].split("|")[0]))] };
