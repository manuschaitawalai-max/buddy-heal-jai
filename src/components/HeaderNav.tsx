import type { StudentProfile, SyncState, ViewName } from '../types/app';
import { DEFAULT_STUDENT_NAME } from '../utils/helpers';
import { HeaderNurseCloudSvg } from './MascotSvg';

interface HeaderNavProps {
  currentView: ViewName;
  onNavigate: (view: ViewName) => void;
  student: StudentProfile;
  points: number;
  soundEnabled: boolean;
  syncStatus: SyncState;
  syncMessage: string;
  gateStage?: 'entry' | 'pretest' | null;
  onOpenAuth: () => void;
  onToggleSound: () => void;
  onOpenAdmin?: () => void;
}

const DESKTOP_NAV: { view: ViewName; label: string }[] = [
  { view: 'home', label: 'หน้าแรก' },
  { view: 'assessment', label: 'Pre/Post ประเมิน' },
  { view: 'mood', label: 'เช็กอินอารมณ์' },
  { view: 'mindquest', label: 'Mind Quest' },
  { view: 'games', label: 'เกมผ่อนคลาย' },
  { view: 'healing', label: 'มุมฮีลใจ' },
  { view: 'progress', label: 'สุขภาพใจ' },
];

const MOBILE_SCROLL_NAV: { view: ViewName; emoji: string; label: string }[] = [
  { view: 'home', emoji: '🏠', label: 'หน้าแรก' },
  { view: 'assessment', emoji: '📋', label: 'Pre/Post ประเมิน' },
  { view: 'mood', emoji: '😊', label: 'เช็กอินอารมณ์' },
  { view: 'mindquest', emoji: '🏅', label: 'Mind Quest' },
  { view: 'games', emoji: '🎮', label: 'เกมผ่อนคลาย' },
  { view: 'healing', emoji: '🌿', label: 'มุมฮีลใจ' },
  { view: 'progress', emoji: '📊', label: 'สุขภาพใจ & PDPA' },
];

const MOBILE_BOTTOM_NAV: { view: ViewName; emoji: string; label: string }[] = [
  { view: 'home', emoji: '🏠', label: 'หน้าแรก' },
  { view: 'assessment', emoji: '📋', label: 'ประเมิน' },
  { view: 'mindquest', emoji: '🏅', label: 'Quest' },
  { view: 'games', emoji: '🎮', label: 'เกม' },
  { view: 'progress', emoji: '📊', label: 'ของฉัน' },
];

