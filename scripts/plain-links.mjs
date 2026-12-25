// Finds a link or button that stands on its own without one of WCF's button shapes ("BUTTONS" in src/styles/app.css).
// Runs with `npm run typecheck`. Seth, Dec 24 2026: "I don't want any basic links", and to keep hunting for them.
//
// What may stay plain: menus and tabs, and inside a sentence a link to a notice, an email address, a phone number or a source
// outside the app. A link to one of the app's own pages acts as a button, so it is one, even in a sentence: say the sentence,
// then the button. Anything else needs className="go" (opens something) or "link-btn" (small, in a tight row; also people's
// names, phone numbers and email addresses in a list).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LINKS = new Set(["a", "OutLink", "JumpTo", "Named"]);
const BRANDED = /^(go|link-btn|btn-[a-z]+|chip|rate-btn|answer|dog-btn|rh-toggle|om-reset)$/;
/** Parts with a shape of their own, looked at one by one: each opens or picks something without being a line of underlined text. */
const OWN_SHAPE = /^(tile|brand|skip|event-more|kin|find-btn|menu-fold|menu-btn|om-\w+|msg-row|post-row|vm-row|tk|ts|read-btn|rh-hide)$/;
/** Whole files that are only sentences, a menu, a list of search results, the footer or the crisis line. */
const SKIP = new Set(["src/legal/content.tsx", "src/components/QuickFind.tsx", "src/components/LegalFooter.tsx", "src/components/CrisisLine.tsx"]);
/** Where a link inside a sentence may go without being a button: a notice, an email or a phone, or outside the app. */
const MAY_BE_WORDS = /^["{`]*(tel|mailto|sms)[:(]|^"\/(member\/)?(terms|privacy|cookies|accessibility)"/;
const outside = (n) => tagOf(n) === "OutLink" || attr(n, "target")?.getText() === '"_blank"' || MAY_BE_WORDS.test(attr(n, "href")?.getText() ?? "");
/** Links made from text staff or members wrote, the list of blanks on a form, and WCF's email address as a part of its own: always inside someone's sentence. */
const IN_TEXT = new Set(["src/member/fields.tsx", "src/member/Lesson.tsx", "src/member/Apply.tsx", "src/member/GivingPage.tsx", "src/member/Hours.tsx", "src/pages/RealWcfPage.tsx"]);
/** Buttons that are the row, the picture or the chart mark they pick, or a tab, styled by their own list. A new file here needs a look on the page. */
const PICKS = new Set(["src/components/LiftViews.tsx", "src/components/SponsorGallery.tsx",
  "src/member/ForumPage.tsx", "src/pages/BooksPage.tsx", "src/pages/ClassSlidesPage.tsx", "src/pages/FinancesPage.tsx"]);
const INLINE = new Set(["strong", "b", "em", "i", "span", "small"]);

const tagOf = (n) => (ts.isJsxElement(n) ? n.openingElement : n).tagName.getText();
const attrs = (n) => (ts.isJsxElement(n) ? n.openingElement : n).attributes.properties;
const attr = (n, name) => attrs(n).find((p) => ts.isJsxAttribute(p) && p.name.getText() === name)?.initializer;
const isEl = (n) => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n);
/** Every word that could end up in the class, whatever it depends on. "className" is a class handed on from where the part is used, which is checked there. */
const classes = (n) => (attr(n, "className")?.getText() ?? "").split(/[^\w-]+/).filter(Boolean);

/** The words written straight into a node: what is worked out while running counts as words too ("x"). */
function words(n) {
  if (ts.isJsxText(n)) return n.text.replace(/&[a-z]+;/g, "'");
  if (ts.isJsxExpression(n)) {
    const e = n.expression;
    if (!e) return "";
    if (ts.isStringLiteralLike(e)) return e.text;
    return isEl(e) ? words(e) : "";
  }
  if (ts.isJsxElement(n)) return tagOf(n) === "br" || classes(n).includes("sr-only") ? "" : n.children.map(words).join("");
  return ts.isJsxFragment(n) ? n.children.map(words).join("") : "";
}

/** The link's own sentence: what is written before and after it in the block it sits in. */
function around(link) {
  let before = "", after = "", at = link;
  for (let p = link.parent; p; at = p, p = p.parent) {
    if (!ts.isJsxElement(p) && !ts.isJsxFragment(p)) { if (ts.isFunctionLike(p)) break; continue; }
    const i = p.children.indexOf(at);
    if (i >= 0) { before = p.children.slice(0, i).map(words).join("") + before; after += p.children.slice(i + 1).map(words).join(""); }
    if (ts.isJsxElement(p) && !INLINE.has(tagOf(p))) break;
  }
  return { before: before.replace(/\s+/g, " ").trim(), after: after.replace(/\s+/g, " ").trim() };
}
const inSentence = ({ before, after }) => /[A-Za-z]/.test(after.replace(/^[^A-Za-z]*[.!?]\s.*$/, "")) || (/[A-Za-z]/.test(before) && !/[.!?)]$/.test(before));

function inMenu(n) {
  for (let p = n.parent; p; p = p.parent) if (ts.isJsxElement(p) && tagOf(p) === "nav") return true;
  return false;
}

export function plainLinks(file, text) {
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), found = [];
  (function walk(n) {
    if (isEl(n)) {
      const tag = tagOf(n), has = classes(n), link = LINKS.has(tag);
      if ((link || tag === "button") && !has.some((c) => c === "yesClass" || (c === "className" && link) || BRANDED.test(c) || OWN_SHAPE.test(c))) {
        const plain = link
          ? !attr(n, "aria-current") && !IN_TEXT.has(file) && !inMenu(n) && !/<img\b/.test(n.getText()) && !(outside(n) && inSentence(around(n)))
          : !PICKS.has(file);
        if (plain) found.push({ line: src.getLineAndCharacterOfPosition(n.getStart()).line + 1, what: n.getText().replace(/\s+/g, " ").slice(0, 150) });
      }
    }
    ts.forEachChild(n, walk);
  })(src);
  return found;
}

const files = readdirSync(join(ROOT, "src"), { recursive: true }).filter((f) => f.endsWith(".tsx")).map((f) => `src/${f.replaceAll("\\", "/")}`).filter((f) => !SKIP.has(f));
const all = files.flatMap((f) => plainLinks(f, readFileSync(join(ROOT, f), "utf8")).map((x) => `${f}:${x.line}  ${x.what}`));
if (all.length) {
  console.error(`${all.length} plain link${all.length === 1 ? "" : "s"} or button${all.length === 1 ? "" : "s"}. Give each a class from "BUTTONS" in src/styles/app.css (go, link-btn, btn-line...):\n\n${all.join("\n")}`);
  process.exit(1);
}
console.log(`Links and buttons: ${files.length} files, none plain.`);
