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
const dir = "salesforce/classes", tests = readdirSync(dir).filter((f) => f.endsWith(".cls")).filter((f) => {
  const text = readFileSync(`${dir}/${f}`, "utf8");
  return /@isTest\b/i.test(text) && /\btestMethod\b|@isTest\s+(\(.*?\)\s*)?(private |public )?static/i.test(text)
    && wanted.some((names) => names.every((n) => has(text, n)));
}).map((f) => f.slice(0, -4));

const args = files.length ? [...files.flatMap((f) => ["--source-dir", f]), "--test-level", tests.length ? "RunSpecifiedTests" : "NoTestRun", ...tests.flatMap((t) => ["--tests", t])] : [];
writeFileSync("letterfix-args.txt", args.map((a) => `${a}\n`).join(""));
console.log(files.length ? `To save in LetterFix (${files.length}):\n  ${files.join("\n  ")}\nTests: ${tests.join(", ") || "none name these"}` : "Nothing changed for LetterFix.");
