import {
  clearWorkspaceSheetsAccessToken,
  loadPublicAnalyticsConfig,
  markAnonStatsEventsSynced,
  recordAnonStatsEventToCloud,
  type AnonStatsEventRecord,
} from './firebase';

export interface LiveTrendPoint {
  periodKey: string;
  totalVisits: number;
  uniqueVisitors: number;
  newUsers: number;
  returningUsers: number;
  activitiesCount: number;
  challenge21Completions: number;
  gamesPlayed: number;
  updatedAt: string;
}

export interface LiveGameStat {
  gameKey: string;
  gameName: string;
  category: string;
  playCount: number;
  lastPlayedDate: string;
}

export interface LiveActivityCategoryStat {
  category: string;
  count: number;
}

export interface LiveVisitorRow {
  dateKey: string;
  timeTh: string;
  pagePath: string;
  deviceType: string;
  browserType: string;
}

export interface LiveActivityDetailStat {
  category: string;
  name: string;
  count: number;
  lastUpdated: string;
}

export interface LiveBreakdownItem {
  label: string;
  count: number;
}

export interface StressTierBreakdown {
  preNormal: number;
  preModerate: number;
  preHigh: number;
  postNormal: number;
  postModerate: number;
  postHigh: number;
}

export interface LiveSheetsDashboardData {
  ok: boolean;
  spreadsheetUrl: string;
  spreadsheetId: string;
  title: string;
  generatedAt: string;
  kpis: {
    totalVisits: number;
    uniqueUsers: number;
    newUsers: number;
    returningUsers: number;
    todayVisitors: number;
    todayVisits: number;
    weekVisitors: number;
    weekVisits: number;
    monthVisitors: number;
    monthVisits: number;
    totalActivities: number;
    totalPageViews: number;
    challenge21DailyLogs: number;
    challenge21Completions: number;
    weeklyQuestCompletions: number;
    totalGamePlays: number;
    referralCount: number;
    uatCount: number;
  };
  gameStats: LiveGameStat[];
  activityByCategory: LiveActivityCategoryStat[];
  activityDetails?: LiveActivityDetailStat[];
  pageViewStats?: LiveBreakdownItem[];
  entryModeStats?: LiveBreakdownItem[];
  preferredMethodStats?: LiveBreakdownItem[];
  deviceStats?: LiveBreakdownItem[];
  browserStats?: LiveBreakdownItem[];
  moodBreakdown?: LiveBreakdownItem[];
  stressTierBreakdown?: StressTierBreakdown;
  recentVisitors: LiveVisitorRow[];
  dailyTrends: LiveTrendPoint[];
  weeklyTrends: LiveTrendPoint[];
  monthlyTrends: LiveTrendPoint[];
}

const ANON_VISITOR_STORAGE_KEY = 'bhj_anon_visitor_v1';
const VISIT_SESSION_FLAG_KEY = 'bhj_visit_logged_session_v1';
let memoryAnonVisitorId: string | null = null;
let memoryVisitLogged = false;
let cachedEndpointUrl: string | null = null;
let endpointFetchedAt = 0;

export function isValidAppsScriptUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 300) return false;
  try {
    const u = new URL(trimmed);
    return (
      u.protocol === 'https:' &&
      u.hostname === 'script.google.com' &&
      /^\/macros\/s\/[a-zA-Z0-9_-]{10,160}\/exec$/.test(u.pathname) &&
      !u.search &&
      !u.hash
    );
  } catch {
    return false;
  }
}

export function isSafeGoogleSheetsUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 300) return false;
  return /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]{10,120}/.test(trimmed);
}

export function extractSpreadsheetIdFromUrl(url: string): string {
  const match = url.trim().match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,120})/);
  return match ? match[1] : '';
}

export function getOrCreateAnonVisitorId(): string {
  if (memoryAnonVisitorId) return memoryAnonVisitorId;
  if (typeof window === 'undefined') {
    memoryAnonVisitorId = `v_srv_${Math.random().toString(36).slice(2, 12)}`;
    return memoryAnonVisitorId;
  }

  try {
    const existing = window.localStorage.getItem(ANON_VISITOR_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      memoryAnonVisitorId = existing;
      return existing;
    }
  } catch {
    // Safari private mode / restricted storage fallback
  }

  const randomHex =
    typeof window.crypto?.randomUUID === 'function'
      ? window.crypto.randomUUID().replace(/-/g, '').slice(0, 18)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const generated = `v_${randomHex}`;
  memoryAnonVisitorId = generated;

  try {
    window.localStorage.setItem(ANON_VISITOR_STORAGE_KEY, generated);
  } catch {
    // Ignore storage restriction
  }
  return generated;
}

function detectDeviceType(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone / iOS';
  if (/Android/i.test(ua)) return 'Android';
  if (/Mobile/i.test(ua)) return 'Mobile';
  return 'Desktop';
}

function detectBrowserType(): string {
  if (typeof navigator === 'undefined') return 'Unknown';
  const ua = navigator.userAgent || '';
  if (/Line\//i.test(ua)) return 'LINE In-App';
  if (/Edg/i.test(ua)) return 'Edge';
  if (/CriOS|Chrome/i.test(ua)) return 'Chrome';
  if (/Safari/i.test(ua)) return 'Safari';
  if (/Firefox/i.test(ua)) return 'Firefox';
  return 'Other';
}

function getBangkokClockParts(date = new Date()): {
  dateKey: string;
  weekKey: string;
  monthKey: string;
  timeTh: string;
} {
  const bkk = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const y = bkk.getUTCFullYear();
  const m = String(bkk.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bkk.getUTCDate()).padStart(2, '0');
  const hh = String(bkk.getUTCHours()).padStart(2, '0');
  const mm = String(bkk.getUTCMinutes()).padStart(2, '0');
  const ss = String(bkk.getUTCSeconds()).padStart(2, '0');

  const utcForWeek = new Date(Date.UTC(y, bkk.getUTCMonth(), bkk.getUTCDate()));
  const dayNum = utcForWeek.getUTCDay() || 7;
  utcForWeek.setUTCDate(utcForWeek.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcForWeek.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utcForWeek.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);

  return {
    dateKey: `${y}-${m}-${d}`,
    weekKey: `${utcForWeek.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`,
    monthKey: `${y}-${m}`,
    timeTh: `${hh}:${mm}:${ss}`,
  };
}

export function clearCachedAnalyticsEndpoint(): void {
  cachedEndpointUrl = null;
  endpointFetchedAt = 0;
}

async function resolveAppsScriptUrl(): Promise<string | null> {
  const now = Date.now();
  if (cachedEndpointUrl && now - endpointFetchedAt < 5 * 60 * 1000) {
    return cachedEndpointUrl;
  }

  const cloudCfg = await loadPublicAnalyticsConfig();
  if (cloudCfg?.appsScriptUrl && isValidAppsScriptUrl(cloudCfg.appsScriptUrl)) {
    cachedEndpointUrl = cloudCfg.appsScriptUrl.trim();
    endpointFetchedAt = now;
    return cachedEndpointUrl;
  }

  const envUrl = import.meta.env?.VITE_APPS_SCRIPT_URL;
  if (typeof envUrl === 'string' && isValidAppsScriptUrl(envUrl)) {
    cachedEndpointUrl = envUrl.trim();
    endpointFetchedAt = now;
    return cachedEndpointUrl;
  }

  return null;
}

async function dispatchAnalyticsEvent(
  payload: Record<string, unknown>,
  cloudEvent: Omit<AnonStatsEventRecord, 'id' | 'syncedToSheets'>
): Promise<void> {
  try {
    await recordAnonStatsEventToCloud(cloudEvent);
  } catch {
    // Never disrupt regular user experience if offline
  }

  const url = await resolveAppsScriptUrl();
  if (url) {
    try {
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify(payload),
        keepalive: true,
      });
    } catch {
      // Optional mirror only
    }
  }
}

