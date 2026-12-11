export type ThemeMode = 'light' | 'dark';
export type NavTab = 'today' | 'history' | 'analytics' | 'family' | 'more';
export type RecordCategory = 'feed' | 'diaper' | 'sleep' | 'health' | 'food' | 'memory';
export type DiaperState = 'wet' | 'dirty' | 'both' | 'unknown';
export type FeedMethod = 'formula' | 'expressed' | 'breast' | 'mixed';

export interface BabyProfile {
  id: string;
  name: string;
  birth: string;
  sex: 'M' | 'F' | 'X';
  gestation?: string;
  feeding: FeedMethod;
  milk?: string;
  clinical?: string;
  revision?: number;
  familyId?: string | null;
}

export interface CareRecordItem {
  id: string;
  collection: 'care_records' | 'growth_measurements' | 'appointments' | 'observations';
  babyId: string;
  type: RecordCategory | 'growth' | 'appointment' | 'observation';
  at: string;
  method?: FeedMethod;
  ml?: number | null;
  minutes?: number | null;
  diaper?: DiaperState | null;
  pee?: string;
  poo?: string;
  weight_g?: number | null;
  length_cm?: number | null;
  head_cm?: number | null;
  temperature?: number | null;
  title?: string;
  note?: string;
  caregiver?: string;
  revision?: number;
  extraPayload?: Record<string, any>;
  length_posture?: 'recumbent' | 'standing' | null;
  // Server-stamped (synced records only) and local sync state
  familyId?: string | null;
  createdBy?: string | null;
  updatedBy?: string | null;
  pending?: boolean;
}

export interface FamilySummary {
  family_id: string;
  role: string;
  families?: { id: string; name: string };
}

export interface ConflictItem {
  op: { collection: string; recordId: string };
  reason: string;
  serverRevision: number | null;
  serverRecord: any;
}
