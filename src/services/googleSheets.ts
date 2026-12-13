import {
  detectClientDeviceSummary,
  markAnonStatsEventsSynced,
  recordAnonStatsEventToCloud,
  type FirebaseBackofficeSnapshot,
} from './firebase';
import { formatThaiDateTime } from '../utils/helpers';

const VISITOR_ANON_ID_KEY = 'bhj_visitor_anon_id_v1';
let lastVisitPath = '';
let lastVisitAt = 0;

function getOrCreateVisitorAnonId(): string {
  if (typeof window === 'undefined') return 'visitor_ssr';
  try {
    const existing = window.localStorage.getItem(VISITOR_ANON_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) {
      return existing;
    }
    const created = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(VISITOR_ANON_ID_KEY, created);
    return created;
  } catch {
    return `v_${Date.now().toString(36)}`;
  }
}

function getThaiDateParts(now: Date = new Date()): {
  dateKey: string;
  weekKey: string;
  monthKey: string;
  timeTh: string;
} {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');

  const startOfYear = new Date(y, 0, 1);
  const diffDays = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);
  const weekNo = Math.max(1, Math.ceil((diffDays + startOfYear.getDay() + 1) / 7));

  return {
    dateKey: `${y}-${m}-${d}`,
    weekKey: `${y}-W${String(weekNo).padStart(2, '0')}`,
    monthKey: `${y}-${m}`,
    timeTh: `${hh}:${mm}`,
  };
}

export function trackPageVisit(pagePath: string): void {
  const now = Date.now();
  if (lastVisitPath === pagePath && now - lastVisitAt < 5000) return;
  lastVisitPath = pagePath;
  lastVisitAt = now;

  const { dateKey, weekKey, monthKey, timeTh } = getThaiDateParts(new Date(now));
  const device = detectClientDeviceSummary();

  void recordAnonStatsEventToCloud({
    anonId: getOrCreateVisitorAnonId(),
    eventType: 'visit',
    dateKey,
    weekKey,
    monthKey,
    timeTh,
    pagePath,
    deviceType: device.deviceType,
    browserType: device.browserType,
  });
}

export function trackActivityEvent(activityCategory: string, activityName: string): void {
  const now = Date.now();
  const { dateKey, weekKey, monthKey, timeTh } = getThaiDateParts(new Date(now));
  const device = detectClientDeviceSummary();

  void recordAnonStatsEventToCloud({
    anonId: getOrCreateVisitorAnonId(),
    eventType: 'activity',
    dateKey,
    weekKey,
    monthKey,
    timeTh,
    activityCategory,
    activityName,
    deviceType: device.deviceType,
    browserType: device.browserType,
  });
}

export function trackGameEvent(gameKey: string, gameName: string, gameCategory: string): void {
  const now = Date.now();
  const { dateKey, weekKey, monthKey, timeTh } = getThaiDateParts(new Date(now));
  const device = detectClientDeviceSummary();

  void recordAnonStatsEventToCloud({
    anonId: getOrCreateVisitorAnonId(),
    eventType: 'game',
    dateKey,
    weekKey,
    monthKey,
    timeTh,
    gameKey,
    gameName,
    gameCategory,
    deviceType: device.deviceType,
    browserType: device.browserType,
  });
}

export type SheetCellValue = string | number;

export interface AnalyticsSheetTab {
  key: string;
  title: string;
  description: string;
  headers: string[];
  rows: SheetCellValue[][];
}

export interface AnalyticsSummaryMetrics {
  totalUsers: number;
  gmailUsers: number;
  bcnUsers: number;
  otherEmailUsers: number;
  pdpaAcceptedCount: number;
  pdpaConsentRatePct: number;
  totalPreTests: number;
  totalPostTests: number;
  pairedPrePostCount: number;
  avgPreStress: number | null;
  avgPostStress: number | null;
  avgStressReduction: number | null;
  highRiskCount: number;
  totalMoodLogs: number;
  avgMoodBrightness: number | null;
  totalAnonEvents: number;
  totalAnonVisits: number;
  totalAnonActivities: number;
  totalAnonGames: number;
  uniqueAnonVisitors: number;
  unsyncedEventIds: string[];
  deviceBreakdown: { label: string; count: number }[];
  browserBreakdown: { label: string; count: number }[];
}

export interface MasterAnalyticsWorkbook {
  generatedAt: number;
  summary: AnalyticsSummaryMetrics;
  tabs: AnalyticsSheetTab[];
}

