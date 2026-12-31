// The check before the board area opens to a director's own sign-in (WCF_BoardShare.accessCheck) names what they must not be
// able to open. A new kind of record nobody put on that list would pass the check unseen, so this reads the class and every
// kind of record this repo has or uses, and fails until each one is placed.
import { describe, expect, it } from "vitest";
import share from "../salesforce/classes/WCF_BoardShare.cls?raw";

const objectFiles = Object.keys(import.meta.glob("../salesforce/objects/**/*.xml"));
const classes = import.meta.glob("../salesforce/classes/*.cls", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Kinds of record with nothing private in them, and why each one may be opened. */
const NOT_PRIVATE: Record<string, string[]> = {
  "the board's own records, which its permission sets open": ["WCF_Board_Cycle__c", "WCF_Board_Disclosure__c", "WCF_Board_Item__c", "WCF_Board_Note__c", "WCF_Board_Recipient__c",
    "WCF_Board_Revision__c", "WCF_Board_Seat__c", "WCF_Governance_Doc__c", "WCF_Governance_Execution__c"],
  "the board's own meetings, votes and chat: no permission set opens them, and WCF_BoardMeetings decides who reads what": ["WCF_Board_Attendance__c", "WCF_Board_Meeting__c", "WCF_Board_Message__c", "WCF_Board_Minutes_Reply__c",
    "WCF_Board_Motion__c", "WCF_Board_Task__c", "WCF_Board_Vote__c"],
  "who decides what, which everyone on staff reads": ["WCF_Decision_Authority__c"],
  "Salesforce opens it with Campaign, or to every user": ["CampaignMember", "User"],
  "course material, wording and rules: nobody's details": ["WCF_Class_Deck__c", "WCF_Class_Deck_Version__c", "WCF_Class_Rule__c", "WCF_Command_Lesson__c", "WCF_Community_Group__c", "WCF_Fitness_Item__c",
    "WCF_Form_Text__c", "WCF_Program__c", "WCF_Quiz_Question__c", "WCF_Retry_Rule__c", "WCF_Thanks_Rule__c", "WCF_Training_Module__c", "WCF_Workbook_Cue__c", "WCF_Workbook_Part__c", "WCF_Workbook_Prompt__c"],
  "shown to donors": ["WCF_Fund_Line__c", "WCF_Fund_Report__c", "WCF_Sponsor_Listing__c", "WCF_Sponsor_Media__c"],
};

const list = /SENSITIVE = new List<String>\{([\s\S]*?)\};/.exec(share)![1];
const sensitive = [...list.matchAll(/'(\w+)'/g)].map((m) => m[1]);
const open = Object.values(NOT_PRIVATE).flat();
const inRepo = [...new Set(objectFiles.map((f) => /objects\/([^/]+)\//.exec(f)![1]))].filter((o) => !o.endsWith("__e"));
const used = [...new Set(Object.values(classes).flatMap((src) => [...src.matchAll(/(?:\bFROM\s+|\bnew\s+|\bList<)([A-Za-z]\w*__c)\b|\b([A-Za-z]\w*__c)\.SObjectType\b/g)].map((m) => m[1] ?? m[2])))];

describe("what a board-only sign-in must not be able to open", () => {
  it("places every kind of record this repo has or uses", () => {
    expect([inRepo.length > 90, used.length > 60]).toEqual([true, true]);
    const nowhere = [...new Set([...inRepo, ...used])].filter((o) => !sensitive.includes(o) && !open.includes(o));
    expect(nowhere, "put each of these in WCF_BoardShare.SENSITIVE, or in NOT_PRIVATE above with the reason").toEqual([]);
  });

  it("has nothing on both lists, twice, or left over", () => {
    expect(sensitive.filter((o) => open.includes(o))).toEqual([]);
    expect(new Set(sensitive).size).toBe(sensitive.length);
    expect(open.filter((o) => !inRepo.includes(o))).toEqual([]);
  });
});
