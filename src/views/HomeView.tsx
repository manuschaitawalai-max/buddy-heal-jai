import { useEffect, useState } from 'react';
import {
  ACADEMIC_EVIDENCE_LIST,
  APP_CARE_CONCEPT,
  BUDDY_TAP_LINES,
  WELCOME_GREETINGS,
} from '../data/content';
import type { AppState, ViewName } from '../types/app';
import { soundEngine } from '../utils/audio';
import {
  DEFAULT_STUDENT_NAME,
  get21DayStats,
  getTimeGreeting,
  getWeeklyQuestStats,
  isDefaultPlaceholderName,
} from '../utils/helpers';
import {
  evaluatePrePostFollowUp,
  getPersonalizedPlan,
  STRESS_TIER_META,
} from '../utils/stressSegmentation';
import { HeroNurseCloudSvg } from '../components/MascotSvg';

interface HomeViewProps {
  state: AppState;
  onNavigate: (view: ViewName) => void;
  onAddPoints: (amount: number, reason: string) => void;
}

export function HomeView({ state, onNavigate, onAddPoints }: HomeViewProps) {
  const [greetingIdx, setGreetingIdx] = useState(0);
  const [fadingGreeting, setFadingGreeting] = useState(false);
  const [buddyTapIdx, setBuddyTapIdx] = useState(0);
  const [buddyExpr, setBuddyExpr] = useState<'happy' | 'cheerful' | 'hug'>('happy');
  const [wiggleKey, setWiggleKey] = useState(0);
  const [buddyText, setBuddyText] = useState(BUDDY_TAP_LINES[0].text);

  useEffect(() => {
    if (buddyExpr === 'happy') return;
    const t = window.setTimeout(() => setBuddyExpr('happy'), 1800);
    return () => window.clearTimeout(t);
  }, [buddyExpr, wiggleKey]);

  const shuffleWelcomeGreeting = () => {
    setFadingGreeting(true);
    soundEngine.playTone(state.soundEnabled, 540, 'sine', 0.12);
    window.setTimeout(() => {
      setGreetingIdx((i) => (i + 1) % WELCOME_GREETINGS.length);
      setFadingGreeting(false);
    }, 140);
  };

  const handleBuddyTap = () => {
    const nextIdx = buddyTapIdx + 1;
    const item = BUDDY_TAP_LINES[buddyTapIdx % BUDDY_TAP_LINES.length];
    setBuddyTapIdx(nextIdx);
    setBuddyText(item.text);
    setBuddyExpr(item.mood);
    setWiggleKey((k) => k + 1);
    soundEngine.playTone(state.soundEnabled, 660, 'triangle', 0.16, 0.09);
    if (nextIdx % 3 === 0) {
      onAddPoints(5, 'ทักทายน้องบัดดี้');
    }
  };

  const latestMood = state.moodHistory[0];
  const { completedCount } = get21DayStats(state.challenge21);
  const { completedWeeksCount } = getWeeklyQuestStats(state.challenge21);
  const activeStress = state.stressPost || state.stressPre;
  const activeTierMeta = activeStress ? STRESS_TIER_META[activeStress.tier] : null;
  const personalizedPlan = activeStress
    ? getPersonalizedPlan(activeStress.tier, state.userNeeds)
    : null;
  const followUp =
    state.stressPre && state.stressPost
      ? evaluatePrePostFollowUp(state.stressPre, state.stressPost)
      : null;
  const displayHandle = state.student.loggedIn
    ? !isDefaultPlaceholderName(state.student.name)
      ? state.student.name
      : state.student.username
        ? state.student.username.split('@')[0]
        : DEFAULT_STUDENT_NAME
    : '';

  return (
    <section className="animate-view space-y-6 w-full min-w-0">
      {/* Hero Welcome Card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#E0F4FF] via-[#FFF6E5] to-[#FFE8F0] p-4 sm:p-8 shadow-soft border border-white">
        <svg className="absolute -top-4 -right-4 w-32 h-32 opacity-45 pointer-events-none" viewBox="0 0 120 120">
          <circle cx="85" cy="35" r="24" fill="#FFFFFF" />
          <circle cx="62" cy="42" r="18" fill="#FFFFFF" />
          <circle cx="102" cy="46" r="16" fill="#FFFFFF" />
          <path d="M25 85 C25 78 33 78 33 85 C33 78 41 78 41 85 C41 93 33 98 33 98 C33 98 25 93 25 85 Z" fill="#FF8FB1" />
        </svg>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center relative z-10 min-w-0">
          <div className="md:col-span-5 flex flex-col items-center justify-center min-w-0 order-1 md:order-1">
            <button
              key={wiggleKey}
              type="button"
              onClick={handleBuddyTap}
              className={`group relative focus:outline-none cursor-pointer p-2 flex flex-col items-center justify-center mx-auto ${wiggleKey > 0 ? 'animate-wiggle' : ''}`}
              aria-label="แตะน้องบัดดี้เพื่อรับกำลังใจ"
            >
              <div className="w-48 h-48 sm:w-60 sm:h-60 lg:w-64 lg:h-64 rounded-full bg-white/75 border-4 border-white shadow-soft flex items-center justify-center animate-float p-2">
                <HeroNurseCloudSvg expression={buddyExpr} className="w-full h-full" />
              </div>
              <span className="mt-2 inline-block bg-white/95 text-xs font-display font-medium text-pink-600 px-3 py-1 rounded-full shadow-sm border border-pink-100 group-hover:bg-pink-50 transition">
                👆 แตะตัวน้องบัดดี้สิ!
              </span>
            </button>
            <div className="mt-2 bg-white px-4 py-2.5 rounded-2xl shadow-card border border-sky-100 text-center max-w-xs w-full">
              <p className="text-xs sm:text-sm font-display text-ink">{buddyText}</p>
            </div>
          </div>

          <div className="md:col-span-7 space-y-4 text-left min-w-0 order-2 md:order-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 bg-white/85 backdrop-blur-sm px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-display font-medium text-sky-700 shadow-sm max-w-full">
                <span className="shrink-0">🩺</span>
                <span className="truncate">{getTimeGreeting()}</span>
              </div>
              {state.student.loggedIn && (
                <div className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur-sm px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-display font-bold text-sky-900 border border-sky-200/80 shadow-sm max-w-full">
                  <span className="shrink-0">👤</span>
                  <span className="truncate">สวัสดีคุณ {displayHandle}</span>
                </div>
              )}
            </div>

            <div>
              <h1 className="text-2xl sm:text-4xl font-bold text-ink leading-snug">
                Buddy Heal Jai{' '}
                <span className="text-pink-500 block sm:inline text-xl sm:text-3xl">(บัดดี้ฮีลใจ)</span>
              </h1>
              <p className="text-sm sm:text-lg font-display text-sky-800/90 mt-1">
                “คัดกรอง ป้องกัน เยียวยาเบื้องต้น และส่งต่อปลอดภัย • ภารกิจ 21 วัน”
              </p>
            </div>

            <div className="bg-white/85 backdrop-blur-sm rounded-2xl p-4 border border-sky-100 shadow-sm text-left">
              <div className="flex items-start justify-between gap-3">
                <p
                  className={`text-sm sm:text-base text-ink leading-relaxed transition-opacity duration-150 ${
                    fadingGreeting ? 'opacity-0' : 'opacity-100'
                  }`}
                >
                  {WELCOME_GREETINGS[greetingIdx]}
                </p>
                <button
                  type="button"
                  onClick={shuffleWelcomeGreeting}
                  className="shrink-0 min-w-[40px] min-h-[40px] p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200/80 transition active:scale-95"
                  title="สุ่มข้อความต้อนรับใหม่"
                  aria-label="สุ่มข้อความต้อนรับใหม่"
                >
                  🔄
                </button>
              </div>
            </div>

            <div className="pt-1 flex flex-col sm:flex-row flex-wrap items-center gap-2.5 justify-start">
              <button
                type="button"
                onClick={() => onNavigate('assessment')}
                className="w-full sm:w-auto min-h-[46px] px-5 py-3 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] hover:opacity-95 text-white font-display font-semibold text-sm sm:text-base shadow-md hover:shadow-lg transition transform active:scale-95 flex items-center justify-center gap-2"
              >
                <span>📋</span>
                <span>
                  {!state.stressPre
                    ? 'ประเมิน Pre-test ก่อนทำกิจกรรม'
                    : !state.stressPost
                      ? 'ประเมิน Post-test หลังทำกิจกรรม'
                      : 'ดูผล Pre/Post & เส้นทางแนะนำ'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('mindquest')}
                className="w-full sm:w-auto min-h-[46px] px-5 py-3 rounded-2xl bg-gradient-to-r from-[#FF8FB1] to-[#60B5FF] hover:opacity-95 text-white font-display font-semibold text-sm sm:text-base shadow-md transition transform active:scale-95 flex items-center justify-center gap-2"
              >
                <span>🏅</span>
                <span>Mind Quest</span>
              </button>
            </div>

            {!state.student.loggedIn && (
              <div className="rounded-2xl bg-white/80 border border-sky-200/80 p-3 text-left text-xs text-ink space-y-1">
                <p className="font-display font-bold text-sky-900">
                  📜 แจ้งเจตจำนงจริยธรรมการวิจัย &amp; การรักษาความลับก่อนเข้าใช้งาน
                </p>
                <p className="text-ink-muted leading-relaxed">
                  1) การเข้าร่วมเป็นไปด้วยความสมัครใจและถอนตัวได้ทุกเมื่อโดยไม่กระทบผลการเรียน •
                  2) ข้อมูลทั้งหมดถูกเก็บเป็นความลับ (ไม่เก็บชื่อ-นามสกุล รหัสนักศึกษา ชั้นปี หรือหอผู้ป่วย) ใช้อีเมล <strong>@bcn.ac.th</strong> เท่านั้น
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Personalized Tier & Before/After Pathway Card */}
      <div
        className={`rounded-3xl bg-white p-5 sm:p-6 shadow-card border-2 space-y-4 ${
          activeTierMeta ? activeTierMeta.cardBorder : 'border-sky-200'
        }`}
      >
        {!state.stressPre ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <span className="text-xs font-display font-bold text-sky-700 bg-sky-50 px-3 py-1 rounded-full inline-block">
                STEP 1 • PRE-TEST SCREENING
              </span>
              <h2 className="font-display font-bold text-lg text-ink">
                เริ่มต้นด้วยการคัดกรองความเครียด (Pre-test) เพื่อจัดเส้นทางเฉพาะคุณ
              </h2>
              <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
                ระบบจะแบ่งระดับความเครียดออกเป็น 3 ระดับ (ปกติ • ปานกลาง • สูง)
                พร้อมแนะนำกิจกรรมหรือเกมที่เหมาะสมโดยอัตโนมัติ และแจ้งช่องทางผู้เชี่ยวชาญทันทีเมื่อจำเป็น
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('assessment')}
              className="shrink-0 min-h-[44px] px-5 py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-xs sm:text-sm shadow-sm transition"
            >
              🩺 ทำแบบคัดกรอง Pre-test ทันที
            </button>
          </div>
        ) : (
          activeTierMeta &&
          personalizedPlan && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <span
                    className={`text-xs font-display font-bold px-3 py-1 rounded-full border inline-block ${activeTierMeta.badgeClass}`}
                  >
                    สถานะปัจจุบัน: {activeTierMeta.badgeText}
                  </span>
                  <h2 className={`font-display font-bold text-lg ${activeTierMeta.titleColor}`}>
                    {personalizedPlan.tierMeta.pathwayTitle}
                  </h2>
                </div>
                {followUp && (
                  <div className="bg-pastelCream px-4 py-2 rounded-2xl border border-amber-200 text-xs font-display font-semibold text-ink">
                    Before → After: {followUp.preScore}/40 → {followUp.postScore}/40 (
                    {followUp.scoreDiff < 0
                      ? `ลดลง ${Math.abs(followUp.scoreDiff)} คะแนน`
                      : followUp.scoreDiff > 0
                        ? `เพิ่มขึ้น +${followUp.scoreDiff}`
                        : 'คงที่'}
                    )
                  </div>
                )}
              </div>

              <p className="text-xs sm:text-sm text-ink leading-relaxed">{activeTierMeta.summary}</p>

              {personalizedPlan.highStressWarning && (
                <div className="rounded-2xl bg-rose-50 border border-rose-300 p-3.5 text-xs sm:text-sm text-rose-950 leading-relaxed">
                  {personalizedPlan.highStressWarning}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                {personalizedPlan.actionCards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onNavigate(card.view)}
                    className={`p-3.5 rounded-2xl border text-left transition flex flex-col justify-between gap-2 ${
                      card.priority === 'referral'
                        ? 'bg-rose-50/90 border-rose-300 hover:bg-rose-100/70'
                        : 'bg-pastelCream/55 border-sky-100 hover:bg-sky-50'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xl">{card.icon}</span>
                        <span className="text-[11px] font-display font-bold px-2 py-0.5 rounded-full bg-white text-ink border border-slate-200">
                          {card.badge}
                        </span>
                      </div>
                      <p className="font-display font-bold text-xs sm:text-sm text-ink leading-snug">
                        {card.title}
                      </p>
                      <p className="text-xs text-ink-muted leading-relaxed">{card.reason}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )
        )}
      </div>

      {/* Today's Quick Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-card border border-sky-100 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-sky-100 flex items-center justify-center text-xl sm:text-2xl shrink-0">
            {latestMood ? latestMood.emoji : '🌤️'}
          </div>
          <div className="min-w-0">
            <p className="text-xs text-ink-muted">อารมณ์ล่าสุด</p>
            <p className="font-display font-semibold text-sm text-ink truncate">
              {latestMood ? latestMood.label : 'ยังไม่ได้เช็กอิน'}
            </p>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-card border border-pink-100 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-pink-100 flex items-center justify-center text-xl sm:text-2xl shrink-0">
            💖
          </div>
          <div className="min-w-0">
            <p className="text-xs text-ink-muted">พลังใจสะสม</p>
            <p className="font-display font-semibold text-sm text-ink truncate">{state.points} คะแนน</p>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-card border border-emerald-100 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-emerald-100 flex items-center justify-center text-xl sm:text-2xl shrink-0">
            🏅
          </div>
          <div className="min-w-0">
            <p className="text-xs text-ink-muted">Mind Quest รายสัปดาห์</p>
            <p className="font-display font-semibold text-sm text-ink truncate">
              {completedWeeksCount} / 3 สัปดาห์
            </p>
            <p className="text-[11px] text-ink-muted truncate">
              เล่นได้ทุกวัน ({state.mindQuest.completedGames.length}/6 เกม)
            </p>
          </div>
        </div>
        <div className="bg-white rounded-2xl p-3.5 sm:p-4 shadow-card border border-amber-100 flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-amber-100 flex items-center justify-center text-xl sm:text-2xl shrink-0">
            📅
          </div>
          <div className="min-w-0">
            <p className="text-xs text-ink-muted">ชาเลนจ์ 21 วัน</p>
            <p className="font-display font-semibold text-sm text-ink truncate">{completedCount} / 21 วัน</p>
          </div>
        </div>
      </div>

      {/* Feature Shortcuts Grid */}
      <div>
        <h2 className="font-display font-bold text-lg sm:text-xl text-ink mb-3 flex items-center gap-2">
          <span>✨</span>
          <span>เลือกกิจกรรมดูแลหัวใจและประเมินผล</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('assessment')}
            className="text-left bg-white hover:bg-rose-50/60 rounded-3xl p-5 shadow-card border border-rose-100 transition group"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="w-12 h-12 rounded-2xl bg-rose-100/70 flex items-center justify-center text-2xl group-hover:scale-110 transition">
                📋
              </span>
              <span className="text-xs font-display font-medium text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full">
                Pre / Post &amp; ส่งต่อ
              </span>
            </div>
            <h3 className="font-display font-bold text-base text-ink">ประเมิน Pre/Post &amp; ติดตามผล</h3>
            <p className="text-xs sm:text-sm text-ink-muted mt-1">
              คัดกรองความเครียด 3 ระดับ เปรียบเทียบ Before &amp; After และส่งต่อหน่วยให้คำปรึกษา
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('mindquest')}
            className="text-left bg-white hover:bg-pink-50/60 rounded-3xl p-5 shadow-card border border-pink-100 transition group"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="w-12 h-12 rounded-2xl bg-[#FFE8F0] flex items-center justify-center text-2xl group-hover:scale-110 transition">
                🏅
              </span>
              <span className="text-xs font-display font-medium text-pink-600 bg-pink-50 px-2.5 py-1 rounded-full">
                6 เกม • 21 วัน
              </span>
            </div>
            <h3 className="font-display font-bold text-base text-ink">Mind Quest &amp; ชาเลนจ์ 21 วัน</h3>
            <p className="text-xs sm:text-sm text-ink-muted mt-1">
              เกม 3 ด่าน 6 เกมระบุระดับความเครียด ช่วงอายุ และวัตถุประสงค์ชัดเจน พร้อมติดตามภารกิจ 21 วัน
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('games')}
            className="text-left bg-white hover:bg-amber-50/60 rounded-3xl p-5 shadow-card border border-amber-100 transition group"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="w-12 h-12 rounded-2xl bg-[#FFF6E5] flex items-center justify-center text-2xl group-hover:scale-110 transition">
                🎮
              </span>
              <span className="text-xs font-display font-medium text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full">
                4 เกมผ่อนคลาย
              </span>
            </div>
            <h3 className="font-display font-bold text-base text-ink">เกมผ่อนคลาย (Relaxing Games)</h3>
            <p className="text-xs sm:text-sm text-ink-muted mt-1">
              จิ้มฟองสบู่คลายเครียด จับคู่ภาพ เก็บหัวใจ และคำพูดเชิงบวกตามระดับความเครียด
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('healing')}
            className="text-left bg-white hover:bg-emerald-50/60 rounded-3xl p-5 shadow-card border border-emerald-100 transition group"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="w-12 h-12 rounded-2xl bg-[#E2F8F0] flex items-center justify-center text-2xl group-hover:scale-110 transition">
                🌿
              </span>
              <span className="text-xs font-display font-medium text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
                นอน • การ์ด • ระบาย
              </span>
            </div>
            <h3 className="font-display font-bold text-base text-ink">
              มุมฮีลใจ • การนอน • การ์ด • เขียนระบาย
            </h3>
            <p className="text-xs sm:text-sm text-ink-muted mt-1">
              ฟังเพลงช่วยนอนหลับ หยิบการ์ดให้กำลังใจ และเขียนระบายความรู้สึกอย่างปลอดภัย
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('mood')}
            className="text-left bg-white hover:bg-sky-50/60 rounded-3xl p-5 shadow-card border border-sky-100 transition group"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="w-12 h-12 rounded-2xl bg-[#E0F4FF] flex items-center justify-center text-2xl group-hover:scale-110 transition">
                😊
              </span>
              <span className="text-xs font-display font-medium text-sky-600 bg-sky-50 px-2.5 py-1 rounded-full">
                เช็กอินรายวัน
              </span>
            </div>
            <h3 className="font-display font-bold text-base text-ink">เช็กอินอารมณ์ &amp; ประเมินวิจัย</h3>
            <p className="text-xs sm:text-sm text-ink-muted mt-1">
              บันทึกสติ๊กเกอร์อารมณ์ประจำวันและประเมินตามงานวิจัยส่งเสริมทุนมนุษย์นักศึกษาพยาบาล
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('progress')}
            className="text-left bg-white hover:bg-purple-50/60 rounded-3xl p-5 shadow-card border border-purple-100 transition group"
          >
            <div className="flex items-center justify-between mb-3">
              <span className="w-12 h-12 rounded-2xl bg-purple-100/80 flex items-center justify-center text-2xl group-hover:scale-110 transition">
                📊
              </span>
              <span className="text-xs font-display font-medium text-purple-700 bg-purple-50 px-2.5 py-1 rounded-full">
                Before/After &amp; PDPA
              </span>
            </div>
            <h3 className="font-display font-bold text-base text-ink">
              สุขภาพใจ • PDPA • ทดสอบระบบ
            </h3>
            <p className="text-xs sm:text-sm text-ink-muted mt-1">
              ดูผล Before &amp; After เหรียญรางวัล การจัดเก็บข้อมูลตาม PDPA และแจ้งผลการทดลองใช้
            </p>
          </button>
        </div>
      </div>

      {/* Dual Care Role Concept Banner */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-card border border-sky-100 space-y-4">
        <div>
          <span className="text-xs font-display font-bold text-sky-700 bg-sky-50 px-3 py-1 rounded-full inline-block">
            CARE MODEL • PREVENTION &amp; INITIAL RELIEF
          </span>
          <h2 className="font-display font-bold text-lg text-ink mt-2">{APP_CARE_CONCEPT.title}</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {APP_CARE_CONCEPT.pillars.map((p) => (
            <div
              key={p.badge}
              className="rounded-2xl bg-pastelCream/60 border border-amber-100 p-4 space-y-1.5"
            >
              <span className="text-[11px] font-display font-bold text-sky-800 bg-white px-2.5 py-0.5 rounded-full inline-block border border-sky-100">
                {p.badge}
              </span>
              <h3 className="font-display font-bold text-sm text-ink">{p.title}</h3>
              <p className="text-xs text-ink-muted leading-relaxed">{p.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Academic & Research Grounding */}
      <details className="bg-white rounded-3xl p-5 sm:p-6 shadow-card border border-emerald-100 group">
        <summary className="cursor-pointer font-display font-bold text-base sm:text-lg text-ink flex flex-wrap items-center justify-between gap-2">
          <span>📚 หลักฐานทางวิชาการ ทฤษฎี และกลุ่มเป้าหมาย (BCNB Nursing Students)</span>
          <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
            แตะเพื่อดูรายละเอียด ▾
          </span>
        </summary>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4">
          {ACADEMIC_EVIDENCE_LIST.map((item) => (
            <div
              key={item.code}
              className="rounded-2xl bg-emerald-50/40 border border-emerald-100 p-4 space-y-1"
            >
              <span className="text-[11px] font-display font-bold text-emerald-800 bg-white px-2.5 py-0.5 rounded-full inline-block">
                {item.code}
              </span>
              <h4 className="font-display font-bold text-sm text-ink">{item.title}</h4>
              <p className="text-xs text-ink-muted leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
      </details>
    </section>
  );
}