function fmtTs(ts: number | undefined | null): string {
  if (!ts || ts <= 0) return '-';
  return formatThaiDateTime(ts);
}

function formatStressTierTh(tier: string): string {
  if (tier === 'high') return 'ระดับสูง (ต้องดูแลเร่งด่วน)';
  if (tier === 'moderate') return 'ระดับปานกลาง';
  if (tier === 'normal') return 'ระดับปกติ';
  return '-';
}

function formatProviderTh(provider: string, email: string): string {
  if (provider === 'google' || email.toLowerCase().endsWith('@gmail.com')) {
    return 'Gmail (Google)';
  }
  if (email.toLowerCase().endsWith('@bcn.ac.th')) {
    return 'Username (@bcn.ac.th)';
  }
  return provider || 'อีเมล';
}

function formatDiffText(pre: number, post: number): string {
  if (pre < 0 || post < 0) return 'ยังไม่ครบทั้ง Pre & Post';
  const diff = pre - post;
  if (diff > 0) return `ลดลง ${diff} คะแนน (ดีขึ้น)`;
  if (diff < 0) return `เพิ่มขึ้น ${Math.abs(diff)} คะแนน`;
  return 'คงที่ (0 คะแนน)';
}

function formatA2DiffText(pre: number, post: number): string {
  if (!pre || !post) return '-';
  const diff = post - pre;
  if (diff > 0) return `เพิ่มขึ้น +${diff} คะแนน (ดีขึ้น)`;
  if (diff < 0) return `ลดลง ${Math.abs(diff)} คะแนน`;
  return 'คงที่ (0 คะแนน)';
}

