import type { DogTraining } from "./dog-training";
import type { DogFoodAnswer } from "./dog-food";
import type { DogHandbook } from "./dog-handbook";
import type { LabPeople, PersonLabs } from "./labs";
import type { AppEvent, AppEventInput, AppEventsData } from "./member-events";
import type {
  AgentRequestView, AgentsData, AfterCourseData, BindersData, AccountStatus, TeamMove, TeamsData, HomeData, K9Data, PersonData, ResiliencyData, ReviewRow, SearchData, SessionInfo, StaffMember, SummaryData, SummaryDays, SummaryProgram, SystemsData, WorkData, WorkFilter, WorkItem, ScoresData
} from "./types";
import type { TrainingOverview, TrainingTryDetail } from "./training-types";
import type { DogLessons } from "./dog-lessons";
import type { DnaInput } from "./dog-dna";
import type { DogLabs, DogList, DogProfile } from "./dog-health";
import type { FeedingChange, PlanAnswer, StaffFeeding, StaffFeedings } from "./feeding";
import type { DogFoods, FoodItem, FoodLabel, FoodStatus } from "./dog-foods";
import type { StaffDue, StaffUploads, UploadsShow } from "./handler";
import type { DoctorCall, DoctorInput, DoctorPanelData, DoctorSent } from "./doctor";
import { markFor } from "./page-mark";
import type { ProfileGate, ProfileInput, ProfileSaved, ProfilesData } from "./staff-profiles";
import { maybeSaved, saveOnce } from "./save-once";
import type { ApprovalAsk, ApprovalQueue, ApprovalRequest } from "./approvals-types";
import type { MergeAsk, MergeOne, MergePair, MergePerson } from "./merge-types";
import type { AccessCheck, BoardCycle, BoardOverview, BoardRoles, Register, Roster } from "./board-types";
import type { AddressCheck, FindData, SinceData, StageRules, TimelineData } from "./tools-types";
import type { StaffPractice } from "./practice";
import type { AttendanceData } from "./attendance-types";
import type { StoreData, StoreOrder } from "./store";
import type { CallResult, ReachSent, ReachWay, ReachWays } from "./reach";
import type { TodoData, TodoShop } from "./todo";
import type { ParticipantsData } from "./participants";
import type { PathData } from "./path";
import type { InviteResult, ReminderStep, ToCallData } from "./invites";
import type { ProgressData } from "./progress";
import type { DogHealth, DogReview, NewContact } from "./dog-review";
import type { MyTime, Spending, SpendingMonths, TimeEntry } from "./time";
import type { EventInput, EventList, SiteImage, WebsiteEventsData } from "./website-events";

/** What a board operation answers with: the record it changed, shown fresh. */
export type BoardAnswer = { cycle: BoardCycle } | { overview: BoardOverview } | { register: Register } | { roster: Roster } | { ok: true };

export class ApiError extends Error {
  /** A save whose answer never came: it may be there all the same, so nobody should be told just to try again. */
  unsure = false;
  /** body: whatever else the answer said, such as how long to wait. */
  constructor(public status: number, public code: string, public body: Record<string, unknown> = {}) {
    super(code);
  }
}

/** Fired when the server says the session is gone (idle, expired, revoked). */
export const SIGNED_OUT_EVENT = "wcf:signed-out";

export async function send<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  for (const [k, v] of Object.entries(markFor(path))) headers.set(k, v);
  if (init.method && init.method !== "GET") {
    headers.set("X-WCF-App", "1");
    // A form with a file says what it is by itself.
    if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  }
  const res = await fetch(path, { ...init, headers, credentials: "same-origin" });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok) {
    const code = (body as { error?: string } | null)?.error ?? `http_${res.status}`;
    throw new ApiError(res.status, code, (body as Record<string, unknown> | null) ?? {});
  }
  return body as T;
}

