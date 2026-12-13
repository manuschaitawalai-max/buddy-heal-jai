import { useEffect, useState } from 'react';
import { StressPreTestGate } from '../components/StressPreTestGate';
import {
  AFFIRMATIONS_DATA,
  SLEEP_HYGIENE_TIPS,
  YOUTUBE_SLEEP_LINKS,
} from '../data/content';
import type {
  AffirmationCategory,
  AffirmationItem,
  AppState,
  HealingTab,
  JournalEntry,
  ViewName,
} from '../types/app';
import { soundEngine, type AmbientMode } from '../utils/audio';
import { formatThaiDateTime } from '../utils/helpers';
import { getPersonalizedPlan, STRESS_TIER_META } from '../utils/stressSegmentation';

interface HealingViewProps {
  state: AppState;
  onSavePreStress: (score: number, safety: number, answers: number[], needs: string[]) => void;
  onNavigate: (view: ViewName) => void;
  onRecordHealingActivity: (points: number, reason: string, activityLabel: string) => void;
  onSaveFavoriteAffirmation: (item: AffirmationItem) => void;
  onSaveJournalEntry: (entry: JournalEntry) => void;
  onDeleteJournalEntry: (id: string) => void;
  onToast: (emoji: string, text: string) => void;
}

const CATEGORY_LABELS: Record<AffirmationCategory, string> = {
  all: 'ทุกหมวดหมู่',
  ward: 'กำลังใจขึ้นวอร์ด',
  exam: 'กำลังใจช่วงสอบ',
  self: 'ใจดีกับตัวเอง',
};