export function HeaderNav({
  currentView,
  onNavigate,
  student,
  points,
  soundEnabled,
  syncStatus,
  syncMessage,
  gateStage = null,
  onOpenAuth,
  onToggleSound,
  onOpenAdmin,
}: HeaderNavProps) {
  const isLocked = gateStage !== null;
  const syncBadgeClass =
    syncStatus === 'saving'
      ? 'bg-sky-50 text-sky-700 border-sky-200'
      : syncStatus === 'offline'
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200/70';

  return (
    <>
      <header className="sticky top-0 z-40 w-full max-w-full overflow-x-hidden bg-white/95 backdrop-blur-md border-b border-sky-100 shadow-sm">
        <div className="w-full max-w-6xl mx-auto px-2.5 sm:px-4 py-2 flex items-center justify-between gap-2 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex items-center gap-2 text-left group focus:outline-none min-w-0 flex-1 lg:flex-none"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-gradient-to-br from-sky-200 via-pink-100 to-emerald-100 flex items-center justify-center shadow-sm border border-white group-hover:scale-105 transition shrink-0">
              <HeaderNurseCloudSvg className="w-7 h-7 sm:w-8 sm:h-8" />
            </div>
            <div className="min-w-0">
              <span className="font-display font-bold text-xs sm:text-base text-ink tracking-tight block leading-tight truncate">
                Buddy Heal Jai{' '}
                <span className="text-sky-600 font-semibold text-[11px] sm:text-sm hidden xs:inline">
                  (บัดดี้ฮีลใจ)
                </span>
              </span>
              <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                <span className="text-[11px] text-ink-muted hidden xl:inline truncate">
                  {student.loggedIn
                    ? `${
                        student.name && student.name !== DEFAULT_STUDENT_NAME
                          ? student.name
                          : student.username
                            ? student.username.split('@')[0]
                            : DEFAULT_STUDENT_NAME
                      } • ข้อมูลเป็นความลับ`
                    : 'ป้องกันและเยียวยาความเครียด • 21 วัน'}
                </span>
                <span
                  className={`text-[10px] font-display px-2 py-0.5 rounded-full border whitespace-nowrap truncate max-w-[140px] sm:max-w-[200px] ${syncBadgeClass}`}
                >
                  {syncMessage}
                </span>
              </div>
            </div>
          </button>

          {isLocked ? (
            gateStage === 'pretest' ? (
              <div className="hidden lg:flex items-center gap-2 text-xs font-display font-semibold text-sky-900 shrink-0 whitespace-nowrap">
                <span>ขั้นตอนที่ 2: ทำ Pre-test ประจำวันเพื่อเข้าสู่หน้าหลัก</span>
              </div>
            ) : null
          ) : (
            <nav
              className="hidden lg:flex items-center gap-1 bg-pastelCream/90 p-1 rounded-2xl border border-amber-100/80 shrink-0"
              aria-label="เมนูหลัก"
            >
              {DESKTOP_NAV.map((item) => {
                const active = currentView === item.view;
                return (
                  <button
                    key={item.view}
                    type="button"
                    onClick={() => onNavigate(item.view)}
                    className={
                      active
                        ? 'shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-xl text-xs font-display font-semibold bg-white text-sky-700 shadow-2xs transition'
                        : 'shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-xl text-xs font-display font-medium text-ink-muted hover:text-ink transition'
                    }
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          )}

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-display font-bold transition flex items-center gap-1.5 whitespace-nowrap shadow-sm hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
                title="สร้างและอัปเดต Google Sheets สถิติ 7 แท็บ"
              >
                <span className="text-sm">📊</span>
                <span className="font-bold">สร้าง Google Sheets</span>
              </button>
            )}

            {gateStage !== 'entry' && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[38px] px-2 sm:px-3 py-1.5 rounded-full bg-sky-100 hover:bg-sky-200 text-sky-900 border border-sky-200 text-[11px] sm:text-xs font-display font-semibold transition flex items-center gap-1 whitespace-nowrap"
              >
                <span>👤</span>
                <span className="max-w-[74px] sm:max-w-[130px] truncate">
                  {student.loggedIn
                    ? student.name && student.name !== DEFAULT_STUDENT_NAME
                      ? student.name
                      : student.username
                        ? student.username.split('@')[0]
                        : 'บัญชีของฉัน'
                    : 'เข้าสู่ระบบ'}
                </span>
              </button>
            )}

            <div
              className="min-h-[38px] bg-pink-50 border border-pink-200/80 px-2 sm:px-3 py-1.5 rounded-full flex items-center gap-1 text-[11px] sm:text-xs font-display font-semibold text-pink-700 whitespace-nowrap"
              title="คะแนนกำลังใจสะสม"
            >
              <span>💖</span>
              <span>{points}</span>
            </div>

            <button
              type="button"
              onClick={onToggleSound}
              className="min-h-[38px] min-w-[38px] p-1.5 sm:p-2 rounded-full bg-sky-50 hover:bg-sky-100 border border-sky-200/70 text-sky-700 transition flex items-center justify-center"
              title="เปิด/ปิดเสียงเอฟเฟกต์"
              aria-label="เปิดหรือปิดเสียงเอฟเฟกต์"
            >
              <span>{soundEnabled ? '🔊' : '🔇'}</span>
            </button>
          </div>
        </div>

        {!isLocked && (
          <div className="lg:hidden w-full max-w-full border-t border-sky-50 bg-pastelCream/70 px-2.5 py-1.5 flex items-center gap-1.5 overflow-x-auto">
            {onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="shrink-0 whitespace-nowrap min-h-[36px] px-3.5 py-1 rounded-xl text-xs font-display font-bold bg-emerald-600 text-white shadow-sm transition flex items-center gap-1.5 cursor-pointer"
              >
                📊 สร้าง Google Sheets
              </button>
            )}
            {MOBILE_SCROLL_NAV.map((item) => {
              const active = currentView === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => onNavigate(item.view)}
                  className={
                    active
                      ? 'shrink-0 whitespace-nowrap min-h-[36px] px-3 py-1 rounded-xl text-xs font-display font-semibold bg-white text-sky-700 shadow-2xs transition'
                      : 'shrink-0 whitespace-nowrap min-h-[36px] px-3 py-1 rounded-xl text-xs font-display font-medium text-ink-muted hover:text-ink transition'
                  }
                >
                  {item.emoji} {item.label}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {!isLocked && (
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 w-full max-w-full z-40 bg-white/95 backdrop-blur-md border-t border-sky-100 px-1.5 py-1 grid grid-cols-5 gap-1 shadow-[0_-6px_20px_-8px_rgba(0,0,0,0.1)]"
          aria-label="เมนูลัดมือถือ"
        >
          {MOBILE_BOTTOM_NAV.map((item) => {
            const active = currentView === item.view;
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => onNavigate(item.view)}
                className={
                  active
                    ? 'min-h-[44px] flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-display font-semibold bg-sky-100 text-sky-800 transition whitespace-nowrap'
                    : 'min-h-[44px] flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-display text-ink-muted transition whitespace-nowrap'
                }
              >
                <span>{item.emoji}</span>
                <span className="truncate max-w-full px-0.5">{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </>
  );
}
