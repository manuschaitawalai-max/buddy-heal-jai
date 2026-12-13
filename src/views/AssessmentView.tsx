import React, { useEffect, useRef, useState } from 'react';
import {
  APP_CARE_CONCEPT,
  ASSESSMENT2_QUESTIONS,
  ASSESSMENT3_QUESTIONS,
  STRESS_QUESTIONS,
  STRESS_SCALE_LABELS,
} from '../data/content';
import type {
  AppState,
  Assessment2Record,
  Assessment3Result,
  ReferralRequest,
  ViewName,
} from '../types/app';
import {
  copyToClipboardSafe,
  formatThaiDateTime,
  hasUsedInnovationForPostTest,
  interpretSelfManagementLevel,
} from '../utils/helpers';
import {
  classifyStressTier,
  evaluatePrePostFollowUp,
  getPersonalizedPlan,
  scoreTpss10,
  STRESS_TIER_META,
  USER_NEED_OPTIONS,
} from '../utils/stressSegmentation';

interface AssessmentViewProps {
  state: AppState;
  onSavePrePostStress: (
    phase: 'pre' | 'post',
    score: number,
    safety: number,
    answers: number[],
    needs: string[]
  ) => void;
  onSaveReferral: (req: ReferralRequest) => void;
  onSaveAssessment2: (record: Assessment2Record) => void;
  onSaveAssessment3: (result: Assessment3Result) => void;
  onSavePreferredMethod: (method: string, note: string) => void;
  onNavigate: (view: ViewName) => void;
  onCopySummary: (type: 'assessment' | 'assessment2' | 'assessment3') => void;
  onToast: (emoji: string, text: string) => void;
}

const A2_SCALE_HINTS = ['ไม่จริงเลย', 'ค่อนข้างไม่จริง', 'ปานกลาง', 'ค่อนข้างจริง', 'จริงมาก'];
const A3_SCALE_HINTS = ['ไม่เห็นด้วยอย่างยิ่ง', 'ไม่เห็นด้วย', 'ปานกลาง', 'เห็นด้วย', 'เห็นด้วยอย่างยิ่ง'];

const PREFERRED_METHOD_OPTIONS = [
  { id: 'putho', label: '🧘 ฝึกหายใจ พุท-โธ (นับถอยหลัง 4 วินาที)' },
  { id: 'muscle', label: '💪 คลายกล้ามเนื้อพร้อมภาพเคลื่อนไหว (เกม 5)' },
  { id: 'mindquest', label: '🏅 เกม Mind Quest (จับสัญญาณ / เลือกทางรอด / หีบพลังใจ / เติมพลังใจ)' },
  { id: 'relax_games', label: '🫧 เกมผ่อนคลาย (แตะฟองสบู่ / จับคู่ภาพ / เก็บหัวใจ / คำพูดเชิงบวก)' },
  { id: 'sleep_music', label: '🌙 ฟังเสียงฝนและเพลงช่วยนอนหลับ' },
  { id: 'affirmations_journal', label: '💌 การ์ดให้กำลังใจและเขียนระบายความรู้สึก' },
  { id: 'mood_checkin', label: '😊 เช็กอินอารมณ์ประจำวัน' },
];