export function HealingView({
  state,
  onSavePreStress,
  onNavigate,
  onRecordHealingActivity,
  onSaveFavoriteAffirmation,
  onSaveJournalEntry,
  onDeleteJournalEntry,
  onToast,
}: HealingViewProps) {
  const preRecord = state.stressPre;
  const activeTier = preRecord ? preRecord.tier : 'normal';
  const plan = getPersonalizedPlan(activeTier, state.userNeeds);
  const tierMeta = STRESS_TIER_META[activeTier];

  const [activeTab, setActiveTab] = useState<HealingTab>(
    () => plan.recommendedHealingTab || 'sleepmusic'
  );

  // --- SLEEP & AMBIENT SYNTH ---
  const [ambientMode, setAmbientMode] = useState<AmbientMode | null>(null);
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState(0);

  // --- AFFIRMATION CARDS ---
  const [category, setCategory] = useState<AffirmationCategory>('all');
  const [currentCard, setCurrentCard] = useState<Omit<AffirmationItem, 'id'>>(
    AFFIRMATIONS_DATA[0]
  );

  // --- SAFE SPACE JOURNAL ---
  const [journalText, setJournalText] = useState('');
  const [releasingToSky, setReleasingToSky] = useState(false);

  const stopAmbient = () => {
    soundEngine.stopAmbient();
    setAmbientMode(null);
    setSleepSecondsLeft(0);
  };

  useEffect(() => {
    return () => {
      soundEngine.stopAmbient();
    };
  }, []);

  useEffect(() => {
    if (sleepSecondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSleepSecondsLeft((prev) => {
        if (prev <= 1) {
          soundEngine.stopAmbient();
          setAmbientMode(null);
          onToast('🌙', 'ครบเวลาผ่อนคลายแล้ว ขอให้นอนหลับฝันดีนะ');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [sleepSecondsLeft, onToast]);

  if (!preRecord) {
    return (
      <StressPreTestGate
        activityTitle="มุมฮีลใจ • การนอน • การ์ด • เขียนระบาย"
        initialNeeds={state.userNeeds}
        onSavePreStress={(score, safety, answers, needs) => {
          onSavePreStress(score, safety, answers, needs);
        }}
        onNavigateAssessment={onNavigate}
        onToast={onToast}
      />
    );
  }

  const handleToggleAmbient = (mode: AmbientMode) => {
    soundEngine.startAmbient(mode);
    setAmbientMode(mode);
    onRecordHealingActivity(0, '', 'ฟังเสียงผ่อนคลาย');
  };

  const handleSetSleepTimer = (minutes: number) => {
    if (!ambientMode) {
      soundEngine.startAmbient('rain');
      setAmbientMode('rain');
      onRecordHealingActivity(0, '', 'ฟังเสียงผ่อนคลาย');
    }
    setSleepSecondsLeft(minutes * 60);
  };

  const drawCard = (cat: AffirmationCategory = category) => {
    const pool =
      cat === 'all'
        ? AFFIRMATIONS_DATA
        : AFFIRMATIONS_DATA.filter((a) => a.category === cat);
    const chosen = pool[Math.floor(Math.random() * pool.length)] || AFFIRMATIONS_DATA[0];
    setCurrentCard(chosen);
    soundEngine.playTone(state.soundEnabled, 600, 'sine', 0.14);
    onRecordHealingActivity(5, 'เปิดการ์ดให้กำลังใจ', 'อ่านการ์ดให้กำลังใจ');
  };

  const handleSaveFavorite = () => {
    const exists = state.favoriteAffirmations.some((f) => f.text === currentCard.text);
    if (exists) {
      onToast('❤️', 'การ์ดใบนี้อยู่ในการ์ดโปรดแล้ว');
      return;
    }
    const item: AffirmationItem = {
      id: `aff_${Date.now()}`,
      emoji: currentCard.emoji,
      text: currentCard.text,
      category: currentCard.category,
    };
    onSaveFavoriteAffirmation(item);
    onToast('❤️', 'บันทึกเข้าการ์ดโปรดแล้ว');
  };

  const handleReleaseToSky = () => {
    if (!journalText.trim()) {
      onToast('☁️', 'ลองพิมพ์ความรู้สึกที่อยากระบายก่อนปล่อยขึ้นฟ้านะ');
      return;
    }
    setReleasingToSky(true);
    soundEngine.playTone(state.soundEnabled, 480, 'sine', 0.25);
    window.setTimeout(() => {
      setJournalText('');
      setReleasingToSky(false);
      onRecordHealingActivity(15, 'ปล่อยความกังวลลอยขึ้นฟ้า', 'เขียนระบายปล่อยลอยขึ้นฟ้า');
      onToast('🎈', 'ความกังวลลอยหายไปกับก้อนเมฆแล้วนะ เบาใจขึ้นอีกนิดนะ 🤍');
    }, 900);
  };

  const handleSavePrivateJournal = () => {
    const txt = journalText.trim();
    if (!txt) {
      onToast('📔', 'เขียนข้อความก่อนบันทึกลงไดอารี่นะ');
      return;
    }
    const entry: JournalEntry = {
      id: `journal_${Date.now()}`,
      text: txt,
      timestamp: Date.now(),
    };
    setJournalText('');
    onSaveJournalEntry(entry);
  };

  const ambientLabel =
    ambientMode === 'rain'
      ? '🌧️ กำลังเล่นเสียงสายฝนละมุน'
      : ambientMode === 'breeze'
        ? '🍃 กำลังเล่นเสียงลมหายใจแห่งป่า'
        : ambientMode === 'chime'
          ? '🔔 กำลังเล่นระฆังสติเบา ๆ'
          : 'สถานะ: หยุดอยู่';

  const sleepM = Math.floor(sleepSecondsLeft / 60);
  const sleepS = sleepSecondsLeft % 60;

  return (
    <section className="animate-view space-y-6 w-full min-w-0">
      <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-card border border-emerald-100 space-y-3">
        <span className="text-xs font-display font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
          HEALING CORNER • SLEEP • MUSIC • AFFIRMATION • JOURNAL
        </span>
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          มุมฮีลใจ การนอนหลับ การ์ดกำลังใจ และพื้นที่ระบาย
        </h2>
        <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
          กิจกรรมที่ระบบแนะนำตามผล Pre-test (<strong>{tierMeta.thaiLabel}</strong>): เปิดแท็บที่เหมาะกับความต้องการของคุณให้อัตโนมัติแล้วค่ะ
        </p>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl bg-sky-50/70 border border-sky-200 p-3.5 text-xs">
          <span className="text-sky-950">
            <strong>📊 หลังพักใจเสร็จแล้ว:</strong> อย่าลืมประเมิน Post-test เพื่อติดตามผลเปรียบเทียบ Before &amp; After
          </span>
          <button
            type="button"
            onClick={() => onNavigate('assessment')}
            className="shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-xs transition"
          >
            ทำ Post-test หลังพักใจ
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1 pt-1">
          {[
            { id: 'sleepmusic' as HealingTab, label: '🌙 การนอน & ฟังเพลง' },
            { id: 'affirmations' as HealingTab, label: '💌 การ์ดให้กำลังใจ' },
            { id: 'journal' as HealingTab, label: '☁️ เขียนระบาย' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={
                activeTab === t.id
                  ? 'shrink-0 min-h-[42px] px-4 py-2 rounded-2xl border-2 border-emerald-400 bg-emerald-50 text-emerald-900 font-display font-semibold text-xs sm:text-sm transition shadow-2xs'
                  : 'shrink-0 min-h-[42px] px-4 py-2 rounded-2xl border-2 border-slate-100 bg-pastelCream/40 text-ink-muted hover:bg-white font-display font-semibold text-xs sm:text-sm transition'
              }
            >
              {plan.recommendedHealingTab === t.id ? '⭐ ' : ''}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: SLEEP, MEDITATION & MUSIC THERAPY */}
      {activeTab === 'sleepmusic' && (
        <div className="bg-white rounded-3xl p-4 sm:p-8 shadow-soft border border-sky-100 space-y-6">
          <div>
            <h3 className="font-display font-bold text-xl text-ink">
              🌙 การนอนหลับ การใช้สมาธิ และบำบัดด้วยการฟังเพลง
            </h3>
            <p className="text-sm text-ink-muted">
              สร้างบรรยากาศสงบก่อนนอนหรือช่วงพักสายตา พร้อมเสียงบรรเลงนุ่ม ๆ ในเครื่องและลิงก์เพลงช่วยการนอนหลับ
            </p>
          </div>

          <div className="rounded-3xl bg-gradient-to-br from-[#E0F4FF] via-[#FFFDF7] to-[#E2F8F0] p-4 sm:p-5 border border-sky-100 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="font-display font-bold text-base text-ink">
                  🎧 เครื่องสร้างเสียงผ่อนคลาย &amp; ตั้งเวลาหลับ / สมาธิ
                </h4>
                <p className="text-xs text-ink-muted">
                  กดฟังเสียงคลื่นนุ่ม ๆ เพื่อช่วยทำสมาธิหรือกล่อมนอน (ทำงานออฟไลน์ในเบราว์เซอร์)
                </p>
              </div>
              <span className="text-xs font-display font-bold px-3 py-1 rounded-full bg-white text-sky-700">
                {ambientLabel}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                { mode: 'rain' as AmbientMode, icon: '🌧️', title: 'เสียงสายฝนละมุน', sub: 'เสียงสายฝนเสมือนจริง กล่อมให้นอนหลับสบาย' },
                { mode: 'breeze' as AmbientMode, icon: '🍃', title: 'เสียงลมหายใจแห่งป่า', sub: 'เหมาะสำหรับนั่งสมาธิ 5–10 นาที' },
                { mode: 'chime' as AmbientMode, icon: '🔔', title: 'ระฆังสติเบา ๆ', sub: 'ดึงสติกลับมาอยู่กับปัจจุบัน' },
              ].map((s) => (
                <button
                  key={s.mode}
                  type="button"
                  onClick={() => handleToggleAmbient(s.mode)}
                  className={`p-3.5 rounded-2xl border-2 text-left transition ${
                    ambientMode === s.mode
                      ? 'border-sky-400 bg-white shadow-sm'
                      : 'border-white bg-white/85 hover:bg-white'
                  }`}
                >
                  <div className="text-xl">{s.icon}</div>
                  <div className="font-display font-bold text-sm text-ink mt-1">{s.title}</div>
                  <div className="text-xs text-ink-muted">{s.sub}</div>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-display">
                <span>⏱️ ตัวจับเวลาสมาธิ/นอน:</span>
                {[5, 10, 15, 30].map((min) => (
                  <button
                    key={min}
                    type="button"
                    onClick={() => handleSetSleepTimer(min)}
                    className="min-h-[36px] px-3 py-1 rounded-xl bg-white hover:bg-sky-100 border border-sky-200 font-semibold"
                  >
                    {min} นาที
                  </button>
                ))}
                {sleepSecondsLeft > 0 && (
                  <span className="font-bold text-sky-700 ml-1">
                    เหลือ {sleepM}:{String(sleepS).padStart(2, '0')}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={stopAmbient}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-display text-xs font-semibold"
              >
                ⏹️ หยุดเสียง
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <h4 className="font-display font-bold text-base text-ink">
              🎵 ลิงก์เพลงช่วยการนอนหลับ &amp; ผ่อนคลายจิตใจ
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {YOUTUBE_SLEEP_LINKS.map((yt) => (
                <a
                  key={yt.title}
                  href={yt.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onRecordHealingActivity(0, '', `เปิดเพลงช่วยนอนหลับ: ${yt.title}`)}
                  className={`p-4 rounded-2xl border flex items-center justify-between gap-3 transition ${yt.bgClass}`}
                >
                  <div className="min-w-0">
                    <div className="font-display font-bold text-sm text-ink">
                      {yt.icon} {yt.title}
                    </div>
                    <div className="text-xs text-ink-muted mt-0.5">{yt.subtitle}</div>
                  </div>
                  <span className="text-xs font-display font-bold text-sky-800 bg-white px-3 py-1.5 rounded-xl shrink-0">
                    เปิดลิงก์ ↗
                  </span>
                </a>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50 p-4 border border-slate-200/70 space-y-1.5">
            <h4 className="font-display font-bold text-sm text-ink">
              💤 สุขอนามัยการนอน (Sleep Hygiene) สำหรับนักศึกษาพยาบาล
            </h4>
            <ul className="text-xs sm:text-sm text-ink-muted leading-relaxed space-y-1">
              {SLEEP_HYGIENE_TIPS.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* TAB 2: AFFIRMATION CARDS */}
      {activeTab === 'affirmations' && (
        <div className="bg-white rounded-3xl p-4 sm:p-8 shadow-soft border border-pink-100 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-xl text-ink">
                💌 การ์ดข้อความให้กำลังใจ (Affirmation Cards)
              </h3>
              <p className="text-sm text-ink-muted">
                หยิบการ์ดพลังบวกที่ออกแบบมาเพื่อนักศึกษาพยาบาลโดยเฉพาะ
              </p>
            </div>
            <select
              value={category}
              onChange={(e) => {
                const nextCat = e.target.value as AffirmationCategory;
                setCategory(nextCat);
                drawCard(nextCat);
              }}
              className="w-full sm:w-auto max-w-full rounded-2xl border border-pink-200 bg-pink-50/60 px-3.5 py-2.5 text-sm font-display text-ink focus:outline-none"
            >
              <option value="all">✨ ทุกหมวดหมู่</option>
              <option value="ward">🏥 กำลังใจขึ้นวอร์ด</option>
              <option value="exam">📚 กำลังใจช่วงสอบ</option>
              <option value="self">🤍 ใจดีกับตัวเอง</option>
            </select>
          </div>

          <div className="rounded-3xl bg-gradient-to-br from-[#FFE8F0] via-[#FFF6E5] to-[#E0F4FF] p-6 sm:p-9 border-2 border-white shadow-soft text-center space-y-4">
            <div className="text-5xl">{currentCard.emoji}</div>
            <p className="font-display font-semibold text-lg sm:text-2xl text-ink leading-relaxed max-w-xl mx-auto">
              “{currentCard.text}”
            </p>
            <span className="inline-block text-xs font-display font-medium bg-white/85 text-pink-700 px-3 py-1 rounded-full">
              หมวด: {CATEGORY_LABELS[currentCard.category]}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => drawCard(category)}
              className="min-h-[44px] px-6 py-3 rounded-2xl bg-gradient-to-r from-[#FF8FB1] to-[#60B5FF] text-white font-display font-semibold text-sm shadow-md hover:opacity-95 transition"
            >
              🎲 สุ่มการ์ดใบใหม่
            </button>
            <button
              type="button"
              onClick={handleSaveFavorite}
              className="min-h-[44px] px-5 py-3 rounded-2xl bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 font-display font-semibold text-sm transition"
            >
              ❤️ เก็บเข้าการ์ดโปรด
            </button>
          </div>

          <div className="pt-3 border-t border-slate-100">
            <h4 className="font-display font-semibold text-sm text-ink mb-2">
              ❤️ การ์ดโปรดที่บันทึกไว้ ({state.favoriteAffirmations.length})
            </h4>
            {state.favoriteAffirmations.length === 0 ? (
              <p className="text-xs text-ink-muted">
                ยังไม่มีการ์ดโปรด กด “เก็บเข้าการ์ดโปรด” เพื่อบันทึกข้อความที่ชอบไว้ดูซ้ำได้นะ
              </p>
            ) : (
              <div className="space-y-2 text-sm">
                {state.favoriteAffirmations.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-2xl bg-pink-50/50 border border-pink-100 p-3 text-xs sm:text-sm text-ink flex items-center gap-2"
                  >
                    <span className="shrink-0">{a.emoji}</span>
                    <span className="min-w-0 break-words">{a.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SAFE SPACE JOURNAL */}
      {activeTab === 'journal' && (
        <div className="bg-white rounded-3xl p-4 sm:p-8 shadow-soft border border-sky-100 space-y-5">
          <div>
            <h3 className="font-display font-bold text-xl text-ink">
              ☁️ พื้นที่ปลอดภัยเขียนระบายความรู้สึก
            </h3>
            <p className="text-sm text-ink-muted">พื้นที่ส่วนตัวของคุณ บันทึกแยกเฉพาะเจ้าของบัญชี</p>
          </div>

          <div className="relative">
            <textarea
              rows={5}
              value={journalText}
              onChange={(e) => setJournalText(e.target.value)}
              placeholder="ระบายความอึดอัด ความเหนื่อย หรือเรื่องราววันนี้ลงตรงนี้ได้เลย..."
              className={`w-full rounded-3xl border-2 border-sky-100 bg-pastelCream/60 p-4 sm:p-5 text-sm sm:text-base text-ink focus:outline-none focus:border-sky-300 transition ${
                releasingToSky ? 'animate-sky-release' : ''
              }`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleReleaseToSky}
              className="min-h-[46px] py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-md hover:opacity-95 transition flex items-center justify-center gap-2"
            >
              <span>🎈</span>
              <span>เขียนระบายแล้วปล่อยลอยขึ้นฟ้า (ไม่บันทึก)</span>
            </button>
            <button
              type="button"
              onClick={handleSavePrivateJournal}
              className="min-h-[46px] py-3.5 px-5 rounded-2xl bg-amber-100 hover:bg-amber-200/80 text-amber-900 font-display font-semibold text-sm transition flex items-center justify-center gap-2"
            >
              <span>📔</span>
              <span>เก็บไว้ในไดอารี่ใจส่วนตัว</span>
            </button>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-3">
            <h4 className="font-display font-semibold text-sm text-ink">
              📔 ไดอารี่ใจที่บันทึกไว้
            </h4>
            {state.journalEntries.length === 0 ? (
              <p className="text-xs text-ink-muted">ยังไม่มีบันทึกไดอารี่ใจส่วนตัว</p>
            ) : (
              <div className="space-y-2.5">
                {state.journalEntries.map((j) => (
                  <div
                    key={j.id}
                    className="rounded-2xl bg-pastelCream/70 border border-amber-100 p-4 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] font-display text-ink-muted">
                        {formatThaiDateTime(j.timestamp)}
                      </span>
                      <p className="text-sm text-ink mt-1 whitespace-pre-line break-words">{j.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteJournalEntry(j.id)}
                      className="text-xs text-rose-500 hover:text-rose-700 font-display shrink-0 px-2 py-1 rounded-lg hover:bg-rose-50"
                    >
                      ลบ
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