/** The staff side. (The member side has its own sign-in: src/member/api.ts.) */
async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await send<T>(path, init);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
    if (e instanceof ApiError) e.unsure = maybeSaved(path, init.method, e.code);
    throw e;
  }
}
/** The same, for a page that keeps its own calls (src/lib/shop-api.ts). */
export const staffSend = req;

export const api = {
  session: () => req<SessionInfo>("/api/session"),
  /** The screen after "Log in with Salesforce": who is using a shared login. */
  profile: () => req<ProfileGate>("/api/profile"),
  profileIn: (step: "signin" | "pin" | "first", body: Record<string, string>) => req<{ next: string; page: string }>(`/api/profile/${step}`, { method: "POST", body: JSON.stringify(body) }),
  profileLeave: () => req<{ ok: true }>("/api/profile/leave", { method: "POST", body: "{}" }),
  /** Super admins: the people under each login. */
  profiles: () => req<ProfilesData>("/api/staff-profiles"),
  saveProfile: (p: ProfileInput) => req<ProfileSaved>("/api/staff-profiles", { method: "POST", body: JSON.stringify(p) }),
  profileStart: (id: string) => req<ProfileSaved>(`/api/staff-profiles/${encodeURIComponent(id)}/start`, { method: "POST", body: "{}" }),
  profileActive: (id: string, active: boolean) => req<ProfileSaved>(`/api/staff-profiles/${encodeURIComponent(id)}/active`, { method: "POST", body: JSON.stringify({ active }) }),
  home: () => req<HomeData>("/api/home"),
  /** My work: everything waiting on this person, and the website's shop orders on their own. */
  todo: () => req<TodoData>("/api/todo"),
  todoShop: () => req<TodoShop>("/api/todo/shop"),
  work: (f: WorkFilter) => req<WorkData>(`/api/work?filter=${encodeURIComponent(f)}`),
  person: (id: string) => req<PersonData>(`/api/person/${encodeURIComponent(id)}`),
  updateOutreach: (id: string, status: string, note: string) =>
    saveOnce(`outreach:${id}`, { status, note }, (key) =>
      req<{ item: WorkItem }>(`/api/outreach/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ status, note }), headers: { "X-WCF-Save": key } })),
  /** Messaging someone, or logging a call that didn't get through, from a follow-up. */
  reachWays: (id: string) => req<ReachWays>(`/api/outreach/${encodeURIComponent(id)}/ways`),
  reachMessage: (id: string, way: ReachWay, text: string) =>
    saveOnce(`message:${id}`, { way, text }, (key) =>
      req<ReachSent>(`/api/outreach/${encodeURIComponent(id)}/message`, { method: "POST", body: JSON.stringify({ way, text, key }) })),
  /** Stop the automatic emails to someone staff couldn't reach, or start them again. */
  reachEmails: (id: string, what: "stop" | "start") =>
    req<{ item: WorkItem }>(`/api/outreach/${encodeURIComponent(id)}/emails`, { method: "POST", body: JSON.stringify({ do: what }) }),
  reachCall: (id: string, result: CallResult, note: string) =>
    saveOnce(`call:${id}`, { result, note }, (key) =>
      req<{ item: WorkItem }>(`/api/outreach/${encodeURIComponent(id)}/call`, { method: "POST", body: JSON.stringify({ result, note }), headers: { "X-WCF-Save": key } })),
  /** Someone's primary care doctor: the details, and an email or a call to them. */
  doctor: (person: string) => req<DoctorPanelData>(`/api/doctor/${encodeURIComponent(person)}`),
  saveDoctor: (person: string, d: DoctorInput) => req<DoctorPanelData>(`/api/doctor/${encodeURIComponent(person)}`, { method: "POST", body: JSON.stringify(d) }),
  removeDoctor: (person: string) => req<DoctorPanelData>(`/api/doctor/${encodeURIComponent(person)}/remove`, { method: "POST", body: "{}" }),
  emailDoctor: (person: string, text: string) =>
    saveOnce(`doctor-email:${person}`, { text }, (key) => req<DoctorSent>(`/api/doctor/${encodeURIComponent(person)}/email`, { method: "POST", body: JSON.stringify({ text, key }) })),
  callDoctor: (person: string, result: DoctorCall, note: string) =>
    saveOnce(`doctor-call:${person}`, { result, note }, (key) =>
      req<DoctorPanelData>(`/api/doctor/${encodeURIComponent(person)}/call`, { method: "POST", body: JSON.stringify({ result, note }), headers: { "X-WCF-Save": key } })),
  staff: () => req<{ staff: StaffMember[] }>("/api/staff"),
  assign: (id: string, userId: string | null) =>
    req<{ item: WorkItem }>(`/api/assign/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ userId }) }),
  followUp: (id: string, date: string | null) =>
    req<{ item: WorkItem }>(`/api/followup/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ date }) }),
  participants: () => req<ParticipantsData>("/api/participants"),
  people: (q: string) => req<SearchData>("/api/people", { method: "POST", body: JSON.stringify({ q }) }),
  resiliency: () => req<ResiliencyData>("/api/resiliency"),
  dogLessons: () => req<DogLessons>("/api/dog-lessons"),
  training: () => req<TrainingOverview>("/api/training"),
  trainingTry: (id: string) => req<TrainingTryDetail>(`/api/training/try/${encodeURIComponent(id)}`),
  markTry: (id: string, points: number[]) => req<TrainingTryDetail>(`/api/training/try/${encodeURIComponent(id)}/mark`, { method: "POST", body: JSON.stringify({ points }) }),
  openModule: (contactId: string, n: number) => req<{ ok: true }>("/api/training/open", { method: "POST", body: JSON.stringify({ contactId, n }) }),
  k9: () => req<K9Data>("/api/k9"),
  summary: (program: SummaryProgram, days: SummaryDays) => req<SummaryData>(`/api/summary/${program}?days=${days}`),
  systems: () => req<SystemsData>("/api/systems"),
  invite: (personId: string, confirm: boolean) =>
    req<{ account: AccountStatus; held: boolean }>(`/api/accounts/invite/${encodeURIComponent(personId)}`, { method: "POST", body: JSON.stringify({ confirm }) }),
  /** Several at once, INVITE_BATCH in a request (components/InviteMany.tsx). */
  inviteMany: (people: string[]) => req<{ results: InviteResult[] }>("/api/accounts/invite-many", { method: "POST", body: JSON.stringify({ people }) }),
  /** One person's daily reminders to create an account, and whom to call once they have had them all. */
  reminders: (personId: string, step: ReminderStep) => req<{ account: AccountStatus }>(`/api/accounts/reminders/${encodeURIComponent(personId)}`, { method: "POST", body: JSON.stringify({ do: step }) }),
  toCall: () => req<ToCallData>("/api/accounts/to-call"),
  accountReview: () => req<{ count: number; signups: number; rows: ReviewRow[] }>("/api/accounts/review"),
  closeReview: (id: string) => req<{ ok: true }>(`/api/accounts/review/${encodeURIComponent(id)}/close`, { method: "POST" }),
  logout: () => req<{ ok: true }>("/api/logout", { method: "POST" }),
  websiteEvents: () => req<WebsiteEventsData>("/api/website-events"),
  saveWebsiteEvent: (version: string, list: EventList, id: string | undefined, event: EventInput) =>
    req<WebsiteEventsData>("/api/website-events/save", { method: "POST", body: JSON.stringify({ version, list, id, event }) }),
  moveWebsiteEvent: (version: string, id: string, to: EventList) =>
    req<WebsiteEventsData>("/api/website-events/move", { method: "POST", body: JSON.stringify({ version, id, to }) }),
  deleteWebsiteEvent: (version: string, id: string) =>
    req<WebsiteEventsData>("/api/website-events/delete", { method: "POST", body: JSON.stringify({ version, id }) }),
  websiteImages: () => req<{ images: SiteImage[] }>("/api/website-events/images"),
  /** A picture for the website's media library. Sent as a form, so not through req's JSON body. */
  uploadWebsiteImage: async (file: File, alt: string) => {
    const form = new FormData();
    form.append("file", file);
    form.append("alt", alt);
    const res = await fetch("/api/website-events/images", { method: "POST", body: form, credentials: "same-origin", headers: { Accept: "application/json", "X-WCF-App": "1", ...markFor("/api/website-events/images") } });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const e = new ApiError(res.status, typeof body.error === "string" ? body.error : `http_${res.status}`, body);
      if (res.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: e.code }));
      throw e;
    }
    return body as unknown as { image: SiteImage };
  },
  appEvents: () => req<AppEventsData>("/api/app-events"),
  saveAppEvent: (id: string | null, event: AppEventInput) => req<{ event: AppEvent }>("/api/app-events/save", { method: "POST", body: JSON.stringify({ id, event }) }),
  dogs: () => req<DogList>("/api/dogs"),
  dog: (id: string) => req<DogProfile>(`/api/dogs/${encodeURIComponent(id)}`),
  dogTraining: (id: string) => req<DogTraining>(`/api/dogs/${encodeURIComponent(id)}/training`),
  /** One dog food by its barcode, from Open Pet Food Facts. */
  dogFood: (code: string) => req<DogFoodAnswer>("/api/dog-food", { method: "POST", body: JSON.stringify({ code }) }),
  dogHandbook: () => req<DogHandbook>("/api/dogs/handbook"),
  /** Members' blood work, for the Blood work role: the list, and one person's results. */
  labPeople: () => req<LabPeople>("/api/labs"),
  personLabs: (id: string) => req<PersonLabs>(`/api/labs/${encodeURIComponent(id)}`),
  dogLabs: () => req<DogLabs>("/api/dogs/labs"),
  saveDogDna: (id: string, v: DnaInput) => req<DogProfile>(`/api/dogs/${encodeURIComponent(id)}/dna`, { method: "POST", body: JSON.stringify(v) }),
  removeDogDna: (id: string) => req<DogProfile>(`/api/dogs/${encodeURIComponent(id)}/dna/remove`, { method: "POST" }),
  dogFeeding: (id: string) => req<StaffFeeding>(`/api/dogs/${encodeURIComponent(id)}/feeding`),
  changeDogFeeding: (id: string, what: FeedingChange, body: Record<string, unknown>) => req<StaffFeeding>(`/api/dogs/${encodeURIComponent(id)}/feeding/${what}`, { method: "POST", body: JSON.stringify(body) }),
  /** What WCF says about a plan. handler null = WCF's own plan. copy: the one the page showed. */
  reviewFeeding: (id: string, handler: string | null, copy: string | null, a: PlanAnswer) => req<StaffFeeding>(`/api/dogs/${encodeURIComponent(id)}/feeding/review`, { method: "POST", body: JSON.stringify({ handler, copy, ...a }) }),
  dogFeedings: () => req<StaffFeedings>("/api/dogs/feedings"),
  dogFoods: () => req<DogFoods>("/api/dogs/foods"),
  /** One food added (was null) or changed. The answer is the whole list. */
  saveDogFood: (was: FoodItem | null, status: FoodStatus, label: FoodLabel) =>
    req<DogFoods>("/api/dogs/foods", { method: "POST", body: JSON.stringify({ ref: was?.ref ?? null, version: was?.version ?? null, was: was?.status ?? null, status, label }) }),
  addHeat: (id: string, v: { on: string; signs: string[]; note: string }) => req<DogProfile>(`/api/dogs/${encodeURIComponent(id)}/heat`, { method: "POST", body: JSON.stringify(v) }),
  heatStep: (heat: string, step: "seen" | "remove") => req<DogProfile>(`/api/dogs/heat/${encodeURIComponent(heat)}/${step}`, { method: "POST" }),
  dogParents: (id: string, v: { sire: string | null; dam: string | null }) => req<DogProfile>(`/api/dogs/${encodeURIComponent(id)}/parents`, { method: "POST", body: JSON.stringify(v) }),
  handlerUploads: (show: UploadsShow) => req<StaffUploads>(`/api/handler-uploads?show=${show}`),
  handlerDue: () => req<StaffDue>("/api/handler-uploads/due"),
  handlerPractice: (weeks: number) => req<StaffPractice>(`/api/handler-uploads/practice?weeks=${weeks}`),
  handlerSeen: (id: string) => req<{ ok: true }>(`/api/handler-uploads/${encodeURIComponent(id)}/seen`, { method: "POST" }),
  handlerRemove: (id: string) => req<{ ok: true }>(`/api/handler-uploads/${encodeURIComponent(id)}/remove`, { method: "POST" }),
  handlerPlay: (id: string) => req<{ url: string; type: string }>(`/api/handler-uploads/${encodeURIComponent(id)}/play`),
  binders: () => req<BindersData>("/api/after-course/binders"),
  teams: (cohortId: string) => req<TeamsData>(`/api/teams/${encodeURIComponent(cohortId)}`),
  saveTeams: (cohortId: string, moves: TeamMove[]) =>
    req<TeamsData>(`/api/teams/${encodeURIComponent(cohortId)}`, { method: "POST", body: JSON.stringify({ moves }) }),
  syncTeams: (cohortId: string) => req<{ queued: true }>(`/api/teams/${encodeURIComponent(cohortId)}/sync`, { method: "POST" }),
  markBinder: (enrollmentId: string, status: "Mailed" | "Ready to Mail") =>
    req<BindersData>(`/api/after-course/binders/${encodeURIComponent(enrollmentId)}`, { method: "POST", body: JSON.stringify({ status }) }),
  afterCourse: (personId: string) => req<AfterCourseData>(`/api/after-course/person/${encodeURIComponent(personId)}`),
  /** One person, one record: possible duplicates, two records side by side, and one merge from asking to undoing it. */
  mergePerson: (id: string) => req<MergePerson>(`/api/merge/person/${encodeURIComponent(id)}`),
  mergePair: (keep: string, gone: string) => req<MergePair>(`/api/merge/pair/${encodeURIComponent(keep)}/${encodeURIComponent(gone)}`),
  merge: (id: string) => req<MergeOne>(`/api/merge/${encodeURIComponent(id)}`),
  askMerge: (ask: MergeAsk) => req<MergeOne>("/api/merge/ask", { method: "POST", body: JSON.stringify(ask) }),
  runMerge: (id: string) => req<MergeOne>(`/api/merge/${encodeURIComponent(id)}/run`, { method: "POST", body: "{}" }),
  undoMerge: (id: string, reason: string) => req<MergeOne>(`/api/merge/${encodeURIComponent(id)}/undo`, { method: "POST", body: JSON.stringify({ reason }) }),
  approvals: () => req<ApprovalQueue>("/api/approvals"),
  askApproval: (ask: ApprovalAsk) =>
    saveOnce("approval", ask, (key) => req<ApprovalRequest>("/api/approvals/request", { method: "POST", body: JSON.stringify(ask), headers: { "X-WCF-Save": key } })),
  decideApproval: (id: string, decision: "approve" | "decline" | "board", note: string | null) =>
    req<ApprovalRequest>(`/api/approvals/${encodeURIComponent(id)}/decide`, { method: "POST", body: JSON.stringify({ decision, note }) }),
  withdrawApproval: (id: string) => req<ApprovalRequest>(`/api/approvals/${encodeURIComponent(id)}/withdraw`, { method: "POST", body: "{}" }),
  approvalDone: (id: string, evidence: string) =>
    req<ApprovalRequest>(`/api/approvals/${encodeURIComponent(id)}/done`, { method: "POST", body: JSON.stringify({ evidence }) }),
  boardMe: () => req<BoardRoles>("/api/board/me"),
  board: () => req<BoardOverview>("/api/board"),
  boardCycle: (id: string) => req<BoardCycle>(`/api/board/cycle/${encodeURIComponent(id)}`),
  boardRoster: () => req<Roster>("/api/board/roster"),
  boardRegister: () => req<Register>("/api/board/register"),
  boardAccess: (seatId: string) => req<AccessCheck>(`/api/board/access/${encodeURIComponent(seatId)}`),
  /** One board operation (see OPS in worker/board.ts). A null clears a field. */
  boardOp: (op: string, body: Record<string, unknown>) => req<BoardAnswer>(`/api/board/${encodeURIComponent(op)}`, { method: "POST", body: JSON.stringify(body) }),
  /** A note or a conflict on an item: one press is one record, also when its answer is lost. */
  boardAdd: (op: "note" | "disclosure", body: Record<string, unknown>) =>
    saveOnce(`board.${op}:${String(body.itemId)}`, body, (key) =>
      req<BoardAnswer>(`/api/board/${op}`, { method: "POST", body: JSON.stringify(body), headers: { "X-WCF-Save": key } })),
  attendance: (cohortId: string) => req<AttendanceData>(`/api/attendance/cohort/${encodeURIComponent(cohortId)}`),
  approveRecording: (id: string, approved: boolean) => req<{ ok: true; approved: boolean }>("/api/attendance/recording", { method: "POST", body: JSON.stringify({ id, approved }) }),
  /** Group averages only; each look is logged. */
  progress: () => req<ProgressData>("/api/progress"),
  path: () => req<PathData>("/api/path"),
  storeOrders: () => req<StoreData>("/api/store/orders"),
  markPrinted: (id: number, printed: boolean) => req<{ order: StoreOrder }>(`/api/store/orders/${id}/printed`, { method: "POST", body: JSON.stringify({ printed }) }),
  /** Each call is written to the activity log. */
  scores: (personId: string) => req<ScoresData>(`/api/scores/${encodeURIComponent(personId)}`),
  /** The quick search key. POST so the search text never sits in an address. */
  find: (q: string) => req<FindData>("/api/tools/find", { method: "POST", body: JSON.stringify({ q }) }),
  since: () => req<SinceData>("/api/tools/since"),
  sinceSeen: () => req<{ ok: true }>("/api/tools/since/seen", { method: "POST" }),
  timeline: (personId: string) => req<TimelineData>(`/api/tools/timeline/${encodeURIComponent(personId)}`),
  stageRules: () => req<StageRules>("/api/tools/k9-stage"),
  moveStage: (programId: string, stage: string, reason: string) =>
    req<K9Data>(`/api/tools/k9-stage/${encodeURIComponent(programId)}`, { method: "POST", body: JSON.stringify({ stage, reason }) }),
  dogReview: (programId: string) => req<DogReview>(`/api/dog-review/${encodeURIComponent(programId)}`),
  /** Each opening is written to the activity log. */
  dogHealth: (programId: string) => req<DogHealth>(`/api/dog-review/${encodeURIComponent(programId)}/health`),
  logReferenceContact: (referenceId: string, e: NewContact) =>
    req<DogReview>(`/api/dog-review/references/${encodeURIComponent(referenceId)}/contacts`, { method: "POST", body: JSON.stringify(e) }),
  /** Each check is written to the activity log (the verdict only, never the address). */
  checkAddress: (enrollmentId: string) => req<AddressCheck>(`/api/tools/address-check/${encodeURIComponent(enrollmentId)}`, { method: "POST" }),
  agents: () => req<AgentsData>("/api/agents"),
  disconnectAgent: (id: string) => req<{ ok: true }>(`/api/agents/${encodeURIComponent(id)}/disconnect`, { method: "POST" }),
  agentRequest: (id: string) => req<AgentRequestView>(`/api/agents/requests/${encodeURIComponent(id)}`),
  /** next: Salesforce sign-in for the agent's own keys (or, with sample data, straight back to the agent). */
  /** started: the person ticked that they began this themselves. The server refuses without it. */
  approveAgent: (id: string, write: boolean, started: boolean) =>
    req<{ next: string }>(`/api/agents/requests/${encodeURIComponent(id)}/approve`, { method: "POST", body: JSON.stringify({ write, started }) }),
  denyAgent: (id: string) => req<{ next: string }>(`/api/agents/requests/${encodeURIComponent(id)}/deny`, { method: "POST" }),
  myTime: (from: string, to: string) => req<MyTime>(`/api/time?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  /** A new piece of time saves once. Changing one can be sent again safely: it only says the same thing twice. */
  saveTime: (e: { id?: string; workedOn: string; minutes: number; activity: string; program: string; note: string }) =>
    saveOnce(`time:${e.id ?? "new"}`, e, (key) => req<{ entry: TimeEntry }>("/api/time/save", { method: "POST", body: JSON.stringify(e), headers: { "X-WCF-Save": key } })),
  deleteTime: (id: string) => req<{ ok: true }>("/api/time/delete", { method: "POST", body: JSON.stringify({ id }) }),
  startTimer: (activity: string, program: string, note: string) =>
    req<{ entry: TimeEntry }>("/api/time/start", { method: "POST", body: JSON.stringify({ activity, program, note }) }),
  stopTimer: (id: string) => req<{ entry: TimeEntry; capped: boolean }>("/api/time/stop", { method: "POST", body: JSON.stringify({ id }) }),
  timeAfterOutreach: (outreachId: string, minutes: number) =>
    saveOnce(`time-outreach:${outreachId}`, { minutes }, (key) =>
      req<{ entry: TimeEntry }>("/api/time/outreach", { method: "POST", body: JSON.stringify({ outreachId, minutes }), headers: { "X-WCF-Save": key } })),
  spending: (months: SpendingMonths) => req<Spending>(`/api/time/spending?months=${months}`),
  setRate: (userId: string, hourlyCost: number, effectiveFrom: string) =>
    req<{ ok: true }>("/api/time/rate", { method: "POST", body: JSON.stringify({ userId, hourlyCost, effectiveFrom }) }),
  deleteRate: (id: string) => req<{ ok: true }>("/api/time/rate-delete", { method: "POST", body: JSON.stringify({ id }) }),
};

