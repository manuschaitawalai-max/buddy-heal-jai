import React, { useEffect, useState } from 'react';
import type { StudentProfile } from '../types/app';
import {
  DEFAULT_STUDENT_NAME,
  isDefaultPlaceholderName,
  isGmailAddress,
  isUniversityEmail,
} from '../utils/helpers';
import { HeaderNurseCloudSvg } from './MascotSvg';

interface AuthModalProps {
  open: boolean;
  canDismiss?: boolean;
  student: StudentProfile;
  pdpaAccepted: boolean;
  onClose: () => void;
  onSubmitEmailAuth: (payload: {
    mode: 'login' | 'register' | 'edit';
    email: string;
    username?: string;
    password: string;
    pdpaAccepted: boolean;
  }) => Promise<string | null>;
  onResendVerification: () => Promise<string | null>;
  onRefreshVerification: () => Promise<string | null>;
  onSendPasswordReset: (email: string) => Promise<string | null>;
  onLogout: () => Promise<void>;
}

export function AuthModal({
  open,
  canDismiss = true,
  student,
  pdpaAccepted,
  onClose,
  onSubmitEmailAuth,
  onResendVerification,
  onRefreshVerification,
  onSendPasswordReset,
  onLogout,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [consentChecked, setConsentChecked] = useState(pdpaAccepted);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setInfoMsg(null);
      setPassword('');
      setEmail(student.username || '');
      setUsername(
        !isDefaultPlaceholderName(student.name) ? student.name : ''
      );
      setConsentChecked(pdpaAccepted || student.loggedIn);
      if (student.loggedIn) setMode('login');
    }
  }, [open, student, pdpaAccepted]);

  if (!open) return null;

  const needsEmailVerification =
    student.loggedIn && student.authProvider === 'email' && !student.emailVerified;
  const displayHandle = !isDefaultPlaceholderName(student.name)
    ? student.name
    : student.username
      ? student.username.split('@')[0]
      : DEFAULT_STUDENT_NAME;

  const trimmedEmailLower = email.trim().toLowerCase();
  const isTypingGmailInLogin =
    !student.loggedIn && mode === 'login' && isGmailAddress(trimmedEmailLower);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!student.loggedIn && mode === 'reset') {
      if (!trimmedEmail) {
        setErrorMsg('กรุณากรอกอีเมล @bcn.ac.th ของคุณค่ะ');
        return;
      }
      if (!isUniversityEmail(trimmedEmail)) {
        setErrorMsg('กรุณาใช้อีเมลที่ลงท้ายด้วย @bcn.ac.th เท่านั้นค่ะ');
        return;
      }
      setBusy(true);
      try {
        const err = await onSendPasswordReset(trimmedEmail);
        if (err) {
          setErrorMsg(err);
        } else {
          setInfoMsg(
            `📬 ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่ ${trimmedEmail} เรียบร้อยแล้ว กรุณาตรวจกล่องขาเข้าและจดหมายขยะ (Junk/Spam) แล้วกดลิงก์เพื่อตั้งรหัสผ่านใหม่ค่ะ`
          );
        }
      } finally {
        setBusy(false);
      }
      return;
    }

    const trimmedUsername = username.trim();
    if (!student.loggedIn && mode === 'register' && trimmedUsername.length < 3) {
      setErrorMsg('กรุณากรอกชื่อผู้ใช้งาน (Username) อย่างน้อย 3 ตัวอักษรค่ะ');
      return;
    }
    const allowGmailInLogin = !student.loggedIn && mode === 'login' && isGmailAddress(trimmedEmail);
    if (!isUniversityEmail(trimmedEmail) && !allowGmailInLogin) {
      setErrorMsg('กรุณาใช้อีเมล @bcn.ac.th เท่านั้นค่ะ');
      return;
    }

    if (!student.loggedIn && !consentChecked) {
      setErrorMsg('กรุณาติ๊กยืนยันรับทราบเจตจำนงจริยธรรมการวิจัยและการเก็บข้อมูลเป็นความลับก่อนเข้าใช้งานค่ะ');
      return;
    }

    const submitMode: 'login' | 'register' | 'edit' = student.loggedIn
      ? 'edit'
      : mode === 'register'
        ? 'register'
        : 'login';

    setBusy(true);
    try {
      const err = await onSubmitEmailAuth({
        mode: submitMode,
        email: trimmedEmail,
        username: trimmedUsername,
        password,
        pdpaAccepted: consentChecked,
      });
      if (err) {
        setErrorMsg(err);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleResendVerify = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const err = await onResendVerification();
      if (err) setErrorMsg(err);
      else setInfoMsg('📨 ส่งลิงก์ยืนยันไปยังอีเมลของคุณอีกครั้งแล้ว กรุณาตรวจกล่องขาเข้าและจดหมายขยะ (Spam)');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerify = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const err = await onRefreshVerification();
      if (err) setErrorMsg(err);
    } finally {
      setBusy(false);
    }
  };

  const openResetMode = () => {
    setMode('reset');
    setErrorMsg(null);
    setInfoMsg(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-soft border border-sky-100 space-y-4 animate-view max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-100 to-pink-100 flex items-center justify-center border border-white shrink-0">
              <HeaderNurseCloudSvg className="w-8 h-8" />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-display font-semibold text-sky-600 bg-sky-50 px-2.5 py-0.5 rounded-full inline-block">
                @BCN.AC.TH ONLY • RESEARCH ETHICS &amp; CONFIDENTIALITY
              </span>
              <h3 className="font-display font-bold text-base sm:text-lg text-ink mt-0.5 truncate">
                {student.loggedIn ? 'บัญชีผู้ใช้งาน (@bcn.ac.th)' : 'เข้าสู่ระบบ / สมัครสมาชิก'}
              </h3>
            </div>
          </div>
          {canDismiss && (
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-ink font-display text-sm shrink-0"
              aria-label="ปิดหน้าต่างบัญชี"
            >
              ✕
            </button>
          )}
        </div>

        {!student.loggedIn && !canDismiss && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-display font-semibold text-amber-950 leading-relaxed">
            🔐 ขั้นตอนที่ 1: กรุณาเข้าสู่ระบบหรือสมัครสมาชิกด้วยอีเมล <strong>@bcn.ac.th</strong> เท่านั้นก่อน จากนั้นระบบจะพาไปยังแบบประเมิน Pre-test ก่อนทำกิจกรรมอัตโนมัติค่ะ
          </div>
        )}

        {/* Mandatory 2-Point Pre-Login Research Ethics & Confidentiality Notice */}
        <div className="rounded-2xl bg-sky-50/85 border border-sky-200 p-4 space-y-2.5 text-xs text-ink leading-relaxed">
          <div className="space-y-1">
            <p className="font-display font-bold text-sky-900">
              1. ข้อความแสดงเจตจำนงจริยธรรมการวิจัย
            </p>
            <p className="text-ink-muted">
              แอปพลิเคชันนี้พัฒนาขึ้นเพื่อศึกษาและส่งเสริมการดูแลสุขภาพจิตนักศึกษาพยาบาล
              การเข้าร่วมเป็นไป<strong>ด้วยความสมัครใจ</strong> ท่านสามารถหยุดพักหรือถอนตัวได้ทุกเมื่อ
              โดย<strong>ไม่ส่งผลกระทบใด ๆ ต่อการเรียน การฝึกปฏิบัติ หรือผลการประเมิน</strong>
            </p>
          </div>
          <div className="border-t border-sky-200/70 pt-2 space-y-1">
            <p className="font-display font-bold text-sky-900">
              2. ข้อมูลผู้ใช้จะถูกเก็บเป็นความลับ
            </p>
            <p className="text-ink-muted">
              ระบบ<strong>ไม่เก็บชื่อ–นามสกุล รหัสนักศึกษา ชั้นปี หรือหอผู้ป่วยที่ฝึก</strong>{' '}
              ใช้เฉพาะอีเมล <strong>@bcn.ac.th</strong> เป็นบัญชีผู้ใช้งานแอปพลิเคชันที่ไม่ซ้ำกัน
              คำตอบและคะแนนทั้งหมดถูกเข้ารหัสและนำเสนอผลเฉพาะภาพรวมทางสถิติเท่านั้น
            </p>
          </div>

          {!student.loggedIn && (
            <label className="flex items-start gap-2 pt-1.5 border-t border-sky-200/70 cursor-pointer text-xs text-ink font-display">
              <input
                type="checkbox"
                checked={consentChecked}
                onChange={(e) => setConsentChecked(e.target.checked)}
                className="mt-0.5 accent-sky-600 w-4 h-4 shrink-0"
              />
              <span>
                ข้าพเจ้าได้อ่านและรับทราบข้อความแสดงเจตจำนงจริยธรรมการวิจัยและการเก็บข้อมูลเป็นความลับแล้ว *
              </span>
            </label>
          )}
        </div>

        {/* Logged in Status Banner */}
        {student.loggedIn && (
          <div className="rounded-2xl p-4 space-y-1.5 border bg-emerald-50/80 border-emerald-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-display font-bold text-emerald-800 bg-white px-2.5 py-0.5 rounded-full">
                ✅ เข้าสู่ระบบอยู่
              </span>
              <span className="text-[11px] font-display font-semibold text-emerald-700">
                ☁️ บันทึกสถิติและข้อมูลข้ามเครื่องอัตโนมัติ
              </span>
            </div>
            <p className="font-display font-bold text-sm sm:text-base text-sky-950 break-words">
              👤 ชื่อผู้ใช้งาน (Username): {displayHandle}
            </p>
            <p className="text-xs font-display text-ink-muted break-all">
              📧 อีเมลบัญชีผู้ใช้: {student.username}
            </p>
          </div>
        )}

        {/* Optional Email Verification Security Reminder */}
        {needsEmailVerification && (
          <div className="rounded-2xl bg-sky-50 border border-sky-200 p-4 space-y-2.5">
            <p className="font-display font-bold text-xs sm:text-sm text-sky-900">
              📧 แนะนำ: ยืนยันอีเมลเพิ่มเติม (ข้อมูลและหัวใจซิงค์ข้ามเครื่องให้แล้ว)
            </p>
            <p className="text-xs text-ink-muted leading-relaxed">
              บัญชี <strong>{student.username}</strong> สามารถซิงค์หัวใจและสถิติข้ามเครื่องได้ทันทีแล้วค่ะ
              หากต้องการยืนยันความเป็นเจ้าของอีเมล (สำหรับรีเซ็ตรหัสผ่านในอนาคต) สามารถกดลิงก์ในอีเมลแล้วกดปุ่มด้านล่างได้เลย
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleCheckVerify}
                className="flex-1 min-h-[40px] py-2 px-3 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-xs transition disabled:opacity-60"
              >
                🔄 ฉันยืนยันอีเมลแล้ว
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleResendVerify}
                className="min-h-[40px] py-2 px-3 rounded-xl bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 font-display font-semibold text-xs transition disabled:opacity-60"
              >
                📨 ส่งลิงก์ยืนยัน
              </button>
            </div>
          </div>
        )}

        {!student.loggedIn && (
          <div className="grid grid-cols-2 gap-1.5 bg-pastelCream p-1 rounded-2xl border border-amber-100">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={
                mode === 'login' || mode === 'reset'
                  ? 'min-h-[42px] py-2 rounded-xl font-display font-semibold text-xs sm:text-sm bg-sky-500 text-white transition'
                  : 'min-h-[42px] py-2 rounded-xl font-display font-semibold text-xs sm:text-sm text-ink-muted transition'
              }
            >
              🔑 เข้าสู่ระบบ
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={
                mode === 'register'
                  ? 'min-h-[42px] py-2 rounded-xl font-display font-semibold text-xs sm:text-sm bg-sky-500 text-white transition'
                  : 'min-h-[42px] py-2 rounded-xl font-display font-semibold text-xs sm:text-sm text-ink-muted transition'
              }
            >
              ✨ สมัครสมาชิกใหม่
            </button>
          </div>
        )}

        <form onSubmit={handleFormSubmit} className="space-y-3">
          {!student.loggedIn && (
            <>
              {mode === 'reset' && (
                <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950 space-y-1">
                  <p className="font-display font-bold text-sky-900">
                    🔐 รีเซ็ตรหัสผ่านบัญชี @bcn.ac.th
                  </p>
                  <p className="text-ink-muted leading-relaxed">
                    กรอกอีเมล @bcn.ac.th ที่ใช้สมัคร ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปยังอีเมลของคุณทันทีค่ะ
                  </p>
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-display font-semibold text-ink mb-1">
                    ชื่อผู้ใช้งาน (Username) *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={40}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoComplete="username"
                    placeholder="ตั้งชื่อผู้ใช้งานที่ไม่ซ้ำกับผู้อื่น เช่น nurse_plern"
                    className="w-full rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
                  />
                  <p className="text-[11px] text-ink-muted mt-1">
                    ถ้ายูเซอร์เนมซ้ำจะไม่สามารถสมัครได้ (แนะนำใช้ชื่อเล่นหรือนามแฝง ไม่ใช้ชื่อจริง)
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-display font-semibold text-ink mb-1">
                  อีเมลวิทยาลัย (@bcn.ac.th เท่านั้น) *
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="เช่น student@bcn.ac.th"
                  className="w-full rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
                />
                {mode === 'login' && (
                  <p className="text-[11px] text-ink-muted mt-1">
                    ต้องเป็นอีเมลที่สมัครสมาชิกและตั้งชื่อผู้ใช้งาน (Username) แล้ว สามารถเข้าสู่ระบบได้จากทุกเครื่องพร้อมข้อมูลทั้งหมดค่ะ
                  </p>
                )}
                {mode === 'register' && (
                  <p className="text-[11px] text-ink-muted mt-1">
                    ใช้อีเมล @bcn.ac.th สำหรับเข้าสู่ระบบแอปพลิเคชันเท่านั้น (หากอีเมลนี้สมัครไปแล้วจะไม่สามารถสมัครซ้ำได้)
                  </p>
                )}
              </div>

              {mode !== 'reset' && !isTypingGmailInLogin && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-display font-semibold text-ink">
                      รหัสผ่าน (อย่างน้อย 6 ตัวอักษร) *
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={openResetMode}
                        className="text-[11px] font-display font-semibold text-sky-600 hover:underline"
                      >
                        ลืมรหัสผ่าน?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required={!isTypingGmailInLogin}
                      minLength={isTypingGmailInLogin ? undefined : 6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      placeholder="กรอกรหัสผ่านอย่างน้อย 6 ตัวอักษร"
                      className="w-full rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 pr-12 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-display text-ink-muted hover:text-ink"
                    >
                      {showPassword ? 'ซ่อน' : 'แสดง'}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {infoMsg && (
            <p className="text-xs font-display font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 leading-relaxed">
              {infoMsg}
            </p>
          )}

          {errorMsg && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 space-y-2">
              <p className="text-xs font-display font-semibold text-rose-600 leading-relaxed">
                {errorMsg}
              </p>
              {!student.loggedIn &&
                mode === 'login' &&
                (errorMsg.includes('สมัครสมาชิก') || errorMsg.includes('Username')) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-sky-50 text-sky-700 border border-sky-200 font-display font-semibold text-xs transition"
                  >
                    ✨ ไปแท็บสมัครสมาชิกใหม่เพื่อตั้ง Username
                  </button>
                )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {student.loggedIn && (
              <button
                type="button"
                disabled={busy}
                onClick={onLogout}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-display text-xs font-semibold flex-1 sm:flex-none"
              >
                🚪 ออกจากระบบ
              </button>
            )}
            {!student.loggedIn && (
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[44px] px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-xs sm:text-sm shadow-sm disabled:opacity-60"
              >
                {busy
                  ? '⏳ กำลังดำเนินการ...'
                  : mode === 'reset'
                    ? '📬 ส่งลิงก์ตั้งรหัสผ่านใหม่'
                    : mode === 'register'
                      ? '✨ สมัครสมาชิก (@bcn.ac.th)'
                      : '🔑 เข้าสู่ระบบ'}
              </button>
            )}
          </div>

          {!student.loggedIn && mode === 'reset' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-ink font-display font-semibold text-xs transition"
            >
              กลับไปหน้าเข้าสู่ระบบ
            </button>
          )}
        </form>
      </div>
    </div>
  );
}


