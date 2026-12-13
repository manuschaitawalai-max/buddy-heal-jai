import { useRef, useState } from 'react';
import { StressPreTestGate } from '../components/StressPreTestGate';
import { MOOD_META, MOOD_ORDER, MOOD_TAGS, RESEARCH_ITEMS } from '../data/content';
import type { AppState, MoodEntry, MoodKey, ViewName } from '../types/app';
import { soundEngine } from '../utils/audio';
import { formatThaiDate, formatThaiDateTime } from '../utils/helpers';

interface MoodViewProps {
  state: AppState;
  onSavePreStress: (score: number, safety: number, answers: number[], needs: string[]) => void;
  onSaveMood: (entry: MoodEntry) => void;
  onSaveResearchAssessment: (total: number, answers: number[], dateStr: string) => void;
  onNavigate: (view: ViewName) => void;
  onCopySummary: (type: 'mood') => void;
  onToast: (emoji: string, text: string) => void;
}

const STICKER_STYLES: Record<MoodKey, { bg: string; subtitle: string }> = {
  happy: { bg: 'bg-amber-50/40 hover:bg-amber-50', subtitle: 'อบอุ่น สบายใจ' },
  cheerful: { bg: 'bg-yellow-50/50 hover:bg-yellow-50', subtitle: 'สดใส มีพลังบวก' },
  relaxed: { bg: 'bg-emerald-50/40 hover:bg-emerald-50', subtitle: 'โล่งอก เบาสบาย' },
  neutral: { bg: 'bg-sky-50/40 hover:bg-sky-50', subtitle: 'เรื่อย ๆ ปกติ' },
  sad: { bg: 'bg-indigo-50/40 hover:bg-indigo-50', subtitle: 'หงอยเหงา นอยด์' },
  heartbroken: { bg: 'bg-blue-50/50 hover:bg-blue-50', subtitle: 'ผิดหวัง เจ็บปวดใจ' },
  stressed: { bg: 'bg-rose-50/40 hover:bg-rose-50', subtitle: 'กดดัน กังวลใจ' },
  exhausted: { bg: 'bg-purple-50/40 hover:bg-purple-50', subtitle: 'หมดแรง อยากพัก' },
};