/** The frozen attendee PDF for a review (opened in a new tab; the Worker checks its fingerprint first). */
export const packetUrl = (cycleId: string) => `/api/board/cycle/${encodeURIComponent(cycleId)}/packet`;
/** Time and spending answers in plain words; anything else as errorText says it. */
export function timeErrorText(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "locked": return "Time more than 14 days old can only be changed by a super admin.";
      case "running": return "A timer is already running. Stop it first.";
      case "not_running": return "That timer was already stopped. The list below is up to date.";
      case "bad_day": return "Pick a day that isn't after today.";
      case "bad_minutes": return "Enter how long, from 1 minute to 16 hours.";
      case "bad_note": return "The note is too long (255 characters max).";
      case "bad_amount": return "Enter an hourly cost from $0 to $1,000, in dollars and cents.";
      case "bad_rate_day": return "Pick a start day from 2020 to one year ahead.";
      case "bad_rate_user": return "That staff member wasn't found in Salesforce.";
      case "forbidden": return "Only super admins can see spending and hourly costs. A Salesforce admin can give you the WCF Spending Admin permission set.";
    }
  }
  return errorText(e);
}

export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "own_record": return "This is your own participant record. Staff accounts can't open their own record, flags or scores. If something on it needs changing, ask another staff member.";
      case "forbidden": return "Your Salesforce access doesn't include this. Ask an admin to add the WCF App permission set.";
      case "not_found": return "That record wasn't found, or you don't have access to it in Salesforce.";
      case "busy": return "The app is getting far more requests than usual. Wait a minute, then try again.";
      case "salesforce_unavailable": return e.unsure
        ? "Salesforce didn't answer, so this may or may not have saved. Look for it before you try again."
        : "Salesforce didn't answer. Try again in a minute.";
      case "rejected": return "Salesforce didn't accept that change. Refresh and try again.";
      case "bad_query": return "Type a letter or a number to search.";
      case "bad_date": return "Pick a date from today to one year ahead.";
      case "bad_user": return "That person can't be given work in the app yet. Ask an admin to add the WCF App permission set.";
      case "no_email": return "There's no email address on this record. Add one in Salesforce first.";
      case "has_account": return "This person already has an app account.";
      case "email_in_use": return "That email address already belongs to another person's app account or invitation. Check the two records in Salesforce.";
      case "email_failed": return "The invitation was made but the email didn't go out. Try again in a minute.";
      case "not_set_up": return "Member accounts aren't switched on yet.";
      case "closed": return "This follow-up is closed, so nothing was sent or logged. Refresh the page.";
      case "do_not_contact": return "They're marked do not contact in Salesforce, so nothing was sent.";
      case "email_opt_out": return "They asked not to get email from WCF, so nothing was sent.";
      case "no_account": return "They don't have an app account, so nothing was sent.";
      case "too_many": return "They've had five messages from WCF in the past day, so nothing was sent. Try again tomorrow.";
      case "private_words": return "The message names something private, so nothing was sent. Take it out and try again.";
      case "not_finished": return "This didn't go through. Press Send again: it can't arrive twice.";
      case "unsure": return "This may already have gone out, so it wasn't sent again. Look at the follow-up's history first.";
      case "message_too_long": return "The message is too long (1,000 characters max).";
      case "call_note_too_long": return "The note is too long (500 characters max).";
      case "empty": return "Write a message first.";
      case "note_too_long": return "The note is too long (1,000 characters max).";
      case "bad_state": return "Someone changed this binder just now. The list below is up to date.";
      case "changed": return "Someone changed these teams while you were working, so nothing was saved. The teams below are up to date: make your changes again.";
      case "finished": return "This class has finished, so its teams can't be changed.";
      case "no_team_access": return "Your Salesforce access doesn't include people's teams (the Team field on program enrollments). Ask a Salesforce admin to give you access to it.";
      case "chat_off": return "The Google Chat step is switched off in Salesforce, so nothing was sent to Google.";
      case "busy": return "Salesforce is busy. Try again in a minute.";
      case "bad_points": return "Points must be a whole number from 0 to what the question is worth.";
      case "bad_contact_day": return "Pick a day from the past year, up to today.";
      case "note_needed": return "Write what the concern is.";
      case "no_health_access": return "Your Salesforce access doesn't include the health answers on applications.";
      case "bad_reason": return "Write a reason of 3 to 500 characters.";
      case "usps_not_set_up": return "The USPS address check isn't set up yet (WCF adds its free USPS key).";
      case "usps_busy": return "USPS has had a lot of checks this hour. Try again later.";
      case "usps_unavailable": return "USPS didn't answer. Try again in a minute.";
      case "address_incomplete": return "The address on this record isn't complete (street, city, state and ZIP). Fix it in Salesforce first.";
      case "agents_off": return "Connecting AI agents is switched off in this app.";
      case "agents_not_allowed": return "Your Salesforce access doesn't include connecting an AI agent. Ask an admin for the WCF App Agent permission set.";
      case "request_gone": return "This connection request has ended (they last 10 minutes). Start again from your agent.";
      case "other_browser": return "This request was started in a different browser. Open the link your agent gave you in the browser you use for this app, or start again from your agent.";
      case "signin_required": return "Your Salesforce sign-in has ended. Sign out, sign in again, then try once more.";
      case "progress_only": return "Participant progress is only for staff with the WCF Participant Progress permission set. A super admin can add it on the Staff access page.";
      case "store_only": return "Store orders are only for staff with the WCF Store Orders permission set. A Salesforce admin can add it.";
      case "shop_unavailable": return "The website shop didn't answer, so this may not have saved. Refresh to see where the order stands.";
      case "order_not_found": return "That order isn't in the shop any more. Refresh the page.";
      case "not_open": return "That order has already shipped or was cancelled. Refresh the page.";
      case "nothing_to_print": return "That order has nothing to print. Refresh the page.";
      default: return "Something went wrong. Try again.";
    }
  }
  return "Can't reach the app. Check your connection.";
}
