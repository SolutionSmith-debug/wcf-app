// The Participants page: GET /api/participants, everyone who is or was in a WCF program with where they stand and where their app account
// stands (Seth, Dec 31 2026: "We also need to be able to see all participants in the Participants tab").
//
// Salesforce (WCF_Participants) answers as the signed-in person. Its answer is built again here field by field, then D1 says who has an
// account: only for the people Salesforce sent, so nobody learns of an account for someone they can't see. Never an agent tool: agents keep
// the short intake lists.

import { Hono } from "hono";
import { CLOSED, type AccountState, type Participant, type ParticipantsData } from "../src/lib/participants";
import { useMock } from "./data";
import { handleSfError, isSampleId, isSfId, requireSession } from "./guard";
import { oneLine } from "./labs-in";
import { mockMyTrack } from "./my-track";
import { sampleParticipants } from "./participants-sample";
import { SalesforceError, apex } from "./salesforce";
import { now } from "./session";
import type { Env, Vars } from "./types";

type Row = Record<string, unknown>;
const obj = (x: unknown): Row => (x && typeof x === "object" && !Array.isArray(x) ? (x as Row) : {});
const list = (x: unknown, max: number): Row[] => (Array.isArray(x) ? x.slice(0, max).map(obj) : []);
const day = (x: unknown): string | null => (typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);
const idOf = (x: unknown): string | null => (typeof x === "string" && (isSfId(x) || isSampleId(x)) ? x : null);
/** WCF_Participants.mostPeople. */
const MOST = 2000;

export function cleanParticipants(x: unknown): Omit<ParticipantsData, "accounts"> {
  const o = obj(x);
  if (!Array.isArray(o.people)) throw new SalesforceError("upstream", "participants: no list");
  return {
    asOf: oneLine(o.asOf, 40) ?? "", more: o.more === true || o.people.length > MOST,
    closed: (Object.keys(CLOSED) as (keyof typeof CLOSED)[]).filter((k) => Array.isArray(o.closed) && o.closed.includes(k)),
    people: list(o.people, MOST).flatMap((p): Participant[] => {
      const personId = idOf(p.personId);
      return personId ? [{
        personId, name: oneLine(p.name, 160) ?? "Unknown person", status: oneLine(p.status, 60), formOn: day(p.formOn), intakeOn: day(p.intakeOn),
        possibleDuplicate: p.possibleDuplicate === true,
        classes: list(p.classes, 20).map((c) => ({ id: idOf(c.id), name: oneLine(c.name, 120) ?? "", status: oneLine(c.status, 40) ?? "" })),
        dogProgram: p.dogProgram === true, dogStage: oneLine(p.dogStage, 60), hasDog: p.hasDog === true, account: "none",
      }] : [];
    }),
  };
}

/** Where each person's account stands, by the same rules as one person's page (accountStatus in accounts.ts). Whoever isn't in the answer has none. */
export async function accountStates(env: Env, ids: string[]): Promise<Map<string, AccountState>> {
  const out = new Map<string, AccountState>();
  if (ids.length === 0) return out;
  const asked = JSON.stringify(ids);
  const [invites, members] = await env.DB.batch<{ contact_id: string; status?: string; code_expires_at?: number | null }>([
    env.DB.prepare("SELECT contact_id, status, code_expires_at FROM member_invites WHERE status IN ('sent', 'review') AND contact_id IN (SELECT value FROM json_each(?1))").bind(asked),
    env.DB.prepare("SELECT contact_id FROM members WHERE contact_id IN (SELECT value FROM json_each(?1))").bind(asked),
  ]);
  for (const i of invites.results) {
    if (i.status === "review") { if (!out.has(i.contact_id)) out.set(i.contact_id, "review"); }
    else out.set(i.contact_id, (i.code_expires_at ?? 0) > now() ? "invited" : "codeOut");   // a sent one comes before one that waits
  }
  for (const m of members.results) out.set(m.contact_id, "active");
  return out;
}

export const participants = new Hono<{ Bindings: Env; Variables: Vars }>();

participants.get("/", requireSession, async (c) => {
  try {
    const mock = useMock(c.env, c.req.url), track = mock ? mockMyTrack(c.env).track : null;
    if (track && track !== "resiliency") throw new SalesforceError("forbidden", "track");
    const got = cleanParticipants(mock ? sampleParticipants(track) : await apex<unknown>(c.env, c.get("session"), "GET", "/participants"));
    const accounts = !!c.env.MEMBER_KEY;
    const states = accounts ? await accountStates(c.env, got.people.map((p) => p.personId)) : new Map<string, AccountState>();
    return c.json({ ...got, accounts, people: got.people.map((p) => ({ ...p, account: states.get(p.personId) ?? "none" })) } satisfies ParticipantsData);
  } catch (e) {
    return handleSfError(c, e);
  }
});
