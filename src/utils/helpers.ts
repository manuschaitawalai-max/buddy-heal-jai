import type { AppState, Challenge21State, ChallengeDayInfo } from '../types/app';

export const DEFAULT_STUDENT_NAME = 'ผู้ใช้งานแอปพลิเคชัน';

export function isDefaultPlaceholderName(name: string | undefined | null): boolean {
  const trimmed = String(name || '').trim();
  return !trimmed || trimmed === DEFAULT_STUDENT_NAME || trimmed === 'สมาชิก @bcn.ac.th';
}

export function isBcnCollegeEmail(email: string): boolean {
  return /^[a-zA-Z0-9._%+-]+@bcn\.ac\.th$/i.test(email.trim());
}

export function isUniversityEmail(email: string): boolean {
  return isBcnCollegeEmail(email);
}

export function isGmailAddress(email: string): boolean {
  return /^[a-zA-Z0-9._%+-]+@(gmail\.com|googlemail\.com)$/i.test(email.trim());
}

export function createDefaultState(): AppState {
  return {
    student: {
      loggedIn: false,
      username: '',
      name: DEFAULT_STUDENT_NAME,
      studentId: '',
      year: '',
      ward: '',
      uid: '',
      authProvider: 'local',
      emailVerified: false,
      linkedGmail: '',
      lastGmailSyncAt: 0,
    },
    points: 0,
    healingActivities: 0,
    soundEnabled: true,
    pdpaConsent: {
      accepted: false,
      acceptedAt: 0,
      version: '1.0',
    },
    userNeeds: [],
    dailyPreTestDateKey: '',
    stressPre: null,
    stressPost: null,
    stressHistory: [],
    testFeedbacks: [],
    moodHistory: [],
    mindQuest: {
      completedGames: [],
      activeGame: 1,
      score: 0,
      puthoCycles: 0,
      lastProudText: '',
      lastSelfCare: '',
    },
    challenge21: {
      completedDates: [],
      daysStatus: {},
      selectedDay: 1,
      unlockedCert: false,
      certCompletedDate: '',
      cycleStartDateKey: getLocalDateKey(),
      weeklyQuestWeeks: [],
    },
    favoriteAffirmations: [],
    journalEntries: [],
    referralRequests: [],
    lastAssessment: null,
    lastResearchAssessment: null,
    assessment2: { pre: null, post: null },
    assessment3: null,
    preferredMethod: '',
    preferredMethodNote: '',
  };
}

export function getTimeGreeting(): string {
  const hr = new Date().getHours();
  if (hr >= 5 && hr < 12) return 'อรุณสวัสดิ์ยามเช้า • เติมพลังใจก่อนเริ่มวันใหม่ ☀️';
  if (hr >= 12 && hr < 17) return 'สวัสดีบ่ายอันสดใส • พักหายใจคลายล้าสักนิดนะ 🌤️';
  if (hr >= 17 && hr < 21) return 'สวัสดีช่วงเย็น • ส่งกำลังใจหลังเลิกเวรหรือทบทวนตำรา 🌇';
  return 'ดึกแล้วนะคนเก่ง • คลายความกังวลและเตรียมพักผ่อนหัวใจ 🌙';
}

export function getDailyRotationIndex(): number {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  return Math.floor((now.getTime() - start.getTime()) / 86400000);
}

