import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Gamepad2,
  Globe,
  Home,
  LogOut,
  RefreshCw,
  Settings,
  Share2,
  Smartphone,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  auth,
  authorizeWorkspaceSheetsAccess,
  checkIsAuthorizedAdmin,
  clearWorkspaceSheetsAccessToken,
  getWorkspaceSheetsAccessToken,
  listRecentAnonStatsEvents,
  loadPublicAnalyticsConfig,
  markAnonStatsEventsSynced,
  savePublicAnalyticsConfig,
  signInAdminWithGoogle,
  signOutFirebase,
  subscribeAuth,
  type AnalyticsConfigRecord,
  type AnonStatsEventRecord,
} from '../services/firebase';
import {
  buildDashboardDataFromAnonEvents,
  buildGoogleSheetsTsvForTab,
  clearCachedAnalyticsEndpoint,
  createMasterAnalyticsSpreadsheet,
  downloadAnalyticsCsv,
  extractSpreadsheetIdFromUrl,
  fetchLiveDashboardFromSheets,
  getGoogleSheetsDownloadUrls,
  isSafeGoogleSheetsUrl,
  isValidAppsScriptUrl,
  pingAppsScriptConnection,
  SHEET_TABS_ORDER,
  syncPendingEventsViaAppsScript,
  updateExistingAnalyticsSpreadsheet,
  type LiveSheetsDashboardData,
  type SheetTabKey,
} from '../services/googleSheets';
import { APPS_SCRIPT_ANALYTICS_CODE } from '../utils/appsScriptTemplate';
import { copyToClipboardSafe } from '../utils/helpers';

interface AdminSheetsViewProps {
  onExitAdmin: () => void;
  onToast: (emoji: string, text: string) => void;
}

type TrendPeriodTab = 'daily' | 'weekly' | 'monthly';
type DashboardSectionTab = 'overview' | 'trends' | 'activities' | 'games' | 'visitors';

const PERSONAL_SHEET_STORAGE_KEY = 'bhj_personal_sheet_cfg_v1';

interface PersonalSheetConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  updatedByEmail: string;
}

function readPersonalSheetConfig(): PersonalSheetConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PERSONAL_SHEET_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersonalSheetConfig>;
    if (!parsed.spreadsheetUrl || !isSafeGoogleSheetsUrl(parsed.spreadsheetUrl)) return null;
    return {
      spreadsheetId: String(parsed.spreadsheetId || extractSpreadsheetIdFromUrl(parsed.spreadsheetUrl)),
      spreadsheetUrl: String(parsed.spreadsheetUrl),
      spreadsheetTitle: String(parsed.spreadsheetTitle || 'Buddy Heal Jai — Analytics Stats (6 Sheets)'),
      updatedByEmail: String(parsed.updatedByEmail || ''),
    };
  } catch {
    return null;
  }
}

function savePersonalSheetConfig(cfg: PersonalSheetConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PERSONAL_SHEET_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage restrictions
  }
}

const ACTIVITY_CATEGORY_LABELS: Record<string, string> = {
  mood_checkin: 'เช็กอินอารมณ์ประจำวัน',
  healing_activity: 'กิจกรรมมุมฮีลใจ',
  challenge_21day: 'บันทึกภารกิจ 21 วัน',
  challenge_21_skip: 'กดข้ามภารกิจ 21 วัน',
  weekly_quest: 'Mind Quest รายสัปดาห์',
  challenge_21_complete: 'สำเร็จภารกิจครบ 21 วัน',
  pre_test: 'แบบประเมินความเครียด Pre-test',
  post_test: 'แบบประเมินความเครียด Post-test',
  research_assessment: 'แบบประเมินงานวิจัย (ชุดที่ 1–3)',
  journal: 'บันทึกไดอารี่ใจ',
  affirmation: 'บันทึกการ์ดให้กำลังใจ',
  referral: 'คำขอส่งต่อ / ปรึกษาผู้เชี่ยวชาญ',
  preferred_method: 'วิธีผ่อนคลายที่ผู้ใช้ชอบ',
  uat_feedback: 'แบบประเมินทดลองใช้งานจริง (UAT)',
  buddy_interaction: 'โต้ตอบกับน้องบัดดี้',
  breathing_cycle: 'ฝึกหายใจ พุท-โธ (รอบเดี่ยว)',
};

const SHEET_TAB_THAI_LABELS: Record<SheetTabKey, string> = {
  Daily_Summary: 'สรุปรายวัน/สัปดาห์/เดือน',
  Wellbeing_Stats: 'สรุปสุขภาพจิต & การใช้งานเว็บ',
  Visitor_Stats: 'ประวัติการเข้าชม',
  User_Stats: 'ผู้ใช้งาน (ใหม่/ซ้ำ)',
  Activity_Stats: 'สถิติกิจกรรมทั้งหมด',
  Game_Stats: 'สถิติการเล่นเกม',
};

