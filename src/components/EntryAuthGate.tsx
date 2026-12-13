import React, { useState } from 'react';
import { isBcnCollegeEmail } from '../utils/helpers';
import { HeroNurseCloudSvg } from './MascotSvg';

interface EntryAuthGateProps {
  pdpaAccepted: boolean;
  onSubmitEmailAuth: (payload: {
    mode: 'login' | 'register' | 'edit';
    email: string;
    username?: string;
    password: string;
    pdpaAccepted: boolean;
  }) => Promise<string | null>;
  onGoogleSignIn: (pdpaAccepted: boolean) => Promise<string | null>;
  onSendPasswordReset: (email: string) => Promise<string | null>;
  onContinueAsGuest: () => void;
  onOpenAdmin?: () => void;
}

const FIREBASE_PROVIDERS_URL =
  'https://console.firebase.google.com/project/gen-lang-client-0639412941/authentication/providers';

export function EntryAuthGate({
  pdpaAccepted,
  onSubmitEmailAuth,
  onGoogleSignIn,
  onSendPasswordReset,
  onContinueAsGuest,
  onOpenAdmin,
}: EntryAuthGateProps) {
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setShowConsoleSetupHint(false);

    const trimmedEmail = email.trim().toLowerCase();
    if (mode === 'reset') {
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
            `ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่ ${trimmedEmail} เรียบร้อยแล้ว กรุณาตรวจกล่องขาเข้า (Inbox) และโฟลเดอร์อีเมลขยะ (Junk/Spam) แล้วกดลิงก์เพื่อตั้งรหัสผ่านใหม่ค่ะ`
          );
        }
      } finally {
        setBusy(false);
      }
      return;
    }

    const trimmedUsername = username.trim();
    if (mode === 'register' && trimmedUsername.length < 3) {
      setErrorMsg('กรุณากรอกชื่อผู้ใช้งาน (Username) อย่างน้อย 3 ตัวอักษรค่ะ');
      return;
    }
    if (!isBcnCollegeEmail(trimmedEmail)) {
      setErrorMsg('กรุณาใช้อีเมลของวิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ (@bcn.ac.th) เท่านั้นค่ะ');
      return;
    }
    if (!consentChecked) {
      setErrorMsg('กรุณาติ๊กยืนยันรับทราบเจตจำนงจริยธรรมการวิจัยและการเก็บข้อมูลเป็นความลับก่อนเข้าใช้งานค่ะ');
      return;
    }

    setBusy(true);
    try {
      const err = await onSubmitEmailAuth({
        mode,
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
    if (!consentChecked) {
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
    <section className="animate-view w-full min-w-0">
      <div className="rounded-3xl bg-gradient-to-br from-[#E0F4FF] via-[#FFFDF7] to-[#FFE8F0] p-4 sm:p-8 shadow-soft border border-sky-100">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          {/* Left Welcome & 3-Step Flow Column */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-5 text-center lg:text-left">
            <div className="space-y-3">
              <p className="text-xs font-display font-semibold text-sky-700">
                Buddy Heal Jai · บัดดี้ฮีลใจ
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold text-ink leading-snug">
                ยินดีต้อนรับสู่พื้นที่ดูแลใจ
              </h1>
              <p className="text-sm text-ink-muted leading-relaxed">
                แอปพลิเคชันคัดกรอง ป้องกัน และเยียวยาความเครียดสำหรับนักศึกษาพยาบาลอย่างปลอดภัยและเป็นความลับ
              </p>
            </div>

            <div className="flex justify-center w-full py-2">
              <div className="w-52 h-52 sm:w-60 sm:h-60 lg:w-64 lg:h-64 rounded-3xl bg-white/80 border border-white shadow-sm flex items-center justify-center p-2 mx-auto">
                <HeroNurseCloudSvg className="w-full h-full" />
              </div>
            </div>

            <div className="bg-white/85 rounded-2xl p-4 border border-sky-100 text-left space-y-2.5">
              <p className="font-display font-bold text-xs sm:text-sm text-ink">
                ขั้นตอนก่อนเข้าสู่หน้าแรกของเว็บไซต์
              </p>
              <ol className="space-y-1.5 text-xs text-ink-muted leading-relaxed">
                <li>1. เข้าสู่ระบบด้วยบัญชี Gmail / อีเมล @bcn.ac.th หรือเลือกเข้าใช้งานโดยไม่ล็อกอิน</li>
                <li>2. ทำแบบประเมิน Pre-test (T-PSS-10) ประจำวัน วันละ 1 ครั้ง</li>
                <li>3. เข้าสู่หน้าแรก Buddy Heal Jai เพื่อรับกิจกรรมดูแลใจเฉพาะคุณ</li>
              </ol>
            </div>
          </div>

          {/* Right Auth & Ethics Card */}
          <div className="lg:col-span-7 bg-white rounded-3xl p-5 sm:p-7 border border-sky-100 shadow-sm space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-bold text-lg sm:text-xl text-ink">
                เข้าสู่ระบบหรือเริ่มใช้งาน
              </h2>
              <span className="text-xs font-display text-sky-700">Gmail • @bcn.ac.th</span>
            </div>

            {/* 2-Point Research Ethics & Confidentiality Statement */}
            <div className="rounded-2xl bg-sky-50/80 border border-sky-100 p-4 space-y-2.5 text-xs text-ink leading-relaxed">
              <div className="space-y-1">
                <p className="font-display font-bold text-sky-900">
                  1. ข้อความแสดงเจตจำนงจริยธรรมการวิจัย
                </p>
                <p className="text-ink-muted">
                  การเข้าร่วมเป็นไป<strong>ด้วยความสมัครใจ</strong> ท่านสามารถหยุดพักหรือถอนตัวได้ทุกเมื่อ โดยไม่ส่งผลกระทบใด ๆ ต่อการเรียน การฝึกปฏิบัติ หรือผลการประเมิน
                </p>
              </div>
              <div className="border-t border-sky-200/70 pt-2 space-y-1">
                <p className="font-display font-bold text-sky-900">
                  2. ข้อมูลผู้ใช้จะถูกเก็บเป็นความลับ
                </p>
                <p className="text-ink-muted">
                  ระบบ<strong>ไม่เก็บชื่อ–นามสกุล รหัสนักศึกษา ชั้นปี หรือหอผู้ป่วยที่ฝึก</strong> ผลประเมินทั้งหมดถูกเก็บรักษาเป็นความลับและสรุปเฉพาะภาพรวมทางสถิติเท่านั้น
                </p>
              </div>

              <label className="flex items-start gap-2.5 pt-2 border-t border-sky-200/70 cursor-pointer text-xs text-ink font-display min-h-[44px]">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 accent-sky-600 w-4 h-4 shrink-0"
                />
                <span>
                  ข้าพเจ้าได้อ่านและรับทราบเจตจำนงจริยธรรมการวิจัยและการเก็บข้อมูลเป็นความลับแล้ว *
                </span>
              </label>
            </div>

            {/* Login / Register Segmented Control */}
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
                    ? 'min-h-[44px] py-2 rounded-xl font-display font-semibold text-xs sm:text-sm bg-sky-500 text-white transition'
                    : 'min-h-[44px] py-2 rounded-xl font-display font-semibold text-xs sm:text-sm text-ink-muted hover:text-ink transition'
                }
              >
                เข้าสู่ระบบ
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
                    ? 'min-h-[44px] py-2 rounded-xl font-display font-semibold text-xs sm:text-sm bg-sky-500 text-white transition'
                    : 'min-h-[44px] py-2 rounded-xl font-display font-semibold text-xs sm:text-sm text-ink-muted hover:text-ink transition'
                }
              >
                สมัครสมาชิกใหม่
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'reset' && (
                <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950 space-y-1">
                  <p className="font-display font-bold text-sky-900">
                    รีเซ็ตรหัสผ่านบัญชี @bcn.ac.th
                  </p>
                  <p className="text-ink-muted leading-relaxed">
                    กรอกอีเมลวิทยาลัยที่คุณใช้สมัคร ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปยังอีเมลของคุณทันทีค่ะ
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
                    className="w-full min-h-[44px] rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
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
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="เช่น student@bcn.ac.th"
                  className="w-full min-h-[44px] rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
                />
                {mode === 'register' && (
                  <p className="text-[11px] text-ink-muted mt-1">
                    หากอีเมลนี้เคยสมัครไปแล้ว ระบบจะไม่อนุญาตให้สมัครซ้ำค่ะ
                  </p>
                )}
              </div>

              {mode !== 'reset' && (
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
                        className="text-xs font-display font-semibold text-sky-600 hover:underline min-h-[32px] px-1"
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
                      placeholder="กรอกรหัสผ่านอย่างน้อย 6 ตัวอักษร"
                      className="w-full min-h-[44px] rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 pr-14 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] px-2 text-xs font-display text-ink-muted hover:text-ink"
                    >
                      {showPassword ? 'ซ่อน' : 'แสดง'}
                    </button>
                  </div>
                </div>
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
                    วิธีเปิดระบบล็อกอิน Email/Password ใน Firebase Console:
                  </p>
                  <ol className="list-decimal list-inside space-y-1 leading-relaxed">
                    <li>เปิด Authentication &gt; Sign-in method</li>
                    <li>เลือก Email/Password แล้วเปิดใช้งานและบันทึก</li>
                  </ol>
                  <a
                    href={FIREBASE_PROVIDERS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-display font-semibold"
                  >
                    เปิด Firebase Sign-in Providers ↗
                  </a>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-sm hover:opacity-95 transition disabled:opacity-60"
              >
                {busy
                  ? 'กำลังดำเนินการ...'
                  : mode === 'reset'
                    ? 'ส่งลิงก์ตั้งรหัสผ่านใหม่ทางอีเมล'
                    : mode === 'register'
                      ? 'สมัครสมาชิก (@bcn.ac.th) และไปทำ Pre-test'
                      : 'เข้าสู่ระบบและไปทำ Pre-test'}
              </button>

              {mode === 'reset' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="w-full min-h-[42px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-ink font-display font-semibold text-xs transition"
                >
                  กลับไปหน้าเข้าสู่ระบบ
                </button>
              )}
            </form>

            <div className="relative py-1">
              <div className="border-t border-slate-200" />
              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white px-3 text-xs text-ink-muted font-display">
                หรือ
              </span>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleLogin()}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-white hover:bg-slate-50 text-[#1F1F1F] border border-[#747775]/40 font-display font-semibold text-xs sm:text-sm transition flex items-center justify-center gap-3 shadow-xs disabled:opacity-60"
              >
                <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" className="shrink-0">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>Sign in with Google (เข้าสู่ระบบด้วย Gmail)</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={onContinueAsGuest}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-pastelCream hover:bg-amber-50 text-ink border border-amber-200 font-display font-semibold text-xs sm:text-sm transition"
              >
                เข้าใช้งานโดยไม่ล็อกอิน (เริ่มทำ Pre-test ทันที)
              </button>
              <p className="text-[11px] text-ink-muted text-center leading-relaxed">
                เมื่อกดเข้าใช้งาน ถือว่ารับทราบเจตจำนงจริยธรรมการวิจัยและการเก็บข้อมูลเป็นความลับแล้ว
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