export function getLocalDateKey(dateObj: Date = new Date()): string {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatThaiDate(dateObj: Date = new Date()): string {
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return `${dateObj.getDate()} ${months[dateObj.getMonth()]} ${dateObj.getFullYear() + 543}`;
}

export function formatThaiDateFromKey(dateKey: string): string {
  if (!dateKey) return '-';
  const parts = String(dateKey).split('-');
  if (parts.length !== 3) return dateKey;
  return formatThaiDate(new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
}

export function formatThaiDateTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${formatThaiDate(d)} • ${hh}:${mm} น.`;
}

export function parseDateKeyLocal(dateKey: string): Date | null {
  if (!dateKey) return null;
  const parts = String(dateKey).split('-');
  if (parts.length !== 3) return null;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return new Date(y, m - 1, d);
}

export function normalizeWeeklyQuestWeeks(weeks: unknown): number[] {
  if (!Array.isArray(weeks)) return [];
  const valid = weeks
    .map((w) => Number(w))
    .filter((w) => w === 1 || w === 2 || w === 3);
  return Array.from(new Set(valid)).sort((a, b) => a - b);
}

export function getCycleElapsedDay(cycleStartDateKey: string, now: Date = new Date()): number {
  const start = parseDateKeyLocal(cycleStartDateKey);
  if (!start) return 1;
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.floor((todayMidnight.getTime() - start.getTime()) / 86400000);
  if (!Number.isFinite(diffDays) || diffDays < 0) return 1;
  return Math.min(21, diffDays + 1);
}

export function getCurrentCycleWeek(cycleStartDateKey: string, now: Date = new Date()): 1 | 2 | 3 {
  const day = getCycleElapsedDay(cycleStartDateKey, now);
  if (day <= 7) return 1;
  if (day <= 14) return 2;
  return 3;
}

export function hasCompletedToday21Day(
  challenge21: Challenge21State,
  todayKey: string = getLocalDateKey()
): boolean {
  const { daysStatus } = get21DayStats(challenge21);
  return Object.values(daysStatus).some(
    (info) => info && info.status === 'completed' && info.dateKey === todayKey
  );
}

export function getWeeklyQuestStats(
  challenge21: Challenge21State,
  now: Date = new Date()
): {
  completedWeeks: number[];
  completedWeeksCount: number;
  currentWeek: 1 | 2 | 3;
  currentWeekDone: boolean;
  maxAllowedDay: number;
} {
  const cycleStart = challenge21.cycleStartDateKey || getLocalDateKey(now);
  const completedWeeks = normalizeWeeklyQuestWeeks(challenge21.weeklyQuestWeeks);
  const currentWeek = getCurrentCycleWeek(cycleStart, now);
  return {
    completedWeeks,
    completedWeeksCount: completedWeeks.length,
    currentWeek,
    currentWeekDone: completedWeeks.includes(currentWeek),
    maxAllowedDay: getCycleElapsedDay(cycleStart, now),
  };
}

export function is21DayCycleComplete(challenge21: Challenge21State): boolean {
  const { completedCount } = get21DayStats(challenge21);
  const completedWeeks = normalizeWeeklyQuestWeeks(challenge21.weeklyQuestWeeks);
  return completedCount >= 21 && completedWeeks.length >= 3;
}

export function get21DayStats(challenge21: Challenge21State): {
  completedCount: number;
  skippedCount: number;
  daysStatus: Record<number, ChallengeDayInfo>;
} {
  const daysStatus: Record<number, ChallengeDayInfo> = { ...(challenge21.daysStatus || {}) };
  let completedCount = 0;
  let skippedCount = 0;

  for (let d = 1; d <= 21; d++) {
    const info = daysStatus[d];
    if (info && info.status === 'completed') completedCount++;
    else if (info && info.status === 'skipped') skippedCount++;
  }

  if (completedCount === 0 && Array.isArray(challenge21.completedDates) && challenge21.completedDates.length > 0) {
    const legacyLen = Math.min(21, challenge21.completedDates.length);
    for (let i = 1; i <= legacyLen; i++) {
      daysStatus[i] = {
        day: i,
        status: 'completed',
        dateKey: challenge21.completedDates[i - 1],
        activity: 'ภารกิจดูแลใจ',
      };
    }
    completedCount = legacyLen;
  }

  return { completedCount, skippedCount, daysStatus };
}

export function getUnlockedStage(completedGames: number[]): number {
  const doneSet = new Set(completedGames.map(Number));
  const stage1Passed = doneSet.has(1) && doneSet.has(2);
  if (!stage1Passed) return 1;
  const stage2Passed = doneSet.has(3) && doneSet.has(4);
  if (stage2Passed) return 3;
  return 2;
}

export function hasCompletedTodayPreTest(
  state: AppState,
  now: Date = new Date()
): boolean {
  const todayKey = getLocalDateKey(now);
  return Boolean(state.dailyPreTestDateKey && state.dailyPreTestDateKey === todayKey);
}

export function hasUsedInnovationForPostTest(state: AppState): boolean {
  const { completedCount } = get21DayStats(state.challenge21);
  return (
    state.moodHistory.length > 0 ||
    state.mindQuest.completedGames.length > 0 ||
    completedCount > 0 ||
    state.healingActivities > 0 ||
    Boolean(state.assessment3)
  );
}

export function interpretSelfManagementLevel(meanScore: number): { label: string; colorClass: string } {
  if (meanScore >= 4.21) return { label: 'ระดับดีมาก', colorClass: 'text-emerald-700' };
  if (meanScore >= 3.41) return { label: 'ระดับดี', colorClass: 'text-sky-700' };
  if (meanScore >= 2.61) return { label: 'ระดับปานกลาง', colorClass: 'text-amber-700' };
  return { label: 'ระดับควรพัฒนาเพิ่มเติม', colorClass: 'text-rose-700' };
}

export async function hashPasswordText(pwd: string): Promise<string> {
  try {
    if (window.crypto && window.crypto.subtle) {
      const enc = new TextEncoder().encode(`bhj_salt_${pwd}`);
      const buf = await crypto.subtle.digest('SHA-256', enc);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback
  }
  return btoa(unescape(encodeURIComponent(pwd)));
}

export function hasMeaningfulProgress(st: AppState | null | undefined): boolean {
  if (!st) return false;
  const days = st.challenge21?.daysStatus ? Object.keys(st.challenge21.daysStatus).length : 0;
  return Boolean(
    (st.points || 0) > 0 ||
      (st.moodHistory?.length || 0) > 0 ||
      (st.mindQuest?.completedGames?.length || 0) > 0 ||
      days > 0 ||
      (st.journalEntries?.length || 0) > 0 ||
      st.stressPre ||
      st.stressPost ||
      (st.stressHistory?.length || 0) > 0 ||
      (st.testFeedbacks?.length || 0) > 0 ||
      st.assessment2?.pre ||
      st.assessment2?.post ||
      st.assessment3 ||
      st.lastAssessment ||
      st.lastResearchAssessment ||
      Boolean(st.preferredMethod)
  );
}

export function mergeWithDefaultState(raw: Partial<AppState> | null | undefined): AppState {
  const def = createDefaultState();
  if (!raw || typeof raw !== 'object') return def;

  return {
    ...def,
    ...raw,
    student: { ...def.student, ...(raw.student || {}) },
    pdpaConsent: {
      accepted: Boolean(raw.pdpaConsent?.accepted),
      acceptedAt: Number(raw.pdpaConsent?.acceptedAt || 0),
      version: String(raw.pdpaConsent?.version || '1.0'),
    },
    userNeeds: Array.isArray(raw.userNeeds) ? [...raw.userNeeds] : [],
    dailyPreTestDateKey: String(raw.dailyPreTestDateKey || ''),
    stressPre: raw.stressPre || null,
    stressPost: raw.stressPost || null,
    stressHistory: Array.isArray(raw.stressHistory) ? [...raw.stressHistory] : [],
    testFeedbacks: Array.isArray(raw.testFeedbacks) ? [...raw.testFeedbacks] : [],
    mindQuest: {
      ...def.mindQuest,
      ...(raw.mindQuest || {}),
      completedGames: Array.isArray(raw.mindQuest?.completedGames) ? [...raw.mindQuest.completedGames] : [],
    },
    challenge21: {
      ...def.challenge21,
      ...(raw.challenge21 || {}),
      completedDates: Array.isArray(raw.challenge21?.completedDates) ? [...raw.challenge21.completedDates] : [],
      daysStatus: { ...(raw.challenge21?.daysStatus || {}) },
      cycleStartDateKey: raw.challenge21?.cycleStartDateKey || getLocalDateKey(),
      weeklyQuestWeeks: normalizeWeeklyQuestWeeks(raw.challenge21?.weeklyQuestWeeks),
    },
    moodHistory: Array.isArray(raw.moodHistory) ? [...raw.moodHistory] : [],
    favoriteAffirmations: Array.isArray(raw.favoriteAffirmations) ? [...raw.favoriteAffirmations] : [],
    journalEntries: Array.isArray(raw.journalEntries) ? [...raw.journalEntries] : [],
    referralRequests: Array.isArray(raw.referralRequests) ? [...raw.referralRequests] : [],
    assessment2: {
      pre: raw.assessment2?.pre || null,
      post: raw.assessment2?.post || null,
    },
    assessment3: raw.assessment3 || null,
    lastAssessment: raw.lastAssessment || null,
    lastResearchAssessment: raw.lastResearchAssessment || null,
    preferredMethod: String(raw.preferredMethod || ''),
    preferredMethodNote: String(raw.preferredMethodNote || ''),
  };
}

export function mergeRicherState(primaryRaw: Partial<AppState> | null | undefined, secondaryRaw: Partial<AppState> | null | undefined): AppState {
  const a = mergeWithDefaultState(primaryRaw);
  const b = mergeWithDefaultState(secondaryRaw);

  const mergedMoodMap = new Map<number, AppState['moodHistory'][number]>();
  [...a.moodHistory, ...b.moodHistory].forEach((m) => {
    if (m && m.timestamp) mergedMoodMap.set(m.timestamp, m);
  });
  const mergedMoods = Array.from(mergedMoodMap.values()).sort((x, y) => y.timestamp - x.timestamp);

  const mergedJournalMap = new Map<number, AppState['journalEntries'][number]>();
  [...a.journalEntries, ...b.journalEntries].forEach((j) => {
    if (j && j.timestamp) mergedJournalMap.set(j.timestamp, j);
  });
  const mergedJournals = Array.from(mergedJournalMap.values()).sort((x, y) => y.timestamp - x.timestamp);

  const mergedFavMap = new Map<string, AppState['favoriteAffirmations'][number]>();
  [...a.favoriteAffirmations, ...b.favoriteAffirmations].forEach((f) => {
    if (f && f.text) mergedFavMap.set(f.text, f);
  });

  const mergedRefMap = new Map<number, AppState['referralRequests'][number]>();
  [...a.referralRequests, ...b.referralRequests].forEach((r) => {
    if (r && r.timestamp) mergedRefMap.set(r.timestamp, r);
  });

  const mergedStressMap = new Map<number, AppState['stressHistory'][number]>();
  [...a.stressHistory, ...b.stressHistory].forEach((s) => {
    if (s && s.timestamp) mergedStressMap.set(s.timestamp, s);
  });
  const mergedStressHistory = Array.from(mergedStressMap.values()).sort((x, y) => y.timestamp - x.timestamp);

  const mergedFeedbackMap = new Map<number, AppState['testFeedbacks'][number]>();
  [...a.testFeedbacks, ...b.testFeedbacks].forEach((fb) => {
    if (fb && fb.timestamp) mergedFeedbackMap.set(fb.timestamp, fb);
  });
  const mergedFeedbacks = Array.from(mergedFeedbackMap.values()).sort((x, y) => y.timestamp - x.timestamp);

  const mergedDays: Record<number, ChallengeDayInfo> = {};
  for (let d = 1; d <= 21; d++) {
    const dA = a.challenge21.daysStatus[d];
    const dB = b.challenge21.daysStatus[d];
    if (dA?.status === 'completed') mergedDays[d] = dA;
    else if (dB?.status === 'completed') mergedDays[d] = dB;
    else if (dA?.status === 'skipped') mergedDays[d] = dA;
    else if (dB?.status === 'skipped') mergedDays[d] = dB;
  }

  const completedGamesSet = new Set<number>([...a.mindQuest.completedGames, ...b.mindQuest.completedGames]);
  const completedDatesSet = new Set<string>([...a.challenge21.completedDates, ...b.challenge21.completedDates]);
  const mergedNeedsSet = new Set<string>([...a.userNeeds, ...b.userNeeds]);

  const pickBetterStudentName = !isDefaultPlaceholderName(a.student.name)
    ? a.student.name
    : b.student.name;

  const pickLaterStress = (
    x: AppState['stressPre'],
    y: AppState['stressPre']
  ): AppState['stressPre'] => {
    if (!x) return y;
    if (!y) return x;
    return x.timestamp >= y.timestamp ? x : y;
  };

  return {
    student: {
      loggedIn: a.student.loggedIn || b.student.loggedIn,
      username: a.student.username || b.student.username,
      name: pickBetterStudentName || DEFAULT_STUDENT_NAME,
      studentId: '',
      year: '',
      ward: '',
      uid: a.student.uid || b.student.uid,
      authProvider: a.student.authProvider || b.student.authProvider || 'local',
      emailVerified: Boolean(a.student.emailVerified || b.student.emailVerified),
      linkedGmail: a.student.linkedGmail || b.student.linkedGmail || '',
      lastGmailSyncAt: Math.max(a.student.lastGmailSyncAt || 0, b.student.lastGmailSyncAt || 0),
    },
    points: Math.max(a.points || 0, b.points || 0),
    healingActivities: Math.max(a.healingActivities || 0, b.healingActivities || 0),
    soundEnabled: a.soundEnabled,
    pdpaConsent: {
      accepted: Boolean(a.pdpaConsent.accepted || b.pdpaConsent.accepted),
      acceptedAt: Math.max(a.pdpaConsent.acceptedAt || 0, b.pdpaConsent.acceptedAt || 0),
      version: a.pdpaConsent.version || b.pdpaConsent.version || '1.0',
    },
    userNeeds: Array.from(mergedNeedsSet),
    dailyPreTestDateKey:
      [a.dailyPreTestDateKey, b.dailyPreTestDateKey].filter(Boolean).sort().pop() || '',
    stressPre: pickLaterStress(a.stressPre, b.stressPre),
    stressPost: pickLaterStress(a.stressPost, b.stressPost),
    stressHistory: mergedStressHistory,
    testFeedbacks: mergedFeedbacks,
    moodHistory: mergedMoods,
    mindQuest: {
      completedGames: Array.from(completedGamesSet).sort((x, y) => x - y),
      activeGame: a.mindQuest.activeGame || b.mindQuest.activeGame || 1,
      score: Math.max(a.mindQuest.score || 0, b.mindQuest.score || 0),
      puthoCycles: Math.max(a.mindQuest.puthoCycles || 0, b.mindQuest.puthoCycles || 0),
      lastProudText: a.mindQuest.lastProudText || b.mindQuest.lastProudText || '',
      lastSelfCare: a.mindQuest.lastSelfCare || b.mindQuest.lastSelfCare || '',
    },
    challenge21: {
      completedDates: Array.from(completedDatesSet).sort(),
      daysStatus: mergedDays,
      selectedDay: a.challenge21.selectedDay || b.challenge21.selectedDay || 1,
      unlockedCert: a.challenge21.unlockedCert || b.challenge21.unlockedCert,
      certCompletedDate: a.challenge21.certCompletedDate || b.challenge21.certCompletedDate || '',
      cycleStartDateKey: a.challenge21.cycleStartDateKey || b.challenge21.cycleStartDateKey || getLocalDateKey(),
      weeklyQuestWeeks: normalizeWeeklyQuestWeeks([
        ...(a.challenge21.weeklyQuestWeeks || []),
        ...(b.challenge21.weeklyQuestWeeks || []),
      ]),
    },
    favoriteAffirmations: Array.from(mergedFavMap.values()),
    journalEntries: mergedJournals,
    referralRequests: Array.from(mergedRefMap.values()).sort((x, y) => y.timestamp - x.timestamp),
    lastAssessment:
      (a.lastAssessment?.timestamp || 0) >= (b.lastAssessment?.timestamp || 0)
        ? a.lastAssessment
        : b.lastAssessment,
    lastResearchAssessment: a.lastResearchAssessment || b.lastResearchAssessment,
    assessment2: {
      pre: a.assessment2.pre || b.assessment2.pre,
      post: a.assessment2.post || b.assessment2.post,
    },
    assessment3: a.assessment3 || b.assessment3,
    preferredMethod: a.preferredMethod || b.preferredMethod || '',
    preferredMethodNote: a.preferredMethodNote || b.preferredMethodNote || '',
  };
}

export async function copyToClipboardSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const tempTa = document.createElement('textarea');
    tempTa.value = text;
    tempTa.style.position = 'fixed';
    tempTa.style.left = '-9999px';
    document.body.appendChild(tempTa);
    tempTa.select();
    document.execCommand('copy');
    document.body.removeChild(tempTa);
    return true;
  } catch {
    return false;
  }
}

export function buildLineSummary(
  state: AppState,
  type: 'mood' | 'assessment' | 'assessment2' | 'assessment3' | 'all'
): string {
  const latestMood = state.moodHistory[0];
  const assess = state.lastAssessment;
  const sPre = state.stressPre;
  const sPost = state.stressPost;
  const resAssess = state.lastResearchAssessment;
  const a2Pre = state.assessment2.pre;
  const a2Post = state.assessment2.post;
  const a3 = state.assessment3;
  const { completedCount, skippedCount } = get21DayStats(state.challenge21);
  const { completedWeeksCount } = getWeeklyQuestStats(state.challenge21);

  const displayHandle = !isDefaultPlaceholderName(state.student.name)
    ? state.student.name
    : state.student.username
      ? state.student.username.split('@')[0]
      : 'ผู้ใช้งานแอปพลิเคชัน';
  const lines = [
    '💙 สรุปผลการดูแลสุขภาพจิต (Buddy Heal Jai)',
    `👤 บัญชีผู้ใช้งาน: ${displayHandle}`,
    `📅 วันที่: ${formatThaiDate(new Date())}`,
  ];

  if (type === 'mood' || type === 'all') {
    lines.push(
      latestMood
        ? `🌤️ อารมณ์ล่าสุด: ${latestMood.emoji} ${latestMood.label}${latestMood.note ? ` (“${latestMood.note}”)` : ''}`
        : '🌤️ อารมณ์ล่าสุด: ยังไม่ได้เช็กอิน'
    );
  }

  if (type === 'assessment' || type === 'all') {
    if (sPre) {
      const preLabel = sPre.tier === 'high' ? 'ระดับสูง' : sPre.tier === 'moderate' ? 'ระดับปานกลาง' : 'ระดับปกติ';
      lines.push(`🩺 ความเครียดก่อนทำกิจกรรม (Pre-test • T-PSS-10): ${sPre.score}/40 คะแนน (${preLabel})`);
    }
    if (sPost) {
      const postLabel = sPost.tier === 'high' ? 'ระดับสูง' : sPost.tier === 'moderate' ? 'ระดับปานกลาง' : 'ระดับปกติ';
      lines.push(`📊 ความเครียดหลังทำกิจกรรม (Post-test • T-PSS-10): ${sPost.score}/40 คะแนน (${postLabel})`);
      if (sPre) {
        const diff = sPost.score - sPre.score;
        lines.push(
          `📉 เปรียบเทียบ Before → After: ${diff < 0 ? `ลดลง ${Math.abs(diff)} คะแนน` : diff > 0 ? `เพิ่มขึ้น +${diff} คะแนน` : 'คงที่ (0 คะแนน)'}`
        );
      }
    } else if (assess) {
      const lvl =
        assess.safety >= 1 || assess.score >= 27
          ? 'ระดับสูง'
          : assess.score >= 14
            ? 'ระดับปานกลาง'
            : 'ระดับปกติ';
      lines.push(`🩺 ผลประเมินเครียด (T-PSS-10): ${assess.score}/40 คะแนน (${lvl})`);
    }
    if (resAssess) {
      lines.push(`🧪 ผลประเมินตามเกณฑ์งานวิจัย (5 ข้อ): ${resAssess.total}/25 คะแนน`);
    }
  }

  if (type === 'assessment2' || type === 'all') {
    if (a2Pre) {
      lines.push(`📋 แบบประเมินที่ 2 ก่อนใช้ (Pre-test): ${a2Pre.total}/60 (เฉลี่ย ${a2Pre.mean}/5.00)`);
    }
    if (a2Post) {
      lines.push(`📋 แบบประเมินที่ 2 หลังใช้ (Post-test): ${a2Post.total}/60 (เฉลี่ย ${a2Post.mean}/5.00)`);
    }
    if (a2Pre && a2Post) {
      const diff = a2Post.total - a2Pre.total;
      lines.push(`📈 ผลต่างก่อน–หลัง: ${diff >= 0 ? '+' : ''}${diff} คะแนน`);
    }
  }

  if ((type === 'assessment3' || type === 'all') && a3) {
    lines.push(`🌟 แบบประเมินที่ 3 ประสบการณ์ใช้นวัตกรรม: ${a3.total}/40 (เฉลี่ย ${a3.mean}/5.00)`);
  }

  if (type === 'all') {
    lines.push(`🧩 Mind Quest รายสัปดาห์: ${completedWeeksCount}/3 สัปดาห์ (เล่นเกมครบ ${state.mindQuest.completedGames.length}/6 เกม)`);
    lines.push(`🗓️ ภารกิจต่อเนื่อง 21 วัน: สำเร็จ ${completedCount}/21 วัน (ข้าม ${skippedCount} วัน)`);
    lines.push(`💖 คะแนนพลังใจสะสม: ${state.points} คะแนน`);
    if (state.preferredMethod) {
      lines.push(`⭐ วิธีผ่อนคลายที่ชอบมากที่สุด: ${state.preferredMethod}`);
    }
  }

  return lines.join('\n');
}

