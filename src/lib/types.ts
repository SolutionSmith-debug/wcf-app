// Mirror of worker/types.ts data contract (kept separate: client and worker typecheck apart).
export type Track = "resiliency" | "k9" | "community";

export interface WorkItem {
  id: string; ref: string; reason: string; track: Track; status: string; priority: 1 | 2 | 3;
  personId: string | null; personName: string; openedOn: string | null; lastUpdateOn: string | null;
  lastUpdateBy: string | null; ageDays: number; overdue: boolean; nextAction: string;
  assignedToId: string | null; assignedToName: string | null; mine: boolean; followUpOn: string | null;
}
export interface Tile { key: string; label: string; count: number; hint: string; filter: string }
export interface HomeData { asOf: string; tiles: Tile[]; work: WorkItem[] }
export interface WorkData { asOf: string; items: WorkItem[] }
export interface TrackStep { label: string; done: boolean; date: string | null; note: string }
export interface PersonTrack { key: Track; label: string; current: string; steps: TrackStep[] }
export interface OutreachEntry {
  id: string; ref: string; reason: string; status: string; openedOn: string | null;
  lastUpdateOn: string | null; lastUpdateBy: string | null; log: string[]; open: boolean;
  assignedToId: string | null; assignedToName: string | null; followUpOn: string | null;
}
export interface StaffMember { id: string; name: string; me: boolean }
export interface PersonData {
  asOf: string;
  person: { id: string; name: string; email: string | null; phone: string | null; city: string | null; state: string | null };
  tracks: PersonTrack[];
  outreach: OutreachEntry[];
  salesforceUrl: string;
}
export interface SessionInfo {
  user: { name: string };
  org: string;
  sampleData: boolean;
  idleSeconds: number;
  expiresAt: number;
}
export type WorkFilter = "all" | "mine" | "unassigned" | "overdue" | "risk" | "interest" | "k9" | "community";
export const OUTREACH_STATUSES = ["Contacted", "Follow-up Complete", "Unable to Reach"] as const;
