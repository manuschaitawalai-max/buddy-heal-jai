export type ViewName =
  | 'home'
  | 'mood'
  | 'mindquest'
  | 'games'
  | 'healing'
  | 'assessment'
  | 'progress';

export type MoodKey =
  | 'happy'
  | 'cheerful'
  | 'relaxed'
  | 'neutral'
  | 'sad'
  | 'heartbroken'
  | 'stressed'
  | 'exhausted';

export type StressTier = 'normal' | 'moderate' | 'high';
export type FollowUpOutcome = 'improved' | 'unchanged' | 'worsened' | 'high_risk';

export type ChallengeStatus = 'completed' | 'skipped' | 'pending';
export type ChartPeriod = 'day' | 'month' | 'year';
export type GameTab = 'bubble' | 'memory' | 'catch' | 'quiz';
export type HealingTab = 'sleepmusic' | 'affirmations' | 'journal';
export type AffirmationCategory = 'all' | 'ward' | 'exam' | 'self';
export type SyncState = 'saved' | 'saving' | 'offline';

export interface StudentProfile {
  loggedIn: boolean;
  username: string;
  name: string;
  studentId: string;
  year: string;
  ward: string;
  uid: string;
  authProvider?: 'google' | 'email' | 'local';
  emailVerified?: boolean;
  linkedGmail?: string;
  lastGmailSyncAt?: number;
}

export interface PdpaConsentRecord {
  accepted: boolean;
  acceptedAt: number;
  version: string;
}

export interface StressTestRecord {
  phase: 'pre' | 'post';
  score: number;
  safety: number;
  answers: number[];
  tier: StressTier;
  needs: string[];
  timestamp: number;
  dateText: string;
}

export interface UserTestFeedback {
  id: string;
  testerRole: string;
  usabilityScore: number;
  issueType: 'no_issue' | 'ui_mobile' | 'logic_flow' | 'content' | 'other';
  comment: string;
  deviceInfo: string;
  timestamp: number;
}

export interface MoodEntry {
  id: string;
  moodKey: MoodKey;
  emoji: string;
  label: string;
  score: number;
  tags: string[];
  note: string;
  timestamp: number;
}

export interface ChallengeDayInfo {
  day: number;
  status: ChallengeStatus;
  dateKey: string;
  activity: string;
}

export interface Challenge21State {
  completedDates: string[];
  daysStatus: Record<number, ChallengeDayInfo>;
  selectedDay: number;
  unlockedCert: boolean;
  certCompletedDate: string;
  cycleStartDateKey: string;
  weeklyQuestWeeks: number[];
}

export interface MindQuestState {
  completedGames: number[];
  activeGame: number;
  score: number;
  puthoCycles: number;
  lastProudText: string;
  lastSelfCare: string;
}

export interface JournalEntry {
  id: string;
  text: string;
  timestamp: number;
}

export interface AffirmationItem {
  id: string;
  emoji: string;
  text: string;
  category: AffirmationCategory;
}

export interface ReferralRequest {
  id: string;
  channel: string;
  urgency: string;
  note: string;
  timestamp: number;
}

export interface LastAssessment {
  score: number;
  safety: number;
  timestamp: number;
}

export interface ResearchAssessmentResult {
  total: number;
  date: string;
  answers?: number[];
}

export interface Assessment2Record {
  phase: 'pre' | 'post';
  answers: number[];
  total: number;
  mean: number;
  timestamp: number;
  dateText: string;
}

export interface Assessment3Result {
  answers: number[];
  total: number;
  mean: number;
  timestamp: number;
  dateText: string;
}

export interface AppState {
  student: StudentProfile;
  points: number;
  healingActivities: number;
  soundEnabled: boolean;
  pdpaConsent: PdpaConsentRecord;
  userNeeds: string[];
  dailyPreTestDateKey: string;
  stressPre: StressTestRecord | null;
  stressPost: StressTestRecord | null;
  stressHistory: StressTestRecord[];
  testFeedbacks: UserTestFeedback[];
  moodHistory: MoodEntry[];
  mindQuest: MindQuestState;
  challenge21: Challenge21State;
  favoriteAffirmations: AffirmationItem[];
  journalEntries: JournalEntry[];
  referralRequests: ReferralRequest[];
  lastAssessment: LastAssessment | null;
  lastResearchAssessment: ResearchAssessmentResult | null;
  assessment2: {
    pre: Assessment2Record | null;
    post: Assessment2Record | null;
  };
  assessment3: Assessment3Result | null;
  preferredMethod: string;
  preferredMethodNote: string;
}

export interface LocalAccountRecord {
  username: string;
  uid: string;
  passwordHash: string;
  createdAt: number;
  updatedAt: number;
  appState: AppState;
}
