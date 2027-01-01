import type { CallRoom } from "../lib/class-call";
import { ApiError, send } from "../lib/api";
import type { BoardChat, BoardHome, BoardMe, BoardPeople, BoardYours, ItemFull, MeetingFull } from "../lib/board-meetings";
import { NOTICE_VERSION } from "../legal/version";
import { markFor, setPageMark } from "../lib/page-mark";
import { saveOnce } from "../lib/save-once";
import type { Answers, Problem } from "../lib/form";
import type { CheckinSave, CheckinSaved, MemberCheckin, PastCheckins } from "../lib/checkin";
import type { DogLessons } from "../lib/dog-lessons";
import type { MemberDogHealth } from "../lib/dog-health";
import type { FeedingChange, MemberFeeding } from "../lib/feeding";
import type { DogFoodAnswer } from "../lib/dog-food";
import type { DogHandbook } from "../lib/dog-handbook";
import type { LabLine, MemberLabs } from "../lib/labs";
import { DOG_NAME_MAX, type HandlerInfo, type HandlerUpload, type HandlerUploads } from "../lib/handler";
import type { OwnAnswers } from "../lib/about-you";
import type { DogInsurance, MemberTags, TagPart, TagText } from "../lib/dog-tag";
import type { FromWcf } from "../lib/reach";
import type { FeedbackSend, MemberFeedback } from "../lib/feedback";
import type { BookingAgain, BookingWant, MemberBookings, MemberBookingSaved } from "../lib/booking";
import type { CommandLevel, PracticeLog, PracticeSession } from "../lib/practice";
import type { WhereFound } from "../lib/training-weather";
import type { Lesson } from "../lib/training-types";
import { PHONE_WORDS } from "../lib/call";
import type { AppWindow, ApplicationData, ApplicationPay, ApplicationView, BinderAddress, CallAbout, CallWhen, MemberCall, MemberCertificate, MemberClass, MemberClassmates, MemberCourse, MemberDevice, MemberGraduates, MemberHome, MemberNearby, MemberPasskeys, MemberPhone, MemberProgress, MemberSessionInfo, Rating } from "../lib/types";
import type { MemberTraining, QuizAnswers, TrainingModule, TrainingTry } from "../lib/training-types";
import type { CheckAnswers, CheckSent, MemberCheck, MemberChecks } from "../lib/knowledge-types";
import { VOLUNTEER_TERMS, type MemberEvent, type MemberEvents, type MemberMe, type MemberPlace, type MemberVolunteering, type StillToAsk } from "../lib/member-events";
import type { MyCard, MyTable } from "../lib/event-plan";
import type { MemberImpact, MemberSponsor, ShownMedia, Sponsorship } from "../lib/donor-pages";
import type { ForumNew, ForumPost, ForumPosted, ForumSpace, ForumThread, MemberForum, ReportReason } from "../lib/forum";
import type { HealthStudies, HealthSubject } from "../lib/health-studies";
import type { Help, MemberContacts } from "../lib/contacts";
import { MESSAGE_TERMS, type MemberMessages, type MessageSent, type MessageThread } from "../lib/messages";
import type { MemberLeaders, ResultInput } from "../lib/leaderboard";
import { keepPage } from "./keep-page";
import { sendInPieces } from "./upload";
import type { MemberBuddies } from "../lib/buddies";
import type { EntryInput, EntrySaved, MemberBookFront, MemberWorkbook, Side, WholeBook, WorkbookPage } from "../lib/workbook";
import { SHARE_TERMS, type FitnessShare, type LoggedWorkout, type MemberFitness, type WorkoutInput } from "../lib/fitness";
import type { LiftInput, MemberLifting } from "../lib/lifting";
import type { BuiltLiftInput, BuiltWorkout, MyWorkout, MyWorkouts } from "../lib/member-workouts";
import type { MemberAttendance } from "../lib/attendance-types";
import type { CartItem, MemberShop } from "../lib/shop";
import type { GivingHistory } from "../lib/giving";
import type { ClassDates } from "../lib/class-dates";
import type { MemberTrainingSessions, SessionAsk } from "../lib/training-sessions";
import type { FormTimeSend } from "../lib/form-time";
import type { MyOutreach, OutreachInput, TaskInput } from "../lib/volunteer-outreach";

/** Opens something, and is a POST only to keep what was asked out of the address: signed out, the page goes to sign-in like any other read. */
const look = <T,>(path: string, body: Record<string, unknown> = {}) => send<T>(`/api/member${path}`, { method: "POST", body: JSON.stringify(body) });
/** Everything someone presses a button for. Signed out, it is refused and the page stays, with what they typed (keep-page.ts). */
const post = <T,>(path: string, body: Record<string, unknown> = {}) => keepPage(() => look<T>(path, body));
/** For something that must not be there twice: the same content sent again after a lost answer is one record. */
const postOnce = <T,>(path: string, body: Record<string, unknown>) =>
  keepPage(() => saveOnce(path, body, (key) => send<T>(`/api/member${path}`, { method: "POST", body: JSON.stringify(body), headers: { "X-WCF-Save": key } })));

/** A PDF of one board meeting's agenda, or of its minutes once the board has them. */
export const myBoardPdf = (ref: string, what: "agenda" | "minutes"): string => `/api/member/board/meeting/${encodeURIComponent(ref)}/${what}.pdf`;
/** The member's remaining class dates as a calendar file (a plain download, signed in by cookie). */
export const CALENDAR_URL = "/api/member/class.ics";
/** One WCF event as a calendar file. */
export const eventCalendarUrl = (ref: string): string => `/api/member/events/${ref}/wcf-event.ics`;

/** One of their calls with WCF as a calendar file. */
export const bookingCalendarUrl = (ref: string): string => `/api/member/booking/${encodeURIComponent(ref)}/wcf-booking.ics`;