export async function trackPageVisit(pagePath?: string): Promise<void> {
  if (memoryVisitLogged) return;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage.getItem(VISIT_SESSION_FLAG_KEY) === '1') {
      memoryVisitLogged = true;
      return;
    }
  } catch {
    // Ignore storage restrictions
  }

  memoryVisitLogged = true;
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(VISIT_SESSION_FLAG_KEY, '1');
    }
  } catch {
    // Ignore storage restrictions
  }

  const anonId = getOrCreateAnonVisitorId();
  const cleanPath = (pagePath || (typeof window !== 'undefined' ? window.location.pathname : '/')).slice(0, 120);
  const deviceType = detectDeviceType();
  const browserType = detectBrowserType();
  const clock = getBangkokClockParts();

  await dispatchAnalyticsEvent(
    {
      action: 'track',
      eventType: 'visit',
      anonId,
      pagePath: cleanPath,
      deviceType,
      browserType,
    },
    {
      anonId,
      eventType: 'visit',
      dateKey: clock.dateKey,
      weekKey: clock.weekKey,
      monthKey: clock.monthKey,
      timeTh: clock.timeTh,
      pagePath: cleanPath,
      deviceType,
      browserType,
    }
  );
}

export async function trackActivityEvent(
  activityCategory:
    | 'mood_checkin'
    | 'healing_activity'
    | 'journal'
    | 'affirmation'
    | 'challenge_21day'
    | 'challenge_21_skip'
    | 'weekly_quest'
    | 'challenge_21_complete'
    | 'pre_test'
    | 'post_test'
    | 'research_assessment'
    | 'page_view'
    | 'entry_mode'
    | 'referral'
    | 'preferred_method'
    | 'uat_feedback'
    | 'buddy_interaction'
    | 'breathing_cycle',
  activityName: string
): Promise<void> {
  const anonId = getOrCreateAnonVisitorId();
  const cleanName = activityName.slice(0, 120);
  const clock = getBangkokClockParts();

  await dispatchAnalyticsEvent(
    {
      action: 'track',
      eventType: 'activity',
      anonId,
      activityCategory,
      activityName: cleanName,
    },
    {
      anonId,
      eventType: 'activity',
      dateKey: clock.dateKey,
      weekKey: clock.weekKey,
      monthKey: clock.monthKey,
      timeTh: clock.timeTh,
      activityCategory,
      activityName: cleanName,
    }
  );
}

export async function trackGameEvent(
  gameKey: string,
  gameName: string,
  gameCategory: 'Relaxing Game' | 'Mind Quest'
): Promise<void> {
  const anonId = getOrCreateAnonVisitorId();
  const cleanKey = gameKey.slice(0, 60);
  const cleanName = gameName.slice(0, 120);
  const clock = getBangkokClockParts();

  await dispatchAnalyticsEvent(
    {
      action: 'track',
      eventType: 'game',
      anonId,
      gameKey: cleanKey,
      gameName: cleanName,
      gameCategory,
    },
    {
      anonId,
      eventType: 'game',
      dateKey: clock.dateKey,
      weekKey: clock.weekKey,
      monthKey: clock.monthKey,
      timeTh: clock.timeTh,
      gameKey: cleanKey,
      gameName: cleanName,
      gameCategory,
    }
  );
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('REQUEST_TIMEOUT');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function pingAppsScriptConnection(appsScriptUrl: string): Promise<{
  ok: boolean;
  spreadsheetUrl?: string;
  spreadsheetId?: string;
  title?: string;
  error?: string;
}> {
  const cleanUrl = appsScriptUrl.trim();
  if (!isValidAppsScriptUrl(cleanUrl)) {
    throw new Error(
      'URL ไม่ถูกต้อง กรุณาใส่ Web App URL จาก Google Apps Script ที่ขึ้นต้นด้วย https://script.google.com/macros/s/ และลงท้ายด้วย /exec'
    );
  }

  let postRes: Response;
  try {
    postRes = await fetchWithTimeout(
      cleanUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'ping' }),
      },
      12000
    );
  } catch (err) {
    if (err instanceof Error && err.message === 'REQUEST_TIMEOUT') {
      throw new Error('เชื่อมต่อ Google Apps Script ใช้เวลานานเกินไป กรุณาตรวจสอบว่า Deploy เป็น Anyone แล้ว');
    }
    throw err;
  }

  if (!postRes.ok) {
    throw new Error(`Google Apps Script ตอบกลับสถานะ HTTP ${postRes.status}`);
  }
  const data = (await postRes.json()) as {
    ok?: boolean;
    spreadsheetUrl?: string;
    spreadsheetId?: string;
    title?: string;
    error?: string;
  };
  if (!data.ok) {
    throw new Error(data.error || 'Apps Script ปฏิเสธการเชื่อมต่อ');
  }
  return {
    ok: true,
    spreadsheetUrl: data.spreadsheetUrl,
    spreadsheetId: data.spreadsheetId,
    title: data.title,
  };
}