export function AdminSheetsView({ onExitAdmin, onToast }: AdminSheetsViewProps) {
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);

  // Live Analytics & Google Sheets Config state
  const [savedConfig, setSavedConfig] = useState<AnalyticsConfigRecord | null>(null);
  const [recentEvents, setRecentEvents] = useState<AnonStatsEventRecord[]>([]);
  const [sheetsDashboard, setSheetsDashboard] = useState<LiveSheetsDashboardData | null>(null);
  const [dataSourceLabel, setDataSourceLabel] = useState<string>('Cloud Database (Real-time)');
  const [loadingCloudStats, setLoadingCloudStats] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // View controls
  const [activeSection, setActiveSection] = useState<DashboardSectionTab>('overview');
  const [trendPeriod, setTrendPeriod] = useState<TrendPeriodTab>('daily');
  const [showAdminSettings, setShowAdminSettings] = useState(false);

  // Google Sheets OAuth & Apps Script config controls
  const [sheetUrlInput, setSheetUrlInput] = useState('');
  const [appsScriptInput, setAppsScriptInput] = useState('');
  const [sheetsActionBusy, setSheetsActionBusy] = useState(false);
  const [sheetsStatusStep, setSheetsStatusStep] = useState<string | null>(null);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState<boolean>(() =>
    Boolean(getWorkspaceSheetsAccessToken())
  );
  const [sheetsCardError, setSheetsCardError] = useState<{
    kind: 'scope' | 'api_disabled' | 'popup' | 'no_permission' | 'other';
    message: string;
  } | null>(null);
  const [confirmSheetsSyncOpen, setConfirmSheetsSyncOpen] = useState(false);
  const [lastSheetsSyncInfo, setLastSheetsSyncInfo] = useState<{
    rows: number;
    cells?: number;
    at: string;
    url?: string;
  } | null>(null);
  const [savingLinkBusy, setSavingLinkBusy] = useState(false);
  const [savingScriptBusy, setSavingScriptBusy] = useState(false);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState(false);
  const [adminLoginBusy, setAdminLoginBusy] = useState(false);

  const shareableAdminUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/admin.html';
    const baseUrl = new URL(window.location.href);
    baseUrl.search = '';
    baseUrl.hash = '';
    baseUrl.pathname = baseUrl.pathname
      .replace(/\/(admin|admin-portal|admin-sheets|admin\.html|index\.html)\/?$/i, '/')
      .replace(/\/?$/, '/');
    return new URL('admin.html', baseUrl).toString();
  }, []);

  const linkedSheetUrl = useMemo(() => {
    const candidate = savedConfig?.spreadsheetUrl || sheetsDashboard?.spreadsheetUrl || '';
    return candidate && isSafeGoogleSheetsUrl(candidate) ? candidate : null;
  }, [savedConfig?.spreadsheetUrl, sheetsDashboard?.spreadsheetUrl]);

  const linkedSheetDownloadUrls = useMemo(() => {
    if (!linkedSheetUrl) return null;
    const id = savedConfig?.spreadsheetId || extractSpreadsheetIdFromUrl(linkedSheetUrl);
    if (!id) return null;
    return getGoogleSheetsDownloadUrls(id);
  }, [linkedSheetUrl, savedConfig?.spreadsheetId]);

  const validAppsScriptUrl = useMemo(() => {
    const candidate = savedConfig?.appsScriptUrl || '';
    return candidate && isValidAppsScriptUrl(candidate) ? candidate : null;
  }, [savedConfig?.appsScriptUrl]);

  const pendingEvents = useMemo(
    () => recentEvents.filter((ev) => !ev.syncedToSheets),
    [recentEvents]
  );

  const dashboard = useMemo(() => {
    const computed = buildDashboardDataFromAnonEvents(
      recentEvents,
      linkedSheetUrl || '',
      savedConfig?.spreadsheetTitle || 'Buddy Heal Jai — Analytics Stats (6 Sheets)'
    );
    if (sheetsDashboard && sheetsDashboard.kpis.totalVisits > computed.kpis.totalVisits) {
      return {
        ...computed,
        ...sheetsDashboard,
        kpis: {
          ...computed.kpis,
          ...sheetsDashboard.kpis,
          totalPageViews: Math.max(
            computed.kpis.totalPageViews,
            sheetsDashboard.kpis.totalPageViews || 0
          ),
          referralCount: Math.max(
            computed.kpis.referralCount,
            sheetsDashboard.kpis.referralCount || 0
          ),
          uatCount: Math.max(
            computed.kpis.uatCount,
            sheetsDashboard.kpis.uatCount || 0
          ),
        },
        activityDetails: computed.activityDetails,
        pageViewStats: computed.pageViewStats,
        entryModeStats: computed.entryModeStats,
        preferredMethodStats: computed.preferredMethodStats,
        deviceStats: computed.deviceStats,
        browserStats: computed.browserStats,
        moodBreakdown: computed.moodBreakdown,
        stressTierBreakdown: computed.stressTierBreakdown,
      };
    }
    return computed;
  }, [recentEvents, linkedSheetUrl, savedConfig?.spreadsheetTitle, sheetsDashboard]);

  useEffect(() => {
    const unsub = subscribeAuth(async (user) => {
      setFbUser(user);
      if (user) {
        const res = await checkIsAuthorizedAdmin(user).catch(() => ({ isAdmin: false }));
        setIsAuthorizedAdmin(res.isAdmin);
      } else {
        setIsAuthorizedAdmin(false);
      }
    });
    return () => unsub();
  }, []);

  const loadCloudSheetState = useCallback(async () => {
    setLoadingCloudStats(true);
    setLoadError(null);
    try {
      const [cfg, events] = await Promise.all([
        loadPublicAnalyticsConfig(),
        listRecentAnonStatsEvents(5000),
      ]);
      const personalCfg = !cfg?.spreadsheetUrl ? readPersonalSheetConfig() : null;
      const mergedCfg: AnalyticsConfigRecord | null = cfg
        ? {
            ...cfg,
            spreadsheetId: cfg.spreadsheetId || personalCfg?.spreadsheetId || '',
            spreadsheetUrl: cfg.spreadsheetUrl || personalCfg?.spreadsheetUrl || '',
            spreadsheetTitle: cfg.spreadsheetTitle || personalCfg?.spreadsheetTitle || '',
          }
        : personalCfg
          ? {
              appsScriptUrl: '',
              spreadsheetId: personalCfg.spreadsheetId,
              spreadsheetUrl: personalCfg.spreadsheetUrl,
              spreadsheetTitle: personalCfg.spreadsheetTitle,
              updatedByEmail: personalCfg.updatedByEmail,
            }
          : null;

      setSavedConfig(mergedCfg);
      setRecentEvents(events);
      if (mergedCfg?.spreadsheetUrl) {
        setSheetUrlInput((prev) => prev || mergedCfg.spreadsheetUrl);
      }
      if (mergedCfg?.appsScriptUrl) {
        setAppsScriptInput((prev) => prev || mergedCfg.appsScriptUrl);
      }

      if (mergedCfg?.appsScriptUrl && isValidAppsScriptUrl(mergedCfg.appsScriptUrl)) {
        try {
          const liveSheet = await fetchLiveDashboardFromSheets(mergedCfg.appsScriptUrl);
          setSheetsDashboard(liveSheet);
          setDataSourceLabel('Google Sheets + Cloud Database (Synced)');
        } catch {
          setSheetsDashboard(null);
          setDataSourceLabel('Cloud Database (Real-time)');
        }
      } else {
        setSheetsDashboard(null);
        setDataSourceLabel(
          mergedCfg?.spreadsheetUrl
            ? 'Cloud Database + Google Sheets Linked'
            : 'Cloud Database (Real-time)'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถโหลดสถิติจากระบบฐานข้อมูลได้';
      setLoadError(msg);
    } finally {
      setLoadingCloudStats(false);
    }
  }, []);

  useEffect(() => {
    void loadCloudSheetState();
  }, [loadCloudSheetState]);

  const handleCopyTabForGoogleSheets = async (tabKey: SheetTabKey) => {
    const { tsv, rowCount } = buildGoogleSheetsTsvForTab(recentEvents, tabKey);
    await copyToClipboardSafe(tsv);
    onToast(
      '📋',
      `คัดลอกตาราง ${tabKey} (${rowCount} แถว) แล้ว — กดวาง (Ctrl+V / Cmd+V) ลงใน Google Sheets ได้เลย!`
    );
  };

  const handleDownloadCsv = (tabKey: SheetTabKey) => {
    const rows = downloadAnalyticsCsv(recentEvents, tabKey);
    onToast('📄', `ดาวน์โหลดไฟล์ ${tabKey}.csv (${rows} แถว) สำหรับนำเข้า Google Sheets เรียบร้อยแล้ว!`);
  };

  const ensureWorkspaceTokenWithCheck = async (
    forceRefresh = false
  ): Promise<{ accessToken: string; isAdmin: boolean; email: string }> => {
    if (forceRefresh) {
      clearWorkspaceSheetsAccessToken();
      setHasWorkspaceToken(false);
    } else {
      const existing = getWorkspaceSheetsAccessToken();
      if (existing && auth.currentUser) {
        setHasWorkspaceToken(true);
        const check = await checkIsAuthorizedAdmin(auth.currentUser).catch(() => ({ isAdmin: false }));
        return {
          accessToken: existing,
          isAdmin: check.isAdmin,
          email: auth.currentUser.email || '',
        };
      }
    }
    const authRes = await authorizeWorkspaceSheetsAccess();
    setHasWorkspaceToken(Boolean(getWorkspaceSheetsAccessToken()));
    const check = await checkIsAuthorizedAdmin(authRes.user).catch(() => ({ isAdmin: false }));
    setFbUser(authRes.user);
    setIsAuthorizedAdmin(check.isAdmin);
    return {
      accessToken: authRes.accessToken,
      isAdmin: check.isAdmin,
      email: authRes.user.email || '',
    };
  };

  const handleAdminGoogleSignIn = async () => {
    setAdminLoginBusy(true);
    setSheetsCardError(null);
    try {
      const user = await signInAdminWithGoogle();
      setFbUser(user);
      setHasWorkspaceToken(Boolean(getWorkspaceSheetsAccessToken()));
      const check = await checkIsAuthorizedAdmin(user);
      setIsAuthorizedAdmin(check.isAdmin);
      if (check.isAdmin) {
        onToast('✅', `เชื่อมต่อ Google (${user.email}) พร้อมอัปเดต Google Sheets แล้ว!`);
      } else {
        onToast('⚠️', `เชื่อมต่อบัญชี ${user.email || ''} แล้ว (สร้าง/อัปเดตชีตบน Drive ส่วนตัวได้)`);
      }
    } catch (err) {
      handleSheetsActionError(err, 'update');
    } finally {
      setAdminLoginBusy(false);
    }
  };

  const handleAdminSignOut = async () => {
    clearWorkspaceSheetsAccessToken();
    setHasWorkspaceToken(false);
    await signOutFirebase();
    setIsAuthorizedAdmin(false);
    setSheetsCardError(null);
    onToast('👋', 'ออกจากระบบผู้ดูแลแล้ว (ยังคงดูสถิติและดาวน์โหลดได้ปกติ)');
  };

  const handleSheetsActionError = (err: unknown, mode: 'create' | 'update') => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    const msg = err instanceof Error ? err.message : String(err);
    const combined = `${code} ${msg}`;

    if (msg === 'MISSING_SHEETS_SCOPE' || msg.includes('MISSING_SHEETS_SCOPE')) {
      clearWorkspaceSheetsAccessToken();
      setHasWorkspaceToken(false);
      setSheetsCardError({
        kind: 'scope',
        message:
          'ยังไม่ได้ติ๊กถูกอนุญาตสิทธิ์ Google Sheets ในหน้าต่าง Google ค่ะ (กดลองใหม่แล้วติ๊กถูก ✅ ช่องสิทธิ์ Google Sheets / Google Drive ก่อนกด Continue)',
      });
      onToast('⚠️', 'กรุณาติ๊กถูกอนุญาตสิทธิ์ Google Sheets ก่อนกด Continue');
      return;
    }

    if (msg === 'SHEETS_API_DISABLED' || msg.includes('SHEETS_API_DISABLED')) {
      setSheetsCardError({
        kind: 'api_disabled',
        message:
          'โปรเจกต์ Google Cloud ยังไม่ได้เปิดใช้งาน Google Sheets API กรุณากดปุ่มเปิดใช้งาน Google Sheets API 1 ครั้งแล้วกลับมากดอัปเดตใหม่ได้เลยค่ะ',
      });
      onToast('⚠️', 'กรุณาเปิดใช้งาน Google Sheets API ก่อนค่ะ');
      return;
    }

    if (msg.startsWith('NO_SHEET_PERMISSION:') || msg.startsWith('SHEET_NOT_FOUND:')) {
      setSheetsCardError({
        kind: 'no_permission',
        message:
          'บัญชี Google ปัจจุบันไม่มีสิทธิ์แก้ไขไฟล์ Google Sheets ที่เชื่อมอยู่ (อาจถูกสร้างจากบัญชีอื่น ถูกลบ หรืออยู่นอกสิทธิ์ Google Drive) กรุณากดปุ่ม "สร้างไฟล์ Google Sheets ใหม่ใน Google Drive ของฉัน" ด้านล่างเพื่อสร้างและอัปเดตสถิติล่าสุดทันทีค่ะ',
      });
      onToast('⚠️', 'ไม่มีสิทธิ์แก้ไขไฟล์ชีตเดิม — กดสร้างไฟล์ใหม่ใน Drive ของคุณได้เลย');
      return;
    }

    if (
      msg === 'POPUP_TIMEOUT' ||
      combined.includes('POPUP_TIMEOUT') ||
      combined.includes('popup-closed-by-user') ||
      combined.includes('popup-blocked') ||
      combined.includes('cancelled-popup-request') ||
      combined.includes('unauthorized-domain')
    ) {
      clearWorkspaceSheetsAccessToken();
      setHasWorkspaceToken(false);
      setSheetsCardError({
        kind: 'popup',
        message: combined.includes('unauthorized-domain')
          ? `โดเมนปัจจุบัน (${typeof window !== 'undefined' ? window.location.hostname : ''}) ยังไม่ได้อนุญาตใน Firebase Auth`
          : msg === 'POPUP_TIMEOUT'
            ? 'หน้าต่างยืนยันสิทธิ์ Google ใช้เวลานานเกินไปหรือถูกบล็อกในกรอบพรีวิว กรุณากดปุ่ม "เปิดหน้าหลังบ้านในแท็บใหม่" แล้วกดอัปเดต Google Sheets อีกครั้งค่ะ'
            : 'หน้าต่างขอสิทธิ์ Google ถูกบล็อกหรือปิดก่อนเสร็จสิ้น กรุณากด "Sign in with Google" ด้านบนก่อน หรือกดเปิดหน้าหลังบ้านในแท็บใหม่ค่ะ',
      });
      onToast(
        '⚠️',
        mode === 'create' ? 'ยังไม่ได้อนุญาตสิทธิ์สร้าง Google Sheets' : 'ยังไม่ได้อนุญาตสิทธิ์อัปเดต Google Sheets'
      );
      return;
    }

    clearWorkspaceSheetsAccessToken();
    setHasWorkspaceToken(false);
    const fallbackText =
      msg || (mode === 'create' ? 'ไม่สามารถสร้างไฟล์ Google Sheets ได้' : 'อัปเดตข้อมูลเข้า Google Sheets ไม่สำเร็จ');
    setSheetsCardError({ kind: 'other', message: fallbackText });
    onToast('⚠️', fallbackText);
  };

  const raceTimeout = async <T,>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> => {
    let timerId: number | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timerId = window.setTimeout(() => reject(new Error(timeoutMessage)), ms);
    });
    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timerId !== undefined) window.clearTimeout(timerId);
    }
  };

  const handleCreateMasterGoogleSheet = async (forceRefreshToken = false) => {
    setSheetsActionBusy(true);
    setSheetsCardError(null);
    setSheetsStatusStep('กำลังเปิดหน้าต่างยืนยันสิทธิ์บัญชี Google...');
    try {
      let authCtx = await ensureWorkspaceTokenWithCheck(forceRefreshToken);
      setSheetsStatusStep('กำลังเตรียมสถิติผู้ใช้งานจริงทั้งหมด...');
      const allEvents = await raceTimeout(
        listRecentAnonStatsEvents(5000).catch(() => recentEvents),
        10000,
        'FETCH_EVENTS_TIMEOUT'
      ).catch(() => recentEvents);

      setSheetsStatusStep('กำลังสร้าง Google Sheets ครบ 6 ชีตลง Google Drive ของคุณ...');
      let created;
      try {
        created = await createMasterAnalyticsSpreadsheet(authCtx.accessToken, allEvents);
      } catch (innerErr) {
        if (innerErr instanceof Error && innerErr.message === 'WORKSPACE_TOKEN_EXPIRED') {
          setSheetsStatusStep('สิทธิ์หมดอายุ กำลังขอสิทธิ์ Google ใหม่...');
          authCtx = await ensureWorkspaceTokenWithCheck(true);
          created = await createMasterAnalyticsSpreadsheet(authCtx.accessToken, allEvents);
        } else {
          throw innerErr;
        }
      }

      // Immediately update UI with the created Google Sheet so user gets the link right away
      setSheetUrlInput(created.spreadsheetUrl);
      setSavedConfig((prev) => ({
        appsScriptUrl: prev?.appsScriptUrl || '',
        spreadsheetId: created.spreadsheetId,
        spreadsheetUrl: created.spreadsheetUrl,
        spreadsheetTitle: created.title,
        updatedByEmail: authCtx.email || prev?.updatedByEmail || '',
      }));
      setLastSheetsSyncInfo({
        rows: created.updatedRows,
        at: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }),
        url: created.spreadsheetUrl,
      });

      savePersonalSheetConfig({
        spreadsheetId: created.spreadsheetId,
        spreadsheetUrl: created.spreadsheetUrl,
        spreadsheetTitle: created.title,
        updatedByEmail: authCtx.email,
      });

      if (authCtx.isAdmin) {
        setSheetsStatusStep('กำลังบันทึกลิงก์ไฟล์ Google Sheets ลงระบบกลาง...');
        try {
          await raceTimeout(
            savePublicAnalyticsConfig({
              appsScriptUrl: savedConfig?.appsScriptUrl || '',
              spreadsheetId: created.spreadsheetId,
              spreadsheetUrl: created.spreadsheetUrl,
              spreadsheetTitle: created.title,
            }),
            10000,
            'บันทึกลิงก์ลงฐานข้อมูลใช้เวลานานเกินกำหนด (ไฟล์ Google Sheets ถูกสร้างเรียบร้อยแล้ว — กด "บันทึกลิงก์" ด้านล่างอีกครั้งได้)'
          );
          clearCachedAnalyticsEndpoint();
          onToast('🎉', 'สร้าง Google Sheets (6 ชีต) ลง Google Drive สำเร็จแล้ว!');
        } catch (saveErr) {
          const saveMsg = saveErr instanceof Error ? saveErr.message : 'บันทึกลิงก์ลงระบบไม่สำเร็จ';
          setSheetsCardError({
            kind: 'other',
            message: `สร้างไฟล์ Google Sheets สำเร็จแล้ว! แต่${saveMsg}`,
          });
          onToast('⚠️', 'สร้าง Google Sheets แล้ว แต่ยังบันทึกลิงก์ลงระบบกลางไม่สำเร็จ');
        }
      } else {
        onToast('🎉', 'สร้าง Google Sheets (6 ชีต) ลง Google Drive ของคุณสำเร็จแล้ว!');
      }

      const unsyncedIds = allEvents.filter((e) => !e.syncedToSheets).map((e) => e.id);
      if (unsyncedIds.length > 0 && authCtx.isAdmin) {
        void markAnonStatsEventsSynced(unsyncedIds).catch(() => {});
      }
      void loadCloudSheetState();
    } catch (err) {
      handleSheetsActionError(err, 'create');
    } finally {
      setSheetsActionBusy(false);
      setSheetsStatusStep(null);
    }
  };

  const executeUpdateExistingGoogleSheet = async () => {
    setConfirmSheetsSyncOpen(false);
    setSheetsActionBusy(true);
    setSheetsCardError(null);
    setSheetsStatusStep('กำลังตรวจสอบสิทธิ์ Google Sheets...');
    try {
      const targetId =
        (linkedSheetUrl ? extractSpreadsheetIdFromUrl(linkedSheetUrl) : '') ||
        savedConfig?.spreadsheetId ||
        '';
      if (!targetId) {
        throw new Error('SHEET_NOT_FOUND:ไม่พบรหัสไฟล์ Google Sheets กรุณากดสร้างไฟล์ Google Sheets ใหม่ก่อนค่ะ');
      }

      let authCtx = await ensureWorkspaceTokenWithCheck();
      setSheetsStatusStep('กำลังเตรียมสถิติล่าสุดจากระบบ...');
      const allEvents = await raceTimeout(
        listRecentAnonStatsEvents(5000).catch(() => recentEvents),
        10000,
        'FETCH_EVENTS_TIMEOUT'
      ).catch(() => recentEvents);

      setSheetsStatusStep('กำลังอัปเดตสถิติทั้ง 6 ชีตเข้า Google Sheets...');
      let updated;
      try {
        updated = await updateExistingAnalyticsSpreadsheet(authCtx.accessToken, targetId, allEvents);
      } catch (innerErr) {
        if (innerErr instanceof Error && innerErr.message === 'WORKSPACE_TOKEN_EXPIRED') {
          setSheetsStatusStep('สิทธิ์หมดอายุ กำลังขอสิทธิ์ Google ใหม่...');
          authCtx = await ensureWorkspaceTokenWithCheck(true);
          updated = await updateExistingAnalyticsSpreadsheet(authCtx.accessToken, targetId, allEvents);
        } else {
          throw innerErr;
        }
      }

      setSheetUrlInput(updated.spreadsheetUrl);
      setSavedConfig((prev) => ({
        appsScriptUrl: prev?.appsScriptUrl || '',
        spreadsheetId: updated.spreadsheetId,
        spreadsheetUrl: updated.spreadsheetUrl,
        spreadsheetTitle: updated.title,
        updatedByEmail: authCtx.email || prev?.updatedByEmail || '',
      }));
      setLastSheetsSyncInfo({
        rows: updated.updatedRows,
        cells: updated.updatedCells,
        at: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }),
        url: updated.spreadsheetUrl,
      });

      savePersonalSheetConfig({
        spreadsheetId: updated.spreadsheetId,
        spreadsheetUrl: updated.spreadsheetUrl,
        spreadsheetTitle: updated.title,
        updatedByEmail: authCtx.email,
      });

      if (authCtx.isAdmin) {
        await raceTimeout(
          savePublicAnalyticsConfig({
            appsScriptUrl: savedConfig?.appsScriptUrl || '',
            spreadsheetId: updated.spreadsheetId,
            spreadsheetUrl: updated.spreadsheetUrl,
            spreadsheetTitle: updated.title,
          }),
          10000,
          'อัปเดต Google Sheets สำเร็จแล้ว (บันทึกเวลาลงระบบใช้เวลานานเกินกำหนด)'
        ).catch(() => {});
        clearCachedAnalyticsEndpoint();
      }

      onToast(
        '✅',
        `อัปเดตสถิติล่าสุด (${updated.updatedRows} แถว / ${updated.updatedCells} ช่อง) เข้า Google Sheets แล้ว!`
      );

      const unsyncedIds = allEvents.filter((e) => !e.syncedToSheets).map((e) => e.id);
      if (unsyncedIds.length > 0 && authCtx.isAdmin) {
        void markAnonStatsEventsSynced(unsyncedIds).catch(() => {});
      }
      void loadCloudSheetState();
    } catch (err) {
      handleSheetsActionError(err, 'update');
    } finally {
      setSheetsActionBusy(false);
      setSheetsStatusStep(null);
    }
  };

  const handleSaveManualSheetLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUrl = sheetUrlInput.trim();
    if (!isSafeGoogleSheetsUrl(cleanUrl)) {
      setSheetsCardError({
        kind: 'other',
        message: 'กรุณาวางลิงก์ Google Sheets ที่ขึ้นต้นด้วย https://docs.google.com/spreadsheets/d/...',
      });
      return;
    }
    setSavingLinkBusy(true);
    setSheetsCardError(null);
    try {
      const sheetId = extractSpreadsheetIdFromUrl(cleanUrl);
      const sheetTitle = 'Buddy Heal Jai — Analytics Stats (6 Sheets)';
      savePersonalSheetConfig({
        spreadsheetId: sheetId,
        spreadsheetUrl: cleanUrl,
        spreadsheetTitle: sheetTitle,
        updatedByEmail: fbUser?.email || '',
      });
      let adminNow = isAuthorizedAdmin;
      if (!adminNow && !fbUser) {
        await handleAdminGoogleSignIn();
        adminNow = auth.currentUser
          ? (await checkIsAuthorizedAdmin(auth.currentUser).catch(() => ({ isAdmin: false }))).isAdmin
          : false;
      }
      if (adminNow) {
        await savePublicAnalyticsConfig({
          appsScriptUrl: savedConfig?.appsScriptUrl || '',
          spreadsheetId: sheetId,
          spreadsheetUrl: cleanUrl,
          spreadsheetTitle: sheetTitle,
        });
        clearCachedAnalyticsEndpoint();
      }
      onToast('✅', 'เชื่อมลิงก์ Google Sheets แล้ว!');
      await loadCloudSheetState();
    } catch (err) {
      setSheetsCardError({
        kind: 'other',
        message: err instanceof Error ? err.message : 'ไม่สามารถบันทึกลิงก์ได้',
      });
    } finally {
      setSavingLinkBusy(false);
    }
  };

  const handleSaveAppsScriptUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanScriptUrl = appsScriptInput.trim();
    if (!isValidAppsScriptUrl(cleanScriptUrl)) {
      setSheetsCardError({
        kind: 'other',
        message:
          'URL ของ Google Apps Script ไม่ถูกต้อง ต้องขึ้นต้นด้วย https://script.google.com/macros/s/ และลงท้ายด้วย /exec',
      });
      return;
    }
    setSavingScriptBusy(true);
    setSheetsCardError(null);
    try {
      const ping = await pingAppsScriptConnection(cleanScriptUrl);
      if (!isAuthorizedAdmin) {
        await handleAdminGoogleSignIn();
      }
      const nextSheetUrl = ping.spreadsheetUrl || savedConfig?.spreadsheetUrl || '';
      const nextSheetId =
        ping.spreadsheetId ||
        (nextSheetUrl ? extractSpreadsheetIdFromUrl(nextSheetUrl) : savedConfig?.spreadsheetId || '');
      await savePublicAnalyticsConfig({
        appsScriptUrl: cleanScriptUrl,
        spreadsheetId: nextSheetId,
        spreadsheetUrl: nextSheetUrl,
        spreadsheetTitle: ping.title || savedConfig?.spreadsheetTitle || 'Buddy Heal Jai Live Analytics',
      });
      clearCachedAnalyticsEndpoint();
      if (pendingEvents.length > 0) {
        await syncPendingEventsViaAppsScript(cleanScriptUrl, pendingEvents).catch(() => 0);
      }
      onToast('🎉', 'เชื่อมต่อ Google Apps Script Auto-Sync สำเร็จแล้ว!');
      await loadCloudSheetState();
    } catch (err) {
      setSheetsCardError({
        kind: 'other',
        message: err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อ Google Apps Script ได้',
      });
    } finally {
      setSavingScriptBusy(false);
    }
  };

  const handleSyncPendingViaAppsScript = async () => {
    if (!validAppsScriptUrl) return;
    setSheetsActionBusy(true);
    setSheetsStatusStep('กำลังซิงค์สถิติที่รอเข้า Google Sheets ผ่าน Apps Script...');
    try {
      const count = await syncPendingEventsViaAppsScript(validAppsScriptUrl, pendingEvents);
      onToast('✅', `ซิงค์ข้อมูล ${count} รายการเข้า Google Sheets สำเร็จแล้ว!`);
      await loadCloudSheetState();
    } catch (err) {
      setSheetsCardError({
        kind: 'other',
        message: err instanceof Error ? err.message : 'ซิงค์ผ่าน Apps Script ไม่สำเร็จ',
      });
    } finally {
      setSheetsActionBusy(false);
      setSheetsStatusStep(null);
    }
  };

  const activeTrends = useMemo(() => {
    if (trendPeriod === 'weekly') return dashboard.weeklyTrends;
    if (trendPeriod === 'monthly') return dashboard.monthlyTrends;
    return dashboard.dailyTrends;
  }, [dashboard.dailyTrends, dashboard.monthlyTrends, dashboard.weeklyTrends, trendPeriod]);

  const maxTrendVisits = useMemo(
    () => Math.max(1, ...activeTrends.map((t) => Math.max(t.totalVisits, t.activitiesCount + t.gamesPlayed))),
    [activeTrends]
  );

  const stressBreakdown = dashboard.stressTierBreakdown || {
    preNormal: 0,
    preModerate: 0,
    preHigh: 0,
    postNormal: 0,
    postModerate: 0,
    postHigh: 0,
  };
  const totalPreStress =
    stressBreakdown.preNormal + stressBreakdown.preModerate + stressBreakdown.preHigh;
  const totalPostStress =
    stressBreakdown.postNormal + stressBreakdown.postModerate + stressBreakdown.postHigh;

  return (
    <div className="min-h-screen bg-pastel-canvas text-ink flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-sky-100 shadow-xs">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-[#60B5FF] to-[#5CC9A7] text-white shadow-2xs shrink-0">
                <BarChart3 className="w-4 h-4" />
              </span>
              <h1 className="font-display font-bold text-base sm:text-lg text-ink truncate">
                หลังบ้านสถิติ &amp; Google Sheets — Buddy Heal Jai
              </h1>
              <span className="text-[11px] font-display font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                🔓 เปิดดู &amp; ดาวน์โหลดได้ทุกคนที่มีลิงก์
              </span>
            </div>
            <p className="text-[11px] text-ink-muted mt-0.5 truncate">
              แหล่งข้อมูล: {dataSourceLabel} • อัปเดตล่าสุด {dashboard.generatedAt || '-'} น.
              {fbUser?.email ? ` • ล็อกอินผู้ดูแล: ${fbUser.email}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await copyToClipboardSafe(shareableAdminUrl);
                onToast('🔗', 'คัดลอกลิงก์หน้าหลังบ้านแล้ว ส่งให้ใครเปิดดูและดาวน์โหลดได้เลย!');
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-display font-semibold text-xs inline-flex items-center gap-1.5 transition"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>คัดลอกลิงก์หน้าหลังบ้าน</span>
            </button>
            <button
              type="button"
              disabled={loadingCloudStats}
              onClick={() => void loadCloudSheetState()}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-display font-semibold text-xs inline-flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingCloudStats ? 'animate-spin' : ''}`} />
              <span>รีเฟรช</span>
            </button>
            <button
              type="button"
              onClick={onExitAdmin}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-ink font-display font-semibold text-xs inline-flex items-center gap-1.5 transition"
            >
              <Home className="w-3.5 h-3.5" />
              <span>หน้าเว็บหลัก</span>
            </button>
            {fbUser && (
              <button
                type="button"
                onClick={() => void handleAdminSignOut()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-display font-semibold text-xs inline-flex items-center gap-1.5 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>ออก</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-7 space-y-6 flex-1">
        {/* Shareable Link & Pure Google Sheets Control Hero Card */}
        <section className="rounded-3xl bg-white p-5 sm:p-6 shadow-soft border border-emerald-200 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-display font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-3 py-0.5 rounded-full">
                  📗 ระบบหลังบ้าน Google Sheets ออนไลน์ (ครบ 6 ชีต)
                </span>
                {linkedSheetUrl ? (
                  <span className="text-[11px] font-display font-bold text-sky-800 bg-sky-50 border border-sky-200 px-2.5 py-0.5 rounded-full">
                    ✅ เชื่อมต่อ Google Sheets แล้ว
                  </span>
                ) : (
                  <span className="text-[11px] font-display font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                    ⏳ รอสร้าง / เชื่อมไฟล์ Google Sheets
                  </span>
                )}
                {validAppsScriptUrl && (
                  <span className="text-[11px] font-display font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2.5 py-0.5 rounded-full">
                    ⚡ Auto-Sync Real-time เปิดอยู่
                  </span>
                )}
                <span className="text-xs font-display font-semibold text-ink-muted">
                  ({recentEvents.length.toLocaleString()} เหตุการณ์ • ไม่ระบุตัวตนตาม PDPA)
                </span>
              </div>
              <h2 className="font-display font-bold text-lg sm:text-xl text-ink">
                เก็บสถิติการใช้งานเว็บไซต์ทั้งหมดลง Google Sheets
              </h2>
              <p className="text-xs text-ink-muted leading-relaxed">
                กดสร้างไฟล์ Google Sheets ครบ 6 ชีตลง Google Drive ของคุณ และกดอัปเดตสถิติล่าสุดเข้า Google Sheets ได้ทันทีทุกเมื่อ พร้อมเปิดดูและส่งออก CSV จากลิงก์หน้าหลังบ้านแยกนี้ได้เลย
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5 shrink-0">
                  {linkedSheetUrl && linkedSheetDownloadUrls ? (
                <>
                  <button
                    type="button"
                    disabled={sheetsActionBusy}
                    onClick={() => setConfirmSheetsSyncOpen(true)}
                    className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-display font-bold text-sm shadow-sm inline-flex items-center gap-2 transition disabled:opacity-60"
                  >
                    <RefreshCw className={`w-4 h-4 ${sheetsActionBusy ? 'animate-spin' : ''}`} />
                    <span>{sheetsActionBusy ? 'กำลังอัปเดต...' : 'อัปเดตสถิติเข้า Google Sheets'}</span>
                  </button>
                  <a
                    href={linkedSheetDownloadUrls.editUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-sm shadow-sm inline-flex items-center gap-2 transition"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>เปิดชีตออนไลน์</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    disabled={sheetsActionBusy}
                    onClick={() => void handleCreateMasterGoogleSheet(false)}
                    className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-display font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 transition disabled:opacity-60"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>สร้างไฟล์ชีตใหม่ (6 ชีต)</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={sheetsActionBusy}
                    onClick={() => void handleCreateMasterGoogleSheet(false)}
                    className="min-h-[48px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-sm shadow-sm inline-flex items-center gap-2 transition disabled:opacity-60"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>
                      {sheetsActionBusy ? 'กำลังสร้าง Google Sheets...' : 'กดสร้าง Google Sheets (6 ชีต)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAdminSettings(true)}
                    className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 font-display font-bold text-xs sm:text-sm inline-flex items-center gap-2 transition"
                  >
                    <Settings className="w-4 h-4" />
                    <span>วางลิงก์ชีตที่มีอยู่</span>
                  </button>
                </>
              )}

              {!hasWorkspaceToken ? (
                <button
                  type="button"
                  disabled={adminLoginBusy || sheetsActionBusy}
                  onClick={() => void handleAdminGoogleSignIn()}
                  className="min-h-[48px] px-4 py-2.5 rounded-2xl bg-white hover:bg-slate-50 text-[#1F1F1F] border border-[#747775]/45 font-display font-semibold text-xs sm:text-sm shadow-2xs inline-flex items-center gap-2 transition disabled:opacity-50"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>{adminLoginBusy ? 'กำลังเชื่อมต่อ...' : 'Sign in with Google'}</span>
                </button>
              ) : (
                <span className="min-h-[48px] px-3.5 py-2 rounded-2xl bg-emerald-50 text-emerald-800 border border-emerald-200 font-display font-semibold text-xs inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Google Sheets พร้อมซิงค์{fbUser?.email ? ` (${fbUser.email})` : ''}</span>
                </span>
              )}
            </div>
          </div>

          {/* Live Google Sheets Action Progress, Success & Error Banners (Always Visible) */}
          {sheetsActionBusy && sheetsStatusStep && (
            <div className="rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 text-xs text-sky-900 font-display font-semibold flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="animate-spin inline-block">⏳</span>
                <span>{sheetsStatusStep}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSheetsActionBusy(false);
                  setSheetsStatusStep(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold"
              >
                ยกเลิก / รีเซ็ต
              </button>
            </div>
          )}

          {lastSheetsSyncInfo && !sheetsActionBusy && !sheetsCardError && (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  อัปเดตข้อมูลเข้า Google Sheets เรียบร้อยแล้วเมื่อ {lastSheetsSyncInfo.at} น. (
                  {lastSheetsSyncInfo.rows.toLocaleString()} แถว
                  {lastSheetsSyncInfo.cells ? ` • ${lastSheetsSyncInfo.cells.toLocaleString()} ช่อง` : ''})
                </span>
              </div>
              {(lastSheetsSyncInfo.url || linkedSheetDownloadUrls?.editUrl) && (
                <a
                  href={lastSheetsSyncInfo.url || linkedSheetDownloadUrls?.editUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-[11px] shrink-0 transition"
                >
                  <span>เปิดดู Google Sheets ที่อัปเดตแล้ว</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {sheetsCardError && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 space-y-2.5 text-xs text-rose-900">
              <p className="font-display font-bold leading-relaxed">⚠️ {sheetsCardError.message}</p>
              <div className="flex flex-wrap gap-2">
                {sheetsCardError.kind === 'no_permission' && (
                  <button
                    type="button"
                    disabled={sheetsActionBusy}
                    onClick={() => void handleCreateMasterGoogleSheet(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-xs shadow-2xs transition disabled:opacity-60"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>สร้างไฟล์ Google Sheets ใหม่ใน Google Drive ของฉัน</span>
                  </button>
                )}
                {sheetsCardError.kind === 'scope' && (
                  <button
                    type="button"
                    disabled={sheetsActionBusy}
                    onClick={() => void handleAdminGoogleSignIn()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-display font-bold text-xs transition disabled:opacity-60"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>ขอสิทธิ์ Google Sheets ใหม่อีกครั้ง</span>
                  </button>
                )}
                {sheetsCardError.kind === 'api_disabled' && (
                  <a
                    href="https://console.cloud.google.com/apis/library/sheets.googleapis.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-display font-bold text-xs"
                  >
                    🔌 เปิด Google Cloud Console เพื่อเปิดใช้งาน Sheets API
                  </a>
                )}
                {sheetsCardError.kind === 'popup' && (
                  <a
                    href={shareableAdminUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-xs"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>เปิดหน้าหลังบ้านในแท็บใหม่</span>
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Shareable Link Box */}
          <div className="rounded-2xl bg-sky-50/75 border border-sky-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-[11px] font-display font-bold text-sky-900">
                🔗 ลิงก์หน้าหลังบ้านแยก (แชร์ให้ทุกคนที่มีลิงก์เข้าดูสถิติและใช้งาน Google Sheets ได้เลย):
              </p>
              <p className="text-xs font-mono text-sky-800 truncate select-all mt-0.5">
                {shareableAdminUrl}
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                await copyToClipboardSafe(shareableAdminUrl);
                onToast('📋', 'คัดลอกลิงก์หน้าหลังบ้านแล้ว');
              }}
              className="shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 font-display font-semibold text-xs inline-flex items-center gap-1.5 transition"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>คัดลอกลิงก์</span>
            </button>
          </div>

          {/* Pure Google Sheets Quick Export & Copy Actions */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-display font-bold text-emerald-900 mr-1">
                  📋 คัดลอกตารางไปวางใน Google Sheets (Ctrl+V):
                </span>
                {SHEET_TABS_ORDER.map((tab) => (
                  <button
                    key={`copy_${tab}`}
                    type="button"
                    onClick={() => void handleCopyTabForGoogleSheets(tab)}
                    title={`คัดลอกชีต ${SHEET_TAB_THAI_LABELS[tab]} เพื่อวางใน Google Sheets`}
                    className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 font-display font-semibold text-[11px] inline-flex items-center gap-1 transition"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{tab}</span>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {linkedSheetDownloadUrls && (
                  <>
                    <a
                      href={linkedSheetDownloadUrls.csvUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 font-display font-semibold text-[11px] inline-flex items-center gap-1 transition"
                    >
                      <Download className="w-3 h-3" />
                      <span>ส่งออก CSV จาก Google Sheets</span>
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        await copyToClipboardSafe(linkedSheetDownloadUrls.editUrl);
                        onToast('📋', 'คัดลอกลิงก์ Google Sheets ออนไลน์แล้ว');
                      }}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-ink border border-slate-200 font-display font-semibold text-[11px] inline-flex items-center gap-1 transition"
                    >
                      <Copy className="w-3 h-3" />
                      <span>คัดลอกลิงก์ชีต</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowAdminSettings((v) => !v)}
                  className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 font-display font-semibold text-[11px] inline-flex items-center gap-1 transition"
                >
                  <Settings className="w-3 h-3" />
                  <span>{showAdminSettings ? 'ซ่อนตั้งค่าเชื่อม Google Sheets' : 'เชื่อม/อัปเดต Google Sheets ออนไลน์'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-display font-semibold text-ink-muted mr-1">
                📄 หรือส่งออก CSV สำหรับนำเข้า Google Sheets (File &gt; Import):
              </span>
              {SHEET_TABS_ORDER.map((tab) => (
                <button
                  key={`csv_${tab}`}
                  type="button"
                  onClick={() => handleDownloadCsv(tab)}
                  title={SHEET_TAB_THAI_LABELS[tab]}
                  className="px-2.5 py-1 rounded-xl bg-slate-50 hover:bg-sky-50 text-ink hover:text-sky-900 border border-slate-200 hover:border-sky-200 font-display font-semibold text-[11px] inline-flex items-center gap-1 transition"
                >
                  <Download className="w-3 h-3" />
                  <span>{tab}.csv</span>
                </button>
              ))}
            </div>
          </div>

          {/* Admin Google Sheets Sync & Auto-Save Drawer */}
          {showAdminSettings && (
            <div className="rounded-2xl bg-pastelCream/60 border border-amber-200 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-sm sm:text-base text-ink flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-emerald-600" />
                    <span>เชื่อมต่อและอัปเดตข้อมูลเข้า Google Sheets ออนไลน์ (Google Drive)</span>
                  </h3>
                  <p className="text-xs text-ink-muted mt-0.5">
                    สร้าง/อัปเดตไฟล์ Google Sheets ครบ 6 ชีตบน Google Drive หรือเชื่อม Google Apps Script เพื่อบันทึกสถิติเข้าชีตอัตโนมัติทุกครั้งที่มีคนใช้งาน
                  </p>
                </div>
                {(!isAuthorizedAdmin || !hasWorkspaceToken) && (
                  <div className="flex flex-col items-end gap-1">
                    <button
                      type="button"
                      disabled={adminLoginBusy}
                      onClick={() => void handleAdminGoogleSignIn()}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-[#1F1F1F] border border-[#747775]/40 font-display font-semibold text-xs shadow-2xs inline-flex items-center gap-2 transition disabled:opacity-50"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                        />
                      </svg>
                      <span>{adminLoginBusy ? 'กำลังเข้าสู่ระบบ...' : 'Sign in with Google'}</span>
                    </button>
                    <span className="text-[10px] text-ink-muted">
                      เชื่อมต่อบัญชี Google เพื่อบันทึกลิงก์และสร้างชีตบน Drive
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Method 1: 1-Click Create/Update Google Sheet via Google OAuth */}
                <div className="rounded-2xl bg-white border border-emerald-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display font-bold text-xs text-emerald-900">
                      วิธีที่ 1: สร้างหรืออัปเดตไฟล์ Google Sheets (6 ชีต) ด้วยบัญชี Google
                    </p>
                    {linkedSheetUrl && (
                      <span className="text-[10px] font-display font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        เชื่อมแล้ว
                      </span>
                    )}
                  </div>

                  {!linkedSheetUrl ? (
                    <button
                      type="button"
                      disabled={sheetsActionBusy}
                      onClick={() => void handleCreateMasterGoogleSheet(false)}
                      className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-xs shadow-2xs transition disabled:opacity-60"
                    >
                      {sheetsActionBusy ? '⏳ กำลังสร้างไฟล์ Google Sheets...' : '✨ สร้างไฟล์ Google Sheets (6 ชีต) ลง Google Drive'}
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[11px] text-ink-muted">
                        ไฟล์: <strong className="text-ink">{savedConfig?.spreadsheetTitle || 'Buddy Heal Jai Analytics'}</strong>
                        {lastSheetsSyncInfo ? ` • อัปเดตล่าสุด ${lastSheetsSyncInfo.at} น. (${lastSheetsSyncInfo.rows} แถว)` : ''}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={sheetsActionBusy}
                          onClick={() => setConfirmSheetsSyncOpen(true)}
                          className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-display font-bold text-xs transition disabled:opacity-50"
                        >
                          {sheetsActionBusy ? '⏳ กำลังอัปเดต...' : '🔄 อัปเดตสถิติล่าสุดเข้า Google Sheets'}
                        </button>
                        <button
                          type="button"
                          disabled={sheetsActionBusy}
                          onClick={() => void handleCreateMasterGoogleSheet(false)}
                          className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-display font-semibold text-xs transition disabled:opacity-50"
                        >
                          ✨ สร้างไฟล์ใหม่
                        </button>
                      </div>
                      <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-relaxed">
                        💡 เคล็ดลับ: เปิดไฟล์ Google Sheets แล้วกดปุ่ม <strong>แชร์ (Share)</strong> → เปลี่ยนเป็น <strong>ทุกคนที่มีลิงก์ (Anyone with the link: Viewer)</strong> เพื่อให้ทุกคนที่เข้าหน้าหลังบ้านนี้กดเปิดและโหลดจาก Google Sheets ออนไลน์ได้ทันทีค่ะ
                      </p>
                    </div>
                  )}

                  {/* Manual sheet link input */}
                  <form onSubmit={handleSaveManualSheetLink} className="space-y-2 pt-2 border-t border-slate-100">
                    <label className="block text-[11px] font-display font-semibold text-ink-muted">
                      หรือวางลิงก์ Google Sheets ที่มีอยู่แล้ว:
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={sheetUrlInput}
                        onChange={(e) => setSheetUrlInput(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className="flex-1 min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="submit"
                        disabled={savingLinkBusy}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-display font-bold text-xs shrink-0 disabled:opacity-50"
                      >
                        {savingLinkBusy ? 'บันทึก...' : 'บันทึกลิงก์'}
                      </button>
                    </div>
                  </form>
                </div>

                {/* Method 2: Real-time Auto-Sync via Apps Script */}
                <div className="rounded-2xl bg-white border border-sky-200 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display font-bold text-xs text-sky-900">
                      วิธีที่ 2: เก็บลง Google Sheets อัตโนมัติแบบ Real-time (Apps Script)
                    </p>
                    {validAppsScriptUrl && (
                      <span className="text-[10px] font-display font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">
                        Auto-Sync เปิดอยู่
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-ink-muted leading-relaxed">
                    เมื่อวาง Web App URL จาก Google Apps Script แล้ว ทุกครั้งที่มีผู้ใช้งานเข้าชม ทำกิจกรรม หรือเล่นเกม ระบบจะส่งข้อมูลไปเก็บไว้ใน Google Sheets ให้อัตโนมัติทันที
                  </p>
                  <form onSubmit={handleSaveAppsScriptUrl} className="space-y-2">
                    <input
                      type="url"
                      value={appsScriptInput}
                      onChange={(e) => setAppsScriptInput(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-ink"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={savingScriptBusy}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-display font-bold text-xs disabled:opacity-60"
                      >
                        {savingScriptBusy ? 'กำลังเชื่อมต่อ...' : 'บันทึก & ทดสอบ Apps Script'}
                      </button>
                      {validAppsScriptUrl && pendingEvents.length > 0 && (
                        <button
                          type="button"
                          disabled={sheetsActionBusy}
                          onClick={() => void handleSyncPendingViaAppsScript()}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-xs disabled:opacity-50"
                        >
                          ซิงค์ที่ค้าง ({pendingEvents.length})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowAppsScriptCode((v) => !v)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-ink font-display font-semibold text-xs"
                      >
                        {showAppsScriptCode ? 'ซ่อนโค้ด Apps Script' : 'ดู/คัดลอกโค้ด Apps Script'}
                      </button>
                    </div>
                  </form>

                  {showAppsScriptCode && (
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-display font-bold text-ink">
                          นำไปวางใน Extensions &gt; Apps Script แล้ว Deploy เป็น Web App (Anyone)
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await copyToClipboardSafe(APPS_SCRIPT_ANALYTICS_CODE);
                            onToast('📋', 'คัดลอกโค้ด Google Apps Script แล้ว!');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-sky-100 text-sky-900 font-display font-bold text-[11px]"
                        >
                          📋 คัดลอกโค้ดทั้งหมด
                        </button>
                      </div>
                      <pre className="max-h-40 overflow-auto rounded-xl bg-slate-900 text-slate-100 p-3 text-[10px] leading-relaxed">
                        {APPS_SCRIPT_ANALYTICS_CODE}
                      </pre>
                    </div>
                  )}
                </div>
              </div>

            </div>
          )}
        </section>

        {loadError && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-900 flex items-center justify-between gap-3">
            <span>⚠️ โหลดสถิติบางส่วนไม่สำเร็จ: {loadError}</span>
            <button
              type="button"
              onClick={() => void loadCloudSheetState()}
              className="px-3 py-1.5 rounded-xl bg-white border border-rose-200 font-display font-bold text-rose-800 shrink-0"
            >
              ลองใหม่
            </button>
          </div>
        )}

        {/* Section Tabs */}
        <nav className="flex flex-wrap gap-2 bg-white/90 p-2 rounded-2xl border border-sky-100 shadow-2xs">
          {(
            [
              { id: 'overview', label: 'ภาพรวมสถิติทั้งหมด', icon: BarChart3 },
              { id: 'trends', label: 'แนวโน้มรายวัน / สัปดาห์ / เดือน', icon: Activity },
              { id: 'activities', label: 'กิจกรรม อารมณ์ & แบบประเมิน', icon: CheckCircle2 },
              { id: 'games', label: 'สถิติการเล่นเกม', icon: Gamepad2 },
              { id: 'visitors', label: 'ผู้เข้าชม & อุปกรณ์', icon: Users },
            ] as { id: DashboardSectionTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={
                  active
                    ? 'px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition'
                    : 'px-3.5 py-2 rounded-xl bg-transparent hover:bg-sky-50 text-ink-muted hover:text-ink font-display font-semibold text-xs inline-flex items-center gap-1.5 transition'
                }
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* KPI Cards (Always visible on Overview or top summary) */}
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white rounded-3xl p-4 shadow-card border border-sky-100">
            <p className="text-[11px] font-display font-semibold text-ink-muted">การเข้าชมทั้งหมด</p>
            <p className="text-2xl font-display font-bold text-sky-600 mt-1">
              {dashboard.kpis.totalVisits.toLocaleString()}
            </p>
            <p className="text-[11px] text-ink-muted mt-1">
              วันนี้ {dashboard.kpis.todayVisits} • สัปดาห์นี้ {dashboard.kpis.weekVisits}
            </p>
          </div>

          <div className="bg-white rounded-3xl p-4 shadow-card border border-emerald-100">
            <p className="text-[11px] font-display font-semibold text-ink-muted">ผู้ใช้งานไม่ซ้ำคน</p>
            <p className="text-2xl font-display font-bold text-emerald-600 mt-1">
              {dashboard.kpis.uniqueUsers.toLocaleString()}
            </p>
            <p className="text-[11px] text-ink-muted mt-1">
              ใหม่ {dashboard.kpis.newUsers} • ซ้ำ {dashboard.kpis.returningUsers}
            </p>
          </div>

          <div className="bg-white rounded-3xl p-4 shadow-card border border-pink-100">
            <p className="text-[11px] font-display font-semibold text-ink-muted">กิจกรรมดูแลใจทั้งหมด</p>
            <p className="text-2xl font-display font-bold text-pink-500 mt-1">
              {dashboard.kpis.totalActivities.toLocaleString()}
            </p>
            <p className="text-[11px] text-ink-muted mt-1">
              เดือนนี้เข้าชม {dashboard.kpis.monthVisits} ครั้ง
            </p>
          </div>

          <div className="bg-white rounded-3xl p-4 shadow-card border border-amber-100">
            <p className="text-[11px] font-display font-semibold text-ink-muted">ชาเลนจ์ 21 วัน</p>
            <p className="text-2xl font-display font-bold text-amber-500 mt-1">
              {dashboard.kpis.challenge21DailyLogs.toLocaleString()}
            </p>
            <p className="text-[11px] text-ink-muted mt-1">
              ครบ 21 วัน: {dashboard.kpis.challenge21Completions} คน
            </p>
          </div>

          <div className="bg-white rounded-3xl p-4 shadow-card border border-purple-100">
            <p className="text-[11px] font-display font-semibold text-ink-muted">Mind Quest รายสัปดาห์</p>
            <p className="text-2xl font-display font-bold text-purple-600 mt-1">
              {dashboard.kpis.weeklyQuestCompletions.toLocaleString()}
            </p>
            <p className="text-[11px] text-ink-muted mt-1">
              ครั้งที่ผ่านภารกิจสัปดาห์
            </p>
          </div>

          <div className="bg-white rounded-3xl p-4 shadow-card border border-teal-100">
            <p className="text-[11px] font-display font-semibold text-ink-muted">การเล่นเกมทั้งหมด</p>
            <p className="text-2xl font-display font-bold text-teal-600 mt-1">
              {dashboard.kpis.totalGamePlays.toLocaleString()}
            </p>
            <p className="text-[11px] text-ink-muted mt-1">
              {dashboard.gameStats.length} เกม • เปิดหน้า {(dashboard.kpis.totalPageViews || 0).toLocaleString()} ครั้ง
            </p>
          </div>
        </section>

        {/* Secondary All-Site Engagement Summary Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white rounded-2xl px-4 py-3 shadow-2xs border border-sky-100 flex items-center justify-between gap-2">
            <span className="text-xs font-display font-semibold text-ink-muted">📄 ยอดเปิดดูหน้าต่าง ๆ รวม</span>
            <span className="text-base font-display font-bold text-sky-700">
              {(dashboard.kpis.totalPageViews || 0).toLocaleString()} ครั้ง
            </span>
          </div>
          <div className="bg-white rounded-2xl px-4 py-3 shadow-2xs border border-rose-100 flex items-center justify-between gap-2">
            <span className="text-xs font-display font-semibold text-ink-muted">🆘 ขอรับคำปรึกษา / ส่งต่อ</span>
            <span className="text-base font-display font-bold text-rose-600">
              {(dashboard.kpis.referralCount || 0).toLocaleString()} ครั้ง
            </span>
          </div>
          <div className="bg-white rounded-2xl px-4 py-3 shadow-2xs border border-indigo-100 flex items-center justify-between gap-2">
            <span className="text-xs font-display font-semibold text-ink-muted">🧪 ประเมินทดลองใช้ (UAT)</span>
            <span className="text-base font-display font-bold text-indigo-600">
              {(dashboard.kpis.uatCount || 0).toLocaleString()} ครั้ง
            </span>
          </div>
        </section>

        {/* OVERVIEW / TRENDS */}
        {(activeSection === 'overview' || activeSection === 'trends') && (
          <section className="bg-white rounded-3xl p-5 sm:p-6 shadow-soft border border-sky-100 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-ink">
                  📈 สถิติการเข้าใช้งาน กิจกรรม และการเล่นเกมตามช่วงเวลา
                </h3>
                <p className="text-xs text-ink-muted">
                  แสดงข้อมูลทั้งแบบรายวัน (30 วันล่าสุด), รายสัปดาห์ (12 สัปดาห์ล่าสุด) และรายเดือน (12 เดือนล่าสุด)
                </p>
              </div>
              <div className="inline-flex bg-sky-50 p-1 rounded-2xl border border-sky-100">
                {(
                  [
                    { id: 'daily', label: 'รายวัน' },
                    { id: 'weekly', label: 'รายสัปดาห์' },
                    { id: 'monthly', label: 'รายเดือน' },
                  ] as { id: TrendPeriodTab; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTrendPeriod(item.id)}
                    className={
                      trendPeriod === item.id
                        ? 'px-3.5 py-1.5 rounded-xl bg-white text-sky-700 font-display font-bold text-xs shadow-2xs transition'
                        : 'px-3.5 py-1.5 rounded-xl text-ink-muted font-display font-semibold text-xs transition'
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {activeTrends.length === 0 ? (
              <p className="text-xs text-ink-muted py-8 text-center">
                ยังไม่มีข้อมูลสถิติในช่วงเวลานี้ ระบบจะบันทึกอัตโนมัติทันทีเมื่อมีการเข้าใช้งานค่ะ
              </p>
            ) : (
              <>
                {/* Visual Bar Chart */}
                <div className="rounded-2xl bg-slate-50/75 border border-slate-100 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-4 text-[11px] font-display font-semibold text-ink-muted">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-500 inline-block" /> การเข้าชม
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-pink-400 inline-block" /> กิจกรรม
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> เล่นเกม
                    </span>
                  </div>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {[...activeTrends].reverse().slice(0, 12).map((row) => (
                      <div key={row.periodKey} className="grid grid-cols-12 items-center gap-2 text-xs">
                        <span className="col-span-3 sm:col-span-2 font-display font-semibold text-ink truncate">
                          {row.periodKey}
                        </span>
                        <div className="col-span-9 sm:col-span-10 space-y-1">
                          <div className="flex items-center gap-2">
                            <div
                              className="h-2.5 rounded-full bg-sky-500 transition-all"
                              style={{
                                width: `${Math.max(4, Math.round((row.totalVisits / maxTrendVisits) * 100))}%`,
                              }}
                            />
                            <span className="text-[10px] font-display text-ink-muted shrink-0">
                              ชม {row.totalVisits} • กิจกรรม {row.activitiesCount} • เกม {row.gamesPlayed}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Full Trend Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-sky-100 bg-sky-50/70 text-sky-900 font-display">
                        <th className="py-2.5 px-3 rounded-tl-xl">ช่วงเวลา</th>
                        <th className="py-2.5 px-3 text-right">เข้าชม (ครั้ง)</th>
                        <th className="py-2.5 px-3 text-right">ผู้ใช้ไม่ซ้ำ</th>
                        <th className="py-2.5 px-3 text-right">ผู้ใช้ใหม่</th>
                        <th className="py-2.5 px-3 text-right">กลับมาซ้ำ</th>
                        <th className="py-2.5 px-3 text-right">กิจกรรม</th>
                        <th className="py-2.5 px-3 text-right">ครบ 21 วัน</th>
                        <th className="py-2.5 px-3 text-right rounded-tr-xl">เล่นเกม</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[...activeTrends].reverse().map((row) => (
                        <tr key={row.periodKey} className="hover:bg-sky-50/40">
                          <td className="py-2.5 px-3 font-display font-semibold text-ink">{row.periodKey}</td>
                          <td className="py-2.5 px-3 text-right font-semibold">{row.totalVisits}</td>
                          <td className="py-2.5 px-3 text-right">{row.uniqueVisitors}</td>
                          <td className="py-2.5 px-3 text-right text-emerald-700">{row.newUsers}</td>
                          <td className="py-2.5 px-3 text-right text-sky-700">{row.returningUsers}</td>
                          <td className="py-2.5 px-3 text-right text-pink-700 font-semibold">{row.activitiesCount}</td>
                          <td className="py-2.5 px-3 text-right text-amber-700">{row.challenge21Completions}</td>
                          <td className="py-2.5 px-3 text-right text-teal-700 font-semibold">{row.gamesPlayed}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {/* ACTIVITIES, MOODS & STRESS ASSESSMENTS */}
        {(activeSection === 'overview' || activeSection === 'activities') && (
          <section className="space-y-5">
            {/* Pre/Post Stress Tier & Mood Check-in Summaries */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Stress Tier Distribution */}
              <div className="bg-white rounded-3xl p-5 shadow-card border border-indigo-100 space-y-4">
                <div>
                  <h3 className="font-display font-bold text-base text-ink">
                    🩺 สรุปผลระดับความเครียด T-PSS-10 (ไม่ระบุตัวตน)
                  </h3>
                  <p className="text-xs text-ink-muted">
                    จำนวนครั้งของการประเมิน Pre-test ({totalPreStress} ครั้ง) และ Post-test ({totalPostStress} ครั้ง) แยกตามระดับความเครียด
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-3.5 space-y-2">
                    <p className="font-display font-bold text-amber-900">1. ก่อนทำกิจกรรม (Pre-test)</p>
                    <div className="space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-emerald-800">🟢 ความเครียดปกติ</span>
                        <strong>{stressBreakdown.preNormal} ครั้ง</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-amber-800">🟡 ความเครียดปานกลาง</span>
                        <strong>{stressBreakdown.preModerate} ครั้ง</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-rose-700">🔴 ความเครียดสูง</span>
                        <strong>{stressBreakdown.preHigh} ครั้ง</strong>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-3.5 space-y-2">
                    <p className="font-display font-bold text-emerald-900">2. หลังทำกิจกรรม (Post-test)</p>
                    <div className="space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-emerald-800">🟢 ความเครียดปกติ</span>
                        <strong>{stressBreakdown.postNormal} ครั้ง</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-amber-800">🟡 ความเครียดปานกลาง</span>
                        <strong>{stressBreakdown.postModerate} ครั้ง</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-rose-700">🔴 ความเครียดสูง</span>
                        <strong>{stressBreakdown.postHigh} ครั้ง</strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Mood Check-in Breakdown */}
              <div className="bg-white rounded-3xl p-5 shadow-card border border-pink-100 space-y-4">
                <div>
                  <h3 className="font-display font-bold text-base text-ink">
                    🌤️ สถิติอารมณ์จากการเช็กอิน (Mood Check-in)
                  </h3>
                  <p className="text-xs text-ink-muted">
                    สัดส่วนอารมณ์ที่นักศึกษาบันทึกเข้ามาในระบบ (ภาพรวมแบบไม่ระบุตัวบุคคล)
                  </p>
                </div>

                {!dashboard.moodBreakdown || dashboard.moodBreakdown.length === 0 ? (
                  <p className="text-xs text-ink-muted py-6 text-center">
                    ยังไม่มีรายละเอียดอารมณ์รายอารมณ์ (แสดงรวมอยู่ในหมวดเช็กอินอารมณ์ประจำวัน)
                  </p>
                ) : (
                  <div className="space-y-2">
                    {dashboard.moodBreakdown.map((m) => {
                      const maxMood = Math.max(1, ...(dashboard.moodBreakdown || []).map((x) => x.count));
                      return (
                        <div key={m.label} className="space-y-1 text-xs">
                          <div className="flex justify-between font-display">
                            <span className="font-semibold text-ink">{m.label}</span>
                            <span className="font-bold text-pink-700">{m.count} ครั้ง</span>
                          </div>
                          <div className="w-full h-2.5 rounded-full bg-pink-50 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#FF8FB1] to-[#60B5FF]"
                              style={{ width: `${Math.round((m.count / maxMood) * 100)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Preferred Relaxation Methods */}
            <div className="bg-white rounded-3xl p-5 shadow-card border border-amber-100 space-y-3">
              <div>
                <h3 className="font-display font-bold text-base text-ink">
                  ⭐ วิธีผ่อนคลายที่ผู้ใช้เลือกชอบมากที่สุด (Preferred Methods)
                </h3>
                <p className="text-xs text-ink-muted">
                  สรุปกิจกรรมที่นักศึกษาพยาบาลโหวตว่าช่วยคลายเครียดได้ดีที่สุดหลังทำ Post-test
                </p>
              </div>
              {!dashboard.preferredMethodStats || dashboard.preferredMethodStats.length === 0 ? (
                <p className="text-xs text-ink-muted py-4 text-center">
                  ยังไม่มีข้อมูลการโหวตวิธีผ่อนคลายที่ชอบ
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {dashboard.preferredMethodStats.map((pm) => (
                    <div
                      key={pm.label}
                      className="rounded-2xl bg-amber-50/60 border border-amber-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-display font-semibold text-ink truncate">{pm.label}</span>
                      <span className="font-display font-bold text-amber-800 shrink-0">{pm.count} คน</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Category Summary + Detailed Activity Table */}
            <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-soft border border-pink-100 space-y-4">
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-ink">
                  🧘 สถิติกิจกรรมทุกประเภท (Activity &amp; Wellbeing Breakdown)
                </h3>
                <p className="text-xs text-ink-muted">
                  สรุปจำนวนครั้งของการทำกิจกรรมทุกหมวดหมู่และกิจกรรมย่อยในแอป
                </p>
              </div>

              {dashboard.activityByCategory.length === 0 ? (
                <p className="text-xs text-ink-muted py-6 text-center">ยังไม่มีข้อมูลกิจกรรม</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {dashboard.activityByCategory.map((cat) => {
                    const pct = dashboard.kpis.totalActivities
                      ? Math.round((cat.count / dashboard.kpis.totalActivities) * 100)
                      : 0;
                    return (
                      <div
                        key={cat.category}
                        className="rounded-2xl bg-pastelCream/50 border border-amber-100 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display font-bold text-xs text-ink truncate">
                            {ACTIVITY_CATEGORY_LABELS[cat.category] || cat.category}
                          </span>
                          <span className="text-xs font-display font-bold text-emerald-700 shrink-0">
                            {cat.count.toLocaleString()} ครั้ง
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-white overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#5CC9A7] to-[#60B5FF]"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                        <p className="text-[10px] text-ink-muted">
                          สัดส่วน {pct}% ของกิจกรรมทั้งหมด ({cat.category})
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}

              {dashboard.activityDetails && dashboard.activityDetails.length > 0 && (
                <div className="overflow-x-auto pt-2">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-pink-100 bg-pink-50/60 text-pink-950 font-display">
                        <th className="py-2.5 px-3 rounded-tl-xl">ชื่อกิจกรรม / รายการ</th>
                        <th className="py-2.5 px-3">หมวดหมู่</th>
                        <th className="py-2.5 px-3 text-right">จำนวนครั้ง</th>
                        <th className="py-2.5 px-3 text-right rounded-tr-xl">อัปเดตล่าสุด</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dashboard.activityDetails.map((item, idx) => (
                        <tr key={`${item.category}_${item.name}_${idx}`} className="hover:bg-pink-50/30">
                          <td className="py-2.5 px-3 font-display font-semibold text-ink">{item.name}</td>
                          <td className="py-2.5 px-3 text-ink-muted">
                            {ACTIVITY_CATEGORY_LABELS[item.category] || item.category}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-700">
                            {item.count.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right text-ink-muted">{item.lastUpdated || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}

        {/* GAMES STATS */}
        {(activeSection === 'overview' || activeSection === 'games') && (
          <section className="bg-white rounded-3xl p-5 sm:p-6 shadow-soft border border-teal-100 space-y-4">
            <div>
              <h3 className="font-display font-bold text-base sm:text-lg text-ink">
                🎮 สถิติการเล่นเกมผ่อนคลาย &amp; Mind Quest
              </h3>
              <p className="text-xs text-ink-muted">
                จำนวนครั้งการเล่นเกมแต่ละประเภท (รวมทั้งหมด {dashboard.kpis.totalGamePlays.toLocaleString()} ครั้ง)
              </p>
            </div>

            {dashboard.gameStats.length === 0 ? (
              <p className="text-xs text-ink-muted py-6 text-center">ยังไม่มีประวัติการเล่นเกม</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-teal-100 bg-teal-50/70 text-teal-950 font-display">
                      <th className="py-2.5 px-3 rounded-tl-xl">ชื่อเกม / กิจกรรม</th>
                      <th className="py-2.5 px-3">ประเภท</th>
                      <th className="py-2.5 px-3 text-right">จำนวนครั้งที่เล่น</th>
                      <th className="py-2.5 px-3">สัดส่วนความนิยม</th>
                      <th className="py-2.5 px-3 text-right rounded-tr-xl">เล่นล่าสุด</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dashboard.gameStats.map((g) => {
                      const pct = dashboard.kpis.totalGamePlays
                        ? Math.round((g.playCount / dashboard.kpis.totalGamePlays) * 100)
                        : 0;
                      return (
                        <tr key={g.gameKey} className="hover:bg-teal-50/30">
                          <td className="py-2.5 px-3 font-display font-semibold text-ink">{g.gameName}</td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`text-[10px] font-display font-bold px-2 py-0.5 rounded-full ${
                                g.category === 'Mind Quest'
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {g.category}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-teal-700">
                            {g.playCount.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 min-w-[140px]">
                            <div className="flex items-center gap-2">
                              <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-teal-500"
                                  style={{ width: `${Math.max(5, pct)}%` }}
                                />
                              </div>
                              <span className="text-[10px] text-ink-muted w-8 text-right">{pct}%</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right text-ink-muted">{g.lastPlayedDate || '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* VISITORS, DEVICES & BROWSERS */}
        {(activeSection === 'overview' || activeSection === 'visitors') && (
          <section className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Device Stats */}
              <div className="bg-white rounded-3xl p-5 shadow-card border border-sky-100 space-y-3">
                <h3 className="font-display font-bold text-base text-ink flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-sky-600" />
                  <span>อุปกรณ์ที่ใช้งาน (Devices)</span>
                </h3>
                {!dashboard.deviceStats || dashboard.deviceStats.length === 0 ? (
                  <p className="text-xs text-ink-muted py-4 text-center">ยังไม่มีข้อมูลอุปกรณ์</p>
                ) : (
                  <div className="space-y-2.5">
                    {dashboard.deviceStats.map((d) => {
                      const pct = dashboard.kpis.totalVisits
                        ? Math.round((d.count / dashboard.kpis.totalVisits) * 100)
                        : 0;
                      return (
                        <div key={d.label} className="space-y-1 text-xs">
                          <div className="flex justify-between font-display">
                            <span className="font-semibold text-ink">{d.label}</span>
                            <span className="font-bold text-sky-700">
                              {d.count} ครั้ง ({pct}%)
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-sky-50 overflow-hidden">
                            <div className="h-full rounded-full bg-sky-500" style={{ width: `${Math.max(4, pct)}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Browser Stats */}
              <div className="bg-white rounded-3xl p-5 shadow-card border border-emerald-100 space-y-3">
                <h3 className="font-display font-bold text-base text-ink flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-600" />
                  <span>เบราว์เซอร์ที่เข้าใช้งาน (Browsers)</span>
                </h3>
                {!dashboard.browserStats || dashboard.browserStats.length === 0 ? (
                  <p className="text-xs text-ink-muted py-4 text-center">ยังไม่มีข้อมูลเบราว์เซอร์</p>
                ) : (
                  <div className="space-y-2.5">
                    {dashboard.browserStats.map((b) => {
                      const pct = dashboard.kpis.totalVisits
                        ? Math.round((b.count / dashboard.kpis.totalVisits) * 100)
                        : 0;
                      return (
                        <div key={b.label} className="space-y-1 text-xs">
                          <div className="flex justify-between font-display">
                            <span className="font-semibold text-ink">{b.label}</span>
                            <span className="font-bold text-emerald-700">
                              {b.count} ครั้ง ({pct}%)
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-emerald-50 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-emerald-500"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Page Views & Entry Modes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-3xl p-5 shadow-card border border-indigo-100 space-y-3">
                <h3 className="font-display font-bold text-base text-ink">
                  📄 หน้าที่เปิดเข้าชมมากที่สุด (Page Views)
                </h3>
                {!dashboard.pageViewStats || dashboard.pageViewStats.length === 0 ? (
                  <p className="text-xs text-ink-muted py-4 text-center">ยังไม่มีข้อมูลการเปิดหน้า</p>
                ) : (
                  <div className="space-y-2.5">
                    {dashboard.pageViewStats.map((pv) => {
                      const maxPv = Math.max(1, ...(dashboard.pageViewStats || []).map((x) => x.count));
                      return (
                        <div key={pv.label} className="space-y-1 text-xs">
                          <div className="flex justify-between font-display">
                            <span className="font-semibold text-ink">{pv.label}</span>
                            <span className="font-bold text-indigo-700">{pv.count} ครั้ง</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-indigo-50 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-indigo-500"
                              style={{ width: `${Math.max(5, Math.round((pv.count / maxPv) * 100))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-white rounded-3xl p-5 shadow-card border border-pink-100 space-y-3">
                <h3 className="font-display font-bold text-base text-ink">
                  🔐 รูปแบบการเข้าใช้งานเว็บ (Entry Mode)
                </h3>
                {!dashboard.entryModeStats || dashboard.entryModeStats.length === 0 ? (
                  <p className="text-xs text-ink-muted py-4 text-center">ยังไม่มีข้อมูลรูปแบบการเข้าใช้งาน</p>
                ) : (
                  <div className="space-y-2.5">
                    {dashboard.entryModeStats.map((em) => {
                      const maxEm = Math.max(1, ...(dashboard.entryModeStats || []).map((x) => x.count));
                      return (
                        <div key={em.label} className="space-y-1 text-xs">
                          <div className="flex justify-between font-display">
                            <span className="font-semibold text-ink">{em.label}</span>
                            <span className="font-bold text-pink-700">{em.count} ครั้ง</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-pink-50 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-pink-500"
                              style={{ width: `${Math.max(5, Math.round((em.count / maxEm) * 100))}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Recent Visitors Table */}
            <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-soft border border-sky-100 space-y-3">
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-ink">
                  🕒 ประวัติการเข้าชมล่าสุด (30 รายการล่าสุด • ไม่ระบุตัวตน)
                </h3>
                <p className="text-xs text-ink-muted">
                  บันทึกวันที่ เวลา (ประเทศไทย) อุปกรณ์ และเบราว์เซอร์ของผู้เข้าชม
                </p>
              </div>
              {dashboard.recentVisitors.length === 0 ? (
                <p className="text-xs text-ink-muted py-6 text-center">ยังไม่มีประวัติการเข้าชม</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-sky-100 bg-sky-50/70 text-sky-900 font-display">
                        <th className="py-2.5 px-3 rounded-tl-xl">วันที่</th>
                        <th className="py-2.5 px-3">เวลา (TH)</th>
                        <th className="py-2.5 px-3">เส้นทางหน้าเว็บ</th>
                        <th className="py-2.5 px-3">อุปกรณ์</th>
                        <th className="py-2.5 px-3 rounded-tr-xl">เบราว์เซอร์</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {dashboard.recentVisitors.map((v, idx) => (
                        <tr key={`${v.dateKey}_${v.timeTh}_${idx}`} className="hover:bg-sky-50/40">
                          <td className="py-2 px-3 font-semibold text-ink">{v.dateKey}</td>
                          <td className="py-2 px-3 text-ink-muted">{v.timeTh}</td>
                          <td className="py-2 px-3 font-mono text-[11px] text-sky-800">{v.pagePath}</td>
                          <td className="py-2 px-3">{v.deviceType}</td>
                          <td className="py-2 px-3 text-ink-muted">{v.browserType}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Confirmation Dialog before updating existing Google Sheets contents */}
      {confirmSheetsSyncOpen && (
        <div className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-soft border border-emerald-200 space-y-4">
            <h3 className="font-display font-bold text-lg text-ink">
              ยืนยันการอัปเดตสถิติเข้า Google Sheets?
            </h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              ระบบจะอัปเดตสถิติผู้ใช้งานจริงทั้งหมด ({recentEvents.length.toLocaleString()} รายการ — ไม่ระบุตัวบุคคล)
              ลงในไฟล์{' '}
              <strong>{savedConfig?.spreadsheetTitle || 'Buddy Heal Jai — Analytics Stats (6 Sheets)'}</strong>{' '}
              ครบทั้ง 6 ชีต (Daily_Summary, Wellbeing_Stats, Visitor_Stats, User_Stats, Activity_Stats, Game_Stats) โดยเขียนทับข้อมูลเดิมในชีตให้เป็นค่าล่าสุด
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSheetsSyncOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-ink font-display font-semibold text-xs"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={sheetsActionBusy}
                onClick={() => void executeUpdateExistingGoogleSheet()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-xs disabled:opacity-60"
              >
                {sheetsActionBusy ? 'กำลังอัปเดต...' : 'ยืนยันอัปเดตเข้า Google Sheets'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