export function AssessmentView({
  state,
  onSavePrePostStress,
  onSaveReferral,
  onSaveAssessment2,
  onSaveAssessment3,
  onSavePreferredMethod,
  onNavigate,
  onCopySummary,
  onToast,
}: AssessmentViewProps) {
  // --- 1. PRE/POST STRESS SCREENING ---
  const [stressPhase, setStressPhase] = useState<'pre' | 'post'>(() =>
    state.stressPre && !state.stressPost ? 'post' : 'pre'
  );
  const [selectedNeeds, setSelectedNeeds] = useState<string[]>(state.userNeeds || []);
  const [stressAnswers, setStressAnswers] = useState<Record<number, number>>({});
  const [safetyQ, setSafetyQ] = useState<number | null>(null);
  const stressResultRef = useRef<HTMLDivElement>(null);

  // --- 2. REFERRAL ---
  const [channel, setChannel] = useState('หน่วยให้คำปรึกษาของสถาบัน (BCNB)');
  const [urgency, setUrgency] = useState('ต้องการคำแนะนำทั่วไป');
  const [refNote, setRefNote] = useState('');

  // --- 3. ASSESSMENT 2 (PRE/POST) ---
  const [a2Phase, setA2Phase] = useState<'pre' | 'post'>('pre');
  const [a2Answers, setA2Answers] = useState<Record<number, number>>(() => {
    const init: Record<number, number> = {};
    state.assessment2.pre?.answers?.forEach((v, i) => {
      init[i] = v;
    });
    return init;
  });
  const a2ComparisonRef = useRef<HTMLDivElement>(null);

  // --- 4. ASSESSMENT 3 (POST ONLY) ---
  const [a3Answers, setA3Answers] = useState<Record<number, number>>(() => {
    const init: Record<number, number> = {};
    state.assessment3?.answers?.forEach((v, i) => {
      init[i] = v;
    });
    return init;
  });
  const a3ResultRef = useRef<HTMLDivElement>(null);

  // --- 5. FINAL SURVEY: PREFERRED RELAXATION METHOD ---
  const [preferredMethod, setPreferredMethod] = useState(state.preferredMethod || '');
  const [preferredMethodNote, setPreferredMethodNote] = useState(state.preferredMethodNote || '');

  useEffect(() => {
    setPreferredMethod(state.preferredMethod || '');
    setPreferredMethodNote(state.preferredMethodNote || '');
  }, [state.preferredMethod, state.preferredMethodNote]);

  useEffect(() => {
    setSelectedNeeds(state.userNeeds || []);
  }, [state.userNeeds]);

  useEffect(() => {
    const saved = state.assessment2[a2Phase];
    const next: Record<number, number> = {};
    saved?.answers?.forEach((v, i) => {
      next[i] = v;
    });
    setA2Answers(next);
  }, [a2Phase, state.assessment2]);

  useEffect(() => {
    if (!state.assessment3?.answers) return;
    const next: Record<number, number> = {};
    state.assessment3.answers.forEach((v, i) => {
      next[i] = v;
    });
    setA3Answers(next);
  }, [state.assessment3]);

  const toggleNeed = (id: string) => {
    setSelectedNeeds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmitStress = (e: React.FormEvent) => {
    e.preventDefault();
    const answers: number[] = [];
    for (let i = 0; i < STRESS_QUESTIONS.length; i++) {
      const val = stressAnswers[i];
      if (val === undefined) {
        onToast('📋', `กรุณาตอบคำถามข้อที่ ${i + 1} ให้ครบก่อนนะ`);
        return;
      }
      answers.push(val);
    }
    if (safetyQ === null) {
      onToast('📋', 'กรุณาตอบข้อคัดกรองความปลอดภัย (ข้อ 11) ก่อนนะ');
      return;
    }
    const totalScore = scoreTpss10(answers);
    onSavePrePostStress(stressPhase, totalScore, safetyQ, answers, selectedNeeds);
    window.setTimeout(() => {
      stressResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleSaveReferral = async () => {
    const trimmed = refNote.trim();
    const req: ReferralRequest = {
      id: `ref_${Date.now()}`,
      channel,
      urgency,
      note: trimmed,
      timestamp: Date.now(),
    };
    onSaveReferral(req);
    setRefNote('');

    const senderHandle = state.student.username
      ? state.student.username.split('@')[0]
      : 'ผู้ใช้งานแอปพลิเคชัน';
    const summary = [
      '📩 คำขอรับคำปรึกษา / ส่งต่อ (Buddy Heal Jai)',
      `• บัญชีผู้ส่ง: ${senderHandle}`,
      `• ส่งถึง: ${channel}`,
      `• ระดับความเร่งด่วน: ${urgency}`,
      trimmed ? `• รายละเอียด: ${trimmed}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    await copyToClipboardSafe(summary);
    onToast('📩', 'บันทึกคำขอและคัดลอกข้อความสำหรับส่งต่อแล้ว');
  };

  const handleSubmitAssessment2 = (e: React.FormEvent) => {
    e.preventDefault();
    const answers: number[] = [];
    for (let i = 0; i < ASSESSMENT2_QUESTIONS.length; i++) {
      const val = a2Answers[i];
      if (!val) {
        onToast('📋', `กรุณาตอบข้อที่ ${i + 1} ให้ครบก่อนบันทึกค่ะ`);
        return;
      }
      answers.push(val);
    }
    const total = answers.reduce((sum, n) => sum + n, 0);
    const mean = Number((total / ASSESSMENT2_QUESTIONS.length).toFixed(2));
    const now = Date.now();
    onSaveAssessment2({
      phase: a2Phase,
      answers,
      total,
      mean,
      timestamp: now,
      dateText: formatThaiDateTime(now),
    });
    window.setTimeout(() => {
      a2ComparisonRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const handleSubmitAssessment3 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasUsedInnovationForPostTest(state)) {
      onToast('🔒', 'กรุณาทดลองใช้งานกิจกรรมใน Buddy Heal Jai อย่างน้อย 1 กิจกรรมก่อนค่ะ');
      return;
    }
    const answers: number[] = [];
    for (let i = 0; i < ASSESSMENT3_QUESTIONS.length; i++) {
      const val = a3Answers[i];
      if (!val) {
        onToast('📋', `กรุณาตอบข้อที่ ${i + 1} ให้ครบก่อนส่งค่ะ`);
        return;
      }
      answers.push(val);
    }
    const total = answers.reduce((sum, n) => sum + n, 0);
    const mean = Number((total / ASSESSMENT3_QUESTIONS.length).toFixed(2));
    const now = Date.now();
    onSaveAssessment3({
      answers,
      total,
      mean,
      timestamp: now,
      dateText: formatThaiDateTime(now),
    });
    window.setTimeout(() => {
      a3ResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  const latestStress = state.stressPost || state.stressPre;
  const activeTier = latestStress
    ? latestStress.tier
    : state.lastAssessment
      ? classifyStressTier(state.lastAssessment.score, state.lastAssessment.safety)
      : null;
  const activePlan = activeTier ? getPersonalizedPlan(activeTier, state.userNeeds) : null;
  const activeTierMeta = activeTier ? STRESS_TIER_META[activeTier] : null;
  const followUpEval =
    state.stressPre && state.stressPost
      ? evaluatePrePostFollowUp(state.stressPre, state.stressPost)
      : null;

  const preData = state.assessment2.pre;
  const postData = state.assessment2.post;
  const preInterp = preData ? interpretSelfManagementLevel(preData.mean) : null;
  const postInterp = postData ? interpretSelfManagementLevel(postData.mean) : null;
  const unlockedA3 = hasUsedInnovationForPostTest(state);
  const a3 = state.assessment3;
  const a3LevelTxt = a3
    ? a3.mean >= 4.21
      ? 'เห็นด้วยอย่างยิ่ง / มีความเป็นไปได้สูงมาก'
      : a3.mean >= 3.41
        ? 'เห็นด้วย / มีความเป็นไปได้สูง'
        : 'ระดับปานกลาง'
    : '';

  return (
    <section className="animate-view space-y-6 w-full min-w-0">
      {/* 1. PRE/POST STRESS SCREENING & SEGMENTATION */}
      <div className="bg-white rounded-3xl p-4 sm:p-8 shadow-soft border border-amber-100 space-y-5 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
          <div className="min-w-0">
            <span className="text-xs font-display font-semibold text-amber-700 bg-amber-50 px-3 py-1 rounded-full inline-block">
              PRE-TEST &amp; POST-TEST • 3-TIER SEGMENTATION
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-ink mt-2">
              แบบประเมินความเครียดก่อน–หลังกิจกรรม (Pre/Post) &amp; ระบบส่งต่อ
            </h2>
          </div>

          <div className="inline-flex bg-sky-50 p-1 rounded-2xl border border-sky-200 shrink-0 self-start lg:self-center max-w-full">
            <button
              type="button"
              onClick={() => setStressPhase('pre')}
              className={
                stressPhase === 'pre'
                  ? 'min-h-[40px] px-3 sm:px-4 py-2 rounded-xl font-display font-semibold text-xs sm:text-sm bg-sky-500 text-white shadow-xs transition'
                  : 'min-h-[40px] px-3 sm:px-4 py-2 rounded-xl font-display font-semibold text-xs sm:text-sm text-ink-muted transition'
              }
            >
              Pre-test ก่อนกิจกรรม
            </button>
            <button
              type="button"
              onClick={() => setStressPhase('post')}
              className={
                stressPhase === 'post'
                  ? 'min-h-[40px] px-3 sm:px-4 py-2 rounded-xl font-display font-semibold text-xs sm:text-sm bg-emerald-600 text-white shadow-xs transition'
                  : 'min-h-[40px] px-3 sm:px-4 py-2 rounded-xl font-display font-semibold text-xs sm:text-sm text-ink-muted transition'
              }
            >
              Post-test หลังกิจกรรม
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-sky-50/80 border border-sky-200 p-4 text-xs sm:text-sm text-sky-950 leading-relaxed space-y-1">
          <p>
            <strong>ℹ️ วัตถุประสงค์ &amp; ความปลอดภัย:</strong> แบบวัดความรู้สึกเครียด T-PSS-10 นี้ใช้คัดกรองความเครียดในรอบ 1 เดือนที่ผ่านมาออกเป็น 3 ระดับ
            (<strong>ปกติ 0–13</strong> • <strong>ปานกลาง 14–26</strong> • <strong>สูง 27–40 หรือมีสัญญาณเสี่ยง</strong>)
            เพื่อแนะนำกิจกรรมอัตโนมัติและติดตามผล Pre vs Post{' '}
            <strong>โดยไม่ใช้เกมแทนการดูแลจากผู้เชี่ยวชาญ</strong>
          </p>
        </div>

        <form onSubmit={handleSubmitStress} className="space-y-5">
          {/* User needs check-in */}
          <div className="rounded-2xl bg-sky-50/50 border border-sky-100 p-4 space-y-2.5">
            <p className="font-display font-bold text-xs sm:text-sm text-ink">
              ก. สิ่งที่คุณอยากให้แอปช่วยดูแลวันนี้ (ช่วยให้ระบบแนะนำกิจกรรมได้แม่นยำขึ้น):
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {USER_NEED_OPTIONS.map((opt) => {
                const active = selectedNeeds.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleNeed(opt.id)}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs sm:text-sm font-display flex items-center gap-2 transition ${
                      active
                        ? 'bg-sky-100/80 border-sky-400 text-sky-950 font-semibold'
                        : 'bg-white border-slate-200 text-ink hover:border-sky-300'
                    }`}
                  >
                    <span>{active ? '☑️' : '⬜'}</span>
                    <span className="min-w-0 break-words">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <p className="font-display font-semibold text-sm text-ink">
            ข.{' '}
            {stressPhase === 'pre'
              ? 'กำลังประเมินก่อนทำกิจกรรม (Pre-test T-PSS-10): ในรอบ 1 เดือนที่ผ่านมา บ่อยแค่ไหนที่คุณรู้สึกหรือคิดแบบนี้?'
              : 'กำลังประเมินหลังทำกิจกรรม (Post-test T-PSS-10): หลังทำกิจกรรมผ่อนคลายแล้ว คุณรู้สึกหรือคิดอย่างไร?'}
          </p>

          <div className="space-y-4">
            {STRESS_QUESTIONS.map((qText, idx) => (
              <div
                key={qText}
                className="rounded-2xl bg-pastelCream/60 p-3.5 sm:p-4 border border-amber-100/80 space-y-2.5"
              >
                <p className="font-display font-semibold text-sm sm:text-base text-ink">{qText}</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {STRESS_SCALE_LABELS.map((s) => {
                    const checked = stressAnswers[idx] === s.val;
                    return (
                      <label
                        key={s.val}
                        className={`min-h-[42px] flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer text-xs sm:text-sm transition ${
                          checked
                            ? 'bg-sky-50 border-sky-400 text-sky-950 font-semibold'
                            : 'bg-white border-slate-200/80 hover:border-sky-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`sq${idx}`}
                          value={s.val}
                          checked={checked}
                          onChange={() =>
                            setStressAnswers((prev) => ({ ...prev, [idx]: s.val }))
                          }
                          className="accent-sky-500 w-4 h-4 shrink-0"
                        />
                        <span className="min-w-0 break-words">{s.text}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-rose-50/70 border border-rose-200 p-4 sm:p-5 space-y-3">
            <label className="block font-display font-semibold text-sm sm:text-base text-rose-950">
              11. [ข้อคัดกรองความปลอดภัย] ในรอบ 1 เดือนที่ผ่านมา มีความรู้สึกเบื่อหน่ายชีวิตอย่างรุนแรง
              ท้อแท้จนไม่อยากอยู่ต่อ หรือมีความคิดทำร้ายตนเองบ้างหรือไม่?
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                { val: 0, label: 'ไม่มีเลย' },
                { val: 1, label: 'มีบ้างบางวัน' },
                { val: 2, label: 'มีบ่อย / รู้สึกมากตอนนี้' },
              ].map((opt) => (
                <label
                  key={opt.val}
                  className={`min-h-[44px] flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                    safetyQ === opt.val
                      ? 'bg-rose-100/70 border-rose-400 font-semibold'
                      : 'bg-white border-rose-100'
                  }`}
                >
                  <input
                    type="radio"
                    name="safetyQ"
                    value={opt.val}
                    checked={safetyQ === opt.val}
                    onChange={() => setSafetyQ(opt.val)}
                    className="accent-rose-500 w-4 h-4 shrink-0"
                  />
                  <span className="text-sm">{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="w-full sm:w-auto min-h-[46px] px-8 py-3.5 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm sm:text-base shadow-md hover:opacity-95 transition"
          >
            {stressPhase === 'pre'
              ? '📊 บันทึก Pre-test & ดูเส้นทางกิจกรรมเฉพาะคุณ'
              : '📈 บันทึก Post-test & เปรียบเทียบ Before/After'}
          </button>
        </form>
      </div>

      {/* Segmentation, Personalized Pathway, Before/After & Follow-up Result Box */}
      {latestStress && activeTierMeta && activePlan && (
        <div
          ref={stressResultRef}
          className={`rounded-3xl bg-white p-5 sm:p-8 shadow-soft border-2 space-y-5 animate-view ${activeTierMeta.cardBorder}`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="min-w-0">
              <span
                className={`text-xs font-display font-bold px-3 py-1 rounded-full border inline-block ${activeTierMeta.badgeClass}`}
              >
                {latestStress.phase === 'post' ? 'ผลประเมินหลังกิจกรรม (Post-test)' : 'ผลประเมินก่อนกิจกรรม (Pre-test)'} • {activeTierMeta.thaiLabel}
              </span>
              <h3 className={`text-xl sm:text-2xl font-bold mt-2 ${activeTierMeta.titleColor}`}>
                {activeTierMeta.pathwayTitle}
              </h3>
              <p className="text-xs text-ink-muted mt-0.5">
                บทบาทของแอป: {activeTierMeta.careRole}
              </p>
            </div>
            <div className="bg-pastelCream px-5 py-3 rounded-2xl border border-amber-200 text-center shrink-0">
              <span className="text-xs text-ink-muted block">คะแนนความเครียด (เต็ม 40)</span>
              <span className="font-display font-bold text-2xl text-ink">
                {latestStress.score} / 40
              </span>
              <span className="text-[11px] text-ink-muted block">{activeTierMeta.thaiLabel}</span>
            </div>
          </div>

          <p className="text-sm sm:text-base text-ink leading-relaxed">{activeTierMeta.summary}</p>

          {/* 3-tier pathway steps */}
          <div className={`rounded-2xl p-4 border border-slate-200/80 space-y-1.5 ${activeTierMeta.surfaceBg}`}>
            <h4 className="font-display font-bold text-sm text-ink">
              🧭 เส้นทางการใช้งานที่แนะนำสำหรับ “{activeTierMeta.thaiLabel}”:
            </h4>
            <ul className="space-y-1 text-xs sm:text-sm text-ink leading-relaxed">
              {activeTierMeta.pathwaySteps.map((st) => (
                <li key={st}>{st}</li>
              ))}
            </ul>
          </div>

          {/* Personalized Activity Cards */}
          <div className="space-y-2.5">
            <h4 className="font-display font-bold text-sm text-ink">
              ✨ กิจกรรมที่ระบบเลือกให้อัตโนมัติตามระดับความเครียดและความต้องการของคุณ:
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {activePlan.actionCards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onNavigate(c.view)}
                  className={`p-4 rounded-2xl border text-left transition flex flex-col justify-between gap-2 ${
                    c.priority === 'referral'
                      ? 'bg-rose-50 border-rose-300 hover:bg-rose-100'
                      : 'bg-sky-50/50 border-sky-200 hover:bg-sky-50'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xl">{c.icon}</span>
                      <span className="text-[11px] font-display font-bold bg-white px-2 py-0.5 rounded-full border border-slate-200">
                        {c.badge}
                      </span>
                    </div>
                    <p className="font-display font-bold text-xs sm:text-sm text-ink">{c.title}</p>
                    <p className="text-xs text-ink-muted leading-relaxed">{c.reason}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Before & After Comparison + Follow-Up */}
          {state.stressPre && (
            <div className="rounded-3xl bg-gradient-to-br from-[#E0F4FF]/70 via-[#FFFDF7] to-[#E2F8F0]/70 p-5 border border-sky-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display font-bold text-base sm:text-lg text-ink">
                  📉 เปรียบเทียบผล Before &amp; After &amp; ระบบติดตามผล (Follow-up)
                </h4>
                {!state.stressPost && (
                  <button
                    type="button"
                    onClick={() => {
                      setStressPhase('post');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-semibold text-xs transition"
                  >
                    📝 ทำ Post-test หลังกิจกรรมตอนนี้
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-2xl bg-white p-4 border border-sky-100">
                  <span className="text-[11px] font-display font-bold text-sky-700 bg-sky-50 px-2.5 py-0.5 rounded-full">
                    ก่อนกิจกรรม (Before / Pre-test)
                  </span>
                  <p className="font-display font-bold text-xl text-ink mt-1">
                    {state.stressPre.score} / 40{' '}
                    <span className="text-xs font-normal text-ink-muted">
                      ({STRESS_TIER_META[state.stressPre.tier].thaiLabel})
                    </span>
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{state.stressPre.dateText}</p>
                </div>

                <div className="rounded-2xl bg-white p-4 border border-emerald-100">
                  <span className="text-[11px] font-display font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                    หลังกิจกรรม (After / Post-test)
                  </span>
                  {state.stressPost ? (
                    <>
                      <p className="font-display font-bold text-xl text-ink mt-1">
                        {state.stressPost.score} / 40{' '}
                        <span className="text-xs font-normal text-ink-muted">
                          ({STRESS_TIER_META[state.stressPost.tier].thaiLabel})
                        </span>
                      </p>
                      <p className="text-[11px] text-ink-muted mt-0.5">{state.stressPost.dateText}</p>
                    </>
                  ) : (
                    <p className="text-xs text-ink-muted mt-2">
                      หลังจากเล่น Mind Quest หรือมุมฮีลใจแล้ว มากดทำ Post-test เพื่อดูผลเทียบกับ Pre-test ได้เลยค่ะ
                    </p>
                  )}
                </div>

                <div className="rounded-2xl bg-white p-4 border border-amber-100">
                  <span className="text-[11px] font-display font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full">
                    การเปลี่ยนแปลง (Follow-up)
                  </span>
                  {followUpEval ? (
                    <>
                      <p
                        className={`font-display font-bold text-base mt-1 ${
                          followUpEval.outcome === 'improved'
                            ? 'text-emerald-700'
                            : followUpEval.needsProfessionalSupport
                              ? 'text-rose-700'
                              : 'text-sky-700'
                        }`}
                      >
                        {followUpEval.scoreDiff < 0
                          ? `ลดลง ${Math.abs(followUpEval.scoreDiff)} คะแนน`
                          : followUpEval.scoreDiff > 0
                            ? `เพิ่มขึ้น +${followUpEval.scoreDiff} คะแนน`
                            : 'คงที่ (0 คะแนน)'}
                      </p>
                      <p className="text-xs text-ink-muted mt-0.5">{followUpEval.headline}</p>
                    </>
                  ) : (
                    <p className="text-xs text-ink-muted mt-2">รอผล Post-test เพื่อติดตามความเปลี่ยนแปลง</p>
                  )}
                </div>
              </div>

              {followUpEval && (
                <div
                  className={`rounded-2xl p-4 border space-y-2 ${
                    followUpEval.needsProfessionalSupport
                      ? 'bg-rose-50 border-rose-300 text-rose-950'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <h5 className="font-display font-bold text-sm">{followUpEval.nextStepTitle}</h5>
                  <p className="text-xs sm:text-sm leading-relaxed">{followUpEval.nextStepDesc}</p>
                  {!followUpEval.needsProfessionalSupport && (
                    <button
                      type="button"
                      onClick={() => onNavigate(followUpEval.recommendedView)}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-200 font-display font-semibold text-xs transition"
                    >
                      {followUpEval.recommendedActionLabel}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="pt-1">
            <button
              type="button"
              onClick={() => onCopySummary('assessment')}
              className="min-h-[42px] px-5 py-2.5 rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-display font-semibold text-xs sm:text-sm transition inline-flex items-center gap-2"
            >
              <span>📋</span>
              <span>คัดลอกผลประเมิน Pre/Post ส่งทางแชต (LINE)</span>
            </button>
          </div>

          {(activeTierMeta.requiresClinicalSafetyNotice || followUpEval?.needsProfessionalSupport) && (
            <div className="rounded-3xl bg-rose-50 border-2 border-rose-400 p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-3">
                <span className="text-3xl shrink-0">🆘</span>
                <div className="min-w-0">
                  <h4 className="font-display font-bold text-base sm:text-lg text-rose-900">
                    การดูแลระดับสูงและสัญญาณความเสี่ยง: ติดต่อผู้เชี่ยวชาญ / หน่วยให้คำปรึกษาของสถาบันทันที
                  </h4>
                  <p className="text-xs sm:text-sm text-rose-950 mt-1 leading-relaxed">
                    <strong>ข้อกำหนดความปลอดภัย:</strong> แอปและเกมใน Buddy Heal Jai ไม่ใช้ทดแทนการดูแลจากผู้เชี่ยวชาญ
                    กรุณาติดต่อหน่วยให้คำปรึกษาและแนะแนวนักศึกษา วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ อาจารย์ที่ปรึกษา
                    หรือสายด่วนสุขภาพจิตด้านล่างได้เลยค่ะ
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <a
                  href="tel:1323"
                  className="min-h-[46px] flex items-center justify-center gap-2 py-3 px-5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-display font-bold text-sm shadow-sm text-center"
                >
                  📞 สายด่วนสุขภาพจิต 1323 (24 ชม.)
                </a>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. COUNSELING & INSTITUTIONAL REFERRAL BOX */}
      <div className="bg-white rounded-3xl p-4 sm:p-8 shadow-card border border-sky-100 space-y-4 min-w-0">
        <div>
          <span className="text-xs font-display font-semibold text-sky-700 bg-sky-50 px-3 py-1 rounded-full">
            COUNSELING &amp; INSTITUTIONAL REFERRAL
          </span>
          <h3 className="text-xl font-bold text-ink mt-1.5">
            ระบบติดต่อผู้เชี่ยวชาญและหน่วยให้คำปรึกษาของสถาบัน
          </h3>
          <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
            บันทึกคำขอรับคำปรึกษา/ส่งต่อไปยังหน่วยให้คำปรึกษานักศึกษาของสถาบัน (BCNB) อาจารย์ที่ปรึกษา หรืออาจารย์นิเทศได้ทันที
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="referralChannelSelect"
              className="block text-xs font-display font-semibold text-ink mb-1"
            >
              ช่องทางที่ต้องการส่งต่อ / ขอคำปรึกษา
            </label>
            <select
              id="referralChannelSelect"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm"
            >
              <option value="หน่วยให้คำปรึกษาของสถาบัน (BCNB)">
                🏥 หน่วยให้คำปรึกษาของสถาบัน (BCNB)
              </option>
              <option value="อาจารย์ที่ปรึกษา">👩‍🏫 อาจารย์ที่ปรึกษา</option>
              <option value="อาจารย์นิเทศ">🩺 อาจารย์นิเทศ</option>
              <option value="นักจิตวิทยา / แอดมินผู้ดูแลระบบ">🛠️ นักจิตวิทยา / ผู้ดูแลระบบ</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="referralUrgencySelect"
              className="block text-xs font-display font-semibold text-ink mb-1"
            >
              ระดับความเร่งด่วน
            </label>
            <select
              id="referralUrgencySelect"
              value={urgency}
              onChange={(e) => setUrgency(e.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-pastelCream/50 px-3.5 py-2.5 text-sm"
            >
              <option value="ต้องการคำแนะนำทั่วไป">พูดคุยปรึกษาทั่วไป</option>
              <option value="เครียดสะสม / นอนไม่หลับหลายวัน">
                เครียดสะสม / พักผ่อนไม่เพียงพอ
              </option>
              <option value="เร่งด่วน / ต้องการความช่วยเหลือทันที">
                เร่งด่วน / ต้องการความช่วยเหลือทันที
              </option>
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="referralNoteInput"
            className="block text-xs font-display font-semibold text-ink mb-1"
          >
            ข้อความสั้น ๆ ที่อยากให้ผู้ให้คำปรึกษาทราบ
          </label>
          <textarea
            id="referralNoteInput"
            rows={2}
            value={refNote}
            onChange={(e) => setRefNote(e.target.value)}
            placeholder="ระบุเรื่องที่อยากปรึกษา หรือช่วงเวลาที่สะดวก..."
            className="w-full rounded-2xl border border-slate-200 bg-pastelCream/50 p-3 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleSaveReferral}
            className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-xs sm:text-sm shadow-sm transition"
          >
            📩 บันทึกคำขอปรึกษา &amp; คัดลอกข้อความส่งต่อ
          </button>
          <a
            href="tel:1323"
            className="min-h-[44px] inline-flex items-center px-4 py-2.5 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 border-2 border-rose-400 font-display font-bold text-xs sm:text-sm shadow-xs"
          >
            📞 สายด่วนสุขภาพจิต 1323 (24 ชม.)
          </a>
        </div>

        {state.referralRequests.length > 0 && (
          <div className="space-y-2 pt-2">
            {state.referralRequests.slice(0, 3).map((r) => (
              <div
                key={r.id}
                className="rounded-2xl bg-sky-50/70 border border-sky-100 p-3 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 break-words">
                  <strong>ส่งคำขอถึง {r.channel}</strong> ({r.urgency})
                  {r.note ? ` • “${r.note}”` : ''}
                </div>
                <span className="text-[11px] text-ink-muted shrink-0">
                  {formatThaiDateTime(r.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. ASSESSMENT 2: MENTAL HEALTH SELF-MANAGEMENT ABILITY (12 ITEMS PRE/POST) */}
      <div className="bg-white rounded-3xl p-4 sm:p-8 shadow-soft border border-sky-100 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-display font-semibold text-sky-700 bg-sky-50 px-3 py-1 rounded-full">
              ASSESSMENT 2 • PRE-TEST &amp; POST-TEST (12 ITEMS)
            </span>
            <h3 className="text-xl sm:text-2xl font-bold text-ink mt-1.5">
              แบบประเมินที่ 2: ความสามารถในการจัดการสุขภาพจิตตนเอง
            </h3>
            <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed">
              <strong>คำชี้แจงสำหรับผู้ตอบ:</strong> โปรดพิจารณาความสามารถของท่านในช่วง 2 สัปดาห์ที่ผ่านมา
              แล้วเลือกระดับที่ตรงกับตัวท่านมากที่สุด ใช้แบบสอบถามฉบับเดียวกันทั้งก่อนและหลังใช้นวัตกรรม
            </p>
          </div>
          <div className="inline-flex bg-sky-50 p-1 rounded-2xl border border-sky-200 shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={() => setA2Phase('pre')}
              className={
                a2Phase === 'pre'
                  ? 'min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl font-display font-semibold text-xs sm:text-sm bg-sky-500 text-white shadow-xs transition'
                  : 'min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl font-display font-semibold text-xs sm:text-sm text-ink-muted transition'
              }
            >
              ก่อนใช้นวัตกรรม (Pre)
            </button>
            <button
              type="button"
              onClick={() => setA2Phase('post')}
              className={
                a2Phase === 'post'
                  ? 'min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl font-display font-semibold text-xs sm:text-sm bg-emerald-600 text-white shadow-xs transition'
                  : 'min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl font-display font-semibold text-xs sm:text-sm text-ink-muted transition'
              }
            >
              หลังใช้นวัตกรรม (Post)
            </button>
          </div>
        </div>

        <div className="rounded-2xl bg-pastelCream/80 border border-amber-200/80 p-3.5 text-xs sm:text-sm text-ink flex flex-wrap items-center justify-between gap-2">
          <span>
            ระดับคะแนน: <strong>1</strong> = ไม่จริงเลย • <strong>2</strong> = ค่อนข้างไม่จริง •{' '}
            <strong>3</strong> = ไม่แน่ใจ/ปานกลาง • <strong>4</strong> = ค่อนข้างจริง •{' '}
            <strong>5</strong> = จริงมาก
          </span>
          <span className="font-display font-bold text-sky-700 bg-white px-3 py-1 rounded-full border border-sky-100">
            {a2Phase === 'pre'
              ? 'กำลังทำ: ก่อนใช้นวัตกรรม (Pre-test)'
              : 'กำลังทำ: หลังใช้นวัตกรรม (Post-test)'}
          </span>
        </div>

        <form onSubmit={handleSubmitAssessment2} className="space-y-3.5">
          <div className="space-y-3">
            {ASSESSMENT2_QUESTIONS.map((qText, idx) => (
              <div
                key={qText}
                className="rounded-2xl bg-sky-50/45 p-3.5 sm:p-4 border border-sky-100 space-y-2"
              >
                <p className="font-display font-medium text-xs sm:text-sm text-ink leading-relaxed">
                  {qText}
                </p>
                <div className="grid grid-cols-5 gap-1 sm:gap-2">
                  {[1, 2, 3, 4, 5].map((v) => {
                    const checked = a2Answers[idx] === v;
                    return (
                      <label
                        key={v}
                        className={`min-h-[42px] flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 px-1 sm:px-2 py-2 rounded-xl border cursor-pointer text-center min-w-0 transition ${
                          checked
                            ? 'bg-sky-50 border-sky-400 text-sky-900 font-semibold'
                            : 'bg-white border-slate-200/80 hover:border-sky-400'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`a2q_${idx}`}
                          value={v}
                          checked={checked}
                          onChange={() =>
                            setA2Answers((prev) => ({ ...prev, [idx]: v }))
                          }
                          className="accent-sky-500 w-4 h-4"
                        />
                        <span className="font-display font-bold text-xs sm:text-sm text-ink">
                          {v}
                        </span>
                        <span className="text-[10px] text-ink-muted hidden md:inline">
                          {A2_SCALE_HINTS[v - 1]}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              className="min-h-[44px] px-6 py-3 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-md hover:opacity-95 transition"
            >
              {a2Phase === 'pre'
                ? '💾 บันทึกแบบประเมินที่ 2 (Pre-test)'
                : '💾 บันทึกแบบประเมินที่ 2 (Post-test)'}
            </button>
            <button
              type="button"
              onClick={() => {
                setA2Answers({});
                onToast('🔄', 'ล้างตัวเลือกในฟอร์มแบบประเมินที่ 2 แล้ว');
              }}
              className="min-h-[44px] px-4 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-ink font-display text-xs sm:text-sm font-semibold transition"
            >
              ล้างตัวเลือกในฟอร์ม
            </button>
          </div>
        </form>

        {/* Assessment 2 Saved Pre vs Post Comparison */}
        <div
          ref={a2ComparisonRef}
          className="rounded-3xl bg-gradient-to-br from-[#E0F4FF]/70 via-[#FFFDF7] to-[#FFE8F0]/70 p-4 sm:p-5 border border-sky-200 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display font-bold text-base sm:text-lg text-ink">
              📊 ผลคะแนนและการเปรียบเทียบก่อน–หลังใช้นวัตกรรม (แบบประเมินที่ 2)
            </h4>
            <button
              type="button"
              onClick={() => onCopySummary('assessment2')}
              className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 font-display font-semibold text-xs transition"
            >
              📋 คัดลอกผลแบบประเมินที่ 2
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-white p-4 border border-sky-100">
              <span className="text-[11px] font-display font-bold text-sky-700 bg-sky-50 px-2.5 py-0.5 rounded-full">
                ก่อนใช้นวัตกรรม (Pre-test)
              </span>
              {preData && preInterp ? (
                <>
                  <p className="font-display font-bold text-lg text-ink mt-1">
                    {preData.total} / 60{' '}
                    <span className="text-xs font-normal text-ink-muted">
                      (เฉลี่ย {preData.mean})
                    </span>
                  </p>
                  <p className={`text-xs font-display font-semibold ${preInterp.colorClass}`}>
                    {preInterp.label}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{preData.dateText}</p>
                </>
              ) : (
                <p className="text-xs text-ink-muted mt-2">ยังไม่ได้บันทึกข้อมูล Pre-test</p>
              )}
            </div>

            <div className="rounded-2xl bg-white p-4 border border-emerald-100">
              <span className="text-[11px] font-display font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                หลังใช้นวัตกรรม (Post-test)
              </span>
              {postData && postInterp ? (
                <>
                  <p className="font-display font-bold text-lg text-ink mt-1">
                    {postData.total} / 60{' '}
                    <span className="text-xs font-normal text-ink-muted">
                      (เฉลี่ย {postData.mean})
                    </span>
                  </p>
                  <p className={`text-xs font-display font-semibold ${postInterp.colorClass}`}>
                    {postInterp.label}
                  </p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{postData.dateText}</p>
                </>
              ) : (
                <p className="text-xs text-ink-muted mt-2">ยังไม่ได้บันทึกข้อมูล Post-test</p>
              )}
            </div>

            <div className="rounded-2xl bg-white p-4 border border-amber-100">
              <span className="text-[11px] font-display font-bold text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-full">
                ผลต่าง (Post − Pre)
              </span>
              {preData && postData ? (
                (() => {
                  const diffTotal = postData.total - preData.total;
                  const diffMean = (postData.mean - preData.mean).toFixed(2);
                  const sign = diffTotal >= 0 ? '+' : '';
                  return (
                    <>
                      <p
                        className={`font-display font-bold text-lg mt-1 ${
                          diffTotal >= 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {sign}
                        {diffTotal} คะแนน ({sign}
                        {diffMean})
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        {diffTotal > 0
                          ? '✨ ความสามารถในการจัดการสุขภาพจิตเพิ่มขึ้นหลังใช้นวัตกรรม'
                          : 'บันทึกผลการเปรียบเทียบเรียบร้อย'}
                      </p>
                    </>
                  );
                })()
              ) : (
                <p className="text-xs text-ink-muted mt-1">
                  ทำครบทั้งก่อนและหลังเพื่อดูผลต่างคะแนน
                </p>
              )}
            </div>
          </div>

          <details className="bg-white/85 rounded-2xl p-3.5 border border-slate-100">
            <summary className="font-display font-semibold text-xs sm:text-sm text-sky-800 cursor-pointer">
              ดูรายละเอียดคะแนนรายข้อทั้ง 12 ข้อ (Pre-test vs Post-test)
            </summary>
            <div className="mt-3 space-y-1.5 text-xs sm:text-sm">
              {ASSESSMENT2_QUESTIONS.map((q, idx) => {
                const preVal = preData?.answers?.[idx] ?? '-';
                const postVal = postData?.answers?.[idx] ?? '-';
                return (
                  <div
                    key={q}
                    className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-0"
                  >
                    <span className="text-ink flex-1 min-w-0">{q}</span>
                    <span className="font-display font-semibold text-xs shrink-0 bg-slate-50 px-2.5 py-1 rounded-lg">
                      Pre: <strong>{preVal}</strong> | Post:{' '}
                      <strong className="text-emerald-700">{postVal}</strong>
                    </span>
                  </div>
                );
              })}
            </div>
          </details>
        </div>
      </div>

      {/* 4. ASSESSMENT 3: INNOVATION EXPERIENCE & FEASIBILITY */}
      <div className="bg-white rounded-3xl p-4 sm:p-8 shadow-soft border border-pink-100 space-y-5 min-w-0">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-display font-semibold text-pink-700 bg-pink-50 px-3 py-1 rounded-full">
              ASSESSMENT 3 • POST-INNOVATION ONLY (8 ITEMS)
            </span>
            <h3 className="text-xl sm:text-2xl font-bold text-ink mt-1.5">
              แบบประเมินที่ 3: ประสบการณ์และความเป็นไปได้ในการใช้นวัตกรรม
            </h3>
            <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed">
              <strong>คำชี้แจง:</strong> ใช้เฉพาะหลังใช้นวัตกรรม ระดับคะแนน{' '}
              <strong>1 = ไม่เห็นด้วยอย่างยิ่ง</strong> ถึง <strong>5 = เห็นด้วยอย่างยิ่ง</strong>
            </p>
          </div>
          <span
            className={`text-xs font-display font-bold px-3.5 py-1.5 rounded-full border shrink-0 self-start ${
              unlockedA3
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {unlockedA3 ? '✅ ปลดล็อกแล้ว (หลังใช้นวัตกรรม)' : '🔒 เปิดหลังใช้นวัตกรรม'}
          </span>
        </div>

        {!unlockedA3 ? (
          <div className="rounded-2xl bg-amber-50/90 border border-amber-200 p-4 space-y-2.5">
            <p className="text-xs sm:text-sm text-amber-950 leading-relaxed">
              <strong>⏳ แบบประเมินนี้เปิดให้ทำเฉพาะหลังใช้นวัตกรรม:</strong>{' '}
              กรุณาทดลองใช้งานกิจกรรมใน Buddy Heal Jai อย่างน้อย 1 กิจกรรม (เช่น เช็กอินอารมณ์,
              ภารกิจ Mind Quest, เกมคลายเครียด หรือมุมฮีลใจ) ระบบจะปลดล็อกแบบประเมินที่ 3
              ให้อัตโนมัติทันทีค่ะ
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('mindquest')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-pink-500 hover:bg-pink-600 text-white font-display font-semibold text-xs transition"
              >
                🏅 ไปทำภารกิจ Mind Quest
              </button>
              <button
                type="button"
                onClick={() => onNavigate('mood')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 font-display font-semibold text-xs transition"
              >
                😊 ไปเช็กอินอารมณ์
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitAssessment3} className="space-y-3.5">
            <div className="rounded-2xl bg-pink-50/60 border border-pink-100 p-3 text-xs sm:text-sm text-ink">
              ระดับคะแนน: <strong>1</strong> = ไม่เห็นด้วยอย่างยิ่ง • <strong>2</strong> = ไม่เห็นด้วย •{' '}
              <strong>3</strong> = ปานกลาง/ไม่แน่ใจ • <strong>4</strong> = เห็นด้วย •{' '}
              <strong>5</strong> = เห็นด้วยอย่างยิ่ง
            </div>

            <div className="space-y-3">
              {ASSESSMENT3_QUESTIONS.map((qText, idx) => (
                <div
                  key={qText}
                  className="rounded-2xl bg-pink-50/45 p-3.5 sm:p-4 border border-pink-100 space-y-2"
                >
                  <p className="font-display font-medium text-xs sm:text-sm text-ink leading-relaxed">
                    {qText}
                  </p>
                  <div className="grid grid-cols-5 gap-1 sm:gap-2">
                    {[1, 2, 3, 4, 5].map((v) => {
                      const checked = a3Answers[idx] === v;
                      return (
                        <label
                          key={v}
                          className={`min-h-[42px] flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 px-1 sm:px-2 py-2 rounded-xl border cursor-pointer text-center min-w-0 transition ${
                            checked
                              ? 'bg-pink-50 border-pink-400 text-pink-900 font-semibold'
                              : 'bg-white border-slate-200/80 hover:border-pink-400'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`a3q_${idx}`}
                            value={v}
                            checked={checked}
                            onChange={() =>
                              setA3Answers((prev) => ({ ...prev, [idx]: v }))
                            }
                            className="accent-pink-500 w-4 h-4"
                          />
                          <span className="font-display font-bold text-xs sm:text-sm text-ink">
                            {v}
                          </span>
                          <span className="text-[10px] text-ink-muted hidden md:inline">
                            {A3_SCALE_HINTS[v - 1]}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                className="min-h-[44px] px-6 py-3 rounded-2xl bg-gradient-to-r from-[#FF8FB1] to-[#60B5FF] text-white font-display font-semibold text-sm shadow-md hover:opacity-95 transition"
              >
                💾 ส่งแบบประเมินที่ 3 (หลังใช้นวัตกรรม)
              </button>
            </div>
          </form>
        )}

        {a3 && (
          <div
            ref={a3ResultRef}
            className="rounded-3xl bg-gradient-to-br from-[#FFE8F0]/75 via-white to-[#E2F8F0]/75 p-4 sm:p-5 border border-pink-200 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-display font-bold text-pink-700 bg-white px-2.5 py-0.5 rounded-full">
                  สรุปผลแบบประเมินที่ 3
                </span>
                <h4 className="font-display font-bold text-base sm:text-lg text-ink mt-1">
                  คะแนนรวม {a3.total} / 40 (ค่าเฉลี่ย {a3.mean} / 5.00) • {a3LevelTxt}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => onCopySummary('assessment3')}
                className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-pink-50 text-pink-700 border border-pink-200 font-display font-semibold text-xs transition"
              >
                📋 คัดลอกผลแบบประเมินที่ 3
              </button>
            </div>
            <p className="text-xs text-ink-muted">บันทึกเมื่อ: {a3.dateText}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs sm:text-sm">
              {ASSESSMENT3_QUESTIONS.map((q, idx) => (
                <div
                  key={q}
                  className="bg-white/90 rounded-xl p-2.5 border border-pink-100 flex items-center justify-between gap-2"
                >
                  <span className="text-ink min-w-0">{q}</span>
                  <span className="font-display font-bold text-pink-700 bg-pink-50 px-2.5 py-0.5 rounded-lg shrink-0">
                    {a3.answers[idx]}/5
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 5. FINAL SURVEY: PREFERRED METHOD */}
      <div className="bg-white rounded-3xl p-4 sm:p-8 shadow-soft border border-sky-100 space-y-4 min-w-0">
        <div>
          <span className="text-xs font-display font-semibold text-sky-700 bg-sky-50 px-3 py-1 rounded-full">
            FINAL QUESTION • USER PREFERENCE
          </span>
          <h3 className="text-xl sm:text-2xl font-bold text-ink mt-1.5">
            ⭐ สุดท้าย: ท่านชอบวิธีการผ่อนคลายแบบไหนมากที่สุด?
          </h3>
          <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed">
            เลือกวิธีการหรือกิจกรรมในแอปที่ช่วยให้ท่านผ่อนคลายได้ตรงใจที่สุด เพื่อนำไปปรับปรุงและพัฒนาการดูแลสุขภาพจิตให้เหมาะสมยิ่งขึ้นค่ะ
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!preferredMethod) {
              onToast('⭐', 'กรุณาเลือกวิธีการผ่อนคลายที่ชอบมากที่สุด 1 ข้อก่อนนะ');
              return;
            }
            onSavePreferredMethod(preferredMethod, preferredMethodNote.trim());
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {PREFERRED_METHOD_OPTIONS.map((opt) => {
              const checked = preferredMethod === opt.label;
              return (
                <label
                  key={opt.id}
                  className={`min-h-[48px] flex items-center gap-2.5 p-3.5 rounded-2xl border cursor-pointer transition text-xs sm:text-sm font-display ${
                    checked
                      ? 'bg-sky-50 border-sky-400 text-sky-950 font-semibold ring-2 ring-sky-200'
                      : 'bg-pastelCream/45 border-slate-200 hover:border-sky-300 text-ink'
                  }`}
                >
                  <input
                    type="radio"
                    name="preferredMethodChoice"
                    value={opt.label}
                    checked={checked}
                    onChange={() => setPreferredMethod(opt.label)}
                    className="accent-sky-600 w-4 h-4 shrink-0"
                  />
                  <span className="leading-snug">{opt.label}</span>
                </label>
              );
            })}
          </div>

          <div>
            <label
              htmlFor="preferredMethodNoteInput"
              className="block text-xs font-display font-semibold text-ink mb-1"
            >
              เหตุผลหรือข้อเสนอแนะเพิ่มเติม (ไม่บังคับ)
            </label>
            <input
              id="preferredMethodNoteInput"
              type="text"
              maxLength={400}
              value={preferredMethodNote}
              onChange={(e) => setPreferredMethodNote(e.target.value)}
              placeholder="เช่น ชอบกดหายใจพุท-โธตามจังหวะ หรือชอบภาพเคลื่อนไหวคลายกล้ามเนื้อ..."
              className="w-full rounded-2xl border border-slate-200 bg-pastelCream/40 px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-sky-300"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              className="min-h-[44px] px-6 py-2.5 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-sm hover:opacity-95 transition"
            >
              💾 บันทึกวิธีการที่ชอบมากที่สุด
            </button>
            {state.preferredMethod && (
              <span className="text-xs font-display font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                ✅ บันทึกไว้แล้ว: {state.preferredMethod}
              </span>
            )}
          </div>
        </form>
      </div>

      {/* Compact Prevention + Healing Clarification */}
      <div className="rounded-2xl bg-sky-50/70 border border-sky-100 p-4 text-xs text-ink-muted leading-relaxed">
        <strong>📌 ขอบเขตการดูแล:</strong> {APP_CARE_CONCEPT.pillars[0].badge} ({APP_CARE_CONCEPT.pillars[0].title}) +{' '}
        {APP_CARE_CONCEPT.pillars[1].badge} + {APP_CARE_CONCEPT.pillars[2].badge}
      </div>
    </section>
  );
}
