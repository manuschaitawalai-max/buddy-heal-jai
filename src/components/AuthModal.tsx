import React, { useEffect, useState } from 'react';
import type { StudentProfile } from '../types/app';
import { DEFAULT_STUDENT_NAME, isBcnCollegeEmail } from '../utils/helpers';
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
  onGoogleSignIn: (pdpaAccepted: boolean) => Promise<string | null>;
  onResendVerification: () => Promise<string | null>;
  onRefreshVerification: () => Promise<string | null>;
  onSendPasswordReset: (email: string) => Promise<string | null>;
  onLogout: () => Promise<void>;
}

const FIREBASE_PROVIDERS_URL =
  'https://console.firebase.google.com/project/gen-lang-client-0639412941/authentication/providers';

export function AuthModal({
  open,
  canDismiss = true,
  student,
  pdpaAccepted,
  onClose,
  onSubmitEmailAuth,
  onGoogleSignIn,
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
  const [showConsoleSetupHint, setShowConsoleSetupHint] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setInfoMsg(null);
      setShowConsoleSetupHint(false);
      setPassword('');
      setEmail(student.username || '');
      setUsername(
        student.name && student.name !== DEFAULT_STUDENT_NAME ? student.name : ''
      );
      setConsentChecked(pdpaAccepted || student.loggedIn);
      if (student.loggedIn) setMode('login');
    }
  }, [open, student, pdpaAccepted]);

  if (!open) return null;

  const isLocalOnly = student.loggedIn && student.authProvider === 'local';
  const needsEmailVerification =
    student.loggedIn && student.authProvider === 'email' && !student.emailVerified;
  const isCloudSynced =
    student.loggedIn && (student.authProvider === 'google' || student.authProvider === 'email');
  const displayHandle =
    student.name && student.name !== DEFAULT_STUDENT_NAME
      ? student.name
      : student.username
        ? student.username.split('@')[0]
        : DEFAULT_STUDENT_NAME;

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setShowConsoleSetupHint(false);

    const trimmedEmail = email.trim().toLowerCase();
    if (!student.loggedIn && mode === 'reset') {
      if (!trimmedEmail) {
        setErrorMsg('กรุณากรอกอีเมลวิทยาลัย @bcn.ac.th ของคุณค่ะ');
        return;
      }
      if (!isBcnCollegeEmail(trimmedEmail)) {
        setErrorMsg('กรุณาใช้อีเมลวิทยาลัยที่ลงท้ายด้วย @bcn.ac.th เท่านั้นค่ะ');
        return;
      }
      setBusy(true);
      try {
        const err = await onSendPasswordReset(trimmedEmail);
        if (err === '__OPERATION_NOT_ALLOWED__') {
          setShowConsoleSetupHint(true);
          setErrorMsg(
            'ระบบ Email/Password ยังไม่ได้เปิดใช้งานใน Firebase Console ค่ะ กรุณาเปิดใช้งานตามคำแนะนำด้านล่าง'
          );
        } else if (err) {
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
    if (!isBcnCollegeEmail(trimmedEmail)) {
      setErrorMsg('กรุณาใช้อีเมลของวิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ (@bcn.ac.th) เท่านั้นค่ะ');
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
      if (err === '__OPERATION_NOT_ALLOWED__') {
        setShowConsoleSetupHint(true);
        setErrorMsg(
          'ระบบล็อกอินด้วย Email/Password ยังไม่ได้เปิดสวิตช์ใน Firebase Console ค่ะ กรุณาเปิดใช้ Email/Password Provider ตามคำแนะนำด้านล่าง'
        );
      } else if (err) {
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
    setShowConsoleSetupHint(false);
  };

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setShowConsoleSetupHint(false);
    if (!student.loggedIn && !consentChecked) {
      setErrorMsg('กรุณาติ๊กยืนยันรับทราบเจตจำนงจริยธรรมการวิจัยและการเก็บข้อมูลเป็นความลับก่อนเข้าใช้งานด้วย Gmail ค่ะ');
      return;
    }
    setBusy(true);
    try {
      const err = await onGoogleSignIn(consentChecked);
      if (err === '__OPERATION_NOT_ALLOWED__') {
        setShowConsoleSetupHint(true);
        setErrorMsg('ระบบล็อกอินด้วย Google ยังไม่ได้เปิดใช้งานใน Firebase Console ค่ะ');
      } else if (err) {
        setErrorMsg(err);
      }
    } finally {
      setBusy(false);
    }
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
                @BCN.AC.TH • RESEARCH ETHICS &amp; CONFIDENTIALITY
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
            🔐 ขั้นตอนที่ 1: กรุณาเข้าสู่ระบบหรือสมัครสมาชิกด้วยอีเมลวิทยาลัย <strong>@bcn.ac.th</strong> ก่อน จากนั้นระบบจะพาไปยังแบบประเมิน Pre-test ก่อนทำกิจกรรมอัตโนมัติค่ะ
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
              ใช้เฉพาะอีเมลวิทยาลัย <strong>@bcn.ac.th</strong> เป็นรหัสประจำตัวที่ไม่ซ้ำกัน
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
          <div
            className={`rounded-2xl p-4 space-y-1.5 border ${
              isCloudSynced
                ? 'bg-emerald-50/80 border-emerald-200'
                : 'bg-amber-50/80 border-amber-200'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-display font-bold text-emerald-800 bg-white px-2.5 py-0.5 rounded-full">
                ✅ เข้าสู่ระบบอยู่
              </span>
              <span
                className={`text-[11px] font-display font-semibold ${
                  isCloudSynced ? 'text-emerald-700' : 'text-amber-800'
                }`}
              >
                {isCloudSynced
                  ? '☁️ ซิงค์ Cloud Firestore ข้ามทุกเครื่อง'
                  : '⚠️ บัญชีเฉพาะเครื่องนี้'}
              </span>
            </div>
            <p className="font-display font-bold text-sm text-ink break-all">
              อีเมลวิทยาลัย: {student.username}
            </p>
            <p className="text-xs text-ink-muted">ชื่อบัญชีแสดงผล (ไม่ระบุตัวตน): {displayHandle}</p>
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

        {/* Local-Only Legacy Account Migration Prompt */}
        {isLocalOnly && (
          <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3.5 space-y-1">
            <p className="font-display font-bold text-xs text-amber-900">
              ☁️ ต้องการนำบัญชีนี้ไปล็อกอินที่เครื่องอื่นใช่ไหม?
            </p>
            <p className="text-xs text-amber-950 leading-relaxed">
              บัญชีนี้เคยบันทึกไว้เฉพาะในเครื่องนี้เท่านั้น กรุณากรอกรหัสผ่านด้านล่าง (อย่างน้อย 6 ตัวอักษร)
              แล้วกดปุ่มบันทึก เพื่ออัปเกรดบัญชีขึ้นระบบคลาวด์ทันทีค่ะ
            </p>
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
          {(!student.loggedIn || isLocalOnly) && (
            <>
              {!student.loggedIn && mode === 'reset' && (
                <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950 space-y-1">
                  <p className="font-display font-bold text-sky-900">
                    🔐 รีเซ็ตรหัสผ่านบัญชี @bcn.ac.th
                  </p>
                  <p className="text-ink-muted leading-relaxed">
                    กรอกอีเมลวิทยาลัยที่ใช้สมัคร ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปยังอีเมลของคุณทันทีค่ะ
                  </p>
                </div>
              )}

              {!student.loggedIn && mode === 'register' && (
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
                  อีเมลวิทยาลัย (@bcn.ac.th) *
                </label>
                <input
                  type="email"
                  required
                  readOnly={student.loggedIn}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="เช่น student@bcn.ac.th"
                  className="w-full rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300 read-only:opacity-80"
                />
                {!student.loggedIn && mode === 'register' && (
                  <p className="text-[11px] text-ink-muted mt-1">
                    ใช้อีเมล @bcn.ac.th เป็นชื่อผู้ใช้งาน (หากอีเมล/ชื่อผู้ใช้นี้สมัครไปแล้ว ระบบจะไม่อนุญาตให้สมัครซ้ำ)
                  </p>
                )}
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-display font-semibold text-ink">
                      รหัสผ่าน (อย่างน้อย 6 ตัวอักษร) *
                    </label>
                    {!student.loggedIn && mode === 'login' && (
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
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      placeholder={
                        isLocalOnly
                          ? 'ตั้ง/กรอกรหัสผ่านอย่างน้อย 6 ตัวเพื่อเชื่อมขึ้นคลาวด์'
                          : 'กรอกรหัสผ่านอย่างน้อย 6 ตัวอักษร'
                      }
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
            <p className="text-xs font-display font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2.5 leading-relaxed">
              {errorMsg}
            </p>
          )}

          {showConsoleSetupHint && (
            <div className="rounded-2xl bg-amber-50 border border-amber-300 p-3.5 space-y-2 text-xs text-amber-950">
              <p className="font-display font-bold">
                🔓 วิธีเปิดให้ผู้ใช้ทุกคนล็อกอินด้วย Email/Password ข้ามเครื่องได้ (เปิด 1 ครั้ง):
              </p>
              <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                <li>เปิดหน้า Authentication &gt; Sign-in method ของโปรเจกต์</li>
                <li>กด Add new provider &gt; เลือก Email/Password</li>
                <li>เปิดสวิตช์ Enable แล้วกด Save จากนั้นผู้ใช้ทุกคนที่สมัครไว้จะล็อกอินข้ามเครื่องได้ทันทีค่ะ</li>
              </ol>
              <a
                href={FIREBASE_PROVIDERS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-display font-semibold"
              >
                🔗 เปิด Firebase Sign-in Providers ↗
              </a>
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
            {(!student.loggedIn || isLocalOnly) && (
              <button
                type="submit"
                disabled={busy}
                className="flex-1 min-h-[44px] px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-xs sm:text-sm shadow-sm disabled:opacity-60"
              >
                {busy
                  ? '⏳ กำลังดำเนินการ...'
                  : isLocalOnly
                    ? '☁️ บันทึก & เชื่อมบัญชีขึ้นคลาวด์'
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

        {!student.loggedIn && (
          <div className="space-y-3 pt-1">
            <div className="relative py-1">
              <div className="border-t border-slate-200" />
              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white px-3 text-xs text-ink-muted font-display">
                หรือ
              </span>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleLogin()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-white hover:bg-slate-50 text-[#1F1F1F] border border-[#747775]/40 font-display font-semibold text-xs sm:text-sm transition flex items-center justify-center gap-3 shadow-xs disabled:opacity-60"
            >
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
              </svg>
              <span>Sign in with Google (เข้าสู่ระบบด้วย Gmail)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
