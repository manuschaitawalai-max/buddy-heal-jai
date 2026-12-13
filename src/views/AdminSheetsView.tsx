import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  Activity,
  ArrowLeft,
  Brain,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HeartPulse,
  Link2,
  LogOut,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  addAdminEmailToCloud,
  authorizeWorkspaceSheetsAccess,
  checkIsAuthorizedAdmin,
  clearWorkspaceSheetsAccessToken,
  fetchAllFirebaseBackofficeData,
  getWorkspaceSheetsAccessToken,
  listAdminEmailsFromCloud,
  loadPublicAnalyticsConfig,
  PRIMARY_ADMIN_EMAILS,
  removeAdminEmailFromCloud,
  savePublicAnalyticsConfig,
  signInAdminWithGoogle,
  signOutFirebase,
  subscribeAuth,
  type AdminEmailRecord,
  type PublicAnalyticsConfig,
} from '../services/firebase';
import {
  buildMasterAnalyticsFromFirebase,
  createMasterAnalyticsSpreadsheet,
  downloadWorkbookTabAsCsv,
  formatTabAsTsv,
  parseSpreadsheetIdFromInput,
  updateExistingAnalyticsSpreadsheet,
  type MasterAnalyticsWorkbook,
} from '../services/googleSheets';
import { copyToClipboardSafe, formatThaiDateTime } from '../utils/helpers';

interface AdminSheetsViewProps {
  onExitAdmin: () => void;
  onToast: (emoji: string, text: string) => void;
}

type ConfirmAction =
  | { type: 'create'; title: string }
  | { type: 'update'; spreadsheetId: string; spreadsheetTitle: string }
  | null;