/** Their own profile photo, as a picture to show (signed in by cookie). */
export const MY_PHOTO_URL = "/api/member/photo";
/** A classmate's or fellow graduate's photo, by the ref their list came with. */
export const leaderVideoUrl = (ref: string) => `/api/member/leaderboard/video/${encodeURIComponent(ref)}`;
export const peerPhotoUrl = (ref: string) => `/api/member/photo/of/${encodeURIComponent(ref)}`;

/** The photo on a community post, by the ref the post came with. */
export const postPhotoUrl = (ref: string) => `/api/member/forum/photo/${encodeURIComponent(ref)}`;
export const postVideoUrl = (ref: string) => `/api/member/forum/video/${encodeURIComponent(ref)}`;

/** The photo of someone at their table who chose to show their card. */
export const tablePhotoUrl = (ref: string) => `/api/member/table/photo/${encodeURIComponent(ref)}`;

/** A sponsor listing's photos and videos, by the refs its list came with. */
export const sponsorMedia = (l: Sponsorship): ShownMedia[] => l.media.map(({ ref, ...m }) => {
  const url = `/api/member/sponsor/media/${encodeURIComponent(ref)}`;
  return { ...m, key: ref, picture: `${url}/photo`, video: m.kind === "video" ? `${url}/video` : null };
});
/** A sponsor listing's photo, by the ref its list came with. */
export const listingPhotoUrl = (ref: string) => `/api/member/sponsor/photo/${encodeURIComponent(ref)}`;

/** A new profile photo: the JPEG itself is the body. */
async function sendPhoto(jpeg: Blob): Promise<{ photo: true }> {
  const res = await fetch(MY_PHOTO_URL, {
    method: "POST", body: jpeg, credentials: "same-origin",
    headers: { Accept: "application/json", "Content-Type": "image/jpeg", "X-WCF-App": "1", ...markFor(MY_PHOTO_URL) },
  });
  let body: Record<string, unknown> = {};
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new ApiError(res.status, typeof body.error === "string" ? body.error : `http_${res.status}`, body);
  return body as { photo: true };
}

/** The first check of a page, and the one after signing in: whoever is signed in now is whose page this is. */
async function openSession(): Promise<MemberSessionInfo> {
  setPageMark(null);
  const s = await send<MemberSessionInfo>("/api/member/session");
  setPageMark(s.page);
  return s;
}

