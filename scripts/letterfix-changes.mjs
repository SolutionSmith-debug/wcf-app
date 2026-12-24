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
const changed = git("ACMT"), gone = git("D");
if (gone.length) console.log(`Removed from the repository. Remove by hand in LetterFix if it should go there too:\n  ${gone.join("\n  ")}`);

// A class or trigger is one thing in two files; the sf command finds the other half.
const files = [...new Set(changed.map((f) => (/\.(cls|trigger)-meta\.xml$/.test(f) ? f.replace("-meta.xml", "") : f)))].filter((f) => existsSync(f));
const nameOf = (f) => basename(f).split(".")[0];
// A field counts as its object: many objects have a Status__c, and a test of another one says nothing about this change. On a
// standard object it is the other way round, because nearly every test makes a Contact.
const namesOf = (f) => { const object = /^salesforce\/objects\/([^/]+)\//.exec(f)?.[1]; return object?.endsWith("__c") ? object : nameOf(f); };
const names = [...new Set(files.map(namesOf))];
const dir = "salesforce/classes", tests = readdirSync(dir).filter((f) => f.endsWith(".cls")).filter((f) => {
  const text = readFileSync(`${dir}/${f}`, "utf8");
  return /@isTest\b/i.test(text) && /\btestMethod\b|@isTest\s+(\(.*?\)\s*)?(private |public )?static/i.test(text)
    && names.some((n) => new RegExp(`\\b${n.replace(/[^\w]/g, "\\$&")}\\b`, "i").test(text));
}).map((f) => f.slice(0, -4));

const args = files.length ? [...files.flatMap((f) => ["--source-dir", f]), "--test-level", tests.length ? "RunSpecifiedTests" : "NoTestRun", ...tests.flatMap((t) => ["--tests", t])] : [];
writeFileSync("letterfix-args.txt", args.map((a) => `${a}\n`).join(""));
console.log(files.length ? `To save in LetterFix (${files.length}):\n  ${files.join("\n  ")}\nTests: ${tests.join(", ") || "none name these"}` : "Nothing changed for LetterFix.");
