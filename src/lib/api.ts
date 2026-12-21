import type {
  HomeData, IntakeData, K9Data, PersonData, ResiliencyData, SearchData, SessionInfo, StaffMember, SummaryData, SummaryDays, SummaryProgram, SystemsData, WorkData, WorkFilter, WorkItem,
} from "./types";

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

/** Fired when the server says the session is gone (idle, expired, revoked). */
export const SIGNED_OUT_EVENT = "wcf:signed-out";

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.method && init.method !== "GET") {
    headers.set("X-WCF-App", "1");
    if (init.body) headers.set("Content-Type", "application/json");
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
    if (res.status === 401) window.dispatchEvent(new CustomEvent(SIGNED_OUT_EVENT, { detail: code }));
    throw new ApiError(res.status, code);
  }
  return body as T;
}

export const api = {
  session: () => req<SessionInfo>("/api/session"),
  home: () => req<HomeData>("/api/home"),
  work: (f: WorkFilter) => req<WorkData>(`/api/work?filter=${encodeURIComponent(f)}`),
  person: (id: string) => req<PersonData>(`/api/person/${encodeURIComponent(id)}`),
  updateOutreach: (id: string, status: string, note: string) =>
    req<{ item: WorkItem }>(`/api/outreach/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ status, note }) }),
  staff: () => req<{ staff: StaffMember[] }>("/api/staff"),
  assign: (id: string, userId: string | null) =>
    req<{ item: WorkItem }>(`/api/assign/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ userId }) }),
  followUp: (id: string, date: string | null) =>
    req<{ item: WorkItem }>(`/api/followup/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ date }) }),
  intake: () => req<IntakeData>("/api/intake"),
  people: (q: string) => req<SearchData>("/api/people", { method: "POST", body: JSON.stringify({ q }) }),
  resiliency: () => req<ResiliencyData>("/api/resiliency"),
  k9: () => req<K9Data>("/api/k9"),
  summary: (program: SummaryProgram, days: SummaryDays) => req<SummaryData>(`/api/summary/${program}?days=${days}`),
  systems: () => req<SystemsData>("/api/systems"),
  logout: () => req<{ ok: true }>("/api/logout", { method: "POST" }),
};

export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "forbidden": return "Your Salesforce access doesn't include this. Ask an admin to add the WCF App permission set.";
      case "not_found": return "That record wasn't found, or you don't have access to it in Salesforce.";
      case "salesforce_unavailable": return "Salesforce didn't answer. Try again in a minute.";
      case "rejected": return "Salesforce didn't accept that change. Refresh and try again.";
      case "bad_query": return "Type at least 2 letters or numbers to search.";
      case "bad_date": return "Pick a date from today to one year ahead.";
      case "bad_user": return "That person can't be given work in the app yet. Ask an admin to add the WCF App permission set.";
      case "note_too_long": return "The note is too long (1,000 characters max).";
      default: return "Something went wrong. Try again.";
    }
  }
  return "Can't reach the app. Check your connection.";
}
