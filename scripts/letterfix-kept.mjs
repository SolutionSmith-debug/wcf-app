// Saving a permission set replaces all of it, so access somebody gave by hand in LetterFix would be lost. This stops a release that
// would take away access the repository doesn't know about. Something this release itself removes from the file may go.
// Usage, signed in as "letterfix" and after letterfix-changes.mjs: node scripts/letterfix-kept.mjs <last released commit>
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const since = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(since ?? "")) throw new Error("Give the full id of the last released commit");
const files = readFileSync("letterfix-args.txt", "utf8").split("\n").filter((f) => f.endsWith(".permissionset-meta.xml"));
const query = (q) => {
  const out = execFileSync("sf", ["data", "query", "--target-org", "letterfix", "--json", "--query", q], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 });
  return JSON.parse(out).result.records;
};
// What a permission set's file gives, one line each, such as "field WCF_Outreach__c.Status__c edit".
const inFile = (xml) => {
  const got = new Set();
  const each = (tag, use) => { for (const [, body] of xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "g"))) use((name) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(body)?.[1]); };
  each("fieldPermissions", (v) => { if (v("readable") === "true") got.add(`field ${v("field")} read`); if (v("editable") === "true") got.add(`field ${v("field")} edit`); });
  each("objectPermissions", (v) => { for (const [tag, word] of OBJECT) if (v(tag) === "true") got.add(`object ${v("object")} ${word}`); });
  each("classAccesses", (v) => { if (v("enabled") === "true") got.add(`class ${v("apexClass")}`); });
  each("customPermissions", (v) => { if (v("enabled") === "true") got.add(`permission ${v("name")}`); });
  return got;
};
const OBJECT = [["allowRead", "read"], ["allowCreate", "create"], ["allowEdit", "edit"], ["allowDelete", "delete"], ["viewAllRecords", "view all"], ["modifyAllRecords", "modify all"]];
const COLUMN = { read: "PermissionsRead", create: "PermissionsCreate", edit: "PermissionsEdit", delete: "PermissionsDelete", "view all": "PermissionsViewAllRecords", "modify all": "PermissionsModifyAllRecords" };

let lost = 0;
for (const file of files) {
  const name = basename(file).split(".")[0];
  if (!/^\w+$/.test(name)) throw new Error("Unexpected permission set name");
  const now = inFile(readFileSync(file, "utf8"));
  let before = new Set();
  try { before = inFile(execFileSync("git", ["show", `${since}:${file}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })); } catch { /* new in this release */ }
  const of = `Parent.Name = '${name}' AND Parent.IsOwnedByProfile = false`, setup = (type) => `Id IN (SELECT SetupEntityId FROM SetupEntityAccess WHERE ${of} AND SetupEntityType = '${type}')`;
  const org = [
    ...query(`SELECT Field, PermissionsRead, PermissionsEdit FROM FieldPermissions WHERE ${of}`)
      // Salesforce gives an event's fields together with a task's.
      .filter((r) => !(r.Field.startsWith("Event.") && now.has(`field ${r.Field.replace("Event.", "Task.")} read`)))
      .flatMap((r) => [r.PermissionsRead && `field ${r.Field} read`, r.PermissionsEdit && `field ${r.Field} edit`]),
    ...query(`SELECT SobjectType, ${Object.values(COLUMN).join(", ")} FROM ObjectPermissions WHERE ${of}`)
      .flatMap((r) => Object.entries(COLUMN).map(([word, column]) => r[column] && `object ${r.SobjectType} ${word}`)),
    ...query(`SELECT Name FROM ApexClass WHERE ${setup("ApexClass")}`).map((r) => `class ${r.Name}`),
    ...query(`SELECT DeveloperName FROM CustomPermission WHERE ${setup("CustomPermission")}`).map((r) => `permission ${r.DeveloperName}`),
  ].filter(Boolean);
  const gone = org.filter((line) => !now.has(line) && !before.has(line));
  if (gone.length) console.error(`${name} has access in LetterFix that isn't in the repository, and saving would remove it:\n  ${gone.join("\n  ")}`);
  lost += gone.length;
}
if (lost) { console.error("Release stopped. Add those lines to the file, or take the access away in LetterFix."); process.exit(1); }
console.log(files.length ? `Permission sets checked: ${files.length}. Nothing given by hand would be lost.` : "No permission set changes.");
