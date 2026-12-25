// Lists what a release saves to LetterFix: the Salesforce files changed since the last release, and the tests to run with them
// (every test class that names something that changed). Usage: node scripts/letterfix-changes.mjs <last released commit>
// Writes letterfix-args.txt, one sf argument a line; an empty file means nothing to save. Nothing is ever deleted from the org.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const since = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(since ?? "")) throw new Error("Give the full id of the last released commit");
const git = (filter) => execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", `--diff-filter=${filter}`, since, "HEAD", "--", "salesforce"], { encoding: "utf8" })
  .split("\0").filter((f) => f && !/^salesforce\/(sample-data|setup)\/|README\.md$/.test(f));
const changed = git("ACMT"), added = new Set(git("A")), gone = git("D");
if (gone.length) console.log(`Removed from the repository. Remove by hand in LetterFix if it should go there too:\n  ${gone.join("\n  ")}`);

// A class or trigger is one thing in two files; the sf command finds the other half.
const files = [...new Set(changed.map((f) => (/\.(cls|trigger)-meta\.xml$/.test(f) ? f.replace("-meta.xml", "") : f)))].filter((f) => existsSync(f));
const nameOf = (f) => basename(f).split(".")[0];
// A field counts as its object: many objects have a Status__c, and a test of another one says nothing about this change. On a
// standard object it is the other way round, because nearly every test makes a Contact.
// A new field nobody has to fill in can't break what was there before, so it brings only the tests that name the field and its
// object. One that refuses a record without it (or a second one like it) still brings every test of the object.
const objectOf = (f) => { const o = /^salesforce\/objects\/([^/]+)\//.exec(f)?.[1]; return o?.endsWith("__c") ? o : undefined; };
const isExtra = (f) => added.has(f) && objectOf(f) && f.endsWith(".field-meta.xml")
  && !/<required>true<|<unique>true<|<type>MasterDetail</.test(readFileSync(f, "utf8"));
// Each entry is what a test has to name, all of it.
const wanted = files.map((f) => (isExtra(f) ? [objectOf(f), nameOf(f)] : [objectOf(f) ?? nameOf(f)]));
// Merging two people goes through every kind of record that hangs on a Contact, without naming it.
if (files.some((f) => added.has(f) && /<referenceTo>Contact</.test(readFileSync(f, "utf8")))) wanted.push(["WCF_PersonMergeTest"]);
const has = (text, name) => new RegExp(`\\b${name.replace(/[^\w]/g, "\\$&")}\\b`, "i").test(text);
const dir = "salesforce/classes", classes = readdirSync(dir).filter((f) => f.endsWith(".cls")).map((f) => {
  const text = readFileSync(`${dir}/${f}`, "utf8"), forTests = /@isTest\b/i.test(text);
  return { name: f.slice(0, -4), text, forTests, runs: forTests && /\btestMethod\b|@isTest\s+(\(.*?\)\s*)?(private |public )?static/i.test(text) };
});
// Salesforce refuses a class its tests hardly run (under 75%). One that no test names is run through its own test class, which
// has its name and "Test", or else through the classes and triggers that use it, so it brings those tests. A trigger runs when
// its object is saved, so it brings the tests that name the object.
const triggers = readdirSync("salesforce/triggers").filter((f) => f.endsWith(".trigger")).map((f) => {
  const text = readFileSync(`salesforce/triggers/${f}`, "utf8");
  return { file: `salesforce/triggers/${f}`, text, name: /\btrigger\s+\w+\s+on\s+(\w+)/i.exec(text)?.[1] ?? f.split(".")[0] };
});
wanted.push(...triggers.filter((t) => files.includes(t.file)).map((t) => [t.name]));
for (const c of classes.filter(({ name, forTests }) => !forTests && files.includes(`${dir}/${name}.cls`))) {
  if (classes.some((t) => t.runs && has(t.text, c.name))) continue;
  const own = classes.find((t) => t.runs && t.name === `${c.name}Test`);
  wanted.push(...(own ? [own] : [...classes.filter((u) => !u.forTests && u !== c), ...triggers].filter((u) => has(u.text, c.name))).map((t) => [t.name]));
}
const tests = classes.filter((t) => t.runs && wanted.some((names) => names.every((n) => has(t.text, n)))).map((t) => t.name);

const args = files.length ? [...files.flatMap((f) => ["--source-dir", f]), "--test-level", tests.length ? "RunSpecifiedTests" : "NoTestRun", ...tests.flatMap((t) => ["--tests", t])] : [];
writeFileSync("letterfix-args.txt", args.map((a) => `${a}\n`).join(""));
console.log(files.length ? `To save in LetterFix (${files.length}):\n  ${files.join("\n  ")}\nTests: ${tests.join(", ") || "none name these"}` : "Nothing changed for LetterFix.");