export function AdminSheetsView({ onExitAdmin, onToast }: AdminSheetsViewProps) {
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [hasSheetsToken, setHasSheetsToken] = useState(false);

  const [loadingData, setLoadingData] = useState(false);
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [workbook, setWorkbook] = useState<MasterAnalyticsWorkbook | null>(null);
  const [activeTabKey, setActiveTabKey] = useState<string>('overview');
  const [searchQuery, setSearchQuery] = useState('');

  const [config, setConfig] = useState<PublicAnalyticsConfig | null>(null);
  const [sheetInput, setSheetInput] = useState('');
  const [newSheetTitle, setNewSheetTitle] = useState(
    'Buddy Heal Jai - สถิติงานวิจัยและผู้ใช้งานทั้งหมด'
  );
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  const [adminList, setAdminList] = useState<AdminEmailRecord[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminBusy, setAdminBusy] = useState(false);

  const refreshAllData = useCallback(async () => {
    setLoadingData(true);
    setErrorBanner(null);
    try {
      const [snapshot, cfg, admins] = await Promise.all([
        fetchAllFirebaseBackofficeData(),
        loadPublicAnalyticsConfig(),
        listAdminEmailsFromCloud().catch(() => [] as AdminEmailRecord[]),
      ]);
      const built = buildMasterAnalyticsFromFirebase(snapshot);
      setWorkbook(built);
      setConfig(cfg);
      if (cfg?.spreadsheetUrl) {
        setSheetInput(cfg.spreadsheetUrl);
      }
      setAdminList(admins);
      setHasSheetsToken(Boolean(getWorkspaceSheetsAccessToken()));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถดึงข้อมูลจาก Firebase ได้';
      setErrorBanner(msg);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const unsub = subscribeAuth((user) => {
      if (!active) return;
      setAuthUser(user);
      setHasSheetsToken(Boolean(getWorkspaceSheetsAccessToken()));
      if (!user) {
        setIsAuthorized(false);
        setAuthChecking(false);
        setWorkbook(null);
        return;
      }
      setAuthChecking(true);
      void checkIsAuthorizedAdmin(user).then((ok) => {
        if (!active) return;
        setIsAuthorized(ok);
        setAuthChecking(false);
        if (ok) {
          void refreshAllData();
        }
      });
    });
    return () => {
      active = false;
      unsub();
    };
  }, [refreshAllData]);

  function formatAuthOrSheetsError(err: unknown, defaultMsg: string): string {
    const raw = err instanceof Error ? err.message : String(err || '');
    if (raw.includes('popup-closed-by-user')) return '';
    if (raw.includes('auth/argument-error')) {
      return 'ระบบกำลังรีเฟรชการเชื่อมต่อสิทธิ์ กรุณากดปุ่มอีกครั้งค่ะ';
    }
    if (raw.includes('auth/popup-blocked')) {
      return 'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาเปิดอนุญาตป๊อปอัปบนแถบที่อยู่เว็บแล้วลองใหม่อีกครั้งค่ะ';
    }
    if (raw.includes('TOKEN_EXPIRED_OR_DENIED:')) {
      return raw.replace('TOKEN_EXPIRED_OR_DENIED:', 'สิทธิ์ Google Sheets หมดอายุหรือถูกปฏิเสธ: ');
    }
    return raw || defaultMsg;
  }

  const handleGoogleAdminSignIn = async () => {
    setErrorBanner(null);
    try {
      const res = await signInAdminWithGoogle();
      setHasSheetsToken(res.hasSheetsAccess);
      const ok = await checkIsAuthorizedAdmin(res.user);
      setIsAuthorized(ok);
      if (ok) {
        await refreshAllData();
        onToast('✅', 'เข้าสู่ระบบผู้ดูแลสำเร็จ ดึงข้อมูลจาก Firebase แล้ว');
      }
    } catch (err) {
      const formatted = formatAuthOrSheetsError(err, 'ไม่สามารถเข้าสู่ระบบ Google ได้');
      if (formatted) setErrorBanner(formatted);
    }
  };

  const handleAuthorizeSheets = async () => {
    setErrorBanner(null);
    try {
      await authorizeWorkspaceSheetsAccess();
      setHasSheetsToken(true);
      onToast('📊', 'เชื่อมต่อสิทธิ์ Google Sheets & Google Drive เรียบร้อยแล้ว');
    } catch (err) {
      const formatted = formatAuthOrSheetsError(err, 'ไม่สามารถขอสิทธิ์ Google Sheets ได้');
      if (formatted) setErrorBanner(formatted);
    }
  };

  const handleAdminSignOut = async () => {
    clearWorkspaceSheetsAccessToken();
    await signOutFirebase();
    setHasSheetsToken(false);
    setIsAuthorized(false);
    setWorkbook(null);
    onToast('👋', 'ออกจากระบบผู้ดูแลเรียบร้อยแล้ว');
  };

  const ensureValidSheetsToken = async (): Promise<string> => {
    const existing = getWorkspaceSheetsAccessToken();
    if (existing) return existing;
    const fresh = await authorizeWorkspaceSheetsAccess();
    setHasSheetsToken(true);
    return fresh;
  };

  const executeConfirmedSheetAction = async () => {
    if (!confirmAction) return;
    const action = confirmAction;
    setConfirmAction(null);
    setSyncingSheets(true);
    setErrorBanner(null);

    try {
      let token = await ensureValidSheetsToken();

      // Pull freshest Firebase data right before writing to Google Sheets
      const freshSnapshot = await fetchAllFirebaseBackofficeData();
      const freshWorkbook = buildMasterAnalyticsFromFirebase(freshSnapshot);
      setWorkbook(freshWorkbook);

      const runWithRetry = async () => {
        if (action.type === 'create') {
          const created = await createMasterAnalyticsSpreadsheet(
            token,
            action.title,
            freshWorkbook
          );
          await savePublicAnalyticsConfig({
            appsScriptUrl: config?.appsScriptUrl || '',
            spreadsheetId: created.spreadsheetId,
            spreadsheetUrl: created.spreadsheetUrl,
            spreadsheetTitle: created.title,
          });
          setSheetInput(created.spreadsheetUrl);
          const refreshedCfg = await loadPublicAnalyticsConfig();
          setConfig(refreshedCfg);
          onToast('🎉', 'สร้าง Google Sheets ใหม่และส่งข้อมูลทั้ง 7 แท็บเรียบร้อยแล้ว!');
        } else {
          const updated = await updateExistingAnalyticsSpreadsheet(
            token,
            action.spreadsheetId,
            freshWorkbook
          );
          await savePublicAnalyticsConfig({
            appsScriptUrl: config?.appsScriptUrl || '',
            spreadsheetId: updated.spreadsheetId,
            spreadsheetUrl: updated.spreadsheetUrl,
            spreadsheetTitle: updated.title,
          });
          setSheetInput(updated.spreadsheetUrl);
          const refreshedCfg = await loadPublicAnalyticsConfig();
          setConfig(refreshedCfg);
          onToast('🔄', `อัปเดตข้อมูลล่าสุดเข้า Google Sheets สำเร็จ (${updated.updatedCells} ช่อง)!`);
        }
      };

      try {
        await runWithRetry();
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.startsWith('TOKEN_EXPIRED_OR_DENIED:')) {
          clearWorkspaceSheetsAccessToken();
          token = await authorizeWorkspaceSheetsAccess();
          setHasSheetsToken(true);
          await runWithRetry();
        } else {
          throw err;
        }
      }
    } catch (err) {
      const formatted = formatAuthOrSheetsError(err, 'เกิดข้อผิดพลาดระหว่างอัปเดต Google Sheets');
      if (formatted) setErrorBanner(formatted);
    } finally {
      setSyncingSheets(false);
    }
  };

  const handleLinkManualSheet = async () => {
    const id = parseSpreadsheetIdFromInput(sheetInput);
    if (!id) {
      setErrorBanner('กรุณาวางลิงก์ Google Sheets (https://docs.google.com/spreadsheets/d/...) หรือ Spreadsheet ID ที่ถูกต้องค่ะ');
      return;
    }
    setErrorBanner(null);
    const url = `https://docs.google.com/spreadsheets/d/${id}/edit`;
    try {
      await savePublicAnalyticsConfig({
        appsScriptUrl: config?.appsScriptUrl || '',
        spreadsheetId: id,
        spreadsheetUrl: url,
        spreadsheetTitle: config?.spreadsheetTitle || 'Buddy Heal Jai - Backoffice Analytics',
      });
      const updatedCfg = await loadPublicAnalyticsConfig();
      setConfig(updatedCfg);
      setSheetInput(url);
      onToast('🔗', 'ผูกลิงก์ Google Sheets เรียบร้อยแล้ว กด "อัปเดตข้อมูลเข้า Google Sheets" ได้ทันที');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'ไม่สามารถบันทึกลิงก์ได้');
    }
  };

  const handleAddAdminEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminEmail.trim()) return;
    setAdminBusy(true);
    setErrorBanner(null);
    try {
      await addAdminEmailToCloud(newAdminEmail);
      setNewAdminEmail('');
      const admins = await listAdminEmailsFromCloud();
      setAdminList(admins);
      onToast('✅', 'เพิ่มอีเมลผู้ดูแลระบบเรียบร้อยแล้ว');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'ไม่สามารถเพิ่มอีเมลผู้ดูแลได้');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleRemoveAdmin = async (record: AdminEmailRecord) => {
    setAdminBusy(true);
    setErrorBanner(null);
    try {
      await removeAdminEmailFromCloud(record.id);
      const admins = await listAdminEmailsFromCloud();
      setAdminList(admins);
      onToast('🗑️', `นำสิทธิ์ผู้ดูแลของ ${record.email} ออกแล้ว`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'ไม่สามารถลบสิทธิ์ผู้ดูแลได้');
    } finally {
      setAdminBusy(false);
    }
  };

  const activeTab = useMemo(() => {
    if (!workbook) return null;
    return workbook.tabs.find((t) => t.key === activeTabKey) || workbook.tabs[0];
  }, [workbook, activeTabKey]);

  const filteredRows = useMemo(() => {
    if (!activeTab) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeTab.rows;
    return activeTab.rows.filter((row) =>
      row.some((cell) => String(cell ?? '').toLowerCase().includes(q))
    );
  }, [activeTab, searchQuery]);

  const linkedSpreadsheetId =
    parseSpreadsheetIdFromInput(sheetInput) || config?.spreadsheetId || '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                Buddy Heal Jai • ระบบ Google Sheets สถิติงานวิจัย (7 แท็บละเอียด)
              </h1>
              <p className="text-xs text-slate-500 truncate">
                ดึงสถิติสดจาก Firebase Firestore และสร้าง / ซิงค์เข้า Google Sheets โดยตรง
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>กลับหน้าเว็บหลัก</span>
            </button>
            {authUser && (
              <button
                type="button"
                onClick={() => void handleAdminSignOut()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-700 hover:text-rose-700 text-xs font-medium whitespace-nowrap transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>ออกจากระบบ</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {errorBanner && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
            <div className="flex-1 text-xs sm:text-sm leading-relaxed">{errorBanner}</div>
          </div>
        )}

        {/* Loading Auth State */}
        {authChecking ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
            <RefreshCw className="w-6 h-6 text-slate-400 animate-spin mx-auto" />
            <p className="text-sm text-slate-600">กำลังตรวจสอบสิทธิ์ผู้ดูแลระบบ...</p>
          </div>
        ) : !authUser ? (
          /* Unauthenticated Admin Login Card */
          <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5 mt-6 shadow-sm">
            <div className="space-y-2 text-center">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto text-emerald-700 shadow-2xs">
                <FileSpreadsheet className="w-8 h-8" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                ระบบจัดการและสร้าง Google Sheets สถิติ
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                เข้าสู่ระบบด้วยบัญชี Google ของท่าน เพื่อเปิดปุ่มสร้าง Google Sheets (7 แท็บข้อมูล) ดึงข้อมูลตรงจาก Firebase เข้า Google Drive ของคุณทันที
              </p>
            </div>

            <div className="p-4 bg-emerald-50/80 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1.5">
              <p className="font-bold flex items-center gap-1.5 text-emerald-800">
                <span>📊 ข้อมูลที่จะสร้างใน Google Sheets 7 แท็บ:</span>
              </p>
              <ul className="list-disc list-inside space-y-0.5 text-slate-700 pl-1">
                <li>สถิติภาพรวมผู้ใช้งาน (Gmail, @bcn.ac.th, จำนวนคน, อัตราส่วน)</li>
                <li>รายชื่อบัญชี และวันเวลายินยอม PDPA</li>
                <li>ผลคะแนน Pre-test &amp; Post-test พร้อมผลต่าง (Delta)</li>
                <li>ประวัติเช็กอินอารมณ์ ระดับความสดใส และโน้ต</li>
                <li>สถิติเกมผ่อนคลาย, Mind Quest, 21-Day Challenge และอุปกรณ์ที่ใช้</li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => void handleGoogleAdminSignIn()}
              className="w-full min-h-[50px] px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm transition flex items-center justify-center gap-3 shadow-sm hover:shadow active:scale-[0.99] cursor-pointer"
            >
              <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>เข้าสู่ระบบ Google เพื่อเปิดปุ่มสร้าง Google Sheets</span>
            </button>

            <div className="border-t border-slate-100 pt-3 text-xs text-slate-500 text-center">
              ผู้ดูแลหลัก: <strong className="text-slate-700">manuschaitawalai@gmail.com</strong>
            </div>
          </div>
        ) : !isAuthorized ? (
          /* Signed in but not in admin allowlist */
          <div className="max-w-lg mx-auto bg-white border border-rose-200 rounded-xl p-6 sm:p-8 space-y-4 mt-8">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-slate-900">
                  บัญชีนี้ยังไม่อยู่ในรายชื่อผู้มีสิทธิ์เข้าถึง Google Sheets
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  คุณกำลังเข้าสู่ระบบด้วยอีเมล <strong className="text-slate-900">{authUser.email || 'ไม่ระบุ'}</strong>
                  {!authUser.emailVerified ? ' (ยังไม่ได้ยืนยันอีเมล)' : ' ซึ่งยังไม่อยู่ในรายชื่อผู้ดูแลระบบ'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() => void handleGoogleAdminSignIn()}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium whitespace-nowrap transition"
              >
                เปลี่ยนบัญชี Google ผู้ดูแล
              </button>
              <button
                type="button"
                onClick={onExitAdmin}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap transition"
              >
                กลับหน้าเว็บหลัก
              </button>
            </div>
          </div>
        ) : (
          /* Authorized Admin Dashboard */
          <>
            {/* Hero Action Banner: Dedicated Google Sheets Creation & Sync */}
            <section className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white rounded-2xl p-6 sm:p-7 shadow-lg space-y-5 border border-slate-700">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-semibold">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    เชื่อมต่อฐานข้อมูล Firebase สำเร็จ • ดึงข้อมูลสร้าง Google Sheets ได้ทันที
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white flex items-center gap-2">
                    <FileSpreadsheet className="w-6 h-6 text-emerald-400 shrink-0" />
                    <span>ระบบสร้างและอัปเดต Google Sheets สถิติ 7 แท็บ</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
                    สร้างไฟล์ Google Sheets ลงใน Google Drive ของคุณโดยตรง ดึงสถิติสดจาก Firebase ทั้งหมด: บัญชีผู้ใช้, Gmail, PDPA, คะแนน Pre/Post-test + ผลต่าง, อารมณ์, ความสดใส, และอุปกรณ์ที่ใช้
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={loadingData || syncingSheets}
                    onClick={() => void refreshAllData()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-600 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                    <span>รีเฟรชข้อมูล Firebase</span>
                  </button>

                  {!hasSheetsToken ? (
                    <button
                      type="button"
                      disabled={syncingSheets}
                      onClick={() => void handleAuthorizeSheets()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-sky-400 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold whitespace-nowrap transition shadow-sm"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>เชื่อมต่อสิทธิ์ Google Sheets</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/20 text-emerald-300 text-xs font-semibold whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>สิทธิ์ Google Sheets พร้อม</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Main Action Buttons Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {/* Card 1: Create New Google Sheet */}
                <div className="bg-slate-800/95 border-2 border-emerald-500/40 rounded-xl p-5 flex flex-col justify-between gap-3 shadow-sm hover:border-emerald-400 transition">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                        <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                        สร้างไฟล์ใหม่ (1-Click)
                      </span>
                      <span className="text-[11px] bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-md font-medium">
                        7 แท็บข้อมูลครบถ้วน
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">
                      ตั้งชื่อไฟล์แล้วกดปุ่มสีเขียวด้านล่าง ระบบจะสร้างไฟล์ Google Sheets ใน Drive ของท่านทันที
                    </p>
                    <input
                      type="text"
                      value={newSheetTitle}
                      onChange={(e) => setNewSheetTitle(e.target.value)}
                      placeholder="ตั้งชื่อไฟล์ Google Sheets"
                      className="w-full rounded-lg border border-slate-600 bg-slate-900/90 px-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={syncingSheets}
                    onClick={() => {
                      if (!workbook && !loadingData) {
                        void refreshAllData();
                      }
                      setConfirmAction({
                        type: 'create',
                        title: newSheetTitle.trim() || 'Buddy Heal Jai - สถิติงานวิจัยและผู้ใช้งานทั้งหมด',
                      });
                    }}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-gradient-to-r from-emerald-500 via-emerald-600 to-teal-600 hover:from-emerald-600 hover:via-emerald-700 hover:to-teal-700 text-white font-bold text-xs sm:text-sm shadow-md hover:shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 active:scale-[0.99]"
                  >
                    <FileSpreadsheet className="w-5 h-5 shrink-0" />
                    <span>{syncingSheets ? 'กำลังเขียนข้อมูลลงชีท...' : '🟢 กดสร้าง Google Sheets ใหม่ทันที'}</span>
                  </button>
                </div>

                {/* Card 2: Existing Google Sheet Link & Sync */}
                <div className="bg-slate-800/95 border border-slate-700 rounded-xl p-5 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-sky-400 uppercase tracking-wider flex items-center gap-1.5">
                        <RefreshCw className="w-4 h-4 text-sky-400" />
                        อัปเดตไฟล์ Google Sheets เดิม
                      </span>
                      {config?.spreadsheetUrl && (
                        <a
                          href={config.spreadsheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] bg-sky-500/20 text-sky-300 hover:text-white px-2 py-0.5 rounded-md font-medium inline-flex items-center gap-1 transition"
                        >
                          <span>เปิดดูไฟล์</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <p className="text-xs text-slate-300">
                      {config?.spreadsheetUrl
                        ? `ไฟล์ที่เชื่อมไว้: ${config.spreadsheetTitle || 'Buddy Heal Jai Analytics'}`
                        : 'วางลิงก์ Google Sheets ที่ต้องการอัปเดตทับด้วยข้อมูลล่าสุดจาก Firebase'}
                    </p>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={sheetInput}
                        onChange={(e) => setSheetInput(e.target.value)}
                        placeholder="วาง URL หรือ Spreadsheet ID..."
                        className="flex-1 min-w-0 rounded-lg border border-slate-600 bg-slate-900/90 px-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
                      />
                      <button
                        type="button"
                        disabled={syncingSheets || !sheetInput.trim()}
                        onClick={() => void handleLinkManualSheet()}
                        className="px-3 py-2 rounded-lg border border-slate-600 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                        title="บันทึกการผูกลิงก์"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline ml-1">ผูกลิงก์</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={!linkedSpreadsheetId || syncingSheets}
                      onClick={() =>
                        setConfirmAction({
                          type: 'update',
                          spreadsheetId: linkedSpreadsheetId,
                          spreadsheetTitle:
                            config?.spreadsheetTitle || 'Google Sheets ที่เชื่อมต่อไว้',
                        })
                      }
                      className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-4 h-4 shrink-0 ${syncingSheets ? 'animate-spin' : ''}`} />
                      <span>{syncingSheets ? 'กำลังอัปเดต...' : '🔄 อัปเดตข้อมูลเข้า Google Sheets นี้'}</span>
                    </button>

                    {config?.spreadsheetUrl && (
                      <a
                        href={config.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer"
                        title="เปิด Google Sheets ในแท็บใหม่"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span className="hidden sm:inline">เปิดชีท</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Active Sheet Banner if exists */}
              {config?.spreadsheetUrl && (
                <div className="p-3.5 bg-emerald-950/60 border border-emerald-500/40 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-slate-300">Google Sheets ล่าสุด:</span>
                    <strong className="text-white truncate max-w-xs sm:max-w-md">
                      {config.spreadsheetTitle || 'Buddy Heal Jai - สถิติงานวิจัย'}
                    </strong>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (config.spreadsheetUrl) {
                          await copyToClipboardSafe(config.spreadsheetUrl);
                          onToast('📋', 'คัดลอกลิงก์ Google Sheets เรียบร้อยแล้ว');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 text-[11px] font-medium transition cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      <span>คัดลอกลิงก์</span>
                    </button>
                    <a
                      href={config.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] transition shadow-xs cursor-pointer"
                    >
                      <span>เปิดดู Google Sheets</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}
            </section>

            {/* KPI Cards */}
            {workbook && (
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>บัญชีผู้ใช้งานทั้งหมด</span>
                    <Users className="w-4 h-4 text-slate-400" />
                  </div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">
                    {workbook.summary.totalUsers}
                  </p>
                  <p className="text-xs text-slate-600 tabular-nums">
                    Gmail: {workbook.summary.gmailUsers} • @bcn.ac.th: {workbook.summary.bcnUsers} • Guest: {workbook.summary.uniqueAnonVisitors}
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>ยินยอม PDPA &amp; จริยธรรม</span>
                    <ShieldCheck className="w-4 h-4 text-slate-400" />
                  </div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">
                    {workbook.summary.pdpaAcceptedCount} / {workbook.summary.totalUsers}
                  </p>
                  <p className="text-xs text-slate-600 tabular-nums">
                    อัตราการยินยอม {workbook.summary.pdpaConsentRatePct}%
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>T-PSS-10 (Pre → Post &amp; ผลต่าง)</span>
                    <Brain className="w-4 h-4 text-slate-400" />
                  </div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">
                    {workbook.summary.avgPreStress ?? '-'} → {workbook.summary.avgPostStress ?? '-'}
                  </p>
                  <p className="text-xs text-slate-600 tabular-nums">
                    ผลต่างเฉลี่ย (Pre-Post):{' '}
                    {workbook.summary.avgStressReduction !== null
                      ? `${workbook.summary.avgStressReduction > 0 ? '-' : '+'}${Math.abs(workbook.summary.avgStressReduction)} คะแนน`
                      : '-'}{' '}
                    ({workbook.summary.pairedPrePostCount} คู่)
                  </p>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>อารมณ์ ความสดใส &amp; การใช้งาน</span>
                    <HeartPulse className="w-4 h-4 text-slate-400" />
                  </div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">
                    {workbook.summary.avgMoodBrightness ?? '-'} / 5.00
                  </p>
                  <p className="text-xs text-slate-600 tabular-nums">
                    บันทึกอารมณ์ {workbook.summary.totalMoodLogs} ครั้ง • กิจกรรม/เข้าชม {workbook.summary.totalAnonEvents} ครั้ง
                  </p>
                </div>
              </section>
            )}

            {/* Device & Browser Quick Distribution */}
            {workbook && (workbook.summary.deviceBreakdown.length > 0 || workbook.summary.browserBreakdown.length > 0) && (
              <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <Smartphone className="w-4 h-4 text-slate-500" />
                    <span>อุปกรณ์ที่ผู้ใช้งานใช้เข้าเว็บ</span>
                  </div>
                  <div className="space-y-1.5">
                    {workbook.summary.deviceBreakdown.map((item) => (
                      <div key={item.label} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">{item.label}</span>
                        <span className="font-semibold text-slate-900 tabular-nums">{item.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <Activity className="w-4 h-4 text-slate-500" />
                    <span>เบราว์เซอร์และระดับความเสี่ยง</span>
                  </div>
                  <div className="space-y-1.5">
                    {workbook.summary.browserBreakdown.map((item) => (
                      <div key={item.label} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700">{item.label}</span>
                        <span className="font-semibold text-slate-900 tabular-nums">{item.count}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between text-xs pt-1 border-t border-slate-100">
                      <span className="text-rose-700 font-medium">พบระดับความเครียดสูง (ต้องเฝ้าระวัง)</span>
                      <span className="font-bold text-rose-700 tabular-nums">
                        {workbook.summary.highRiskCount} บัญชี
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* 7-Tab Interactive Data Table */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="border-b border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      พรีวิวตารางข้อมูลที่จะส่งเข้า Google Sheets (7 แท็บ)
                    </h3>
                    {activeTab && (
                      <p className="text-xs text-slate-500 mt-0.5">{activeTab.description}</p>
                    )}
                  </div>

                  {activeTab && (
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="ค้นหาชื่อ, อีเมล, คะแนน..."
                          className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 w-48 sm:w-56 focus:outline-none focus:ring-2 focus:ring-slate-300"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          downloadWorkbookTabAsCsv(activeTab);
                          onToast('⬇️', `ดาวน์โหลด CSV แท็บ ${activeTab.title} แล้ว`);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>ดาวน์โหลด CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void copyToClipboardSafe(formatTabAsTsv(activeTab));
                          onToast('📋', `คัดลอกข้อมูลแท็บ ${activeTab.title} แล้ว (วางใน Google Sheets ได้เลย)`);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap transition"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>คัดลอก TSV</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Tab Selector Strip */}
                {workbook && (
                  <div className="flex overflow-x-auto gap-1.5 pb-1">
                    {workbook.tabs.map((tab) => {
                      const selected = activeTab?.key === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => {
                            setActiveTabKey(tab.key);
                            setSearchQuery('');
                          }}
                          className={
                            selected
                              ? 'px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold whitespace-nowrap transition'
                              : 'px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium whitespace-nowrap transition'
                          }
                        >
                          {tab.title} ({tab.rows.length})
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Data Table Body */}
              {loadingData && !workbook ? (
                <div className="p-12 text-center text-sm text-slate-500">
                  กำลังดึงข้อมูลจาก Firebase Firestore...
                </div>
              ) : activeTab ? (
                <div className="overflow-x-auto max-h-[540px]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-100 sticky top-0 z-10 border-b border-slate-200">
                      <tr>
                        {activeTab.headers.map((header, idx) => (
                          <th
                            key={idx}
                            className="px-3 py-2.5 font-semibold text-slate-700 whitespace-nowrap border-r border-slate-200/70 last:border-r-0"
                          >
                            {header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={activeTab.headers.length}
                            className="px-4 py-10 text-center text-slate-500"
                          >
                            {searchQuery
                              ? 'ไม่พบข้อมูลที่ตรงกับคำค้นหา'
                              : 'ยังไม่มีข้อมูลในแท็บนี้'}
                          </td>
                        </tr>
                      ) : (
                        filteredRows.map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-slate-50/90 transition-colors">
                            {row.map((cell, cIdx) => {
                              const isNumeric = typeof cell === 'number';
                              return (
                                <td
                                  key={cIdx}
                                  className={`px-3 py-2 text-slate-700 border-r border-slate-100 last:border-r-0 max-w-[280px] truncate ${
                                    isNumeric ? 'tabular-nums font-medium text-slate-900' : ''
                                  }`}
                                  title={String(cell ?? '')}
                                >
                                  {String(cell ?? '-')}
                                </td>
                              );
                            })}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>

            {/* Admin Allowlist Management */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    จัดการรายชื่ออีเมลผู้มีสิทธิ์เข้าถึง (Admin Allowlist)
                  </h3>
                  <p className="text-xs text-slate-500">
                    ผู้ดูแลหลัก ({PRIMARY_ADMIN_EMAILS.join(', ')}) และอีเมล Gmail ที่เพิ่มไว้ด้านล่างสามารถเปิดดูและอัปเดต Google Sheets ได้
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleAddAdminEmail(e)} className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="กรอก Gmail ที่ต้องการให้สิทธิ์ผู้ดูแล เช่น researcher@gmail.com"
                  className="flex-1 min-w-[240px] rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-300"
                />
                <button
                  type="submit"
                  disabled={adminBusy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>เพิ่มผู้ดูแล</span>
                </button>
              </form>

              {adminList.length > 0 && (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {adminList.map((adm) => (
                    <div
                      key={adm.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{adm.email}</p>
                        <p className="text-slate-500 truncate">เพิ่มโดย: {adm.addedBy || '-'}</p>
                      </div>
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() => void handleRemoveAdmin(adm)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 hover:border-rose-200 hover:bg-rose-50 text-slate-600 hover:text-rose-700 text-xs font-medium whitespace-nowrap transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ลบสิทธิ์</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Explicit Confirmation Modal before Google Sheets Write */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="space-y-1.5">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center mb-2">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">
                {confirmAction.type === 'create'
                  ? 'ยืนยันการสร้าง Google Sheets ใหม่ทันที'
                  : 'ยืนยันการอัปเดตข้อมูลลง Google Sheets'}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {confirmAction.type === 'create'
                  ? `ระบบจะสร้างไฟล์ Google Sheets ชื่อ "${confirmAction.title}" ใน Google Drive ของคุณ และเขียนข้อมูลสถิติล่าสุดจาก Firebase ทั้งหมด 7 แท็บอย่างละเอียด`
                  : `ระบบจะดึงข้อมูลล่าสุดจาก Firebase แล้วเขียนทับข้อมูลทั้ง 7 แท็บลงในไฟล์ "${confirmAction.spreadsheetTitle}" (${confirmAction.spreadsheetId})`}
              </p>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1 tabular-nums">
              {workbook ? (
                <>
                  <p className="font-semibold text-slate-900">สรุปข้อมูลที่จะถูกส่งเข้า Google Sheets:</p>
                  <p>• บัญชีผู้ใช้งาน: {workbook.summary.totalUsers} บัญชี (Gmail {workbook.summary.gmailUsers} / @bcn.ac.th {workbook.summary.bcnUsers})</p>
                  <p>• บันทึกอารมณ์: {workbook.summary.totalMoodLogs} รายการ</p>
                  <p>• กิจกรรม / การเข้าชม / อุปกรณ์: {workbook.summary.totalAnonEvents} รายการ</p>
                </>
              ) : (
                <p className="text-slate-600">กำลังเตรียมส่งข้อมูลสถิติล่าสุดจาก Firebase ทั้ง 7 แท็บเข้าสู่ Google Sheets...</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={syncingSheets}
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={syncingSheets}
                onClick={() => void executeConfirmedSheetAction()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {syncingSheets ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>กำลังเขียนข้อมูลลงชีท...</span>
                  </>
                ) : confirmAction.type === 'create' ? (
                  'ยืนยันสร้าง Google Sheets ทันที'
                ) : (
                  'ยืนยันอัปเดต Google Sheets ทันที'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