export function buildMasterAnalyticsFromFirebase(
  snapshot: FirebaseBackofficeSnapshot
): MasterAnalyticsWorkbook {
  const { users, moodLogs, stressLogs, feedbackLogs, anonEvents } = {
    users: snapshot.users,
    moodLogs: snapshot.moodLogs,
    stressLogs: snapshot.stressLogs,
    feedbackLogs: snapshot.feedbacks,
    anonEvents: snapshot.anonEvents,
  };

  let gmailUsers = 0;
  let bcnUsers = 0;
  let otherEmailUsers = 0;
  let pdpaAcceptedCount = 0;
  let highRiskCount = 0;

  const preScores: number[] = [];
  const postScores: number[] = [];
  const pairedReductions: number[] = [];

  const deviceMap = new Map<string, number>();
  const browserMap = new Map<string, number>();

  for (const u of users) {
    const emailLower = u.email.toLowerCase();
    if (u.authProvider === 'google' || emailLower.endsWith('@gmail.com')) {
      gmailUsers += 1;
    } else if (emailLower.endsWith('@bcn.ac.th')) {
      bcnUsers += 1;
    } else {
      otherEmailUsers += 1;
    }

    if (u.pdpaAccepted) pdpaAcceptedCount += 1;
    if (u.lastStressTier === 'high' || u.preStressTier === 'high' || u.postStressTier === 'high') {
      highRiskCount += 1;
    }

    if (u.preStressScore >= 0) preScores.push(u.preStressScore);
    if (u.postStressScore >= 0) postScores.push(u.postStressScore);
    if (u.preStressScore >= 0 && u.postStressScore >= 0) {
      pairedReductions.push(u.preStressScore - u.postStressScore);
    }

    const dev = u.deviceType || 'ไม่ระบุอุปกรณ์';
    deviceMap.set(dev, (deviceMap.get(dev) || 0) + 1);
    const br = u.browserType || 'ไม่ระบุเบราว์เซอร์';
    browserMap.set(br, (browserMap.get(br) || 0) + 1);
  }

  for (const ev of anonEvents) {
    if (ev.deviceType && users.length === 0) {
      deviceMap.set(ev.deviceType, (deviceMap.get(ev.deviceType) || 0) + 1);
    }
    if (ev.browserType && users.length === 0) {
      browserMap.set(ev.browserType, (browserMap.get(ev.browserType) || 0) + 1);
    }
  }

  const avg = (arr: number[]): number | null =>
    arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null;

  const moodScores = moodLogs.map((m) => m.score).filter((s) => s >= 1 && s <= 5);
  const avgMoodBrightness = avg(moodScores);
  const avgPreStress = avg(preScores);
  const avgPostStress = avg(postScores);
  const avgStressReduction = avg(pairedReductions);

  const uniqueAnonSet = new Set(anonEvents.map((e) => e.anonId).filter(Boolean));
  const totalAnonVisits = anonEvents.filter((e) => e.eventType === 'visit').length;
  const totalAnonActivities = anonEvents.filter((e) => e.eventType === 'activity').length;
  const totalAnonGames = anonEvents.filter((e) => e.eventType === 'game').length;
  const unsyncedEventIds = anonEvents.filter((e) => !e.syncedToSheets).map((e) => e.id);

  const pdpaConsentRatePct =
    users.length > 0 ? Number(((pdpaAcceptedCount / users.length) * 100).toFixed(1)) : 0;

  const deviceBreakdown = Array.from(deviceMap.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);

  const browserBreakdown = Array.from(browserMap.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count);

  // Daily trend across users + anon events
  const dailyMap = new Map<
    string,
    { visits: number; activities: number; games: number; preTests: number; postTests: number; moods: number }
  >();
  const ensureDay = (k: string) => {
    if (!dailyMap.has(k)) {
      dailyMap.set(k, { visits: 0, activities: 0, games: 0, preTests: 0, postTests: 0, moods: 0 });
    }
    return dailyMap.get(k)!;
  };
  for (const ev of anonEvents) {
    if (!ev.dateKey) continue;
    const d = ensureDay(ev.dateKey);
    if (ev.eventType === 'visit') d.visits += 1;
    else if (ev.eventType === 'activity') d.activities += 1;
    else if (ev.eventType === 'game') d.games += 1;
  }
  const toLocalKey = (ts: number): string => {
    const dt = new Date(ts);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };
  for (const s of stressLogs) {
    if (!s.timestamp) continue;
    const d = ensureDay(toLocalKey(s.timestamp));
    if (s.phase === 'pre') d.preTests += 1;
    else d.postTests += 1;
  }
  for (const m of moodLogs) {
    if (!m.timestamp) continue;
    ensureDay(toLocalKey(m.timestamp)).moods += 1;
  }

  // 1. Overview Sheet
  const overviewRows: SheetCellValue[][] = [
    ['หัวข้อสรุปภาพรวม', 'จำนวน / ค่าเฉลี่ย', 'รายละเอียดเพิ่มเติม', 'อัปเดตเมื่อ'],
    ['วันที่และเวลาดึงข้อมูลจาก Firebase', fmtTs(snapshot.fetchedAt), 'ฐานข้อมูล Firestore (Live Sync)', fmtTs(snapshot.fetchedAt)],
    ['บัญชีผู้ใช้งานทั้งหมด (Firebase Users)', users.length, `Gmail: ${gmailUsers} | @bcn.ac.th: ${bcnUsers} | อื่นๆ: ${otherEmailUsers}`, 'บัญชีที่ลงทะเบียน'],
    ['ผู้ใช้งานผ่าน Gmail (Google Sign-In)', gmailUsers, users.length ? `${((gmailUsers / users.length) * 100).toFixed(1)}%` : '0%', 'ล็อกอินด้วยบัญชี Google'],
    ['ผู้ใช้งานผ่าน Username (@bcn.ac.th)', bcnUsers, users.length ? `${((bcnUsers / users.length) * 100).toFixed(1)}%` : '0%', 'ล็อกอินด้วยอีเมลวิทยาลัย'],
    ['การยินยอม PDPA & จริยธรรมการวิจัย', `${pdpaAcceptedCount} / ${users.length}`, `คิดเป็น ${pdpaConsentRatePct}%`, 'ยืนยันก่อนเข้าใช้งาน'],
    ['ผู้เยี่ยมชมแบบ Guest / ไม่ระบุตัวตน', uniqueAnonVisitorsCount(uniqueAnonSet.size), `เข้าชม ${totalAnonVisits} ครั้ง | กิจกรรม ${totalAnonActivities} | เกม ${totalAnonGames}`, 'ติดตามจาก Session'],
    ['คะแนนความเครียดก่อน (Pre-test T-PSS-10) เฉลี่ย', avgPreStress ?? '-', `จำนวนผู้ทำ Pre-test: ${preScores.length} บัญชี`, 'คะแนนเต็ม 40'],
    ['คะแนนความเครียดหลัง (Post-test T-PSS-10) เฉลี่ย', avgPostStress ?? '-', `จำนวนผู้ทำ Post-test: ${postScores.length} บัญชี`, 'คะแนนเต็ม 40'],
    ['ผลต่างความเครียด (Pre - Post) เฉลี่ย', avgStressReduction !== null ? `${avgStressReduction > 0 ? 'ลดลง ' : ''}${avgStressReduction}` : '-', `คู่ที่มีทั้ง Pre & Post: ${pairedReductions.length} บัญชี`, 'ค่าบวก = ความเครียดลดลง'],
    ['ผู้มีความเสี่ยงความเครียดระดับสูง', highRiskCount, 'รวม Pre หรือ Post ที่อยู่ระดับสูง', 'ติดตามดูแล/ส่งต่อ'],
    ['จำนวนบันทึกอารมณ์ทั้งหมด (Mood Logs)', moodLogs.length, `ระดับความสดใสเฉลี่ย: ${avgMoodBrightness ?? '-'} / 5.00`, 'บันทึกอารมณ์รายวัน'],
    ['รายงานการใช้งาน (UAT & ขอปรึกษา/ส่งต่อ)', feedbackLogs.length, 'รวมแบบประเมิน UAT และคำขอส่งต่อ', 'ข้อมูลจาก Firestore'],
    ['', '', '', ''],
    ['--- สัดส่วนอุปกรณ์ที่ใช้งาน ---', 'จำนวนบัญชี', 'สัดส่วน (%)', 'หมายเหตุ'],
    ...deviceBreakdown.map((d) => [
      d.label,
      d.count,
      users.length ? `${((d.count / users.length) * 100).toFixed(1)}%` : '-',
      'ตรวจจับจากอุปกรณ์ผู้ใช้งานจริง',
    ]),
    ['', '', '', ''],
    ['--- สัดส่วนเบราว์เซอร์ที่ใช้งาน ---', 'จำนวนบัญชี', 'สัดส่วน (%)', 'หมายเหตุ'],
    ...browserBreakdown.map((b) => [
      b.label,
      b.count,
      users.length ? `${((b.count / users.length) * 100).toFixed(1)}%` : '-',
      'เบราว์เซอร์หลัก',
    ]),
    ['', '', '', ''],
    ['--- สถิติรายวัน (14 วันล่าสุด) ---', 'เข้าชม (Visit) / กิจกรรม', 'Pre-test / Post-test', 'บันทึกอารมณ์'],
    ...Array.from(dailyMap.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 14)
      .map(([dateKey, d]) => [
        dateKey,
        `เข้าชม ${d.visits} • กิจกรรม ${d.activities} • เกม ${d.games}`,
        `Pre ${d.preTests} • Post ${d.postTests}`,
        `${d.moods} ครั้ง`,
      ]),
  ];

  const tabOverview: AnalyticsSheetTab = {
    key: 'overview',
    title: 'ภาพรวมสถิติ_Overview',
    description: 'สรุปยอดบัญชี Gmail & Username, PDPA, Pre-Post ผลต่าง, ความสดใส, และอุปกรณ์ที่ใช้',
    headers: overviewRows[0] as string[],
    rows: overviewRows.slice(1),
  };

  // 2. Users & PDPA Sheet
  const tabUsers: AnalyticsSheetTab = {
    key: 'users',
    title: 'รายชื่อบัญชีและPDPA_Users',
    description: 'รายชื่อบัญชีผู้ใช้ทั้งหมดที่ล็อกอิน ทั้ง Username (@bcn.ac.th) และ Gmail พร้อมสถานะ PDPA และอุปกรณ์',
    headers: [
      'ลำดับ',
      'ชื่อผู้ใช้งาน (Username)',
      'อีเมล / Gmail ที่ล็อกอิน',
      'ประเภทบัญชี (Provider)',
      'สถานะ PDPA',
      'วัน-เวลายินยอม PDPA',
      'อุปกรณ์ที่ใช้',
      'เบราว์เซอร์ / ระบบปฏิบัติการ',
      'คะแนนพลังใจ',
      'จำนวนกิจกรรมฮีลใจ',
      'อารมณ์ล่าสุด',
      'ความสดใสล่าสุด (1-5)',
      'ความสดใสเฉลี่ย (1-5)',
      'จำนวนบันทึกอารมณ์',
      'ระดับความเครียดล่าสุด',
      'Pre-test (T-PSS-10)',
      'Post-test (T-PSS-10)',
      'ผลต่าง (Pre - Post)',
      'Mind Quest (เกม)',
      '21-Day Challenge (วัน)',
      'วิธีผ่อนคลายที่ชอบ',
      'วันที่สมัคร/สร้างบัญชี',
      'ใช้งานล่าสุด',
      'Firebase UID',
    ],
    rows: users.map((u, idx) => [
      idx + 1,
      u.name,
      u.email || '-',
      formatProviderTh(u.authProvider, u.email),
      u.pdpaAccepted ? 'ยินยอมแล้ว' : 'ยังไม่ยินยอม',
      fmtTs(u.pdpaAcceptedAt),
      u.deviceType || '-',
      u.userAgentSummary || u.browserType || '-',
      u.points,
      u.healingActivities,
      u.latestMoodLabel || '-',
      u.latestMoodScore > 0 ? u.latestMoodScore : '-',
      u.moodAvgScore > 0 ? u.moodAvgScore : '-',
      u.moodCount,
      formatStressTierTh(u.lastStressTier),
      u.preStressScore >= 0 ? u.preStressScore : '-',
      u.postStressScore >= 0 ? u.postStressScore : '-',
      u.preStressScore >= 0 && u.postStressScore >= 0 ? u.stressDiff : '-',
      `${u.mindQuestCompletedGames.length}/6 (ด่าน ${u.mindQuestUnlockedStage})`,
      `${u.challenge21CompletedCount}/21 (ข้าม ${u.challenge21SkippedCount})`,
      u.preferredMethod || '-',
      fmtTs(u.createdAtMs),
      fmtTs(u.lastActiveAt || u.updatedAtMs),
      u.uid,
    ]),
  };

  // 3. Pre-Post Assessments & Score Differences
  const tabAssessments: AnalyticsSheetTab = {
    key: 'assessments',
    title: 'ผลประเมินPre_Post_Assessments',
    description: 'เปรียบเทียบวันเวลา คะแนน และผลต่าง Pre-test กับ Post-test ของผู้ใช้แต่ละคน',
    headers: [
      'ลำดับ',
      'ชื่อผู้ใช้งาน (Username)',
      'อีเมล / Gmail',
      'ประเภทบัญชี',
      'วัน-เวลา Pre-test (T-PSS-10)',
      'คะแนน Pre-test (/40)',
      'ระดับเครียด Pre-test',
      'วัน-เวลา Post-test (T-PSS-10)',
      'คะแนน Post-test (/40)',
      'ระดับเครียด Post-test',
      'ผลต่างความเครียด (Pre - Post)',
      'การแปลผลเปลี่ยนแปลง (T-PSS-10)',
      'แบบประเมินที่ 2 ก่อน (/60)',
      'แบบประเมินที่ 2 หลัง (/60)',
      'ผลต่างแบบประเมิน 2 (Post - Pre)',
      'แบบประเมินที่ 3 ประสบการณ์ (/40)',
      'คะแนนวิจัย 5 ข้อ (/25)',
      'สิ่งที่ต้องการให้ดูแลใจ',
    ],
    rows: users.map((u, idx) => [
      idx + 1,
      u.name,
      u.email || '-',
      formatProviderTh(u.authProvider, u.email),
      fmtTs(u.preStressAt),
      u.preStressScore >= 0 ? u.preStressScore : '-',
      formatStressTierTh(u.preStressTier),
      fmtTs(u.postStressAt),
      u.postStressScore >= 0 ? u.postStressScore : '-',
      formatStressTierTh(u.postStressTier),
      u.preStressScore >= 0 && u.postStressScore >= 0 ? u.stressDiff : '-',
      formatDiffText(u.preStressScore, u.postStressScore),
      u.a2PreTotal > 0 ? u.a2PreTotal : '-',
      u.a2PostTotal > 0 ? u.a2PostTotal : '-',
      u.a2PreTotal > 0 && u.a2PostTotal > 0 ? u.a2PostTotal - u.a2PreTotal : '-',
      u.a3Total > 0 ? u.a3Total : '-',
      u.researchTotal > 0 ? u.researchTotal : '-',
      u.userNeeds.length > 0 ? u.userNeeds.join(', ') : formatA2DiffText(u.a2PreTotal, u.a2PostTotal),
    ]),
  };

  // 4. Mood Logs & Brightness
  const tabMoods: AnalyticsSheetTab = {
    key: 'moods',
    title: 'บันทึกอารมณ์_Moods',
    description: 'บันทึกอารมณ์รายวัน อีโมจิ ระดับความสดใส (1-5) แท็ก และบันทึกเพิ่มเติมของทุกคน',
    headers: [
      'ลำดับ',
      'วัน-เวลาบันทึกอารมณ์',
      'ชื่อผู้ใช้งาน (Username)',
      'อีเมล / Gmail',
      'ประเภทบัญชี',
      'อีโมจิ',
      'สถานะอารมณ์',
      'ระดับความสดใส (1-5)',
      'แท็กสถานการณ์',
      'บันทึกเพิ่มเติม',
    ],
    rows: moodLogs.map((m, idx) => [
      idx + 1,
      fmtTs(m.timestamp),
      m.userName,
      m.userEmail || '-',
      formatProviderTh(m.authProvider, m.userEmail),
      m.emoji,
      m.label,
      m.score,
      m.tags.length > 0 ? m.tags.join(', ') : '-',
      m.note || '-',
    ]),
  };

  // 5. Chronological Stress Logs
  const tabStressLogs: AnalyticsSheetTab = {
    key: 'stressLogs',
    title: 'ประวัติทดสอบรายครั้ง_StressLogs',
    description: 'ประวัติการทำแบบทดสอบความเครียด T-PSS-10 รายครั้ง (Pre-test & Post-test)',
    headers: [
      'ลำดับ',
      'วัน-เวลาทำแบบทดสอบ',
      'ชื่อผู้ใช้งาน (Username)',
      'อีเมล / Gmail',
      'ประเภทบัญชี',
      'ระยะการทดสอบ',
      'คะแนน T-PSS-10 (/40)',
      'คะแนนคัดกรองความปลอดภัย (0-2)',
      'ระดับความเครียด',
      'ความต้องการดูแลใจ',
      'คำตอบ 10 ข้อ',
    ],
    rows: stressLogs.map((s, idx) => [
      idx + 1,
      fmtTs(s.timestamp),
      s.userName,
      s.userEmail || '-',
      formatProviderTh(s.authProvider, s.userEmail),
      s.phase === 'pre' ? 'Pre-test (ก่อนทำกิจกรรม)' : 'Post-test (หลังทำกิจกรรม)',
      s.score,
      s.safety,
      formatStressTierTh(s.tier),
      s.needs.length > 0 ? s.needs.join(', ') : '-',
      s.answers.length > 0 ? s.answers.join(', ') : '-',
    ]),
  };

  // 6. Visits & Device Telemetry
  const tabVisits: AnalyticsSheetTab = {
    key: 'visits',
    title: 'การใช้งานและอุปกรณ์_Visits',
    description: 'สถิติการเข้าชมหน้าเว็บ กิจกรรม เกม และอุปกรณ์ที่ใช้ (รวม Guest ที่ยังไม่ล็อกอิน)',
    headers: [
      'ลำดับ',
      'วันที่ (Date Key)',
      'เวลา (ไทย)',
      'วัน-เวลาในระบบ',
      'รหัสผู้เยี่ยมชม (Visitor ID)',
      'ประเภทเหตุการณ์',
      'หน้าเว็บ / ชื่อกิจกรรม / ชื่อเกม',
      'หมวดหมู่',
      'อุปกรณ์ที่ใช้',
      'เบราว์เซอร์',
      'สัปดาห์ / เดือน',
      'ซิงค์ Google Sheets',
    ],
    rows: anonEvents.map((ev, idx) => [
      idx + 1,
      ev.dateKey || '-',
      ev.timeTh || '-',
      fmtTs(ev.createdAtMs),
      ev.anonId,
      ev.eventType === 'visit' ? 'เข้าชมหน้าเว็บ' : ev.eventType === 'activity' ? 'ทำกิจกรรม' : 'เล่นเกมฮีลใจ',
      ev.pagePath || ev.activityName || ev.gameName || '-',
      ev.activityCategory || ev.gameCategory || ev.gameKey || '-',
      ev.deviceType || '-',
      ev.browserType || '-',
      `${ev.weekKey || '-'} / ${ev.monthKey || '-'}`,
      ev.syncedToSheets ? 'ซิงค์แล้ว' : 'รออัปเดต',
    ]),
  };

  // 7. UAT & Referral Feedbacks
  const tabFeedback: AnalyticsSheetTab = {
    key: 'feedback',
    title: 'ประเมินUATและส่งต่อ_Feedback',
    description: 'ผลประเมินการใช้งานจริง (UAT) และประวัติคำขอส่งต่อดูแลใจรายบุคคล',
    headers: [
      'ลำดับ',
      'วัน-เวลา',
      'ประเภทข้อมูล',
      'ชื่อผู้ใช้งาน (Username)',
      'อีเมล / Gmail',
      'บทบาท / ช่องทางที่ขอรับบริการ',
      'คะแนนความพึงพอใจ / ความเร่งด่วน',
      'หมวดหมู่ / ปัญหา',
      'ข้อเสนอแนะ / รายละเอียด',
      'อุปกรณ์ที่ใช้ทดสอบ',
    ],
    rows: feedbackLogs.map((f, idx) => [
      idx + 1,
      fmtTs(f.timestamp),
      f.type === 'uat_feedback' ? 'ประเมินการใช้งาน UAT' : 'คำขอปรึกษา/ส่งต่อ',
      f.userName,
      f.userEmail || '-',
      f.roleOrChannel || '-',
      f.scoreOrUrgency || '-',
      f.issueType || '-',
      f.commentOrNote || '-',
      f.deviceInfo || '-',
    ]),
  };

  return {
    generatedAt: snapshot.fetchedAt,
    summary: {
      totalUsers: users.length,
      gmailUsers,
      bcnUsers,
      otherEmailUsers,
      pdpaAcceptedCount,
      pdpaConsentRatePct,
      totalPreTests: preScores.length,
      totalPostTests: postScores.length,
      pairedPrePostCount: pairedReductions.length,
      avgPreStress,
      avgPostStress,
      avgStressReduction,
      highRiskCount,
      totalMoodLogs: moodLogs.length,
      avgMoodBrightness,
      totalAnonEvents: anonEvents.length,
      totalAnonVisits,
      totalAnonActivities,
      totalAnonGames,
      uniqueAnonVisitors: uniqueAnonSet.size,
      unsyncedEventIds,
      deviceBreakdown,
      browserBreakdown,
    },
    tabs: [
      tabOverview,
      tabUsers,
      tabAssessments,
      tabMoods,
      tabStressLogs,
      tabVisits,
      tabFeedback,
    ],
  };
}