export async function syncPendingEventsViaAppsScript(
  appsScriptUrl: string,
  events: AnonStatsEventRecord[]
): Promise<number> {
  if (!events.length || !isValidAppsScriptUrl(appsScriptUrl)) return 0;
  const cleanUrl = appsScriptUrl.trim();

  let totalSynced = 0;
  for (let i = 0; i < events.length; i += 60) {
    const chunk = events.slice(i, i + 60);
    const res = await fetchWithTimeout(
      cleanUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'sync_batch',
          events: chunk.map((e) => ({
            anonId: e.anonId,
            eventType: e.eventType,
            dateKey: e.dateKey,
            weekKey: e.weekKey,
            monthKey: e.monthKey,
            timeTh: e.timeTh,
            pagePath: e.pagePath,
            deviceType: e.deviceType,
            browserType: e.browserType,
            activityCategory: e.activityCategory,
            activityName: e.activityName,
            gameKey: e.gameKey,
            gameName: e.gameName,
            gameCategory: e.gameCategory,
          })),
        }),
      },
      15000
    );

    if (!res.ok) {
      throw new Error(`ซิงค์ข้อมูลเข้า Google Sheets ไม่สำเร็จ (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!data.ok) {
      throw new Error(data.error || 'Google Apps Script ปฏิเสธการซิงค์ข้อมูล');
    }

    await markAnonStatsEventsSynced(chunk.map((e) => e.id));
    totalSynced += chunk.length;
  }

  return totalSynced;
}

export async function fetchLiveDashboardFromSheets(
  appsScriptUrl: string
): Promise<LiveSheetsDashboardData> {
  const cleanUrl = appsScriptUrl.trim();
  if (!isValidAppsScriptUrl(cleanUrl)) {
    throw new Error('ยังไม่ได้ตั้งค่า Google Apps Script Web App URL ที่ถูกต้อง');
  }

  const endpoint = `${cleanUrl}?action=dashboard&_ts=${Date.now()}`;
  const res = await fetchWithTimeout(endpoint, { method: 'GET' }, 10000);
  if (!res.ok) {
    throw new Error(`ไม่สามารถดึงข้อมูลจาก Google Sheets ได้ (HTTP ${res.status})`);
  }

  const data = (await res.json()) as LiveSheetsDashboardData & { error?: string };
  if (!data.ok) {
    throw new Error(data.error || 'Google Apps Script ส่งข้อมูลกลับมาไม่สำเร็จ');
  }
  return data;
}

export function buildDashboardDataFromAnonEvents(
  events: AnonStatsEventRecord[],
  spreadsheetUrl = '',
  title = 'Buddy Heal Jai Live Analytics (Cloud Database)'
): LiveSheetsDashboardData {
  const nowClock = getBangkokClockParts();
  const todayKey = nowClock.dateKey;
  const weekKey = nowClock.weekKey;
  const monthKey = nowClock.monthKey;

  // Sort chronologically (oldest first) so new vs returning users are computed accurately
  const chronological = [...events].sort((a, b) => {
    const ka = `${a.dateKey} ${a.timeTh}`;
    const kb = `${b.dateKey} ${b.timeTh}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  type UserAgg = {
    firstDate: string;
    dates: Set<string>;
    visitCount: number;
  };
  const userMap = new Map<string, UserAgg>();

  type PeriodAgg = {
    periodKey: string;
    totalVisits: number;
    uniqueSet: Set<string>;
    newSet: Set<string>;
    returningSet: Set<string>;
    activitiesCount: number;
    challenge21Completions: number;
    gamesPlayed: number;
    updatedAt: string;
  };

  const getOrCreatePeriod = (map: Map<string, PeriodAgg>, key: string): PeriodAgg => {
    let p = map.get(key);
    if (!p) {
      p = {
        periodKey: key,
        totalVisits: 0,
        uniqueSet: new Set<string>(),
        newSet: new Set<string>(),
        returningSet: new Set<string>(),
        activitiesCount: 0,
        challenge21Completions: 0,
        gamesPlayed: 0,
        updatedAt: '',
      };
      map.set(key, p);
    }
    return p;
  };

  const dailyMap = new Map<string, PeriodAgg>();
  const weeklyMap = new Map<string, PeriodAgg>();
  const monthlyMap = new Map<string, PeriodAgg>();
  const gameMap = new Map<string, LiveGameStat>();
  const activityCategoryMap = new Map<string, number>();
  const activityDetailMap = new Map<string, LiveActivityDetailStat>();
  const deviceMap = new Map<string, number>();
  const browserMap = new Map<string, number>();
  const moodMap = new Map<string, number>();
  const pageViewMap = new Map<string, number>();
  const entryModeMap = new Map<string, number>();
  const preferredMethodMap = new Map<string, number>();
  const stressTierBreakdown: StressTierBreakdown = {
    preNormal: 0,
    preModerate: 0,
    preHigh: 0,
    postNormal: 0,
    postModerate: 0,
    postHigh: 0,
  };

  let totalVisits = 0;
  let totalActivities = 0;
  let totalPageViews = 0;
  let challenge21DailyLogs = 0;
  let challenge21Completions = 0;
  let weeklyQuestCompletions = 0;
  let totalGamePlays = 0;
  let referralCount = 0;
  let uatCount = 0;
  const recentVisitors: LiveVisitorRow[] = [];

  for (const ev of chronological) {
    const anonId = ev.anonId || 'anon';
    const dKey = ev.dateKey || todayKey;
    const wKey = ev.weekKey || weekKey;
    const mKey = ev.monthKey || monthKey;
    const stamp = `${dKey} ${ev.timeTh || ''}`.trim();

    let uAgg = userMap.get(anonId);
    const seenBefore = Boolean(uAgg);
    if (!uAgg) {
      uAgg = { firstDate: dKey, dates: new Set([dKey]), visitCount: 0 };
      userMap.set(anonId, uAgg);
    } else {
      uAgg.dates.add(dKey);
    }

    const daily = getOrCreatePeriod(dailyMap, dKey);
    const weekly = getOrCreatePeriod(weeklyMap, wKey);
    const monthly = getOrCreatePeriod(monthlyMap, mKey);
    daily.updatedAt = stamp;
    weekly.updatedAt = stamp;
    monthly.updatedAt = stamp;

    if (ev.eventType === 'visit') {
      totalVisits++;
      uAgg.visitCount++;
      const dev = ev.deviceType || 'Unknown';
      const brw = ev.browserType || 'Unknown';
      deviceMap.set(dev, (deviceMap.get(dev) || 0) + 1);
      browserMap.set(brw, (browserMap.get(brw) || 0) + 1);

      for (const p of [daily, weekly, monthly]) {
        p.totalVisits++;
        p.uniqueSet.add(anonId);
        if (seenBefore && uAgg.visitCount > 1) {
          p.returningSet.add(anonId);
        } else {
          p.newSet.add(anonId);
        }
      }

      recentVisitors.push({
        dateKey: dKey,
        timeTh: ev.timeTh || '',
        pagePath: ev.pagePath || '/',
        deviceType: dev,
        browserType: brw,
      });
    } else if (ev.eventType === 'activity') {
      const cat = ev.activityCategory || 'general';
      const actName = ev.activityName || 'กิจกรรมดูแลใจ';

      if (cat === 'page_view') {
        totalPageViews++;
        pageViewMap.set(actName, (pageViewMap.get(actName) || 0) + 1);
        continue;
      }

      if (cat === 'entry_mode') {
        entryModeMap.set(actName, (entryModeMap.get(actName) || 0) + 1);
        continue;
      }

      const is21Complete = cat === 'challenge_21_complete' ? 1 : 0;
      totalActivities++;
      if (cat === 'challenge_21day') challenge21DailyLogs++;
      if (cat === 'challenge_21_complete') challenge21Completions++;
      if (cat === 'weekly_quest') weeklyQuestCompletions++;
      if (cat === 'referral') referralCount++;
      if (cat === 'uat_feedback') uatCount++;
      if (cat === 'preferred_method') {
        const label = actName.replace(/^วิธีที่ชอบ:\s*/i, '').trim() || actName;
        preferredMethodMap.set(label, (preferredMethodMap.get(label) || 0) + 1);
      }

      activityCategoryMap.set(cat, (activityCategoryMap.get(cat) || 0) + 1);

      const detailKey = `${cat}__${actName}`;
      const prevDetail = activityDetailMap.get(detailKey);
      if (prevDetail) {
        prevDetail.count++;
        if (stamp > prevDetail.lastUpdated) prevDetail.lastUpdated = stamp;
      } else {
        activityDetailMap.set(detailKey, {
          category: cat,
          name: actName,
          count: 1,
          lastUpdated: stamp,
        });
      }

      if (cat === 'mood_checkin' && actName.includes(':')) {
        const moodLabel = actName.split(':').slice(1).join(':').trim();
        if (moodLabel) {
          moodMap.set(moodLabel, (moodMap.get(moodLabel) || 0) + 1);
        }
      }

      if (cat === 'pre_test') {
        if (actName.includes('สูง')) stressTierBreakdown.preHigh++;
        else if (actName.includes('ปานกลาง')) stressTierBreakdown.preModerate++;
        else if (actName.includes('ปกติ')) stressTierBreakdown.preNormal++;
      } else if (cat === 'post_test') {
        if (actName.includes('สูง')) stressTierBreakdown.postHigh++;
        else if (actName.includes('ปานกลาง')) stressTierBreakdown.postModerate++;
        else if (actName.includes('ปกติ')) stressTierBreakdown.postNormal++;
      }

      for (const p of [daily, weekly, monthly]) {
        p.activitiesCount++;
        p.challenge21Completions += is21Complete;
      }
    } else if (ev.eventType === 'game') {
      const gKey = ev.gameKey || ev.gameName || 'unknown_game';
      const gName = ev.gameName || 'เกมผ่อนคลาย';
      const gCat = ev.gameCategory || 'Relaxing Game';
      totalGamePlays++;

      const existingGame = gameMap.get(gKey);
      if (existingGame) {
        existingGame.playCount++;
        if (dKey > existingGame.lastPlayedDate) {
          existingGame.lastPlayedDate = dKey;
        }
      } else {
        gameMap.set(gKey, {
          gameKey: gKey,
          gameName: gName,
          category: gCat,
          playCount: 1,
          lastPlayedDate: dKey,
        });
      }

      for (const p of [daily, weekly, monthly]) {
        p.gamesPlayed++;
      }
    }
  }

  let newUsers = 0;
  let returningUsers = 0;
  userMap.forEach((u) => {
    if (u.dates.size > 1 || u.visitCount > 1) {
      returningUsers++;
    } else {
      newUsers++;
    }
  });

  const toTrendPoints = (map: Map<string, PeriodAgg>, maxLen: number): LiveTrendPoint[] =>
    Array.from(map.values())
      .sort((a, b) => (a.periodKey < b.periodKey ? -1 : 1))
      .slice(-maxLen)
      .map((p) => ({
        periodKey: p.periodKey,
        totalVisits: p.totalVisits,
        uniqueVisitors: p.uniqueSet.size,
        newUsers: p.newSet.size,
        returningUsers: p.returningSet.size,
        activitiesCount: p.activitiesCount,
        challenge21Completions: p.challenge21Completions,
        gamesPlayed: p.gamesPlayed,
        updatedAt: p.updatedAt,
      }));

  const todayBucket = dailyMap.get(todayKey);
  const weekBucket = weeklyMap.get(weekKey);
  const monthBucket = monthlyMap.get(monthKey);

  return {
    ok: true,
    spreadsheetUrl,
    spreadsheetId: extractSpreadsheetIdFromUrl(spreadsheetUrl),
    title,
    generatedAt: `${nowClock.dateKey} ${nowClock.timeTh}`,
    kpis: {
      totalVisits,
      uniqueUsers: userMap.size,
      newUsers,
      returningUsers,
      todayVisitors: todayBucket ? todayBucket.uniqueSet.size : 0,
      todayVisits: todayBucket ? todayBucket.totalVisits : 0,
      weekVisitors: weekBucket ? weekBucket.uniqueSet.size : 0,
      weekVisits: weekBucket ? weekBucket.totalVisits : 0,
      monthVisitors: monthBucket ? monthBucket.uniqueSet.size : 0,
      monthVisits: monthBucket ? monthBucket.totalVisits : 0,
      totalActivities,
      totalPageViews,
      challenge21DailyLogs,
      challenge21Completions,
      weeklyQuestCompletions,
      totalGamePlays,
      referralCount,
      uatCount,
    },
    gameStats: Array.from(gameMap.values()).sort((a, b) => b.playCount - a.playCount),
    activityByCategory: Array.from(activityCategoryMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count),
    activityDetails: Array.from(activityDetailMap.values()).sort((a, b) => b.count - a.count),
    pageViewStats: Array.from(pageViewMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    entryModeStats: Array.from(entryModeMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    preferredMethodStats: Array.from(preferredMethodMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    deviceStats: Array.from(deviceMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    browserStats: Array.from(browserMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    moodBreakdown: Array.from(moodMap.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    stressTierBreakdown,
    recentVisitors: recentVisitors.slice(-30).reverse(),
    dailyTrends: toTrendPoints(dailyMap, 30),
    weeklyTrends: toTrendPoints(weeklyMap, 12),
    monthlyTrends: toTrendPoints(monthlyMap, 12),
  };
}

export const SHEET_TABS_ORDER = [
  'Daily_Summary',
  'Wellbeing_Stats',
  'Visitor_Stats',
  'User_Stats',
  'Activity_Stats',
  'Game_Stats',
] as const;

export type SheetTabKey = (typeof SHEET_TABS_ORDER)[number];

export function getGoogleSheetsDownloadUrls(spreadsheetId: string): {
  editUrl: string;
  copyUrl: string;
  csvUrl: string;
} {
  const cleanId = spreadsheetId.replace(/[^a-zA-Z0-9_-]/g, '');
  return {
    editUrl: `https://docs.google.com/spreadsheets/d/${cleanId}/edit`,
    copyUrl: `https://docs.google.com/spreadsheets/d/${cleanId}/copy`,
    csvUrl: `https://docs.google.com/spreadsheets/d/${cleanId}/export?format=csv`,
  };
}

export function buildGoogleSheetsTsvForTab(
  events: AnonStatsEventRecord[],
  sheetKey: SheetTabKey
): { tsv: string; rowCount: number } {
  const built = buildFiveSheetValuesFromAnonEvents(events);
  const rowsByTab: Record<SheetTabKey, SheetCell[][]> = {
    Daily_Summary: built.summaryRows,
    Wellbeing_Stats: built.wellbeingRows,
    Visitor_Stats: built.visitorRows,
    User_Stats: built.userRows,
    Activity_Stats: built.activityRows,
    Game_Stats: built.gameRows,
  };
  const rows = rowsByTab[sheetKey] || built.summaryRows;
  const sanitizeTsvCell = (val: SheetCell): string =>
    String(val ?? '')
      .replace(/\t/g, ' ')
      .replace(/\r?\n/g, ' ');
  const tsv = rows.map((row) => row.map(sanitizeTsvCell).join('\t')).join('\n');
  return { tsv, rowCount: Math.max(0, rows.length - 1) };
}

export function downloadAnalyticsCsv(
  events: AnonStatsEventRecord[],
  sheetKey: SheetTabKey
): number {
  const built = buildFiveSheetValuesFromAnonEvents(events);
  const rowsByTab: Record<SheetTabKey, SheetCell[][]> = {
    Daily_Summary: built.summaryRows,
    Wellbeing_Stats: built.wellbeingRows,
    Visitor_Stats: built.visitorRows,
    User_Stats: built.userRows,
    Activity_Stats: built.activityRows,
    Game_Stats: built.gameRows,
  };
  const rows = rowsByTab[sheetKey] || built.summaryRows;

  const escapeCsvCell = (val: SheetCell): string => {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvBody = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csvBody}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const clock = getBangkokClockParts();
  const a = document.createElement('a');
  a.href = url;
  a.download = `Buddy_Heal_Jai_${sheetKey}_${clock.dateKey}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return Math.max(0, rows.length - 1);
}

type SheetCell = string | number;

function buildFiveSheetValuesFromAnonEvents(events: AnonStatsEventRecord[]): {
  visitorRows: SheetCell[][];
  userRows: SheetCell[][];
  activityRows: SheetCell[][];
  gameRows: SheetCell[][];
  summaryRows: SheetCell[][];
  wellbeingRows: SheetCell[][];
  counts: {
    visitorCount: number;
    userCount: number;
    activityRowCount: number;
    gameRowCount: number;
    summaryRowCount: number;
    wellbeingRowCount: number;
  };
} {
  const chronological = [...events].sort((a, b) => {
    const ka = `${a.dateKey} ${a.timeTh}`;
    const kb = `${b.dateKey} ${b.timeTh}`;
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });

  const visitorRows: SheetCell[][] = [
    [
      'Timestamp_ISO',
      'Date_Key',
      'Time_TH',
      'Event_Type',
      'Page_Path',
      'Device_Type',
      'Browser_Type',
      'Total_Visits_Cumulative',
    ],
  ];

  type UserRowAcc = {
    anonId: string;
    firstSeenDate: string;
    lastSeenDate: string;
    lastSeenWeek: string;
    lastSeenMonth: string;
    visitCount: number;
    lastDevice: string;
  };
  const userAccMap = new Map<string, UserRowAcc>();

  type ActRowAcc = {
    dateKey: string;
    category: string;
    name: string;
    count: number;
    lastUpdated: string;
  };
  const actAccMap = new Map<string, ActRowAcc>();

  type GameRowAcc = {
    gameKey: string;
    gameName: string;
    category: string;
    playCount: number;
    lastPlayedDate: string;
    lastUpdated: string;
  };
  const gameAccMap = new Map<string, GameRowAcc>();

  type SumAcc = {
    periodType: 'Daily' | 'Weekly' | 'Monthly';
    periodKey: string;
    totalVisits: number;
    uniqueSet: Set<string>;
    newSet: Set<string>;
    returningSet: Set<string>;
    activitiesCount: number;
    challenge21Completions: number;
    gamesPlayed: number;
    updatedAt: string;
  };
  const sumAccMap = new Map<string, SumAcc>();

  const touchSum = (
    periodType: 'Daily' | 'Weekly' | 'Monthly',
    periodKey: string,
    stamp: string
  ): SumAcc => {
    const mapKey = `${periodType}__${periodKey}`;
    let row = sumAccMap.get(mapKey);
    if (!row) {
      row = {
        periodType,
        periodKey,
        totalVisits: 0,
        uniqueSet: new Set<string>(),
        newSet: new Set<string>(),
        returningSet: new Set<string>(),
        activitiesCount: 0,
        challenge21Completions: 0,
        gamesPlayed: 0,
        updatedAt: stamp,
      };
      sumAccMap.set(mapKey, row);
    }
    row.updatedAt = stamp;
    return row;
  };

  let cumulativeVisits = 0;

  for (const ev of chronological) {
    const anonId = (ev.anonId || 'anon').slice(0, 64);
    const dKey = ev.dateKey || '';
    const wKey = ev.weekKey || '';
    const mKey = ev.monthKey || '';
    const tTh = ev.timeTh || '00:00:00';
    const stamp = `${dKey} ${tTh}`.trim();
    const isoStamp = dKey ? `${dKey}T${tTh}+07:00` : '';

    let uRow = userAccMap.get(anonId);
    const existed = Boolean(uRow);
    if (!uRow) {
      uRow = {
        anonId,
        firstSeenDate: dKey,
        lastSeenDate: dKey,
        lastSeenWeek: wKey,
        lastSeenMonth: mKey,
        visitCount: 0,
        lastDevice: ev.deviceType || 'Unknown',
      };
      userAccMap.set(anonId, uRow);
    } else {
      uRow.lastSeenDate = dKey || uRow.lastSeenDate;
      uRow.lastSeenWeek = wKey || uRow.lastSeenWeek;
      uRow.lastSeenMonth = mKey || uRow.lastSeenMonth;
      if (ev.deviceType) uRow.lastDevice = ev.deviceType;
    }

    const sDaily = touchSum('Daily', dKey, stamp);
    const sWeekly = touchSum('Weekly', wKey, stamp);
    const sMonthly = touchSum('Monthly', mKey, stamp);

    if (ev.eventType === 'visit') {
      cumulativeVisits++;
      uRow.visitCount++;
      visitorRows.push([
        isoStamp,
        dKey,
        tTh,
        'page_visit',
        ev.pagePath || '/',
        ev.deviceType || 'Unknown',
        ev.browserType || 'Unknown',
        cumulativeVisits,
      ]);

      for (const sRow of [sDaily, sWeekly, sMonthly]) {
        sRow.totalVisits++;
        sRow.uniqueSet.add(anonId);
        if (existed && uRow.visitCount > 1) {
          sRow.returningSet.add(anonId);
        } else {
          sRow.newSet.add(anonId);
        }
      }
    } else if (ev.eventType === 'activity') {
      const cat = ev.activityCategory || 'general';
      const name = ev.activityName || 'กิจกรรมดูแลใจ';
      const isNonWellnessMetric = cat === 'page_view' || cat === 'entry_mode';
      const is21Done = cat === 'challenge_21_complete' ? 1 : 0;
      const actKey = `${dKey}__${cat}__${name}`;
      const existingAct = actAccMap.get(actKey);
      if (existingAct) {
        existingAct.count++;
        existingAct.lastUpdated = stamp;
      } else {
        actAccMap.set(actKey, {
          dateKey: dKey,
          category: cat,
          name,
          count: 1,
          lastUpdated: stamp,
        });
      }

      if (!isNonWellnessMetric) {
        for (const sRow of [sDaily, sWeekly, sMonthly]) {
          sRow.activitiesCount++;
          sRow.challenge21Completions += is21Done;
        }
      }
    } else if (ev.eventType === 'game') {
      const gKey = ev.gameKey || ev.gameName || 'unknown_game';
      const gName = ev.gameName || 'เกมผ่อนคลาย';
      const gCat = ev.gameCategory || 'Relaxing Game';
      const existingGame = gameAccMap.get(gKey);
      if (existingGame) {
        existingGame.playCount++;
        if (dKey >= existingGame.lastPlayedDate) {
          existingGame.lastPlayedDate = dKey;
        }
        existingGame.lastUpdated = stamp;
      } else {
        gameAccMap.set(gKey, {
          gameKey: gKey,
          gameName: gName,
          category: gCat,
          playCount: 1,
          lastPlayedDate: dKey,
          lastUpdated: stamp,
        });
      }

      for (const sRow of [sDaily, sWeekly, sMonthly]) {
        sRow.gamesPlayed++;
      }
    }
  }

  let newUsersTotal = 0;
  let returningUsersTotal = 0;
  const userRows: SheetCell[][] = [
    [
      'Anon_Visitor_ID',
      'First_Seen_Date',
      'Last_Seen_Date',
      'Last_Seen_Week',
      'Last_Seen_Month',
      'Visit_Count',
      'User_Type',
      'Last_Device',
    ],
  ];
  userAccMap.forEach((u) => {
    const visits = Math.max(1, u.visitCount);
    const isReturning = u.firstSeenDate !== u.lastSeenDate || visits > 1;
    if (isReturning) returningUsersTotal++;
    else newUsersTotal++;
    const userType = isReturning ? 'Returning' : 'New';
    userRows.push([
      u.anonId,
      u.firstSeenDate,
      u.lastSeenDate,
      u.lastSeenWeek,
      u.lastSeenMonth,
      visits,
      userType,
      u.lastDevice,
    ]);
  });

  const activityRows: SheetCell[][] = [
    ['Date_Key', 'Activity_Category', 'Activity_Name', 'Event_Count', 'Last_Updated'],
  ];
  let totalActivitiesCount = 0;
  let total21CompletionsCount = 0;
  Array.from(actAccMap.values())
    .sort((a, b) => (a.dateKey < b.dateKey ? 1 : a.dateKey > b.dateKey ? -1 : b.count - a.count))
    .forEach((a) => {
      if (a.category !== 'page_view' && a.category !== 'entry_mode') {
        totalActivitiesCount += a.count;
      }
      if (a.category === 'challenge_21_complete') total21CompletionsCount += a.count;
      activityRows.push([a.dateKey, a.category, a.name, a.count, a.lastUpdated]);
    });

  const gameRows: SheetCell[][] = [
    ['Game_Key', 'Game_Name', 'Category', 'Play_Count', 'Last_Played_Date', 'Last_Updated'],
  ];
  let totalGamesCount = 0;
  Array.from(gameAccMap.values())
    .sort((a, b) => b.playCount - a.playCount)
    .forEach((g) => {
      totalGamesCount += g.playCount;
      gameRows.push([
        g.gameKey,
        g.gameName,
        g.category,
        g.playCount,
        g.lastPlayedDate,
        g.lastUpdated,
      ]);
    });

  const nowClock = getBangkokClockParts();
  const summaryRows: SheetCell[][] = [
    [
      'Period_Type',
      'Period_Key',
      'Total_Visits',
      'Unique_Visitors',
      'New_Users',
      'Returning_Users',
      'Activities_Count',
      'Challenge_21_Completions',
      'Games_Played',
      'Updated_At',
    ],
    [
      'All_Time (ภาพรวมทั้งหมด)',
      'ALL',
      cumulativeVisits,
      userAccMap.size,
      newUsersTotal,
      returningUsersTotal,
      totalActivitiesCount,
      total21CompletionsCount,
      totalGamesCount,
      `${nowClock.dateKey} ${nowClock.timeTh}`,
    ],
  ];
  const typeOrder: Record<string, number> = { Daily: 1, Weekly: 2, Monthly: 3 };
  Array.from(sumAccMap.values())
    .sort((a, b) => {
      const td = (typeOrder[a.periodType] || 9) - (typeOrder[b.periodType] || 9);
      if (td !== 0) return td;
      return a.periodKey < b.periodKey ? -1 : a.periodKey > b.periodKey ? 1 : 0;
    })
    .forEach((s) => {
      summaryRows.push([
        s.periodType,
        s.periodKey,
        s.totalVisits,
        s.uniqueSet.size,
        s.newSet.size,
        s.returningSet.size,
        s.activitiesCount,
        s.challenge21Completions,
        s.gamesPlayed,
        s.updatedAt,
      ]);
    });

  const dashSummary = buildDashboardDataFromAnonEvents(events);
  const wellbeingRows: SheetCell[][] = [
    ['Section', 'Metric_Label', 'Count', 'Share_Or_Note', 'Generated_At'],
    ['Stress_Pre_Test', 'ความเครียดปกติ (Pre-test)', dashSummary.stressTierBreakdown?.preNormal || 0, 'T-PSS-10 (0-13)', dashSummary.generatedAt],
    ['Stress_Pre_Test', 'ความเครียดปานกลาง (Pre-test)', dashSummary.stressTierBreakdown?.preModerate || 0, 'T-PSS-10 (14-26)', dashSummary.generatedAt],
    ['Stress_Pre_Test', 'ความเครียดสูง (Pre-test)', dashSummary.stressTierBreakdown?.preHigh || 0, 'T-PSS-10 (27-40 / Safety)', dashSummary.generatedAt],
    ['Stress_Post_Test', 'ความเครียดปกติ (Post-test)', dashSummary.stressTierBreakdown?.postNormal || 0, 'T-PSS-10 (0-13)', dashSummary.generatedAt],
    ['Stress_Post_Test', 'ความเครียดปานกลาง (Post-test)', dashSummary.stressTierBreakdown?.postModerate || 0, 'T-PSS-10 (14-26)', dashSummary.generatedAt],
    ['Stress_Post_Test', 'ความเครียดสูง (Post-test)', dashSummary.stressTierBreakdown?.postHigh || 0, 'T-PSS-10 (27-40 / Safety)', dashSummary.generatedAt],
    ['Support_&_UAT', 'คำขอส่งต่อผู้เชี่ยวชาญ / ปรึกษา', dashSummary.kpis.referralCount, 'Referral Requests', dashSummary.generatedAt],
    ['Support_&_UAT', 'แบบประเมินการทดลองใช้ (UAT)', dashSummary.kpis.uatCount, 'User Feedback', dashSummary.generatedAt],
    ['Page_Views', 'การเปิดดูหน้าต่าง ๆ รวมทั้งหมด', dashSummary.kpis.totalPageViews, 'All App Views', dashSummary.generatedAt],
  ];

  (dashSummary.moodBreakdown || []).forEach((m) => {
    wellbeingRows.push(['Mood_Checkin', m.label, m.count, 'อารมณ์ประจำวัน', dashSummary.generatedAt]);
  });
  (dashSummary.pageViewStats || []).forEach((p) => {
    wellbeingRows.push(['Page_Views_Detail', p.label, p.count, 'จำนวนครั้งที่เปิดหน้า', dashSummary.generatedAt]);
  });
  (dashSummary.entryModeStats || []).forEach((em) => {
    wellbeingRows.push(['Entry_Mode', em.label, em.count, 'รูปแบบการเข้าใช้งาน', dashSummary.generatedAt]);
  });
  (dashSummary.preferredMethodStats || []).forEach((pm) => {
    wellbeingRows.push(['Preferred_Method', pm.label, pm.count, 'วิธีผ่อนคลายที่ชอบ', dashSummary.generatedAt]);
  });
  (dashSummary.deviceStats || []).forEach((dv) => {
    wellbeingRows.push(['Device_Stats', dv.label, dv.count, 'อุปกรณ์', dashSummary.generatedAt]);
  });
  (dashSummary.browserStats || []).forEach((br) => {
    wellbeingRows.push(['Browser_Stats', br.label, br.count, 'เบราว์เซอร์', dashSummary.generatedAt]);
  });

  return {
    visitorRows,
    userRows,
    activityRows,
    gameRows,
    summaryRows,
    wellbeingRows,
    counts: {
      visitorCount: visitorRows.length - 1,
      userCount: userRows.length - 1,
      activityRowCount: activityRows.length - 1,
      gameRowCount: gameRows.length - 1,
      summaryRowCount: summaryRows.length - 1,
      wellbeingRowCount: wellbeingRows.length - 1,
    },
  };
}

async function googleSheetsApiFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit,
  timeoutMs = 20000
): Promise<T> {
  let res: Response;
  try {
    res = await fetchWithTimeout(
      url,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...(init?.headers || {}),
        },
      },
      timeoutMs
    );
  } catch (err) {
    if (err instanceof Error && err.message === 'REQUEST_TIMEOUT') {
      throw new Error('การเชื่อมต่อ Google Sheets ใช้เวลานานเกินกำหนด กรุณาลองใหม่อีกครั้งค่ะ');
    }
    throw err;
  }

  if (res.status === 401) {
    clearWorkspaceSheetsAccessToken();
    throw new Error('WORKSPACE_TOKEN_EXPIRED');
  }

  if (!res.ok) {
    let errDetail = '';
    let errReason = '';
    try {
      const parsed = (await res.json()) as {
        error?: {
          message?: string;
          status?: string;
          errors?: { reason?: string; message?: string }[];
          details?: { reason?: string }[];
        };
      };
      errDetail = parsed?.error?.message || '';
      errReason =
        parsed?.error?.errors?.[0]?.reason ||
        parsed?.error?.details?.[0]?.reason ||
        parsed?.error?.status ||
        '';
    } catch {
      // Ignore parse failure
    }
    if (res.status === 403) {
      const combined = `${errDetail} ${errReason}`.toLowerCase();
      if (
        combined.includes('insufficient') ||
        combined.includes('scope') ||
        combined.includes('access_token_scope_insufficient')
      ) {
        clearWorkspaceSheetsAccessToken();
        throw new Error('MISSING_SHEETS_SCOPE');
      }
      if (
        combined.includes('has not been used in project') ||
        combined.includes('is disabled') ||
        combined.includes('accessnotconfigured')
      ) {
        throw new Error('SHEETS_API_DISABLED');
      }
      throw new Error(
        `NO_SHEET_PERMISSION:${errDetail || 'บัญชี Google นี้ไม่มีสิทธิ์แก้ไขไฟล์ Google Sheets นี้'}`
      );
    }
    if (res.status === 404) {
      throw new Error('SHEET_NOT_FOUND:ไม่พบไฟล์ Google Sheets ที่อ้างอิง (อาจถูกลบหรืออยู่นอกสิทธิ์ Google Drive)');
    }
    throw new Error(errDetail || `Google Sheets API Error (HTTP ${res.status})`);
  }

  return (await res.json()) as T;
}

function buildHeaderStyleRequests(sheetIds: number[]): Record<string, unknown>[] {
  return sheetIds.map((sheetId) => ({
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: 0,
        endRowIndex: 1,
      },
      cell: {
        userEnteredFormat: {
          backgroundColor: { red: 0.863, green: 0.937, blue: 0.992 },
          textFormat: {
            bold: true,
            foregroundColor: { red: 0.09, green: 0.137, blue: 0.231 },
          },
        },
      },
      fields: 'userEnteredFormat(backgroundColor,textFormat)',
    },
  }));
}

function buildAutoResizeRequests(sheetIds: number[]): Record<string, unknown>[] {
  return sheetIds.map((sheetId) => ({
    autoResizeDimensions: {
      dimensions: {
        sheetId,
        dimension: 'COLUMNS',
        startIndex: 0,
        endIndex: 10,
      },
    },
  }));
}

export async function createMasterAnalyticsSpreadsheet(
  accessToken: string,
  events: AnonStatsEventRecord[],
  customTitle = 'Buddy Heal Jai — Analytics Stats (6 Sheets)'
): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  updatedRows: number;
}> {
  const created = await googleSheetsApiFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: customTitle,
        locale: 'th_TH',
        timeZone: 'Asia/Bangkok',
      },
      sheets: SHEET_TABS_ORDER.map((tabTitle) => ({
        properties: {
          title: tabTitle,
          gridProperties: { frozenRowCount: 1 },
        },
      })),
    }),
  });

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetUrl =
    created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  const title = created.properties?.title || customTitle;
  const sheetIds = (created.sheets || [])
    .map((s) => s.properties?.sheetId)
    .filter((id): id is number => typeof id === 'number');

  const built = buildFiveSheetValuesFromAnonEvents(events);

  await googleSheetsApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: 'Daily_Summary!A1', values: built.summaryRows },
          { range: 'Wellbeing_Stats!A1', values: built.wellbeingRows },
          { range: 'Visitor_Stats!A1', values: built.visitorRows },
          { range: 'User_Stats!A1', values: built.userRows },
          { range: 'Activity_Stats!A1', values: built.activityRows },
          { range: 'Game_Stats!A1', values: built.gameRows },
        ],
      }),
    },
    25000
  );

  if (sheetIds.length > 0) {
    void googleSheetsApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [...buildHeaderStyleRequests(sheetIds), ...buildAutoResizeRequests(sheetIds)],
        }),
      },
      8000
    ).catch(() => {});
  }

  return {
    spreadsheetId,
    spreadsheetUrl,
    title,
    updatedRows:
      built.counts.visitorCount +
      built.counts.userCount +
      built.counts.activityRowCount +
      built.counts.gameRowCount +
      built.counts.summaryRowCount +
      built.counts.wellbeingRowCount,
  };
}

export async function updateExistingAnalyticsSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  events: AnonStatsEventRecord[]
): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  updatedRows: number;
  updatedCells: number;
}> {
  const cleanId = spreadsheetId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) {
    throw new Error('SHEET_NOT_FOUND:รหัสไฟล์ Google Sheets ไม่ถูกต้อง');
  }

  const meta = await googleSheetsApiFetch<{
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string; index?: number } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title,index))`,
    accessToken,
    { method: 'GET' }
  );

  const existingSheets = meta.sheets || [];
  const existingTitles = new Set(
    existingSheets.map((s) => s.properties?.title || '').filter(Boolean)
  );
  const missingTabs = SHEET_TABS_ORDER.filter((t) => !existingTitles.has(t));

  let addedSheetIds: number[] = [];
  if (missingTabs.length > 0) {
    const addRes = await googleSheetsApiFetch<{
      replies?: { addSheet?: { properties?: { sheetId?: number; title?: string } } }[];
    }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((t) => ({
            addSheet: {
              properties: {
                title: t,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          })),
        }),
      }
    );

    addedSheetIds = (addRes.replies || [])
      .map((r) => r.addSheet?.properties?.sheetId)
      .filter((id): id is number => typeof id === 'number');
  }

  // If user linked a brand-new empty spreadsheet (sheets.new), remove empty default Sheet1/ชีต1 so Daily_Summary opens first
  const defaultPlaceholderSheet = existingSheets.find((s) => {
    const t = s.properties?.title || '';
    return (t === 'Sheet1' || t === 'ชีต1') && typeof s.properties?.sheetId === 'number';
  });
  if (defaultPlaceholderSheet?.properties?.sheetId !== undefined && existingSheets.length + missingTabs.length > 1) {
    const placeholderTitle = defaultPlaceholderSheet.properties.title || 'Sheet1';
    try {
      const checkRes = await googleSheetsApiFetch<{ values?: unknown[][] }>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values/${encodeURIComponent(`${placeholderTitle}!A1:B2`)}`,
        accessToken,
        { method: 'GET' }
      );
      if (!checkRes.values || checkRes.values.length === 0) {
        await googleSheetsApiFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}:batchUpdate`,
          accessToken,
          {
            method: 'POST',
            body: JSON.stringify({
              requests: [{ deleteSheet: { sheetId: defaultPlaceholderSheet.properties.sheetId } }],
            }),
          }
        ).catch(() => {});
      }
    } catch {
      // Keep default tab if unreadable
    }
  }

  await googleSheetsApiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: SHEET_TABS_ORDER.map((t) => `${t}!A:Z`),
      }),
    }
  );

  const built = buildFiveSheetValuesFromAnonEvents(events);

  const writeRes = await googleSheetsApiFetch<{
    spreadsheetId?: string;
    totalUpdatedRows?: number;
    totalUpdatedCells?: number;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: 'Daily_Summary!A1', values: built.summaryRows },
          { range: 'Wellbeing_Stats!A1', values: built.wellbeingRows },
          { range: 'Visitor_Stats!A1', values: built.visitorRows },
          { range: 'User_Stats!A1', values: built.userRows },
          { range: 'Activity_Stats!A1', values: built.activityRows },
          { range: 'Game_Stats!A1', values: built.gameRows },
        ],
      }),
    },
    25000
  );

  const updatedCells = Number(writeRes.totalUpdatedCells || 0);
  if (updatedCells <= 0) {
    throw new Error('Google Sheets ไม่ได้บันทึกข้อมูลใหม่ กรุณาตรวจสอบสิทธิ์การแก้ไขไฟล์แล้วลองอีกครั้ง');
  }

  const allSheetIds = Array.from(
    new Set([
      ...existingSheets
        .filter((s) => SHEET_TABS_ORDER.includes((s.properties?.title || '') as SheetTabKey))
        .map((s) => s.properties?.sheetId)
        .filter((id): id is number => typeof id === 'number'),
      ...addedSheetIds,
    ])
  );
  if (allSheetIds.length > 0) {
    await googleSheetsApiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(cleanId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [...buildHeaderStyleRequests(allSheetIds), ...buildAutoResizeRequests(allSheetIds)],
        }),
      }
    ).catch(() => {});
  }

  return {
    spreadsheetId: cleanId,
    spreadsheetUrl:
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${cleanId}/edit`,
    title: meta.properties?.title || 'Buddy Heal Jai Analytics',
    updatedRows:
      built.counts.visitorCount +
      built.counts.userCount +
      built.counts.activityRowCount +
      built.counts.gameRowCount +
      built.counts.summaryRowCount +
      built.counts.wellbeingRowCount,
    updatedCells,
  };
}
