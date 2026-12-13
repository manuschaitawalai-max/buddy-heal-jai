import React, { useState } from 'react';
import { STRESS_QUESTIONS, STRESS_SCALE_LABELS } from '../data/content';
import type { ViewName } from '../types/app';
import { DEFAULT_STUDENT_NAME, isDefaultPlaceholderName } from '../utils/helpers';
import { scoreTpss10, USER_NEED_OPTIONS } from '../utils/stressSegmentation';

interface StressPreTestGateProps {
  activityTitle: string;
  initialNeeds: string[];
  lockedMode?: boolean;
  isLoggedIn?: boolean;
  studentName?: string;
  studentEmail?: string;
  onOpenAuth?: () => void;
  onSavePreStress: (score: number, safety: number, answers: number[], needs: string[]) => void;
  onNavigateAssessment?: (view: ViewName) => void;
  onToast: (emoji: string, text: string) => void;
}

export function StressPreTestGate({
  activityTitle,
  initialNeeds,
  lockedMode = false,
  isLoggedIn = false,
  studentName = '',
  studentEmail = '',
  onOpenAuth,
  onSavePreStress,
  onNavigateAssessment,
  onToast,
}: StressPreTestGateProps) {
  const displayHandle = !isDefaultPlaceholderName(studentName)
    ? studentName
    : studentEmail
      ? studentEmail.split('@')[0]
      : DEFAULT_STUDENT_NAME;
  const [selectedNeeds, setSelectedNeeds] = useState<string[]>(initialNeeds);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [safetyQ, setSafetyQ] = useState<number | null>(null);

  const toggleNeed = (id: string) => {
    setSelectedNeeds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const list: number[] = [];
    for (let i = 0; i < STRESS_QUESTIONS.length; i++) {
      const val = answers[i];
      if (val === undefined) {
        onToast('📋', `กรุณาประเมินข้อที่ ${i + 1} ให้ครบก่อนเริ่มกิจกรรมค่ะ`);
        return;
      }
      list.push(val);
    }
    if (safetyQ === null) {
      onToast('📋', 'กรุณาตอบข้อคัดกรองความปลอดภัย (ข้อ 11) ก่อนนะ');
      return;
    }
    const score = scoreTpss10(list);
    onSavePreStress(score, safetyQ, list, selectedNeeds);
  };

  return (
    <section className="animate-view space-y-5 w-full min-w-0">
      <div className="rounded-3xl bg-gradient-to-br from-[#E0F4FF] via-[#FFFDF7] to-[#FFE8F0] p-5 sm:p-7 shadow-soft border border-sky-100 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-display font-semibold text-sky-800">
              {lockedMode
                ? 'PRE-TEST ประจำวัน · วันละ 1 ครั้งก่อนเข้าสู่เว็บไซต์'
                : 'PRE-TEST SCREENING · ขั้นตอนที่ 1 ก่อนทำกิจกรรม'}
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-ink mt-1">
              {lockedMode
                ? `ทำแบบประเมิน Pre-test ก่อนเข้าสู่ ${activityTitle}`
                : `คัดกรองความเครียดก่อนเข้าสู่ “${activityTitle}”`}
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed">
              {lockedMode
                ? 'กรุณาทำแบบประเมินความเครียดประจำวัน (T-PSS-10) วันละ 1 ครั้งให้ครบก่อนเข้าสู่หน้าแรกของบัดดี้ฮีลใจ เพื่อประเมินระดับความเครียด (ปกติ · ปานกลาง · สูง) และจัดกิจกรรมดูแลใจที่เหมาะสมกับคุณวันนี้ค่ะ'
                : 'เพื่อความปลอดภัยและให้ระบบแนะนำเกมหรือกิจกรรมที่เหมาะกับระดับความเครียดของคุณจริง ๆ (ระดับปกติ · ระดับปานกลาง · ระดับสูง) กรุณาทำแบบวัดความรู้สึกเครียด (T-PSS-10) ทั้ง 11 ข้อด้านล่างก่อนเริ่มกิจกรรมค่ะ'}
            </p>
          </div>
          {lockedMode ? (
            isLoggedIn ? (
              <div className="shrink-0 inline-flex flex-wrap items-center gap-2 rounded-2xl bg-white/95 border border-sky-200 px-3.5 py-2 shadow-2xs text-xs font-display max-w-full">
                <span className="font-bold text-sky-900 truncate max-w-[200px]">
                  👤 ผู้ใช้งาน: {displayHandle}
                </span>
                {studentEmail && (
                  <span className="text-ink-muted break-all text-[11px]">
                    ({studentEmail})
                  </span>
                )}
              </div>
            ) : onOpenAuth ? (
              <button
                type="button"
                onClick={onOpenAuth}
                className="shrink-0 min-h-[44px] px-4 py-2 rounded-2xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 font-display font-semibold text-xs transition whitespace-nowrap"
              >
                เข้าสู่ระบบ (@bcn.ac.th)
              </button>
            ) : null
          ) : (
            onNavigateAssessment && (
              <button
                type="button"
                onClick={() => onNavigateAssessment('assessment')}
                className="shrink-0 min-h-[44px] px-4 py-2 rounded-2xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 font-display font-semibold text-xs transition whitespace-nowrap"
              >
                ไปหน้าประเมินแบบเต็ม
              </button>
            )
          )}
        </div>

        {lockedMode && (
          <div className="rounded-2xl bg-white/90 border border-sky-100 p-4 text-xs text-sky-950 leading-relaxed space-y-1.5">
            <p className="font-display font-bold text-sky-900">
              คำชี้แจงจริยธรรมการวิจัยและการคุ้มครองข้อมูลส่วนบุคคล
            </p>
            <p>
              1. การแสดงเจตจำนงจริยธรรมการวิจัย: ข้อมูลใช้เพื่อการคัดกรองและดูแลสุขภาวะทางใจอย่างปลอดภัยโดยสมัครใจ
            </p>
            <p>
              2. ข้อมูลผู้ใช้จะถูกเก็บเป็นความลับ: ผลการประเมินจะไม่เปิดเผยตัวตนต่อบุคคลภายนอก
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 bg-white/90 rounded-3xl p-4 sm:p-6 border border-white">
          {/* User Needs Check-in */}
          <div className="space-y-2 pb-2 border-b border-slate-100">
            <p className="font-display font-bold text-sm text-ink">
              ก. วันนี้คุณต้องการให้ Buddy Heal Jai ช่วยดูแลเรื่องใดเป็นพิเศษ? (เลือกได้มากกว่า 1 ข้อ)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {USER_NEED_OPTIONS.map((opt) => {
                const active = selectedNeeds.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleNeed(opt.id)}
                    className={`min-h-[44px] px-3.5 py-2.5 rounded-2xl border text-left font-display text-xs sm:text-sm transition flex items-center gap-2 ${
                      active
                        ? 'bg-sky-50 border-sky-400 text-sky-950 font-semibold'
                        : 'bg-pastelCream/50 border-slate-200 text-ink hover:border-sky-300'
                    }`}
                  >
                    <span>{active ? '☑️' : '⬜'}</span>
                    <span className="min-w-0 break-words">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 10 T-PSS-10 Screening Questions */}
          <div className="space-y-3">
            <p className="font-display font-bold text-sm text-ink">
              ข. ประเมินความรู้สึกและความคิดของคุณในรอบ 1 เดือนที่ผ่านมา (แบบวัดความรู้สึกเครียด T-PSS-10 จำนวน 10 ข้อ)
            </p>
            {STRESS_QUESTIONS.map((qText, idx) => (
              <div
                key={qText}
                className="rounded-2xl bg-pastelCream/60 p-3.5 sm:p-4 border border-amber-100/80 space-y-2.5"
              >
                <p className="font-display font-semibold text-xs sm:text-sm text-ink leading-relaxed">
                  {qText}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {STRESS_SCALE_LABELS.map((s) => {
                    const checked = answers[idx] === s.val;
                    return (
                      <label
                        key={s.val}
                        className={`min-h-[42px] flex items-center gap-2 px-2.5 py-2 rounded-xl border cursor-pointer text-xs transition ${
                          checked
                            ? 'bg-sky-50 border-sky-400 text-sky-950 font-semibold'
                            : 'bg-white border-slate-200 hover:border-sky-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`gate_sq_${idx}`}
                          value={s.val}
                          checked={checked}
                          onChange={() =>
                            setAnswers((prev) => ({ ...prev, [idx]: s.val }))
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

          {/* Question 11 Safety */}
          <div className="rounded-2xl bg-rose-50/70 border border-rose-200 p-4 space-y-2.5">
            <label className="block font-display font-semibold text-xs sm:text-sm text-rose-950 leading-relaxed">
              11. [ข้อคัดกรองความปลอดภัย] ในรอบ 1 เดือนที่ผ่านมา มีความรู้สึกท้อแท้รุนแรง
              ไม่อยากอยู่ต่อ หรือมีความคิดทำร้ายตนเองหรือไม่?
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { val: 0, label: 'ไม่มีเลย' },
                { val: 1, label: 'มีบ้างบางวัน' },
                { val: 2, label: 'มีบ่อย / รู้สึกมากตอนนี้' },
              ].map((opt) => (
                <label
                  key={opt.val}
                  className={`min-h-[44px] flex items-center gap-2.5 px-3 py-2.5 rounded-xl border cursor-pointer text-xs sm:text-sm transition ${
                    safetyQ === opt.val
                      ? 'bg-rose-100/80 border-rose-400 font-semibold text-rose-950'
                      : 'bg-white border-rose-100 text-ink'
                  }`}
                >
                  <input
                    type="radio"
                    name="gate_safetyQ"
                    value={opt.val}
                    checked={safetyQ === opt.val}
                    onChange={() => setSafetyQ(opt.val)}
                    className="accent-rose-500 w-4 h-4 shrink-0"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-ink-muted leading-relaxed">
              🔒 ผลคัดกรองของคุณจะเก็บเป็นความลับเฉพาะบัญชีของคุณเท่านั้น ใช้เพื่อจัดกิจกรรมที่เหมาะสมและเปรียบเทียบผล Pre vs Post
            </p>
            <button
              type="submit"
              className="w-full sm:w-auto min-h-[46px] px-6 py-3 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-md hover:opacity-95 transition shrink-0"
            >
              {lockedMode
                ? '✅ บันทึก Pre-test & เข้าสู่หน้าแรก Buddy Heal Jai'
                : '✅ บันทึก Pre-test & รับคำแนะนำเฉพาะคุณ'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
