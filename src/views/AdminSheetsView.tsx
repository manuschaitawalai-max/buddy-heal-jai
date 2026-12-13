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
    'Buddy Heal Jai - สถิติหลังบ้านและผู้ใช้งานทั้งหมด'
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
    if (!confirmAction || !workbook) return;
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
                Buddy Heal Jai • ระบบหลังบ้าน &amp; Google Sheets Analytics
              </h1>
              <p className="text-xs text-slate-500 truncate">
                ดึงสถิติสดจาก Firebase Firestore และซิงค์เข้า Google Sheets โดยตรง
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
          <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5 mt-8">
            <div className="space-y-2 text-center">
              <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-800">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">
                เข้าสู่ระบบหลังบ้านสำหรับผู้ดูแลและทีมวิจัย
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                กรุณาเข้าสู่ระบบด้วยบัญชี Google (Gmail) ที่ได้รับอนุญาต เพื่อดึงข้อมูลจาก Firebase และสร้าง/อัปเดต Google Sheets จริง
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleGoogleAdminSignIn()}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-white hover:bg-slate-50 text-[#1F1F1F] border border-[#747775]/50 font-semibold text-sm transition flex items-center justify-center gap-3"
            >
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>Sign in with Google</span>
            </button>

            <div className="border-t border-slate-100 pt-4 text-xs text-slate-500 space-y-1">
              <p className="font-medium text-slate-700">ขอบเขตข้อมูลที่ดึงจากฐานข้อมูล:</p>
              <p>
                รายชื่อบัญชี (Username / Gmail), สถานะ PDPA, คะแนน Pre-test &amp; Post-test + ผลต่าง, บันทึกอารมณ์และความสดใส, Mind Quest, 21-Day Challenge, และอุปกรณ์ที่ใช้ (ไม่ดึงเนื้อหาไดอารี่ส่วนตัว)
              </p>
            </div>
          </div>
        ) : !isAuthorized ? (
          /* Signed in but not in admin allowlist */
          <div className="max-w-lg mx-auto bg-white border border-rose-200 rounded-xl p-6 sm:p-8 space-y-4 mt-8">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-slate-900">
                  บัญชีนี้ไม่มีสิทธิ์เข้าถึงระบบหลังบ้าน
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
            {/* Control & Google Sheets Sync Header Card */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      ผู้ดูแล: {authUser.email}
                    </span>
                    <span>•</span>
                    <span>
                      ซิงค์ข้อมูล Firebase ล่าสุด:{' '}
                      <strong className="text-slate-800 tabular-nums">
                        {workbook ? formatThaiDateTime(workbook.generatedAt) : 'กำลังโหลด...'}
                      </strong>
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-slate-900">
                    เชื่อมต่อและอัปเดตข้อมูลเข้า Google Sheets จริง
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loadingData || syncingSheets}
                    onClick={() => void refreshAllData()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                    <span>ดึงข้อมูลล่าสุดจาก Firebase</span>
                  </button>

                  {!hasSheetsToken ? (
                    <button
                      type="button"
                      disabled={syncingSheets}
                      onClick={() => void handleAuthorizeSheets()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-semibold whitespace-nowrap transition"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>เชื่อมต่อสิทธิ์ Google Sheets</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-medium whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>พร้อมอัปเดต Google Sheets</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Spreadsheet Actions Bar */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-3 border-t border-slate-100">
                <div className="lg:col-span-5 space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    สร้างไฟล์ Google Sheets ใหม่ (7 แท็บละเอียด)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newSheetTitle}
                      onChange={(e) => setNewSheetTitle(e.target.value)}
                      placeholder="ตั้งชื่อไฟล์ Google Sheets"
                      className="flex-1 min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    />
                    <button
                      type="button"
                      disabled={!workbook || syncingSheets || loadingData}
                      onClick={() =>
                        setConfirmAction({
                          type: 'create',
                          title: newSheetTitle.trim() || 'Buddy Heal Jai - สถิติหลังบ้าน',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>สร้าง Sheet ใหม่</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-7 space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">
                    ลิงก์ Google Sheets ปัจจุบัน (กดอัปเดตทับด้วยข้อมูลล่าสุดจาก Firebase ได้ตลอดเวลา)
                  </label>
                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <input
                      type="text"
                      value={sheetInput}
                      onChange={(e) => setSheetInput(e.target.value)}
                      placeholder="วาง URL หรือ Spreadsheet ID ของ Google Sheets..."
                      className="flex-1 min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-300"
                    />
                    <button
                      type="button"
                      disabled={syncingSheets || !sheetInput.trim()}
                      onClick={() => void handleLinkManualSheet()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>บันทึกลิงก์</span>
                    </button>
                    <button
                      type="button"
                      disabled={!workbook || !linkedSpreadsheetId || syncingSheets || loadingData}
                      onClick={() =>
                        setConfirmAction({
                          type: 'update',
                          spreadsheetId: linkedSpreadsheetId,
                          spreadsheetTitle:
                            config?.spreadsheetTitle || 'Google Sheets ที่เชื่อมต่อไว้',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap transition disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingSheets ? 'animate-spin' : ''}`} />
                      <span>{syncingSheets ? 'กำลังอัปเดต...' : 'อัปเดตลง Sheet จริง'}</span>
                    </button>
                    {config?.spreadsheetUrl && (
                      <a
                        href={config.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold whitespace-nowrap transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>เปิด Sheet</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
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
                    จัดการอีเมลผู้ดูแลระบบหลังบ้าน (Admin Allowlist)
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
      {confirmAction && workbook && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-slate-900">
                {confirmAction.type === 'create'
                  ? 'ยืนยันการสร้าง Google Sheets ใหม่'
                  : 'ยืนยันการอัปเดตข้อมูลลง Google Sheets'}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {confirmAction.type === 'create'
                  ? `ระบบจะสร้างไฟล์ Google Sheets ชื่อ "${confirmAction.title}" บนบัญชี Google ของคุณ และเขียนข้อมูลล่าสุดจาก Firebase ทั้งหมด 7 แท็บ`
                  : `ระบบจะดึงข้อมูลล่าสุดจาก Firebase แล้วเขียนทับข้อมูลใหม่ทั้ง 7 แท็บลงในไฟล์ "${confirmAction.spreadsheetTitle}" (${confirmAction.spreadsheetId})`}
              </p>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-1 tabular-nums">
              <p>• บัญชีผู้ใช้งาน: {workbook.summary.totalUsers} บัญชี (Gmail {workbook.summary.gmailUsers} / @bcn.ac.th {workbook.summary.bcnUsers})</p>
              <p>• บันทึกอารมณ์: {workbook.summary.totalMoodLogs} รายการ</p>
              <p>• กิจกรรมและการเข้าชม/อุปกรณ์: {workbook.summary.totalAnonEvents} รายการ</p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap transition"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedSheetAction()}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap transition"
              >
                ยืนยันดำเนินการอัปเดต
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