export const memberApi = {
  openSession,
  /** Is this page's own sign-in still on? */
  session: () => send<MemberSessionInfo>("/api/member/session"),
  home: () => send<MemberHome>("/api/member/home"),
  myClass: () => send<MemberClass>("/api/member/class"),
  /** What opens tonight's class inside the app. Asked for as it opens, never kept. */
  classCall: () => send<CallRoom>("/api/member/class-call"),
  /** WCF's board members only: on the board or not, their pages, and each step they take. */
  boardMe: () => send<BoardMe>("/api/member/board/me"),
  board: () => send<BoardHome>("/api/member/board"),
  boardMeeting: (ref: string) => send<MeetingFull>(`/api/member/board/meeting/${encodeURIComponent(ref)}`),
  boardItem: (ref: string) => send<ItemFull>(`/api/member/board/item/${encodeURIComponent(ref)}`),
  boardChat: (n: number, about?: { what: "meeting" | "item"; ref: string }) => send<BoardChat>(about ? `/api/member/board/${about.what}/${encodeURIComponent(about.ref)}/chat` : `/api/member/board/chat/${n}`),
  boardPeople: () => send<BoardPeople>("/api/member/board/people"),
  boardYours: () => send<BoardYours>("/api/member/board/yours"),
  boardStep: (what: "plan" | "here" | "vote" | "sign" | "reply" | "done" | "seen" | "bio", body: Record<string, unknown>) => post(`/board/${what}`, body),
  /** place: what it is about, by a name that stays the same. A record's ref is new each time the page asks. */
  boardSay: (text: string, place: string, about: { meeting?: string; item?: string } = {}) =>
    keepPage(() => saveOnce("/board/say", { text, place }, (key) => send("/api/member/board/say", { method: "POST", body: JSON.stringify({ text, ...about }), headers: { "X-WCF-Save": key } }))),
  boardRoom: (ref: string) => post<CallRoom>("/board/room", { ref }),
  /** The Chair and the Secretary running the board: one step, something new (saved once), and the Zoom as its host. Salesforce refuses anyone else. */
  boardRun: (what: string, body: Record<string, unknown>) => post<{ id: string | null }>(`/board/run/${what}`, body),
  boardRunNew: (what: string, body: Record<string, unknown>) => postOnce<{ id: string | null }>(`/board/run/${what}`, body),
  boardHost: (ref: string) => post<{ url: string }>("/board/run/host", { id: ref }),
  boardHostRoom: (ref: string) => post<CallRoom>("/board/run/room", { id: ref }),
  /** Who on staff can carry out what the board decided, for the Secretary. */
  boardOwners: () => send<{ owners: { id: string; name: string }[] }>("/api/member/board/owners"),
  course: () => send<MemberCourse>("/api/member/course"),
  attendance: () => send<MemberAttendance>("/api/member/attendance"),
  /** Their own blood work. Each change answers with the whole list. */
  labs: () => send<MemberLabs>("/api/member/labs"),
  saveLab: (v: { date: string; lab: string | null; lines: LabLine[] }) => postOnce<MemberLabs>("/labs", v),
  removeLab: (report: string) => post<MemberLabs>("/labs/remove", { report }),
  /** One dog food by its barcode, from Open Pet Food Facts. */
  dogFood: (code: string) => post<DogFoodAnswer>("/dog-food", { code }),
  handbook: () => send<DogHandbook>("/api/member/handler/handbook"),
  /** Calls with WCF: what they can ask for, and what they have. Each change answers with all of it. */
  booking: () => send<MemberBookings>("/api/member/booking"),
  book: (v: BookingWant) => postOnce<MemberBookingSaved>("/booking", { ...v }),
  bookAgain: (ref: string, v: BookingAgain) => post<MemberBookingSaved>(`/booking/${encodeURIComponent(ref)}/again`, { ...v }),
  cancelBooking: (ref: string) => post<MemberBookingSaved>(`/booking/${encodeURIComponent(ref)}/cancel`, {}),
  /** A bug report, feedback or a suggestion, and what they sent before. */
  feedback: () => send<MemberFeedback>("/api/member/feedback"),
  sendFeedback: (f: FeedbackSend) => postOnce<MemberFeedback>("/feedback", { ...f }),
  makeupLink: (week: number) => post<{ week: number; sent: true }>("/makeup-link", { week }),
  shop: () => send<MemberShop>("/api/member/shop"),
  shopCheckout: (items: CartItem[]) => post<{ url: string | null }>("/shop/checkout", { items }),
  trainingSessions: () => send<MemberTrainingSessions>("/api/member/training-sessions"),
  askSession: (v: SessionAsk) => post<MemberTrainingSessions>("/training-sessions", { ...v }),
  sessionTime: (ref: string, v: { days: string[]; times: string[] }) => post<MemberTrainingSessions>(`/training-sessions/${encodeURIComponent(ref)}/time`, v),
  cancelSession: (ref: string) => post<MemberTrainingSessions>(`/training-sessions/${encodeURIComponent(ref)}/cancel`),
  sessionSeen: (ref: string) => post<MemberTrainingSessions>(`/training-sessions/${encodeURIComponent(ref)}/seen`),
  classDates: () => send<ClassDates>("/api/member/class-dates"),
  /** Both null: any time works. */
  pickDates: (from: string | null, to: string | null) => post<ClassDates>("/class-dates", { from, to }),
  /** start: the class day on their screen, so an answer is never saved for a class that changed. */
  answerClass: (start: string, yes: boolean) => post<ClassDates>("/class-dates/answer", { start, yes }),
  leaveClass: (start: string) => post<ClassDates>("/class-dates/leave", { start }),
  /** Seconds spent on a form. keepalive: it still goes when they close the page. */
  formTime: (v: FormTimeSend) => send<{ ok: true }>("/api/member/form-time", { method: "POST", body: JSON.stringify(v), keepalive: true }),
  classmates: () => send<MemberClassmates>("/api/member/classmates"),
  graduates: () => send<MemberGraduates>("/api/member/graduates"),
  giving: () => send<GivingHistory>("/api/member/giving"),
  photoStatus: () => send<{ photo: boolean }>("/api/member/photo/status"),
  savePhoto: (jpeg: Blob) => keepPage(() => sendPhoto(jpeg)),
  call: () => send<MemberCall>("/api/member/call"),
  /** note: why they're asking, if they want to say. phone: a number to add or use from now on. */
  askCall: (ask: { about: CallAbout; when: CallWhen; note?: string; phone?: string }) => post<MemberCall & { created: boolean; support: boolean }>("/call", ask),
  phone: () => send<MemberPhone>("/api/member/phone"),
  savePhone: (phone: string) => post<MemberPhone>("/phone", { phone }),
  zoomTested: () => post<{ zoomTestedOn: string }>("/zoom-tested"),
  /** First name, and whether WCF has them in a program: which pages they get. */
  me: () => send<MemberMe>("/api/member/me"),
  place: () => send<MemberPlace>("/api/member/place"),
  events: () => send<MemberEvents>("/api/member/events"),
  /** agree = they just ticked the box for the volunteer policies on this page. */
  signUp: (ref: string, going: boolean, agree = false) => post<{ event: MemberEvent }>("/events", { event: ref, going, ...(agree ? { agree: VOLUNTEER_TERMS.version } : {}) }),
  /** After signing up, if they like: how they heard about WCF, and their state. */
  aboutMe: (ref: string, heard: string | null, state: string | null) => post<StillToAsk>("/events/about", { event: ref, heard, state }),
  /** Their own table at an event, and their card for the others there. */
  tables: () => send<{ tables: MyTable[] }>("/api/member/table"),
  saveCard: (ref: string, card: MyCard) => post<{ table: MyTable }>("/table/card", { event: ref, ...card }),
  volunteering: () => send<MemberVolunteering>("/api/member/volunteering"),
  offer: (skills: string[], zip: string | null, agree: boolean) =>
    post<MemberVolunteering>("/volunteering", { skills, ...(zip ? { zip } : {}), ...(agree ? { agree: VOLUNTEER_TERMS.version } : {}) }),
  forum: () => send<MemberForum>("/api/member/forum"),
  forumOlder: (more: string) => look<{ posts: ForumPost[]; more: string | null }>("/forum/older", { more }),
  /** One topic in the graduates' space, a group they joined, or a space the page came with, read again. */
  forumOpen: (what: { topic: string } | { group: string } | { space: string }) => look<ForumSpace>("/forum/open", what),
  /** photo: the JPEG as base64, and alt what its writer says is in it. */
  /** One post with every reply under it, by the ref it came with. */
  forumThread: (ref: string) => look<ForumThread>("/forum/thread", { post: ref }),
  forumPost: (space: string, title: string, text: string, more: { topic?: string; photo?: string; alt?: string; workout?: string } = {}) => post<ForumPosted>("/forum/post", { space, title, text, ...more }),
  forumReply: (ref: string, text: string) => post<ForumPosted>("/forum/reply", { post: ref, text }),
  forumReport: (ref: string, reason: ReportReason) => post<{ ok: true }>("/forum/report", { post: ref, reason }),
  forumRemove: (ref: string) => post<{ ok: true }>("/forum/remove", { post: ref }),
  forumGroup: (group: string, into: boolean) => post<{ joined: boolean; members: number }>("/forum/group", { group, in: into }),
  forumNew: () => send<ForumNew>("/api/member/forum/new"),
  /** Their answer to a post from WCF about them. false also takes an earlier yes back. */
  forumAbout: (ref: string, yes: boolean) => post<{ yes: boolean }>("/forum/about", { post: ref, yes }),
  forumSeen: () => post<{ ok: true }>("/forum/seen"),
  forumNotices: (on: boolean) => post<{ on: boolean }>("/forum/notices", { on }),
  /** What WCF staff wrote to them, and "I've been shown everything up to this one". */
  fromWcf: () => send<FromWcf>("/api/member/from-wcf"),
  fromWcfRead: (to: string) => post<FromWcf>("/from-wcf/read", { to }),
  /** Outreach volunteers: their tasks and what they recorded. Every one of these answers with the page as it now stands. */
  outreach: () => send<MyOutreach>("/api/member/outreach"),
  agreeOutreach: () => post<MyOutreach>("/outreach/agree", { agree: VOLUNTEER_TERMS.version }),
  saveOutreach: (v: OutreachInput, w: { task: string | null; finish: boolean; next: string | null }) => postOnce<MyOutreach>("/outreach/save", { ...v, ...w }),
  changeOutreach: (ref: string, v: OutreachInput) => post<MyOutreach>("/outreach/save", { ref, ...v }),
  removeOutreach: (ref: string) => post<MyOutreach>("/outreach/remove", { ref }),
  addOutreachTask: (t: TaskInput) => postOnce<MyOutreach>("/outreach/task", { ...t }),
  finishOutreachTask: (ref: string, done: boolean, note: string | null) => post<MyOutreach>("/outreach/done", { ref, done, note }),
  dropOutreachTask: (ref: string) => post<MyOutreach>("/outreach/drop", { ref }),
  giveBackInquiry: (ref: string, note: string | null) => post<MyOutreach>("/outreach/back", { ref, note }),
  /** Private messages between classmates or graduates. Refs come from the member's own list, a post, or an open conversation. */
  messages: () => send<MemberMessages>("/api/member/messages"),
  /** Class coaches and alumni who are open to contact, and this member's own choice to be. */
  contacts: () => send<MemberContacts>("/api/member/messages/contacts"),
  openToContact: (on: boolean, help: Help[]) => post<{ open: boolean; help: Help[] }>("/messages/listed", { on, help }),
  messagesOn: () => post<{ takes: boolean }>("/messages/turn", { on: true, version: MESSAGE_TERMS.version }),
  messagesOff: () => post<{ takes: boolean }>("/messages/turn", { on: false }),
  openTalk: (what: { talk: string } | { person: string } | { more: string }) => look<MessageThread>("/messages/open", what),
  sendMessage: (to: { talk: string } | { person: string }, text: string, workout?: string) => post<MessageSent>("/messages/send", { ...to, text, ...(workout ? { workout } : {}) }),
  reportMessage: (message: string, reason: ReportReason) => post<{ ok: true }>("/messages/report", { message, reason }),
  removeMessage: (message: string) => post<{ ok: true }>("/messages/remove", { message }),
  block: (person: string, on: boolean) => post<{ ok: true }>("/messages/block", { person, on }),
  /** Donors: where WCF's money goes, and what they can sponsor. */
  impact: () => send<MemberImpact>("/api/member/impact"),
  sponsor: () => send<MemberSponsor>("/api/member/sponsor"),
  /** "Help near you". The ZIP goes in the body, never the address bar. */
  healthStudies: (subject: HealthSubject) => look<HealthStudies>("/health-studies", { subject }),
  nearby: (zip: string) => post<MemberNearby>("/nearby", { zip }),
  rate: (week: number, rating: Rating) => post<{ week: number; rating: Rating }>("/rate", { week, rating }),
  checkin: () => send<MemberCheckin>("/api/member/checkin"),
  /** Their past check-ins with the results letters, and the course lessons the letters link to. */
  pastCheckins: () => send<PastCheckins>("/api/member/checkin/past"),
  saveCheckin: (kind: "draft" | "submit", v: CheckinSave) => post<CheckinSaved>(`/checkin/${kind}`, { ...v }),
  training: () => send<MemberTraining>("/api/member/training"),
  trainingModule: (n: number) => send<TrainingModule>(`/api/member/training/${n}`),
  submitQuiz: (n: number, answers: QuizAnswers) => post<{ try: TrainingTry }>(`/training/${n}/quiz`, { answers }),
  signAck: (n: number, name: string, version: string) => post<{ signedOn: string | null }>(`/training/${n}/ack`, { name, version }),
  checks: () => send<MemberChecks>("/api/member/checks"),
  check: (week: number) => send<MemberCheck>(`/api/member/checks/${week}`),
  sendCheck: (week: number, version: string | null, answers: CheckAnswers) => post<CheckSent>(`/checks/${week}`, { version, answers }),
  handler: () => send<HandlerInfo>("/api/member/handler"),
  dogHealth: () => send<MemberDogHealth>("/api/member/dog-health"),
  dogFeeding: () => send<MemberFeeding>("/api/member/dog-feeding"),
  changeFeeding: (what: FeedingChange, dog: string, body: Record<string, unknown>) => post<MemberFeeding>(`/dog-feeding/${what}`, { dog, ...body }),
  markHeat: (v: { dog: string; on: string; signs: string[]; note: string }) => post<MemberDogHealth>("/dog-health/heat", { ...v }),
  changeHeat: (v: { heat: string; on: string; signs: string[]; note: string }) => post<MemberDogHealth>("/dog-health/heat/change", { ...v }),
  removeHeat: (heat: string) => post<MemberDogHealth>("/dog-health/heat/remove", { heat }),
  labTests: (paper: string, tests: LabLine[]) => post<MemberDogHealth>("/dog-health/tests", { paper, tests }),
  dogLessons: () => send<DogLessons>("/api/member/handler/dog-lessons"),
  dogTags: () => send<MemberTags>("/api/member/dog-emergency"),
  saveDogTag: (dog: string, shows: TagPart[], text: TagText & { own: OwnAnswers }) => post<MemberTags>("/dog-emergency/save", { dog, shows, ...text }),
  startDogTag: (dog: string, agree: string) => post<MemberTags>("/dog-emergency/start", { dog, agree }),
  changeDogTag: (what: "stop" | "lost", dog: string) => post<MemberTags>(`/dog-emergency/${what}`, { dog }),
  saveDogInsurance: (dog: string, v: DogInsurance) => post<MemberTags>("/dog-emergency/insurance", { dog, ...v }),
  renameDog: (ref: string, name: string) => post<{ name: string }>(`/handler/dog/${encodeURIComponent(ref)}/name`, { name }),
  uploads: () => send<HandlerUploads>("/api/member/handler/uploads"),
  amendUpload: (ref: string, v: Record<string, unknown>) => post<{ upload: HandlerUpload }>(`/handler/uploads/${encodeURIComponent(ref)}/amend`, v),
  removeUpload: (ref: string) => post<{ ok: true }>(`/handler/uploads/${encodeURIComponent(ref)}/remove`),
  practice: () => send<PracticeLog>("/api/member/handler/practice"),
  logPractice: (v: { dog: string; date: string; minutes: number; skills: string[]; note: string; where: string; placeName: string }) => postOnce<{ session: PracticeSession }>("/handler/practice", { ...v }),
  /** Where they trained and its weather. Nothing is saved until the practice is. */
  practiceWhere: (v: { date: string; time: string } & ({ place: string } | { lat: number; lng: number })) => post<WhereFound>("/handler/practice/weather", { ...v }),
  setLevel: (v: { dog: string; skill: string; percent: number }) => post<{ level: CommandLevel }>("/handler/practice/level", { ...v }),
  commandLesson: (skill: string) => send<{ lesson: Lesson | null }>(`/api/member/handler/practice/lesson/${encodeURIComponent(skill)}`),
  removePractice: (ref: string) => post<{ ok: true }>(`/handler/practice/${encodeURIComponent(ref)}/remove`),
  /** The workbook in the lessons: refs come from the page it answered with. */
  workbook: () => send<MemberWorkbook>("/api/member/workbook"),
  workbookPage: (side: Side, n: number) => send<WorkbookPage>(`/api/member/workbook/${side}/${n}`),
  /** The class workbook to look back at: its front page, and all of it to print or save. */
  workbookFront: () => send<MemberBookFront>("/api/member/workbook/class"),
  workbookAll: () => send<WholeBook>("/api/member/workbook/class/all"),
  workbookSave: (v: EntryInput) => (v.entry ? post : postOnce)<EntrySaved>("/workbook/save", { ...v }),
  workbookRemove: (entry: string) => post<{ ok: true }>("/workbook/remove", { entry }),
  workbookSeen: (side: Side, n: number) => post<{ ok: true }>("/workbook/seen", { side, n }),
  /** Their battle buddy. Every step answers with the panel as it stands after it. */
  buddies: () => send<MemberBuddies>("/api/member/buddies"),
  buddyTalked: () => post<MemberBuddies>("/buddies/talked"),
  buddyUndo: () => post<MemberBuddies>("/buddies/undo"),
  buddyPhone: (phone: string | null) => post<MemberBuddies>("/buddies/phone", { phone }),
  /** Fitness: refs come from the member's own page. */
  fitness: () => send<MemberFitness>("/api/member/fitness"),
  logWorkout: (v: WorkoutInput) => postOnce<{ entry: LoggedWorkout }>("/fitness/log", { ...v }),
  removeWorkout: (entry: string) => post<{ ok: true }>("/fitness/log/remove", { entry }),
  lifting: () => send<MemberLifting>("/api/member/fitness/programs"),
  saveLift: (v: LiftInput) => post<{ ok: true }>("/fitness/lift", { ...v }),
  /** Adds a WCF workout or program to their own workouts, or changes its days. No days takes it off. */
  planDays: (item: string, days: number[]) => post<{ days: number[] | null }>("/fitness/plan", { item, days }),
  restartProgram: (program: string) => post<{ ok: true }>("/fitness/lift/restart", { program }),
  leaders: () => send<MemberLeaders>("/api/member/leaderboard"),
  sendPhotoProof: (v: ResultInput, jpeg: string) => post<{ ok: true }>("/leaderboard/photo", { ...v, jpeg }),
  sendVideoProof: (v: ResultInput, video: Blob, type: string, onProgress: (sent: number, total: number) => void, signal: AbortSignal) =>
    keepPage(() => sendInPieces<{ ok: true }>("/api/member/leaderboard/video", video, { ...v, type }, {}, onProgress, signal)),
  removeResult: (result: string) => post<{ ok: true }>("/leaderboard/remove", { result }),
  hideVideo: (result: string) => post<{ ok: true }>("/leaderboard/hide", { result }),
  /** Workouts they built. A saved copy of someone else's is saved as a new one of their own. */
  workouts: () => send<MyWorkouts>("/api/member/workouts"),
  saveWorkout: (workout: string | null, v: BuiltWorkout) => post<{ workout: MyWorkout }>("/workouts/save", { workout, title: v.title, rows: v.rows }),
  removeBuilt: (workout: string) => post<{ ok: true }>("/workouts/remove", { workout }),
  saveBuiltLift: (v: BuiltLiftInput) => post<{ ok: true }>("/workouts/lift", { ...v }),
  joinChallenge: (challenge: string, join: boolean) => post<{ joined: boolean }>("/fitness/challenge", { challenge, join }),
  shareFitness: (on: boolean) => post<FitnessShare>("/fitness/share", on ? { on, version: SHARE_TERMS.version } : { on }),
  certificate: () => send<MemberCertificate>("/api/member/certificate"),
  progress: () => send<MemberProgress>("/api/member/progress"),
  binderAddress: (a: BinderAddress) => post<MemberCertificate>("/binder-address", { ...a }),
  signIn: (email: string, password: string) => post<{ next: "home" | "code" }>("/signin", { email, password }),
  code: (code: string, shared: boolean) => post<{ next: "home" }>("/code", { code, shared }),
  resendCode: () => post<{ ok: true }>("/code/resend"),
  /** botToken: the Turnstile answer, when the bot check is on (src/member/botcheck.ts). */
  reset: (email: string, botToken?: string) => post<{ ok: true }>("/reset", { email, botToken }),
  finishReset: (code: string, password: string, shared: boolean) => post<{ next: "home" }>("/reset/finish", { code, password, shared }),
  /** photo: the framed JPEG, as base64. */
  join: (v: { email: string; code: string; password: string; accept: boolean; shared: boolean; photo: string }, botToken?: string) => post<{ next: "home" }>("/join", { ...v, notices: NOTICE_VERSION, botToken }),
  resendInvite: (email: string, botToken?: string) => post<{ ok: true }>("/join/resend", { email, botToken }),
  /** Creating a volunteer or donor account without an invitation (worker/signup.ts). */
  signupOpen: () => send<{ open: boolean }>("/api/member/signup"),
  signupStart: (email: string, botToken?: string) => post<{ ok: true }>("/signup/start", { email, botToken }),
  signupFinish: (v: { code: string; first: string; last: string; password: string; accept: boolean; shared: boolean; photo: string }) => post<{ next: "home" | "review" }>("/signup/finish", { ...v, notices: NOTICE_VERSION }),
  botCheck: () => send<{ siteKey: string | null }>("/api/member/bot-check"),
  devices: () => send<{ devices: MemberDevice[] }>("/api/member/devices"),
  signOutDevice: (ref: string) => post<{ here: boolean; devices: MemberDevice[] }>("/devices/signout", { ref }),
  passkeys: () => send<MemberPasskeys>("/api/member/passkeys"),
  passkeyAddStart: (email: string, password: string) => post<{ options: Record<string, unknown> }>("/passkeys/add/start", { email, password }),
  passkeyAddFinish: (credential: Record<string, unknown>) => post<MemberPasskeys>("/passkeys/add/finish", { credential }),
  removePasskey: (ref: string) => post<MemberPasskeys>("/passkeys/remove", { ref }),
  passkeyStart: () => post<{ options: Record<string, unknown> }>("/passkey/start"),
  passkeyFinish: (credential: Record<string, unknown>) => post<{ next: "home" }>("/passkey/finish", { credential }),
  /** version: the one the page asked about, from its last check. */
  acceptNotices: (version: string) => post<{ ok: true }>("/notices", { notices: version }),
  application: () => send<ApplicationData>("/api/member/application"),
  saveApplication: (answers: Answers, w: AppWindow) => post<{ savedOn: string | null; rev: string | null }>("/application/save", { answers, ...w }),
  addFile: (slot: string, file: Blob, w: AppWindow) =>
    keepPage(() => send<ApplicationView>(`/api/member/application/file/${encodeURIComponent(slot)}`, { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream", "X-WCF-Window": w.tab, "X-WCF-Seen": w.seen ?? "" } })),
  removeFile: (slot: string, w: AppWindow) => post<ApplicationView>(`/application/file/${encodeURIComponent(slot)}/remove`, { ...w }),
  discardApplication: (w: AppWindow) => post<ApplicationView>("/application/discard", { ...w }),
  checkWaiver: (code: string) => post<{ waiver: string }>("/application/waiver", { code }),
  submitApplication: (w: AppWindow) => post<ApplicationView & { url?: string }>("/application/submit", { ...w }),
  finishPayment: () => look<ApplicationPay>("/application/finish"),
  unlockApplication: () => post<ApplicationPay>("/application/unlock"),
  signOut: () => post<{ ok: true }>("/signout"),
  signOutEverywhere: () => post<{ ok: true }>("/signout-everywhere"),
};

function waitText(seconds: unknown): string {
  const s = typeof seconds === "number" ? seconds : 60;
  if (s < 90) return `${Math.max(5, Math.ceil(s / 5) * 5)} seconds`;
  return `${Math.ceil(s / 60)} minutes`;
}

/** What to tell a member. Says what to do next, never blames, never hints whether an address has an account. */
export function memberError(e: unknown): string {
  if (!(e instanceof ApiError)) return "We can't reach WCF right now. Check your internet connection and try again.";
  switch (e.code) {
    case "enough": return "That's the most you can send in one day. Try again tomorrow, or email info@warriorschoice.org.";
    case "booking_no_phone": return "Add your phone number first, so WCF can call you.";
    case "booking_already": return "You already have one of these. Change it or cancel it instead.";
    case "booking_enough": return "You have as many calls open as you can at one time. Cancel one to ask for another.";
    case "booking_closed": return "WCF isn't taking bookings for that right now. Pick something else.";
    case "booking_changed": return "This booking has changed since you opened the page. Refresh the page to see where it stands.";
    case "booking_started": return "It's too late to change this one here. Email info@warriorschoice.org instead.";
    case "labs_full": return "You have as many blood tests here as it can hold. Take an old one off first.";
    case "not_available": return "Something in your cart just sold out, or there aren't that many left. We've updated the shop below.";
    case "shop_closed": return "The shop is closed right now. Try again later.";
    case "shop_unavailable": return "The shop didn't answer. Wait a minute and try again.";
    case "no_call": return "Your class can be opened here on the day of a session, once you have your own Zoom link.";
    case "bad_signin": return "That email address and password don't match. Check both, or choose \"Forgot your password?\"";
    case "bad_code": return "That code isn't right. Check the latest email from WCF and type the 6 digits again.";
    case "code_expired": return "That code has run out. Choose \"Send the code again\" for a new one.";
    case "signin_again": return "That code has run out, and it's too late to send it again. Type your password and sign in again: we'll email you a new code.";
    case "bad_invite": return "That email address and code don't match, or the code has run out. Check the email from WCF, or choose \"Send the code again\". If you already have an account, sign in instead.";
    case "already_joined": return "There is already an account for you. Try signing in instead.";
    case "slow_down": return `That's a lot of tries. For your safety, wait ${waitText(e.body.seconds)} and try again. You are not locked out.`;
    case "busy": return "The app is very busy right now. Wait a minute, then try again. You are not locked out.";
    case "shared_account": return "This is a shared test account, so that is switched off here.";
    case "bad_email": return "Type your full email address, like name@example.com.";
    case "code_missing": return "Type the 6-digit code from the email WCF sent you.";
    case "password_missing": return "Choose a password.";
    case "again_missing": return "Type the same password again.";
    case "password_differs": return "The two passwords don't match. Type the same one in both boxes.";
    case "password_spaces": return "Passwords can't have spaces. Take the spaces out and try again.";
    case "password_short": return "Use at least 8 characters, with a number and a capital letter.";
    case "password_number": return "Add a number to that password.";
    case "password_capital": return "Add a capital letter to that password.";
    case "password_mix": return "Add a number and a capital letter to that password.";
    case "password_long": return "That password is too long. Use 128 characters or fewer.";
    case "password_weak": return "That password is easy to guess. Use a few words that don't include your email address or WCF's name.";
    case "password_breached": return "That password has shown up in a data leak on another website, so it isn't safe to use. Choose a different one.";
    case "password_check_unavailable": return "We couldn't check that password just now. Wait a minute and try again.";
    case "photo_required": return "Add a photo of yourself to create your account.";
    case "photo_unsaved": return "We couldn't save your photo just now, so your account isn't open yet. Your code still works. Try again in a few minutes.";
    case "accept_required": return "Check the box to agree to the terms before you continue.";
    case "open_both": return "Open the terms and the privacy notice and read them first. Each opens in a new tab.";
    case "open_terms": return "Open the terms and read them first. They open in a new tab.";
    case "open_privacy": return "Open the privacy notice and read it first. It opens in a new tab.";
    case "notices_changed": return "The notices changed again since you opened this page. Open both and read what's new, then agree.";
    case "bot_check": return "We couldn't confirm a person is using this page. Reload the page and try again.";
    case "bot_check_stuck": return "The security check didn't finish, so nothing was sent. Press the button again. If it keeps happening, turn off any ad blocker for this page, or try another browser.";
    case "bot_check_unavailable": return "We can't finish the security check right now. Wait a minute and try again.";
    case "bad_passkey": return "That passkey didn't work. Try again, or sign in with your email address and password.";
    case "passkey_expired": return "That took too long. Try again.";
    case "passkey_unknown": return "That passkey isn't set up for a WCF account any more. Sign in with your email address and password.";
    case "passkey_cancelled": return "The passkey request was cancelled or timed out. Try again when you're ready.";
    case "passkey_unsupported": return "This browser can't use passkeys. Sign in with your email address and password.";
    case "already_added": return "That passkey is already on your account.";
    case "too_many_passkeys": return "You have the most passkeys an account can have. Remove one you don't use, then add the new one.";
    case "file_too_big": return "That file is too big. Use one under 4.5 MB. A photo of the page, or a PDF saved at a smaller size, usually works.";
    case "file_type": return "We can't use that kind of file here. Check the kinds listed under the question.";
    case "bad_dates": return "Those dates don't work. Pick a first day from today on, and a last day after it.";
    case "class_changed": return "Your class has changed since this page opened. Have a look at the new details, then answer again.";
    case "paying": return "Your application is waiting for the card payment. Reload this page to carry on.";
    case "already": return "We already have your application, so there's nothing more to send.";
    case "changed": return "Your application was changed in another window, so this wasn't saved. Reload this page to carry on with the newest copy.";
    case "too_long": return "Your answers are too long to save together. Shorten the longest ones and try again.";
    case "waiver_refused": return "That waiver code can't be used. Check it, or clear it and pay the fee.";
    case "pay_off": return "Card payments aren't switched on here yet. Your application is saved.";
    case "pay_unavailable": return "The card page didn't answer. Your application is saved. Reload this page to see where it stands.";
    case "cant_save": return e.body.listed === true
      ? "WCF's records wouldn't take your application, so it hasn't been sent and you haven't been charged. Your answers are still here, and WCF staff have it on their list now. You can try sending it again later, or email info@warriorschoice.org."
      : "WCF's records wouldn't take your application, so it hasn't been sent and you haven't been charged. Your answers are still here. If they look right, email info@warriorschoice.org and we'll sort it out.";
    case "incomplete": return "Some answers still need finishing.";
    case "not_set_up": return "Member accounts aren't open yet.";
    case "not_yet": return "That session hasn't ended yet. You can rate it once it has.";
    case "too_late": return "Ratings close a week after each session.";
    case "no_makeup": return "That make-up isn't open any more. Reload the page to see where it stands.";
    case "no_email": return "WCF doesn't have an email address for you. Email info@warriorschoice.org and we'll fix that.";
    case "no_class": return "You're not in a class right now, so there's nothing to rate.";
    case "bad_answer": return "Some answers couldn't be read. Check each question has one choice picked, and written answers are under 4,000 characters.";
    case "not_open": return "This quiz can't be taken right now. Reload the page to see when you can take it.";
    case "bad_name": return "Type your full name to sign.";
    case "too_long": return "Your answers are too long to send. Shorten your written answers and try again.";
    case "too_big": return "That file is too big. Receipts and records can be up to 4.5 MB, photos 20 MB and videos 500 MB.";
    case "bad_file": return "That file type can't be sent. Use a photo (JPG, PNG or HEIC), a PDF, or a video (MP4 or MOV).";
    case "no_file": return "Choose a file first.";
    case "bad_details": return "Check the details: pick what it is, a date that isn't in the future, and for a receipt an amount above $0.";
    case "nothing_shown": return "Tick and fill in what to do with your dog, who to call, or something about your health. Without one of them the page can't help anyone.";
    case "agree_first": return "Read what changed and tick that you understand first.";
    case "own_phone": return PHONE_WORDS;
    case "note_full": return "WCF already has your earlier notes, and there's no room for another. Someone from WCF will go over them with you on the call.";
    case "bad_phone": return "Check the phone numbers. Use digits, like (555) 010-0101.";
    case "bad_place": return "Type the time you started and where you were.";
    case "place_not_found": return "We couldn't find that address. Type the street, city and state, or just the ZIP code.";
    case "place_down": return "The address search isn't answering right now. Add the ZIP code at the end of the address, or type just the ZIP code.";
    case "not_yet_time": return "That start time hasn't come yet where you are. Check the day and the time.";
    case "place_again": return "The place and weather were looked up too long ago. Get the weather again, then log the training.";
    case "bad_dog": case "not_your_dog": return "That dog isn't on your account. Reload the page and try again.";
    case "bad_dog_name": return `Type a name of up to ${DOG_NAME_MAX} characters, with letters in it. Numbers, spaces, hyphens and apostrophes are fine.`;
    case "same_name": return "Your other dog has that name. Pick a different one, so you can tell them apart here.";
    case "not_handler": return "This page is for service dog handlers. If you have a WCF dog, email WCF and we'll fix your account.";
    case "too_old": return "That can't be taken back any more. Email WCF if it needs to go.";
    case "already_seen": return "WCF has already looked at this, so it can't be taken back here. Email WCF if it needs to go.";
    case "not_editable": return "Photos and videos can't be changed. Remove it and send it again instead.";
    case "bad_upload": return "That upload took too long and stopped. Please send it again.";
    case "not_open": return "This check-in isn't open any more. It may already have been handed in.";
    case "bad_answers": return "Some of your answers couldn't be saved. Check the pages before this one and try again.";
    case "not_found": return "That item isn't there any more. Reload the page.";
    case "storage_full": return "Photos and videos can't be sent or opened right now. WCF knows and is working on it. Receipts and dog records still work.";
    case "not_connected": case "storage_unavailable": case "salesforce_unavailable": return "We can't save that right now. Please try again in a few minutes.";
    case "address_missing": return "Fill in your street address, city, state and ZIP code.";
    case "address_long": return "One of those lines is too long. Use 120 characters or fewer in each.";
    case "city_long": return "That city is too long. Use 40 characters or fewer, with only the city in that box.";
    case "bad_state": return "Choose your state from the list.";
    case "bad_zip": return "Type a 5-digit ZIP code, like 33458 (or ZIP+4, like 33458-1234).";
    case "bad_size": return "That picture is too small, or too long and thin. Choose another photo.";
    case "rejected": return "That photo couldn't be saved. Try a different one, or email info@warriorschoice.org.";
    case "agree_first": return "Please read WCF's volunteer policies and check the box first.";
    case "closed": return "Sign-ups for that event have closed. Reload the page to see what's open.";
    case "no_binder": return "Your binder doesn't need an address right now. If something looks wrong, email info@warriorschoice.org.";
    // A save or another button pressed after the sign-in ended: signed out in another tab or on another device, a new password
    // set elsewhere, or a time limit. Trying again can't work, and what they typed is still on the page until they reload.
    case "idle": return "You were signed out after 30 minutes without activity, so that didn't go through. Copy anything you typed, then reload this page and sign in again.";
    case "expired": return "Your sign-in reached its 12-hour limit, so that didn't go through. Copy anything you typed, then reload this page and sign in again.";
    case "unauthenticated": return "You're signed out, so that didn't go through. Copy anything you typed, then reload this page and sign in again.";
    case "someone_else": return "Someone else has signed in on this browser since you opened this page, so that didn't go through. Copy anything you typed, choose Sign out, then sign in again as yourself.";
    default:
      // A refusal in a word this page doesn't know: most likely WCF updated the app after the page opened. Trying again gives the
      // same answer, so it says to reload. 408 and 429 are about the moment, not the page.
      if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429)
        return "This page may be out of date, so that didn't go through. Copy anything you typed, then reload the page and try again.";
      return "Something went wrong on our side. Try again in a minute.";
  }
}

/**
 * What to tell a handler on the dog training page. Its acknowledgment and its quiz answer with two words the service dog
 * application also uses for something else, so this page reads its own first. Before, a handler who signed an acknowledgment
 * WCF had just updated was told their application was open in another window.
 */
export function trainingError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "changed") return "This acknowledgment was just updated. Reload the page, read the new version, and sign again.";
    if (e.code === "incomplete") return "Some questions don't have an answer yet. Answer every question, then send again.";
  }
  return memberError(e);
}

/** The problems the server found when an application was sent. */
export const problemsIn = (e: unknown): Problem[] => (e instanceof ApiError && (e.code === "incomplete" || e.code === "cant_save") && Array.isArray(e.body.problems) ? (e.body.problems as Problem[]) : []);