function uniqueAnonVisitorsCount(n: number): number {
  return n;
}

// ==========================================
// GOOGLE SHEETS REST API v4 INTEGRATION
// ==========================================

export function parseSpreadsheetIdFromInput(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9_-]{15,120}$/.test(trimmed)) return trimmed;
  return '';
}

async function googleSheetsFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    const apiErr =
      typeof parsed === 'object' &&
      parsed !== null &&
      'error' in parsed &&
      typeof (parsed as { error?: { message?: string; status?: string } }).error?.message === 'string'
        ? (parsed as { error: { message: string } }).error.message
        : `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) {
      throw new Error(`TOKEN_EXPIRED_OR_DENIED:${apiErr}`);
    }
    throw new Error(`Google Sheets API Error: ${apiErr}`);
  }
  return parsed as T;
}

function buildFormattingRequests(
  sheetMetaList: { sheetId: number; title: string; colCount: number }[]
): unknown[] {
  const requests: unknown[] = [];
  for (const meta of sheetMetaList) {
    requests.push({
      repeatCell: {
        range: {
          sheetId: meta.sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: meta.colCount,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.08, green: 0.36, blue: 0.56 },
            horizontalAlignment: 'CENTER',
            verticalAlignment: 'MIDDLE',
            wrapStrategy: 'WRAP',
            textFormat: {
              foregroundColor: { red: 1, green: 1, blue: 1 },
              fontSize: 10,
              bold: true,
            },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)',
      },
    });
    requests.push({
      updateSheetProperties: {
        properties: {
          sheetId: meta.sheetId,
          gridProperties: {
            frozenRowCount: 1,
          },
        },
        fields: 'gridProperties.frozenRowCount',
      },
    });
    requests.push({
      autoResizeDimensions: {
        dimensions: {
          sheetId: meta.sheetId,
          dimension: 'COLUMNS',
          startIndex: 0,
          endIndex: meta.colCount,
        },
      },
    });
  }
  return requests;
}

function formatValuesForTab(tab: AnalyticsSheetTab): SheetCellValue[][] {
  if (tab.rows.length === 0) {
    return [tab.headers, ['ยังไม่มีข้อมูลในหมวดหมู่นี้']];
  }
  return [tab.headers, ...tab.rows];
}

export async function createMasterAnalyticsSpreadsheet(
  accessToken: string,
  title: string,
  workbook: MasterAnalyticsWorkbook
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; title: string }> {
  const cleanTitle = title.trim() || `Buddy Heal Jai - สถิติงานวิจัย (${formatThaiDateTime(Date.now())})`;

  const createPayload = {
    properties: {
      title: cleanTitle,
      locale: 'th_TH',
    },
    sheets: workbook.tabs.map((tab, index) => ({
      properties: {
        sheetId: index + 1,
        title: tab.title,
        index,
        gridProperties: {
          frozenRowCount: 1,
          rowCount: Math.max(50, tab.rows.length + 20),
          columnCount: Math.max(10, tab.headers.length + 2),
        },
      },
    })),
  };

  const created = await googleSheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify(createPayload),
  });

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetUrl =
    created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

  const valueData = workbook.tabs.map((tab) => ({
    range: `'${tab.title}'!A1`,
    majorDimension: 'ROWS',
    values: formatValuesForTab(tab),
  }));

  await googleSheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueData,
      }),
    }
  );

  const sheetMetaList = (created.sheets || [])
    .map((s) => {
      const sheetId = s.properties?.sheetId ?? 0;
      const sheetTitle = s.properties?.title || '';
      const tab = workbook.tabs.find((t) => t.title === sheetTitle);
      return {
        sheetId,
        title: sheetTitle,
        colCount: tab?.headers.length || 10,
      };
    })
    .filter((m) => m.sheetId >= 0);

  if (sheetMetaList.length > 0) {
    await googleSheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: buildFormattingRequests(sheetMetaList),
        }),
      }
    ).catch((err) => console.warn('Optional sheet formatting warning:', err));
  }

  if (workbook.summary.unsyncedEventIds.length > 0) {
    void markAnonStatsEventsSynced(workbook.summary.unsyncedEventIds);
  }

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: created.properties?.title || cleanTitle,
  };
}

export async function updateExistingAnalyticsSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  workbook: MasterAnalyticsWorkbook
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; updatedCells: number; title: string }> {
  const meta = await googleSheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title))`,
    accessToken,
    { method: 'GET' }
  );

  const existingTitles = new Set((meta.sheets || []).map((s) => s.properties?.title || ''));
  const missingTabs = workbook.tabs.filter((t) => !existingTitles.has(t.title));

  if (missingTabs.length > 0) {
    const addRes = await googleSheetsFetch<{
      replies?: { addSheet?: { properties?: { sheetId?: number; title?: string } } }[];
    }>(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((t) => ({
          addSheet: {
            properties: {
              title: t.title,
              gridProperties: {
                frozenRowCount: 1,
                rowCount: Math.max(50, t.rows.length + 20),
                columnCount: Math.max(10, t.headers.length + 2),
              },
            },
          },
        })),
      }),
    });
    (addRes.replies || []).forEach((r) => {
      if (r.addSheet?.properties) {
        meta.sheets = [...(meta.sheets || []), { properties: r.addSheet.properties }];
      }
    });
  }

  // Clear existing contents across target tabs first so stale rows never linger
  await googleSheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: workbook.tabs.map((tab) => `'${tab.title}'!A:Z`),
      }),
    }
  );

  const batchRes = await googleSheetsFetch<{
    totalUpdatedCells?: number;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: workbook.tabs.map((tab) => ({
          range: `'${tab.title}'!A1`,
          majorDimension: 'ROWS',
          values: formatValuesForTab(tab),
        })),
      }),
    }
  );

  const sheetMetaList = (meta.sheets || [])
    .map((s) => {
      const sheetId = s.properties?.sheetId;
      const title = s.properties?.title || '';
      const tab = workbook.tabs.find((t) => t.title === title);
      if (sheetId === undefined || !tab) return null;
      return { sheetId, title, colCount: tab.headers.length };
    })
    .filter((m): m is { sheetId: number; title: string; colCount: number } => m !== null);

  if (sheetMetaList.length > 0) {
    await googleSheetsFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: buildFormattingRequests(sheetMetaList),
        }),
      }
    ).catch((err) => console.warn('Optional sheet formatting warning:', err));
  }

  if (workbook.summary.unsyncedEventIds.length > 0) {
    void markAnonStatsEventsSynced(workbook.summary.unsyncedEventIds);
  }

  return {
    spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    updatedCells: batchRes.totalUpdatedCells || 0,
    title: meta.properties?.title || 'Buddy Heal Jai - Backoffice Analytics',
  };
}

function escapeCsvCell(val: SheetCellValue): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function downloadWorkbookTabAsCsv(tab: AnalyticsSheetTab, prefix = 'buddy_heal_jai'): void {
  const lines = [
    tab.headers.map(escapeCsvCell).join(','),
    ...tab.rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const csvContent = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${prefix}_${tab.key}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function formatTabAsTsv(tab: AnalyticsSheetTab): string {
  const sanitize = (v: SheetCellValue) => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  return [
    tab.headers.map(sanitize).join('\t'),
    ...tab.rows.map((r) => r.map(sanitize).join('\t')),
  ].join('\n');
}