export function MoodView({
  state,
  onSavePreStress,
  onSaveMood,
  onSaveResearchAssessment,
  onNavigate,
  onCopySummary,
  onToast,
}: MoodViewProps) {
  const [selectedMood, setSelectedMood] = useState<MoodKey | null>(null);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [lastSavedMood, setLastSavedMood] = useState<MoodEntry | null>(null);

  const [researchAnswers, setResearchAnswers] = useState<Record<string, number>>(() => {
    const prefill: Record<string, number> = {};
    if (state.lastResearchAssessment?.answers) {
      RESEARCH_ITEMS.forEach((item, idx) => {
        const val = state.lastResearchAssessment?.answers?.[idx];
        if (val) prefill[item.id] = val;
      });
    }
    return prefill;
  });

  const respCardRef = useRef<HTMLDivElement>(null);

  if (!state.stressPre) {
    return (
      <StressPreTestGate
        activityTitle="เช็กอินอารมณ์ประจำวัน & แบบประเมินงานวิจัย"
        initialNeeds={state.userNeeds}
        onSavePreStress={onSavePreStress}
        onNavigateAssessment={onNavigate}
        onToast={onToast}
      />
    );
  }

  const handleSelectMood = (key: MoodKey) => {
    setSelectedMood(key);
    soundEngine.playTone(state.soundEnabled, 580, 'sine', 0.1);
  };

  const toggleTag = (tagLabel: string) => {
    setSelectedTags((prev) =>
      prev.includes(tagLabel) ? prev.filter((t) => t !== tagLabel) : [...prev, tagLabel]
    );
  };

  const handleSubmitMood = () => {
    if (!selectedMood) {
      onToast('🌤️', 'กรุณาเลือกสติ๊กเกอร์อารมณ์ของวันนี้ก่อนนะ');
      return;
    }
    const info = MOOD_META[selectedMood];
    const now = Date.now();
    const entry: MoodEntry = {
      id: `mood_${now}`,
      moodKey: selectedMood,
      emoji: info.emoji,
      label: info.label,
      score: info.score,
      tags: selectedTags,
      note: note.trim(),
      timestamp: now,
    };

    onSaveMood(entry);
    setLastSavedMood(entry);
    setNote('');
    setSelectedTags([]);

    window.setTimeout(() => {
      respCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const handleCalculateResearch = () => {
    const answers: number[] = [];
    for (const item of RESEARCH_ITEMS) {
      const val = researchAnswers[item.id];
      if (!val) {
        onToast('📋', 'กรุณาตอบแบบประเมินให้ครบทั้ง 5 ข้อก่อนนะ');
        return;
      }
      answers.push(val);
    }
    const total = answers.reduce((a, b) => a + b, 0);
    onSaveResearchAssessment(total, answers, formatThaiDate(new Date()));
  };

  const activeMoodMeta = selectedMood ? MOOD_META[selectedMood] : null;
  const savedMoodMeta = lastSavedMood ? MOOD_META[lastSavedMood.moodKey] : null;
  const resAssess = state.lastResearchAssessment;

  const getResearchInterpretation = (total: number) => {
    if (total >= 19) {
      return {
        title: '🌟 สมดุลและทุนมนุษย์เข้มแข็งดีมาก',
        desc: 'คุณมีความตระหนักรู้และทักษะการจัดการความเครียดที่ดี สามารถดูแลตนเองและเรียนรู้อย่างสมดุล ฝึกต่อเนื่องใน Mind Quest และชาเลนจ์ 21 วันเพื่อรักษาความมั่นคงทางใจต่อไปค่ะ',
      };
    }
    if (total >= 13) {
      return {
        title: '🌿 กำลังปรับตัวและพัฒนาทักษะการจัดการใจ',
        desc: 'คุณมีพื้นฐานการดูแลตนเองที่ดีและมีบางจุดที่สามารถเสริมพลังใจเพิ่มเติมได้ แนะนำให้ฝึกหายใจพุท-โธ วิเคราะห์สาเหตุของปัญหาและวางแผนแก้ไข และทบทวนจุดเด่นของตนเองสม่ำเสมอค่ะ',
      };
    }
    return {
      title: '💙 ควรเติมพลังใจและขอคำปรึกษาเพิ่มเติม',
      desc: 'ช่วงนี้อาจมีความเครียดสะสมหรือต้องการแรงสนับสนุนมากขึ้น แนะนำให้พักผ่อน ทำกิจกรรมผ่อนคลาย และปรึกษาอาจารย์ที่ปรึกษาหรือศูนย์ให้คำปรึกษาค่ะ',
    };
  };

  return (
    <section className="animate-view space-y-6">
      <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-soft border border-sky-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <span className="text-xs font-display font-semibold text-sky-600 bg-sky-50 px-3 py-1 rounded-full">
              MOOD CHECK-IN &amp; RESEARCH
            </span>
            <h2 className="text-2xl font-bold text-ink mt-2">วันนี้หัวใจของเธอเป็นอย่างไรบ้าง?</h2>
            <p className="text-sm text-ink-muted">
              เลือกสติ๊กเกอร์อารมณ์ประจำวัน หรือประเมินอารมณ์/ความเครียดตามงานวิจัยส่งเสริมทุนมนุษย์นักศึกษาพยาบาล
            </p>
          </div>
          <div className="self-center sm:self-auto bg-pastelCream rounded-2xl px-4 py-2.5 border border-amber-100 flex items-center gap-3">
            <div className="text-3xl">{activeMoodMeta ? activeMoodMeta.emoji : '☁️'}</div>
            <div className="text-xs">
              <p className="font-display font-semibold text-ink">
                {activeMoodMeta ? `เลือกอารมณ์: ${activeMoodMeta.label}` : 'น้องบัดดี้รอฟังอยู่'}
              </p>
              <p className="text-ink-muted">
                {activeMoodMeta ? 'พร้อมบันทึกเมื่อกดปุ่มด้านล่าง' : 'แตะเลือกสติ๊กเกอร์ด้านล่าง'}
              </p>
            </div>
          </div>
        </div>

        {/* 8 Mood Stickers Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {MOOD_ORDER.map((key) => {
            const meta = MOOD_META[key];
            const style = STICKER_STYLES[key];
            const isSelected = selectedMood === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectMood(key)}
                className={`p-3.5 rounded-2xl border-2 transition flex flex-col items-center gap-1 text-center ${style.bg} ${
                  isSelected
                    ? 'border-sky-400 ring-4 ring-sky-100 scale-[1.02]'
                    : 'border-slate-100'
                }`}
              >
                <span className="text-4xl">{meta.emoji}</span>
                <span className="font-display font-semibold text-sm text-ink">{meta.label}</span>
                <span className="text-xs text-ink-muted">{style.subtitle}</span>
              </button>
            );
          })}
        </div>

        {/* Context Tags & Short Note */}
        <div className="mt-6 space-y-4">
          <div>
            <label className="block font-display font-semibold text-sm text-ink mb-2">
              เรื่องที่เจอวันนี้ (เลือกได้มากกว่า 1 ข้อ)
            </label>
            <div className="flex flex-wrap gap-2">
              {MOOD_TAGS.map((tag) => {
                const active = selectedTags.includes(tag.label);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => toggleTag(tag.label)}
                    className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm border transition ${
                      active
                        ? 'bg-sky-500 text-white border-sky-500 ring-2 ring-sky-200 font-semibold'
                        : 'border-sky-200 bg-sky-50/60 text-sky-800 hover:bg-sky-100'
                    }`}
                  >
                    {tag.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="moodNoteInput"
              className="block font-display font-semibold text-sm text-ink mb-2"
            >
              อยากเล่าอะไรสั้น ๆ ให้น้องบัดดี้ฟังไหม? (ไม่บังคับ)
            </label>
            <textarea
              id="moodNoteInput"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น วันนี้ขึ้นวอร์ดเช้าคนไข้เยอะมาก แต่อาจารย์ชมเรื่องการสื่อสารด้วยนะ..."
              className="w-full rounded-2xl border border-sky-200 bg-pastelCream/50 p-3.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSubmitMood}
              className="px-6 py-3 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-md hover:opacity-95 transition transform active:scale-95"
            >
              💾 บันทึกความรู้สึกวันนี้ (+15 คะแนนพลังใจ)
            </button>
            <button
              type="button"
              onClick={() => onCopySummary('mood')}
              className="px-4 py-3 rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-display font-semibold text-xs sm:text-sm transition"
            >
              📋 คัดลอกสรุปส่งแชต LINE
            </button>
          </div>
        </div>
      </div>

      {/* Dynamic Buddy Response Card */}
      {lastSavedMood && savedMoodMeta && (
        <div
          ref={respCardRef}
          className="rounded-3xl bg-gradient-to-r from-[#E0F4FF] via-[#FFFDF7] to-[#FFE8F0] p-6 shadow-soft border border-white animate-view"
        >
          <div className="flex flex-col sm:flex-row items-start gap-4">
            <div className="w-16 h-16 rounded-2xl bg-white shadow-sm flex items-center justify-center text-4xl shrink-0">
              {savedMoodMeta.buddyEmoji}
            </div>
            <div className="space-y-2 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-display font-semibold px-2.5 py-0.5 rounded-full bg-white text-sky-700">
                  ข้อความจากน้องบัดดี้
                </span>
                <span className="text-xs text-ink-muted">
                  {formatThaiDateTime(lastSavedMood.timestamp)}
                </span>
              </div>
              <h3 className="font-display font-bold text-lg text-ink">{savedMoodMeta.title}</h3>
              <p className="text-sm sm:text-base text-ink leading-relaxed">{savedMoodMeta.msg}</p>
              <div className="pt-2 flex flex-wrap gap-2">
                {savedMoodMeta.actions.map((act) => (
                  <button
                    key={act.label}
                    type="button"
                    onClick={() => onNavigate(act.view)}
                    className="px-4 py-2 rounded-xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 font-display font-semibold text-xs sm:text-sm shadow-2xs transition"
                  >
                    {act.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-ink-muted pt-1">💡 คำแนะนำเพิ่มเติม: {savedMoodMeta.tip}</p>
            </div>
          </div>
        </div>
      )}

      {/* Research-Aligned Self-Assessment (SPST-20 & 4 Human Capital Activities) */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-soft border border-emerald-100 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="text-xs font-display font-semibold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
              RESEARCH SELF-ASSESSMENT (SPST-20 &amp; HUMAN CAPITAL)
            </span>
            <h3 className="font-display font-bold text-lg sm:text-xl text-ink mt-1.5">
              แบบประเมินความเครียดและการจัดการใจตามเกณฑ์งานวิจัย
            </h3>
            <p className="text-xs sm:text-sm text-ink-muted">
              ประเมินระดับความตึงเครียดและการรับรู้ความสามารถในการจัดการอารมณ์ (1 = น้อยที่สุด ถึง 5 = มากที่สุด)
            </p>
          </div>
        </div>

        <div className="space-y-3">
          {RESEARCH_ITEMS.map((item) => (
            <div
              key={item.id}
              className="rounded-2xl bg-pastelCream/60 p-4 border border-amber-100/80 space-y-2"
            >
              <p className="font-display font-medium text-sm text-ink">{item.text}</p>
              <div className="grid grid-cols-5 gap-1 sm:gap-2">
                {[1, 2, 3, 4, 5].map((val) => {
                  const checked = researchAnswers[item.id] === val;
                  return (
                    <label
                      key={val}
                      className={`min-h-[42px] flex items-center justify-center gap-1 px-1.5 sm:px-3 py-2 rounded-xl border cursor-pointer text-xs sm:text-sm min-w-0 transition ${
                        checked
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold'
                          : 'bg-white border-slate-200/80 hover:border-emerald-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name={item.id}
                        value={val}
                        checked={checked}
                        onChange={() =>
                          setResearchAnswers((prev) => ({ ...prev, [item.id]: val }))
                        }
                        className="accent-emerald-600 w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0"
                      />
                      <span className="font-display font-semibold">{val}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCalculateResearch}
            className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#5CC9A7] to-[#60B5FF] text-white font-display font-semibold text-xs sm:text-sm shadow-sm hover:opacity-95 transition"
          >
            🧪 สรุปผลประเมินตามเกณฑ์งานวิจัย (+10 คะแนน)
          </button>
        </div>

        {resAssess && (
          <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display font-bold text-base text-emerald-900">
                {getResearchInterpretation(resAssess.total).title}
              </h4>
              <span className="text-xs font-display font-bold px-3 py-1 rounded-full bg-white text-emerald-800 border border-emerald-200">
                คะแนนรวม {resAssess.total} / 25
              </span>
            </div>
            <p className="text-xs sm:text-sm text-ink leading-relaxed">
              {getResearchInterpretation(resAssess.total).desc}
            </p>
          </div>
        )}
      </div>

      {/* Recent Mood Logs */}
      <div className="bg-white rounded-3xl p-6 shadow-card border border-sky-100">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display font-bold text-base text-ink">บันทึกอารมณ์ล่าสุดของคุณ</h3>
          <button
            type="button"
            onClick={() => onNavigate('progress')}
            className="text-xs font-display font-semibold text-sky-600 hover:underline"
          >
            ดูกราฟและทั้งหมด →
          </button>
        </div>

        {state.moodHistory.length === 0 ? (
          <div className="rounded-2xl bg-pastelCream/70 p-4 text-center text-sm text-ink-muted">
            ยังไม่มีประวัติการเช็กอินอารมณ์ ลองบันทึกความรู้สึกแรกของวันดูนะ 🌤️
          </div>
        ) : (
          <div className="space-y-2.5">
            {state.moodHistory.slice(0, 3).map((m) => (
              <div
                key={m.id}
                className="rounded-2xl bg-pastelCream/60 border border-amber-100/80 p-3.5 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <span className="text-3xl leading-none mt-0.5">{m.emoji}</span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-bold text-sm text-ink">{m.label}</span>
                      <span className="text-xs text-ink-muted">{formatThaiDateTime(m.timestamp)}</span>
                    </div>
                    {m.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {m.tags.map((t) => (
                          <span
                            key={t}
                            className="text-[11px] bg-white px-2 py-0.5 rounded-full text-sky-700 border border-sky-100"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}
                    {m.note && <p className="text-xs sm:text-sm text-ink mt-1.5">“{m.note}”</p>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
