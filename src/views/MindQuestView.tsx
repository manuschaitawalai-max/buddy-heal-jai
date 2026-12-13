import { useEffect, useRef, useState } from 'react';
import { MuscleRelaxationAnimation } from '../components/MuscleRelaxationAnimation';
import { StressPreTestGate } from '../components/StressPreTestGate';
import {
  MQ1_DAILY_SETS,
  MQ3_DAILY_SETS,
  MQ4_DAILY_SETS,
  MQ5_DAILY_SETS,
  MQ6_DAILY_PROMPTS,
} from '../data/content';
import type { AppState, ViewName } from '../types/app';
import { soundEngine } from '../utils/audio';
import {
  formatThaiDate,
  formatThaiDateFromKey,
  get21DayStats,
  getDailyRotationIndex,
  getUnlockedStage,
  getWeeklyQuestStats,
  hasCompletedToday21Day,
  is21DayCycleComplete,
} from '../utils/helpers';
import {
  getPersonalizedPlan,
  MIND_QUEST_GAMES_META,
  STRESS_TIER_META,
} from '../utils/stressSegmentation';

interface MindQuestViewProps {
  state: AppState;
  onSavePreStress: (score: number, safety: number, answers: number[], needs: string[]) => void;
  onNavigate: (view: ViewName) => void;
  onCompleteMqGame: (
    gameNum: number,
    bonusPoints: number,
    reason: string,
    extra?: { proudText?: string; selfCare?: string }
  ) => void;
  onIncrementPuthoCycle: (manual: boolean) => void;
  onResetPuthoCount: () => void;
  onResetMindQuest: () => void;
  onSelect21Day: (day: number) => void;
  onComplete21Day: (day: number) => void;
  onSkip21Day: (day: number) => void;
  onResetMonthly21Day: () => void;
  onCopySummary: (type: 'assessment') => void;
  onToast: (emoji: string, text: string) => void;
}

const GAME_TITLES: Record<number, string> = {
  1: 'ด่าน 1 • เกมที่ 1: จับสัญญาณความเครียด',
  2: 'ด่าน 1 • เกมที่ 2: พุทโธพิชิตความเครียด (4 วิ/รอบ)',
  3: 'ด่าน 2 • เกมที่ 3: เลือกทางรอด',
  4: 'ด่าน 2 • เกมที่ 4: เปิดหีบพลังใจ (I Have, I Am, I Can)',
  5: 'ด่าน 3 • เกมที่ 5: คลายล็อกกล้ามเนื้อ',
  6: 'ด่าน 3 • เกมที่ 6: เติมพลังใจให้ตัวเอง',
};

export function MindQuestView({
  state,
  onSavePreStress,
  onNavigate,
  onCompleteMqGame,
  onIncrementPuthoCycle,
  onResetPuthoCount,
  onResetMindQuest,
  onSelect21Day,
  onComplete21Day,
  onSkip21Day,
  onResetMonthly21Day,
  onCopySummary,
  onToast,
}: MindQuestViewProps) {
  const preRecord = state.stressPre;
  const activeTier = preRecord ? preRecord.tier : 'normal';
  const plan = getPersonalizedPlan(activeTier, state.userNeeds);
  const tierMeta = STRESS_TIER_META[activeTier];

  const [activeGame, setActiveGame] = useState<number>(() => {
    const unlocked = getUnlockedStage(state.mindQuest.completedGames);
    const canPlay = (g: number) => (g <= 2 ? true : g <= 4 ? unlocked >= 2 : unlocked >= 3);
    const preferred = state.mindQuest.activeGame;
    if (preferred && canPlay(preferred)) return preferred;
    const rec = plan.recommendedMqGames.find((g) => canPlay(g));
    return rec || 1;
  });

  // Daily rotation offset
  const hasAnyProgress =
    state.mindQuest.completedGames.length > 0 || (state.points || 0) > 0;
  const rotationOffset = getDailyRotationIndex() + (hasAnyProgress ? 1 : 0);

  const mq1Set = MQ1_DAILY_SETS[rotationOffset % MQ1_DAILY_SETS.length];
  const mq3Set = MQ3_DAILY_SETS[rotationOffset % MQ3_DAILY_SETS.length];
  const mq4Set = MQ4_DAILY_SETS[rotationOffset % MQ4_DAILY_SETS.length];
  const mq5Set = MQ5_DAILY_SETS[rotationOffset % MQ5_DAILY_SETS.length];
  const mq6Prompt = MQ6_DAILY_PROMPTS[rotationOffset % MQ6_DAILY_PROMPTS.length];

  // Game 1 state
  const [mq1Selected, setMq1Selected] = useState<number[]>([]);
  const [mq1Feedback, setMq1Feedback] = useState<string | null>(null);

  // Game 2 (Putho 4s Orb — explicit Inhale/Exhale press buttons)
  const [puthoRunning, setPuthoRunning] = useState(false);
  const [puthoPhase, setPuthoPhase] = useState<'inhale' | 'exhale'>('inhale');
  const [puthoCount, setPuthoCount] = useState(4);
  const [inhaleDoneThisCycle, setInhaleDoneThisCycle] = useState(false);
  const [puthoPrompt, setPuthoPrompt] = useState('กดปุ่ม “หายใจเข้า (พุท)” เพื่อเริ่มนับถอยหลัง 4 วินาที');
  const puthoPhaseRef = useRef<'inhale' | 'exhale'>('inhale');
  const puthoCountRef = useRef(4);
  const inhaleDoneRef = useRef(false);

  // Game 3 state
  const [mq3Selections, setMq3Selections] = useState<Record<number, number>>({});
  const [mq3Feedback, setMq3Feedback] = useState<{
    goodCount: number;
    lines: { ok: boolean; text: string }[];
  } | null>(null);

  // Game 4 state
  const [mq4Selected, setMq4Selected] = useState<{
    have: string | null;
    am: string | null;
    can: string | null;
  }>({
    have: null,
    am: null,
    can: null,
  });
  const [mq4Feedback, setMq4Feedback] = useState<{
    have: string;
    am: string;
    can: string;
  } | null>(null);

  // Game 5 state
  const [mq5StepIdx, setMq5StepIdx] = useState(0);
  const [mq5TimerSec, setMq5TimerSec] = useState(15);
  const [mq5Running, setMq5Running] = useState(false);
  const [mq5Done, setMq5Done] = useState(false);

  // Game 6 state
  const [proudText, setProudText] = useState(state.mindQuest.lastProudText || '');
  const [selfCare, setSelfCare] = useState(
    state.mindQuest.lastSelfCare || 'เข้านอนเร็วขึ้นและปิดหน้าจอก่อนนอน 30 นาที'
  );
  const [mq6Feedback, setMq6Feedback] = useState<{
    proud: string;
    selfCare: string;
  } | null>(null);

  const stageBoxRef = useRef<HTMLDivElement>(null);
  const challenge21Ref = useRef<HTMLDivElement>(null);
  const [showMonthlyResetConfirm, setShowMonthlyResetConfirm] = useState(false);

  const unlockedStage = getUnlockedStage(state.mindQuest.completedGames);
  const isGameUnlocked = (g: number) => {
    if (g <= 2) return true;
    if (g <= 4) return unlockedStage >= 2;
    return unlockedStage >= 3;
  };

  useEffect(() => {
    if (!isGameUnlocked(activeGame)) {
      setActiveGame(1);
    }
  }, [activeGame, unlockedStage]);

  // Putho interval effect (counts down 4 -> 3 -> 2 -> 1 per explicit press, then stops)
  useEffect(() => {
    if (!puthoRunning) return;
    const id = window.setInterval(() => {
      if (puthoCountRef.current > 1) {
        puthoCountRef.current -= 1;
        setPuthoCount(puthoCountRef.current);
      } else {
        setPuthoRunning(false);
        setPuthoCount(0);
        if (puthoPhaseRef.current === 'inhale') {
          inhaleDoneRef.current = true;
          setInhaleDoneThisCycle(true);
          setPuthoPrompt('ครบ 4 วิ แล้ว — กดปุ่ม “หายใจออก (โธ)” ต่อเลยค่ะ');
          soundEngine.playTone(state.soundEnabled, 440, 'sine', 0.22, 0.06);
        } else {
          if (inhaleDoneRef.current) {
            onIncrementPuthoCycle(false);
            inhaleDoneRef.current = false;
            setInhaleDoneThisCycle(false);
            setPuthoPrompt('✅ ครบ 1 รอบ พุท–โธ แล้ว! กด “หายใจเข้า (พุท)” เพื่อเริ่มรอบถัดไป');
          } else {
            setPuthoPrompt('หายใจออกครบ 4 วิ แล้ว — กด “หายใจเข้า (พุท)” แล้วตามด้วย “หายใจออก (โธ)” เพื่อนับ 1 รอบค่ะ');
          }
          soundEngine.playTone(state.soundEnabled, 330, 'sine', 0.25, 0.06);
        }
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [puthoRunning, onIncrementPuthoCycle, state.soundEnabled]);

  // Game 5 timer interval
  useEffect(() => {
    if (!mq5Running) return;
    const id = window.setInterval(() => {
      setMq5TimerSec((prev) => {
        if (prev <= 1) {
          setMq5Running(false);
          soundEngine.playTone(state.soundEnabled, 580, 'sine', 0.2);
          onToast('💪', 'ครบเวลาท่านี้แล้ว กดขั้นตอนถัดไปได้เลย');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [mq5Running, state.soundEnabled, onToast]);

  // Pre-test Screening Gate
  if (!preRecord) {
    return (
      <StressPreTestGate
        activityTitle="Mind Quest 3 ด่าน & ชาเลนจ์ 21 วัน"
        initialNeeds={state.userNeeds}
        onSavePreStress={(score, safety, answers, needs) => {
          onSavePreStress(score, safety, answers, needs);
        }}
        onNavigateAssessment={onNavigate}
        onToast={onToast}
      />
    );
  }

  const openGame = (gameNum: number) => {
    if (!isGameUnlocked(gameNum)) {
      const msg =
        unlockedStage < 2
          ? 'ต้องเล่นผ่านด่านที่ 1 (เกมที่ 1 และ 2) ก่อนจึงจะปลดล็อกด่านอื่นค่ะ'
          : 'ต้องเล่นผ่านด่านที่ 2 (เกมที่ 3 และ 4) ก่อนจึงจะปลดล็อกด่านที่ 3 ค่ะ';
      onToast('🔒', msg);
      return;
    }
    if (gameNum !== 2) setPuthoRunning(false);
    setActiveGame(gameNum);
  };

  const startMission = () => {
    const nextRecommended =
      plan.recommendedMqGames.find(
        (g) => isGameUnlocked(g) && !state.mindQuest.completedGames.includes(g)
      ) ||
      [1, 2, 3, 4, 5, 6].find(
        (g) => isGameUnlocked(g) && !state.mindQuest.completedGames.includes(g)
      ) ||
      plan.recommendedMqGames.find((g) => isGameUnlocked(g)) ||
      1;
    openGame(nextRecommended);
    stageBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleResetAll = () => {
    setPuthoRunning(false);
    setMq5Running(false);
    setMq1Selected([]);
    setMq1Feedback(null);
    setMq3Selections({});
    setMq3Feedback(null);
    setMq4Selected({ have: null, am: null, can: null });
    setMq4Feedback(null);
    setMq5StepIdx(0);
    setMq5TimerSec(15);
    setMq5Done(false);
    setMq6Feedback(null);
    setProudText('');
    setActiveGame(plan.recommendedMqGames.find((g) => g <= 2) || 1);
    onResetMindQuest();
  };

  const startPuthoPhase = (phase: 'inhale' | 'exhale') => {
    puthoPhaseRef.current = phase;
    puthoCountRef.current = 4;
    setPuthoPhase(phase);
    setPuthoCount(4);
    setPuthoRunning(true);
    if (phase === 'inhale') {
      setPuthoPrompt('กำลังหายใจเข้าช้า ๆ พร้อมภาวนา “พุท”...');
      soundEngine.playTone(state.soundEnabled, 396, 'sine', 0.25, 0.05);
    } else {
      setPuthoPrompt('กำลังหายใจออกช้า ๆ พร้อมภาวนา “โธ”...');
      soundEngine.playTone(state.soundEnabled, 330, 'sine', 0.25, 0.05);
    }
  };

  const handleCheckGame1 = () => {
    if (mq1Selected.length === 0) {
      onToast('🎯', 'เลือกสัญญาณความเครียดอย่างน้อย 1 ข้อก่อนนะ');
      return;
    }
    const correctCount = mq1Selected.filter((idx) => mq1Set.choices[idx]?.stress).length;
    if (correctCount >= 1) {
      setMq1Feedback(`✅ ยอดเยี่ยม! จับสัญญาณความเครียดได้ ${correctCount} ข้อ: ${mq1Set.explain}`);
      onCompleteMqGame(1, 20, 'จับสัญญาณความเครียด');
    } else {
      setMq1Feedback(
        '💡 ข้อสังเกต: ตัวเลือกที่เลือกเป็นสัญญาณของความผ่อนคลาย ลองเลือกอาการตึงเครียดทางกาย อารมณ์ หรือความคิดดูอีกครั้งนะ'
      );
    }
  };

  const handleEvaluateGame3 = () => {
    if (Object.keys(mq3Selections).length < mq3Set.length) {
      onToast('🧭', 'กรุณาเลือกทางออกให้ครบทั้ง 3 สถานการณ์ก่อนนะ');
      return;
    }
    let goodCount = 0;
    const lines = mq3Set.map((sc, idx) => {
      const chosen = sc.options[mq3Selections[idx]];
      if (chosen.good) goodCount += 1;
      return {
        ok: chosen.good,
        text: `สถานการณ์ ${idx + 1}: ${chosen.good ? '✅' : '💡'} ${chosen.why}`,
      };
    });
    setMq3Feedback({ goodCount, lines });
    if (goodCount >= 2) {
      onCompleteMqGame(3, 25, 'เลือกทางรอด');
    }
  };

  const handleOpenChest = () => {
    if (!mq4Selected.have || !mq4Selected.am || !mq4Selected.can) {
      onToast('🎁', 'กรุณาเลือกพลังใจให้ครบทั้ง 3 ช่อง (I Have, I Am, I Can)');
      return;
    }
    setMq4Feedback({
      have: mq4Selected.have,
      am: mq4Selected.am,
      can: mq4Selected.can,
    });
    onCompleteMqGame(4, 25, 'เปิดหีบพลังใจ');
  };

  const handleStep5Next = () => {
    setMq5Running(false);
    if (mq5StepIdx < mq5Set.steps.length - 1) {
      setMq5StepIdx((i) => i + 1);
      setMq5TimerSec(15);
    } else {
      setMq5Done(true);
      onCompleteMqGame(5, 25, 'คลายล็อกกล้ามเนื้อ');
    }
  };

  const handleSubmitGame6 = () => {
    const trimmed = proudText.trim();
    if (!trimmed) {
      onToast('🌟', 'เขียนสิ่งที่ภูมิใจในตัวเองสั้น ๆ ก่อนนะ');
      return;
    }
    setMq6Feedback({ proud: trimmed, selfCare });
    onCompleteMqGame(6, 30, 'เติมพลังใจให้ตัวเอง', {
      proudText: trimmed,
      selfCare,
    });
  };

  const activeGameMeta =
    MIND_QUEST_GAMES_META.find((m) => m.gameNum === activeGame) || MIND_QUEST_GAMES_META[0];
  const completedGamesCount = state.mindQuest.completedGames.length;
  const mqPercent = Math.round((completedGamesCount / 6) * 100);
  const { completedCount, skippedCount, daysStatus } = get21DayStats(state.challenge21);
  const { completedWeeks, completedWeeksCount, currentWeek, currentWeekDone, maxAllowedDay } =
    getWeeklyQuestStats(state.challenge21);
  const doneToday = hasCompletedToday21Day(state.challenge21);
  const cycleComplete = is21DayCycleComplete(state.challenge21);
  const selectedDay = state.challenge21.selectedDay || 1;
  const c21Pct = Math.min(100, Math.round((completedCount / 21) * 100));
  const selectedDayInfo = daysStatus[selectedDay];
  const isSelectedFutureLocked = selectedDay > maxAllowedDay;

  const renderPostTestBanner = () => (
    <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div className="text-xs text-sky-950 min-w-0">
        <strong>📈 วัดผลหลังทำกิจกรรม (Post-test):</strong>{' '}
        ทำกิจกรรมผ่อนคลายเรียบร้อยแล้ว ลองประเมิน Post-test เพื่อดูเปรียบเทียบความเครียด Before &amp; After
      </div>
      <button
        type="button"
        onClick={() => onNavigate('assessment')}
        className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-xs transition"
      >
        📊 ทำ Post-test &amp; ดูผล Before/After
      </button>
    </div>
  );

  return (
    <section className="animate-view space-y-6 w-full min-w-0">
      {/* Mind Quest Banner & Overall Progress */}
      <div className="rounded-3xl bg-gradient-to-br from-[#E0F4FF] via-[#E2F8F0] to-[#FFE8F0] p-4 sm:p-8 shadow-soft border border-white space-y-4 w-full min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="min-w-0 flex-1 space-y-1">
            <span className="inline-block text-xs font-display font-bold text-sky-700 bg-white/85 px-3 py-1 rounded-full">
              MIND QUEST • 21-DAY CHALLENGE
            </span>
            <h2 className="text-xl sm:text-3xl font-bold text-ink mt-1.5 break-words">
              Mind Quest: ภารกิจ 6 เกมเพื่อสุขภาพจิตนักศึกษาพยาบาล
            </h2>
            <p className="text-xs sm:text-sm text-ink-muted mt-1 leading-relaxed">
              ระบุระดับความเครียด ช่วงอายุ และวัตถุประสงค์ชัดเจนทั้ง 6 เกม พร้อมระบบติดตามภารกิจ 21 วัน
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={startMission}
              className="min-h-[42px] px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-md hover:opacity-95 transition"
            >
              🚀 เริ่มภารกิจแนะนำของคุณ
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              className="min-h-[42px] px-4 py-2.5 rounded-2xl bg-white/90 hover:bg-white text-ink border border-slate-200 font-display font-medium text-xs sm:text-sm transition"
            >
              🔄 เริ่มใหม่ทั้งหมด
            </button>
          </div>
        </div>

        {/* Personalized Guidance Strip */}
        <div
          className={`rounded-2xl bg-white/95 p-4 border-2 space-y-2 ${tierMeta.cardBorder}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`text-xs font-display font-bold px-3 py-1 rounded-full border ${tierMeta.badgeClass}`}
            >
              ผล Pre-test ของคุณ: {tierMeta.badgeText} ({preRecord.score}/40)
            </span>
            <span className="text-xs font-display font-semibold text-sky-800">
              ⭐ เกมแนะนำอัตโนมัติ: เกมที่ {plan.recommendedMqGames.join(', ')}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-ink leading-relaxed">
            {activeTier === 'high'
              ? '🤍 ความเครียดของคุณอยู่ในระดับสูง ระบบแนะนำเฉพาะกิจกรรมอ่อนโยนที่ไม่กดดัน (เกม 2 หายใจ พุท-โธ, เกม 5 คลายกล้ามเนื้อ, เกม 4 เปิดหีบพลังใจ) และไม่ใช้เกมแทนการดูแลจากผู้เชี่ยวชาญ'
              : activeTier === 'moderate'
                ? '🌿 ระบบจัดเกมลดความตึงเครียดทางกายและปรับมุมมองให้คุณเป็นอันดับแรก (เกม 2 หายใจ, เกม 5 คลายกล้ามเนื้อ, เกม 3 เลือกทางรอด, เกม 6 เติมพลังใจ)'
                : '🏅 ความเครียดอยู่ในระดับปกติ ระบบแนะนำเส้นทางเสริมภูมิคุ้มกันทางใจ (Prevention) ด้วยเกมที่ 1, 3, 4 และ 6 ค่ะ'}
          </p>
          {activeTier === 'high' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigate('assessment')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-display font-semibold text-xs transition"
              >
                🆘 ติดต่อหน่วยให้คำปรึกษา (BCNB) / อาจารย์ที่ปรึกษา
              </button>
              <a
                href="tel:1323"
                className="min-h-[38px] inline-flex items-center px-3.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-300 font-display font-bold text-xs"
              >
                📞 สายด่วน 1323
              </a>
            </div>
          )}
        </div>

        <div className="bg-white/85 backdrop-blur-xs rounded-2xl p-4 border border-white space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-display">
            <span className="min-w-0">
              ภารกิจ Mind Quest วันนี้ (เล่นได้ทุกวัน):{' '}
              <strong className="text-sky-700">{completedGamesCount}</strong> / 6 เกม (
              <span>{mqPercent}%</span>) •{' '}
              <strong className="text-emerald-700">{formatThaiDate(new Date())}</strong>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold">
                รายสัปดาห์: {completedWeeksCount} / 3 สัปดาห์
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 font-bold">
                ชาเลนจ์: {completedCount} / 21 วัน
              </span>
              <span>
                คะแนน: <strong className="text-pink-600">{state.mindQuest.score}</strong>
              </span>
            </div>
          </div>
          <div className="w-full h-3.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#60B5FF] via-[#5CC9A7] to-[#FF8FB1] transition-all duration-500"
              style={{ width: `${mqPercent}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted pt-1">
            <span className="min-w-0">
              🗓️ เงื่อนไขรายสัปดาห์ (<strong>{completedWeeksCount}/3 สัปดาห์</strong>): บังคับเล่นอย่างน้อยสัปดาห์ละ 1 ครั้ง ทั้ง 3 สัปดาห์ (แต่เข้าเล่นได้ทุกวันค่ะ)
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 2, 3].map((wk) => {
                const doneWk = completedWeeks.includes(wk);
                return (
                  <span
                    key={wk}
                    className={`px-2 py-0.5 rounded-full font-display font-bold text-[11px] border ${
                      doneWk
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : wk === currentWeek
                          ? 'bg-sky-50 text-sky-800 border-sky-300'
                          : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    {doneWk ? `✅ สัปดาห์ ${wk}` : `สัปดาห์ ${wk}`}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* 3 Stages Selector Cards with Explicit Metadata for All 6 Games */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {([
          {
            stage: 1 as const,
            badge: 'ด่านที่ 1 • ปลดล็อกแล้ว',
            icon: '🕊️',
            title: 'Calm Mind – สงบใจ',
            desc: 'รู้เท่าทันสัญญาณความเครียดและฝึกสติกำหนดลมหายใจ',
            borderCls: 'border-sky-200',
            badgeCls: 'text-sky-700 bg-sky-50',
            itemBg: 'border-sky-100 bg-sky-50/45 hover:bg-sky-100/60',
            textAccent: 'text-sky-700',
            unlocked: true,
          },
          {
            stage: 2 as const,
            badge: unlockedStage >= 2 ? 'ด่านที่ 2 • ปลดล็อกแล้ว' : 'ด่านที่ 2 • ต้องผ่านด่าน 1 ก่อน',
            icon: unlockedStage >= 2 ? '💪' : '🔒',
            title: 'Strong Mind – เข้มแข็งจากภายใน',
            desc: 'แก้ไขปัญหาและเสริมสร้างความยืดหยุ่น (I Have, I Am, I Can)',
            borderCls: unlockedStage >= 2 ? 'border-pink-200' : 'border-slate-200',
            badgeCls: unlockedStage >= 2 ? 'text-pink-700 bg-pink-50' : 'text-slate-600 bg-slate-100',
            itemBg: 'border-pink-100 bg-pink-50/40 hover:bg-pink-100/60',
            textAccent: 'text-pink-700',
            unlocked: unlockedStage >= 2,
          },
          {
            stage: 3 as const,
            badge:
              unlockedStage >= 3
                ? 'ด่านที่ 3 • ปลดล็อกแล้ว'
                : unlockedStage >= 2
                  ? 'ด่านที่ 3 • ต้องผ่านด่าน 2 ก่อน'
                  : 'ด่านที่ 3 • ต้องผ่านด่าน 1 และ 2 ก่อน',
            icon: unlockedStage >= 3 ? '🌈' : '🔒',
            title: 'Happy Mind – เติมพลังใจ',
            desc: 'ผ่อนคลายกล้ามเนื้อและเห็นคุณค่าความภาคภูมิใจในตนเอง',
            borderCls: unlockedStage >= 3 ? 'border-emerald-200' : 'border-slate-200',
            badgeCls:
              unlockedStage >= 3 ? 'text-emerald-700 bg-emerald-50' : 'text-slate-600 bg-slate-100',
            itemBg: 'border-emerald-100 bg-emerald-50/40 hover:bg-emerald-100/60',
            textAccent: 'text-emerald-700',
            unlocked: unlockedStage >= 3,
          },
        ] as const).map((stg) => {
          const stageGames = MIND_QUEST_GAMES_META.filter((m) => m.stage === stg.stage);
          return (
            <div
              key={stg.stage}
              className={`bg-white rounded-3xl p-5 shadow-card border-2 space-y-3 min-w-0 ${stg.borderCls}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-display font-bold px-3 py-1 rounded-full leading-snug min-w-0 ${stg.badgeCls}`}>
                  {stg.badge}
                </span>
                <span className="text-xl shrink-0">{stg.icon}</span>
              </div>
              <h3 className="font-display font-bold text-lg text-ink">{stg.title}</h3>
              <p className="text-xs text-ink-muted">{stg.desc}</p>
              <div className="space-y-2.5 pt-1">
                {stageGames.map((meta) => {
                  const done = state.mindQuest.completedGames.includes(meta.gameNum);
                  const unlocked = isGameUnlocked(meta.gameNum);
                  const isRec = plan.recommendedMqGames.includes(meta.gameNum);
                  return (
                    <button
                      key={meta.gameNum}
                      type="button"
                      onClick={() => openGame(meta.gameNum)}
                      className={`block w-full min-w-0 p-3.5 rounded-2xl border text-left space-y-1.5 transition ${
                        unlocked ? stg.itemBg : 'border-slate-100 bg-slate-50 opacity-80'
                      } ${activeGame === meta.gameNum ? 'ring-2 ring-sky-400' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <div className="font-display font-bold text-xs sm:text-sm text-ink min-w-0 break-words">
                          {isRec ? '⭐ ' : ''}
                          {meta.title}
                        </div>
                        <span
                          className={`text-[11px] font-display font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                            done
                              ? 'bg-emerald-100 text-emerald-700'
                              : unlocked
                                ? `bg-white ${stg.textAccent}`
                                : 'bg-white text-slate-500'
                          }`}
                        >
                          {done ? '✅ ผ่าน' : unlocked ? 'เล่น' : 'ล็อก'}
                        </span>
                      </div>
                      <div className="text-[11px] text-ink-muted space-y-0.5 leading-snug">
                        <p>
                          <strong>เหมาะกับระดับ:</strong> {meta.suitableTierText} ({meta.duration})
                        </p>
                        <p>
                          <strong>กลุ่มอายุ:</strong> {meta.targetAge}
                        </p>
                        <p>
                          <strong>วัตถุประสงค์:</strong> {meta.objective}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Active Mind Quest Game Stage Container */}
      <div
        ref={stageBoxRef}
        className="bg-white rounded-3xl p-4 sm:p-8 shadow-soft border border-sky-100 space-y-5 w-full min-w-0"
      >
        <div className="space-y-2 border-b border-slate-100 pb-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <span className="text-xs font-display font-bold text-pink-600 bg-pink-50 px-3 py-1 rounded-full inline-block leading-snug">
                {GAME_TITLES[activeGame] || `เกมที่ ${activeGame}`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openGame(activeGame > 1 ? activeGame - 1 : 1)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-ink font-display text-xs font-semibold transition"
              >
                ⬅️ ย้อนกลับ
              </button>
              <button
                type="button"
                onClick={() => openGame(activeGame < 6 ? activeGame + 1 : 1)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display text-xs font-semibold transition"
              >
                เล่นต่อ ➡️
              </button>
              <button
                type="button"
                onClick={() => {
                  challenge21Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  onToast('📅', `ภารกิจต่อเนื่อง ${completedCount}/21 วัน • เลือกทำวันไหนก่อนหรือกดข้ามวันได้`);
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-display text-xs font-semibold transition"
              >
                🏆 ชาเลนจ์ 21 วัน
              </button>
            </div>
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            <strong>เหมาะกับ:</strong> {activeGameMeta.suitableTierText} •{' '}
            <strong>ช่วงอายุ:</strong> {activeGameMeta.targetAge} •{' '}
            <strong>วัตถุประสงค์:</strong> {activeGameMeta.objective}
          </p>
        </div>

        {/* Game 1 */}
        {activeGame === 1 && (
          <div className="space-y-4">
            <h3 className="font-display font-bold text-xl text-ink">
              🎯 เกมที่ 1: จับสัญญาณความเครียด (~2 นาที)
            </h3>
            <p className="text-sm text-ink-muted">{mq1Set.prompt}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {mq1Set.choices.map((c, idx) => {
                const selected = mq1Selected.includes(idx);
                return (
                  <button
                    key={c.text}
                    type="button"
                    onClick={() =>
                      setMq1Selected((prev) =>
                        prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                      )
                    }
                    className={`min-h-[46px] p-3.5 rounded-2xl border-2 text-left text-sm font-display transition ${
                      selected
                        ? 'border-sky-400 bg-sky-50 font-semibold'
                        : 'border-slate-100 bg-pastelCream/50 hover:bg-sky-50'
                    }`}
                  >
                    {selected ? '☑️' : '⬜'} {c.text}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleCheckGame1}
                className="min-h-[42px] px-6 py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-sm"
              >
                ตรวจคำตอบ &amp; รับเหรียญ
              </button>
              <button
                type="button"
                onClick={() => {
                  setMq1Selected([]);
                  setMq1Feedback(null);
                }}
                className="min-h-[42px] px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-ink font-display text-xs font-semibold"
              >
                เริ่มใหม่
              </button>
            </div>
            {mq1Feedback && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-950 leading-relaxed">
                  {mq1Feedback}
                </div>
                {renderPostTestBanner()}
              </div>
            )}
          </div>
        )}

        {/* Game 2 */}
        {activeGame === 2 && (
          <div className="space-y-4 text-center">
            <h3 className="font-display font-bold text-xl text-ink">
              🪷 เกมที่ 2: พุทโธพิชิตความเครียด (~3 นาที)
            </h3>
            <p className="text-sm text-ink-muted max-w-xl mx-auto">
              กดปุ่ม <strong>“หายใจเข้า (พุท)”</strong> เพื่อนับถอยหลัง 4–3–2–1 จากนั้นกดปุ่ม{' '}
              <strong>“หายใจออก (โธ)”</strong> นับถอยหลัง 4–3–2–1 ต่อเนื่องให้ครบอย่างน้อย 5 รอบ
            </p>
            <div className="h-56 flex items-center justify-center">
              <div className="w-48 h-48 rounded-full border-2 border-dashed border-emerald-200 flex items-center justify-center">
                <div
                  className="w-28 h-28 rounded-full bg-gradient-to-br from-[#5CC9A7] to-[#60B5FF] text-white shadow-lg flex flex-col items-center justify-center p-2 transition-transform duration-1000 ease-in-out"
                  style={{
                    transform: !puthoRunning
                      ? inhaleDoneThisCycle
                        ? 'scale(1.18)'
                        : 'scale(1)'
                      : puthoPhase === 'inhale'
                        ? 'scale(1.26)'
                        : 'scale(0.92)',
                  }}
                >
                  <span className="font-display font-bold text-xl">
                    {puthoRunning ? (puthoPhase === 'inhale' ? 'พุท' : 'โธ') : inhaleDoneThisCycle ? 'เตรียม โธ' : 'พุท - โธ'}
                  </span>
                  <span className="font-display font-bold text-2xl leading-tight my-0.5">
                    {puthoRunning ? puthoCount : '4'}
                  </span>
                  <span className="text-[11px]">
                    {!puthoRunning
                      ? inhaleDoneThisCycle
                        ? 'กดหายใจออก (โธ)'
                        : 'กดปุ่มด้านล่าง'
                      : puthoPhase === 'inhale'
                        ? 'หายใจเข้าช้า ๆ (4 วิ)'
                        : 'หายใจออกช้า ๆ (4 วิ)'}
                  </span>
                </div>
              </div>
            </div>
            <p className="text-xs sm:text-sm font-display font-semibold text-sky-800 bg-sky-50 border border-sky-200 rounded-2xl px-4 py-2 inline-block max-w-full">
              {puthoPrompt}
            </p>
            <p className="text-sm font-display">
              จำนวนรอบที่ฝึกสำเร็จ:{' '}
              <strong className="text-emerald-600 text-lg">{state.mindQuest.puthoCycles}</strong> / 5 รอบขั้นต่ำ
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => startPuthoPhase('inhale')}
                disabled={puthoRunning && puthoPhase === 'inhale'}
                className="min-h-[46px] px-6 py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-sm shadow-sm transition disabled:opacity-70"
              >
                🌬️ หายใจเข้า (พุท • 4 วิ)
              </button>
              <button
                type="button"
                onClick={() => startPuthoPhase('exhale')}
                disabled={puthoRunning && puthoPhase === 'exhale'}
                className="min-h-[46px] px-6 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-display font-semibold text-sm shadow-sm transition disabled:opacity-70"
              >
                😮‍💨 หายใจออก (โธ • 4 วิ)
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {puthoRunning && (
                <button
                  type="button"
                  onClick={() => setPuthoRunning(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-900 font-display text-xs font-semibold"
                >
                  ⏸️ หยุดชั่วคราว
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setPuthoRunning(false);
                  inhaleDoneRef.current = false;
                  setInhaleDoneThisCycle(false);
                  setPuthoCount(4);
                  setPuthoPhase('inhale');
                  setPuthoPrompt('กดปุ่ม “หายใจเข้า (พุท)” เพื่อเริ่มนับถอยหลัง 4 วินาที');
                  onResetPuthoCount();
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-ink font-display text-xs font-semibold"
              >
                🔄 เริ่มใหม่
              </button>
            </div>
            {state.mindQuest.puthoCycles >= 5 && (
              <div className="space-y-3 text-left max-w-2xl mx-auto">
                <div className="rounded-2xl bg-sky-50 border border-sky-200 p-4 text-sm text-sky-950 text-center">
                  <strong>🪷 ผ่านภารกิจพุทโธพิชิตความเครียดแล้ว ({state.mindQuest.puthoCycles} รอบ)!</strong>{' '}
                  {unlockedStage >= 2
                    ? 'ปลดล็อกด่านที่ 2: Strong Mind เรียบร้อยค่ะ'
                    : 'เล่นเกมที่ 1: จับสัญญาณความเครียด ให้ผ่านด้วยเพื่อปลดล็อกด่านที่ 2 นะคะ'}
                </div>
                {renderPostTestBanner()}
              </div>
            )}
          </div>
        )}

        {/* Game 3 */}
        {activeGame === 3 && (
          <div className="space-y-4">
            <h3 className="font-display font-bold text-xl text-ink">
              🧭 เกมที่ 3: เลือกทางรอด (~3 นาที)
            </h3>
            <p className="text-sm text-ink-muted">
              เลือกทางออกที่เหมาะสมใน 3 สถานการณ์ประจำวันของนักศึกษาพยาบาล
            </p>
            <div className="space-y-4">
              {mq3Set.map((sc, sIdx) => (
                <div
                  key={sc.q}
                  className="rounded-2xl bg-pastelCream/60 p-4 border border-amber-100 space-y-2"
                >
                  <p className="font-display font-bold text-sm text-ink">{sc.q}</p>
                  {sc.options.map((opt, oIdx) => {
                    const selected = mq3Selections[sIdx] === oIdx;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setMq3Selections((prev) => ({ ...prev, [sIdx]: oIdx }))}
                        className={`w-full min-h-[44px] p-3 rounded-xl border text-left text-xs sm:text-sm transition ${
                          selected
                            ? 'ring-2 ring-sky-400 bg-sky-50 font-semibold border-sky-300'
                            : 'border-slate-200 bg-white hover:bg-sky-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleEvaluateGame3}
                className="min-h-[42px] px-6 py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-sm"
              >
                ยืนยันทางเลือก &amp; ดูเหตุผล
              </button>
              <button
                type="button"
                onClick={() => {
                  setMq3Selections({});
                  setMq3Feedback(null);
                }}
                className="min-h-[42px] px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-ink font-display text-xs font-semibold"
              >
                เริ่มใหม่
              </button>
            </div>
            {mq3Feedback && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-950 leading-relaxed space-y-1">
                  <strong>
                    🧭 ผลการเลือกทางรอด ({mq3Feedback.goodCount}/{mq3Set.length} ข้อเหมาะสม):
                  </strong>
                  {mq3Feedback.lines.map((l) => (
                    <p key={l.text}>• {l.text}</p>
                  ))}
                </div>
                {renderPostTestBanner()}
              </div>
            )}
          </div>
        )}

        {/* Game 4 */}
        {activeGame === 4 && (
          <div className="space-y-4">
            <h3 className="font-display font-bold text-xl text-ink">
              🎁 เกมที่ 4: เปิดหีบพลังใจ (I Have, I Am, I Can) (~3 นาที)
            </h3>
            <p className="text-sm text-ink-muted">{mq4Set.theme}</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-2xl bg-sky-50/70 p-4 border border-sky-100 space-y-2">
                <h4 className="font-display font-bold text-sm text-sky-900">
                  💙 I Have (สิ่งสนับสนุนที่ฉันมี)
                </h4>
                <div className="space-y-1.5 text-xs sm:text-sm">
                  {mq4Set.have.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setMq4Selected((prev) => ({ ...prev, have: item }))}
                      className={`w-full min-h-[40px] p-2.5 rounded-xl border border-white bg-white/90 hover:bg-white text-left transition ${
                        mq4Selected.have === item ? 'ring-2 ring-amber-400 font-semibold' : ''
                      }`}
                    >
                      • {item}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-pink-50/70 p-4 border border-pink-100 space-y-2">
                <h4 className="font-display font-bold text-sm text-pink-900">
                  🌸 I Am (จุดแข็งและคุณลักษณะที่ดีของฉัน)
                </h4>
                <div className="space-y-1.5 text-xs sm:text-sm">
                  {mq4Set.am.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setMq4Selected((prev) => ({ ...prev, am: item }))}
                      className={`w-full min-h-[40px] p-2.5 rounded-xl border border-white bg-white/90 hover:bg-white text-left transition ${
                        mq4Selected.am === item ? 'ring-2 ring-amber-400 font-semibold' : ''
                      }`}
                    >
                      • {item}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-emerald-50/70 p-4 border border-emerald-100 space-y-2">
                <h4 className="font-display font-bold text-sm text-emerald-900">
                  🌱 I Can (สิ่งที่ฉันสามารถทำเพื่อจัดการปัญหาได้)
                </h4>
                <div className="space-y-1.5 text-xs sm:text-sm">
                  {mq4Set.can.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setMq4Selected((prev) => ({ ...prev, can: item }))}
                      className={`w-full min-h-[40px] p-2.5 rounded-xl border border-white bg-white/90 hover:bg-white text-left transition ${
                        mq4Selected.can === item ? 'ring-2 ring-amber-400 font-semibold' : ''
                      }`}
                    >
                      • {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleOpenChest}
                className="min-h-[42px] px-6 py-2.5 rounded-2xl bg-gradient-to-r from-[#FF8FB1] to-[#60B5FF] text-white font-display font-semibold text-sm shadow-sm"
              >
                ✨ เปิดหีบสรุปพลังใจ
              </button>
              <button
                type="button"
                onClick={() => {
                  setMq4Selected({ have: null, am: null, can: null });
                  setMq4Feedback(null);
                }}
                className="min-h-[42px] px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-ink font-display text-xs font-semibold"
              >
                เริ่มใหม่
              </button>
            </div>
            {mq4Feedback && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-ink leading-relaxed space-y-1">
                  <p>
                    <strong>✨ หีบพลังใจของคุณเปิดแล้ว!</strong>
                  </p>
                  <p>💙 <strong>I Have:</strong> {mq4Feedback.have}</p>
                  <p>🌸 <strong>I Am:</strong> {mq4Feedback.am}</p>
                  <p>🌱 <strong>I Can:</strong> {mq4Feedback.can}</p>
                  <p className="text-emerald-700 font-semibold">
                    {unlockedStage >= 3
                      ? 'ปลดล็อกด่านที่ 3: Happy Mind เรียบร้อยแล้วค่ะ!'
                      : 'เล่นเกมที่ 3: เลือกทางรอด ให้ผ่านด้วยเพื่อปลดล็อกด่านที่ 3 นะคะ'}
                  </p>
                </div>
                {renderPostTestBanner()}
              </div>
            )}
          </div>
        )}

        {/* Game 5 */}
        {activeGame === 5 && (
          <div className="space-y-4">
            <h3 className="font-display font-bold text-xl text-ink">
              💪 เกมที่ 5: คลายล็อกกล้ามเนื้อ (~4 นาที)
            </h3>
            <p className="text-sm text-ink-muted">{mq5Set.note}</p>
            <div className="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-5 text-center space-y-3">
              <div className="text-xs font-display font-bold text-emerald-800 bg-white px-3 py-1 rounded-full inline-block">
                ขั้นตอนที่ {mq5StepIdx + 1} / {mq5Set.steps.length}
              </div>
              <MuscleRelaxationAnimation
                setIndex={rotationOffset % MQ5_DAILY_SETS.length}
                stepIdx={mq5StepIdx}
                running={mq5Running}
                timerSec={mq5TimerSec}
              />
              <h4 className="font-display font-bold text-lg text-ink">
                {mq5Set.steps[mq5StepIdx].title}
              </h4>
              <p className="text-sm text-ink max-w-lg mx-auto">
                {mq5Set.steps[mq5StepIdx].desc}
              </p>
              <div className="text-2xl font-display font-bold text-emerald-700">
                {mq5TimerSec} วิ
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMq5TimerSec(15);
                    setMq5Running(true);
                  }}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-display text-xs sm:text-sm font-semibold"
                >
                  ⏱️ จับเวลาคลายกล้ามเนื้อ
                </button>
                <button
                  type="button"
                  onClick={handleStep5Next}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display text-xs sm:text-sm font-semibold"
                >
                  ขั้นตอนถัดไป / เสร็จสิ้นภารกิจ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMq5Running(false);
                    setMq5StepIdx(0);
                    setMq5TimerSec(15);
                    setMq5Done(false);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 text-ink font-display text-xs font-semibold"
                >
                  เริ่มใหม่
                </button>
              </div>
            </div>
            {mq5Done && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-sky-50 border border-sky-200 p-4 text-sm text-sky-950">
                  <strong>💪 คลายล็อกกล้ามเนื้อครบทุกขั้นตอนแล้ว!</strong>{' '}
                  ร่างกายผ่อนคลายและเบาสบายขึ้นมากเลยค่ะ
                </div>
                {renderPostTestBanner()}
              </div>
            )}
          </div>
        )}

        {/* Game 6 */}
        {activeGame === 6 && (
          <div className="space-y-4">
            <h3 className="font-display font-bold text-xl text-ink">
              🌟 เกมที่ 6: เติมพลังใจให้ตัวเอง (~3 นาที)
            </h3>
            <p className="text-sm text-ink-muted">{mq6Prompt}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 min-w-0">
              <div className="rounded-2xl bg-pastelCream/70 p-4 border border-amber-100 space-y-2 min-w-0">
                <label htmlFor="mq6ProudInput" className="block font-display font-bold text-sm text-ink">
                  1. ระบุสิ่งหนึ่งที่ตนเองภูมิใจในวันนี้หรือที่ผ่านมา
                </label>
                <input
                  id="mq6ProudInput"
                  type="text"
                  value={proudText}
                  onChange={(e) => setProudText(e.target.value)}
                  placeholder="เช่น ดูแลผู้ป่วยด้วยความอ่อนโยน หรือ อ่านหนังสือจบตามเป้า..."
                  className="w-full max-w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-pink-300"
                />
              </div>
              <div className="rounded-2xl bg-pink-50/50 p-4 border border-pink-100 space-y-2 min-w-0">
                <label htmlFor="mq6SelfCareSelect" className="block font-display font-bold text-sm text-ink">
                  2. เลือกวิธีดูแลตนเองที่ต้องการนำไปปฏิบัติ
                </label>
                <select
                  id="mq6SelfCareSelect"
                  value={selfCare}
                  onChange={(e) => setSelfCare(e.target.value)}
                  className="w-full max-w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-pink-300"
                >
                  <option value="เข้านอนเร็วขึ้นและปิดหน้าจอก่อนนอน 30 นาที">
                    💤 เข้านอนเร็วขึ้นและปิดหน้าจอก่อนนอน 30 นาที
                  </option>
                  <option value="ฝึกหายใจพุท-โธหรือฟังเพลงผ่อนคลายก่อนนอน">
                    🎵 ฝึกหายใจพุท-โธหรือฟังเพลงผ่อนคลายก่อนนอน
                  </option>
                  <option value="พูดคุยแลกเปลี่ยนความรู้สึกกับเพื่อนสนิทหรืออาจารย์ที่ปรึกษา">
                    🤝 พูดคุยแลกเปลี่ยนความรู้สึกกับเพื่อนหรืออาจารย์
                  </option>
                  <option value="ให้รางวัลเล็ก ๆ ที่ปลอดภัยและดีต่อสุขภาพกับตัวเอง">
                    🌸 ให้รางวัลเล็ก ๆ ที่ดีต่อสุขภาพกับตัวเอง
                  </option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleSubmitGame6}
                className="min-h-[42px] px-6 py-2.5 rounded-2xl bg-gradient-to-r from-[#FF8FB1] to-[#5CC9A7] text-white font-display font-semibold text-sm shadow-sm"
              >
                💖 ส่งพลังใจให้ตัวเอง &amp; บันทึกวันชาเลนจ์
              </button>
              <button
                type="button"
                onClick={() => setMq6Feedback(null)}
                className="min-h-[42px] px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-ink font-display text-xs font-semibold"
              >
                เริ่มใหม่
              </button>
            </div>
            {mq6Feedback && (
              <div className="space-y-3">
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-950 leading-relaxed space-y-1">
                  <p>
                    <strong>💖 บันทึกความภาคภูมิใจสำเร็จ!</strong>
                  </p>
                  <p>• สิ่งที่ภูมิใจ: “{mq6Feedback.proud}”</p>
                  <p>• แผนดูแลตนเองวันนี้: “{mq6Feedback.selfCare}”</p>
                  <p className="text-sky-700 font-semibold">
                    เยี่ยมมาก! คุณทำภารกิจ Mind Quest ครบทั้ง 6 เกมแล้ว 🎉
                  </p>
                </div>
                {renderPostTestBanner()}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 21-Day Challenge Tracker & Monthly Reset */}
      <div
        ref={challenge21Ref}
        className="rounded-3xl bg-gradient-to-br from-[#FFF6E5] via-[#FFE8F0] to-[#E0F4FF] p-4 sm:p-8 shadow-soft border-2 border-amber-200 space-y-5 w-full min-w-0"
      >
        <div className="space-y-3 min-w-0">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-display font-bold text-amber-800 bg-white/85 px-3 py-1 rounded-full">
                21-DAY CHALLENGE • {completedWeeksCount}/3 สัปดาห์ • {completedCount}/21 วัน
              </span>
              <span className="text-xs font-display font-semibold text-sky-800 bg-sky-50 px-2.5 py-1 rounded-full border border-sky-200">
                {doneToday ? '✅ วันนี้เช็กอินแล้ว 1 วัน' : '✨ วันนี้ยังไม่บันทึก (บันทึกได้วันละ 1 วัน)'}
              </span>
            </div>
            <h3 className="font-display font-bold text-xl sm:text-2xl text-ink">
              📅 ภารกิจดูแลใจต่อเนื่อง 21 วัน (เดินตามวันจริง)
            </h3>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
              ปลดล็อกตามปฏิทินจริง (วันนี้ปลดล็อกวันที่ 1–{maxAllowedDay}/21 • บันทึกวันชาเลนจ์ได้วันละ 1 ครั้ง)
              สามารถเล่น Mind Quest ได้ทุกวันโดยบังคับครบอย่างน้อยสัปดาห์ละ 1 ครั้ง รวม <strong>3 สัปดาห์ (0/3)</strong> จึงจะจบสมบูรณ์ค่ะ
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5 min-w-0">
            <button
              type="button"
              onClick={() => onComplete21Day(selectedDay)}
              className={`min-h-[40px] px-4 py-2 rounded-2xl font-display font-semibold text-xs sm:text-sm shadow-sm transition ${
                isSelectedFutureLocked || (doneToday && selectedDayInfo?.status !== 'completed')
                  ? 'bg-emerald-600/60 hover:bg-emerald-600/80 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              ✅ บันทึกสำเร็จวันที่ {selectedDay}
            </button>
            <button
              type="button"
              onClick={() => onSkip21Day(selectedDay)}
              className="min-h-[40px] px-4 py-2 rounded-2xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-display font-semibold text-xs sm:text-sm shadow-2xs transition"
            >
              ⏭️ ข้ามวันที่ {selectedDay}
            </button>
            <button
              type="button"
              onClick={() => onCopySummary('assessment')}
              className="min-h-[40px] px-4 py-2 rounded-2xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 font-display font-semibold text-xs sm:text-sm shadow-2xs transition"
            >
              📋 คัดลอกสรุปส่ง LINE
            </button>
            <button
              type="button"
              onClick={() => setShowMonthlyResetConfirm((v) => !v)}
              className="min-h-[40px] px-4 py-2 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-display font-semibold text-xs sm:text-sm shadow-2xs transition"
            >
              🗓️ รีเซ็ตเดือนใหม่
            </button>
          </div>
        </div>

        {showMonthlyResetConfirm && (
          <div className="rounded-2xl bg-white border-2 border-rose-300 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-ink space-y-0.5 min-w-0">
              <p className="font-display font-bold text-rose-800">
                ยืนยันการรีเซ็ตชาเลนจ์ 21 วัน &amp; Mind Quest รายสัปดาห์สำหรับเดือนใหม่?
              </p>
              <p className="text-ink-muted">
                ตัวนับรายสัปดาห์ (0/3) และชาเลนจ์ 21 วัน (0/21) จะเริ่มนับวันที่ 1 จากวันนี้อีกครั้ง (คะแนนพลังใจรวมยังอยู่ครบค่ะ)
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onResetMonthly21Day();
                  setShowMonthlyResetConfirm(false);
                }}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-display font-semibold text-xs"
              >
                ✅ ยืนยันรีเซ็ตเดือนใหม่
              </button>
              <button
                type="button"
                onClick={() => setShowMonthlyResetConfirm(false)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-ink font-display font-semibold text-xs"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        )}

        {/* Selected Day Control Strip & Legend */}
        <div className="bg-white/90 rounded-2xl p-3.5 border border-amber-100 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs font-display min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="px-2.5 py-1 rounded-full bg-pink-100 text-pink-800 font-bold">
              กำลังเลือก: วันที่ {selectedDay}
            </span>
            <span className="text-ink-muted min-w-0">
              {selectedDayInfo?.status === 'completed'
                ? `สถานะ: ทำสำเร็จแล้ว (${formatThaiDateFromKey(selectedDayInfo.dateKey)})`
                : selectedDayInfo?.status === 'skipped'
                  ? 'สถานะ: ข้าม (แสดงว่าข้าม — กดบันทึกสำเร็จเพื่อกลับมาทำย้อนหลังได้)'
                  : isSelectedFutureLocked
                    ? `สถานะ: ล็อกตามปฏิทินจริง (ปลดล็อกถึงวันที่ ${maxAllowedDay}/21 แล้ว)`
                    : 'สถานะ: เปิดให้บันทึกได้ (กดบันทึกสำเร็จหรือกดข้ามวันได้)'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-full bg-pink-400 inline-block" /> ทำสำเร็จ
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-full bg-amber-200 border border-amber-400 inline-block" /> ข้าม
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-full bg-white border border-slate-300 inline-block" /> รอทำ
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-full bg-slate-200 border border-slate-300 inline-block" /> รอวันจริง
            </span>
          </div>
        </div>

        {/* Progress Bar: 0/3 Weekly & 0/21 Days */}
        <div className="bg-white/85 rounded-2xl p-4 border border-white space-y-2.5 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs sm:text-sm font-display">
            <span>
              Mind Quest รายสัปดาห์:{' '}
              <strong className="text-sky-700">{completedWeeksCount} / 3 สัปดาห์</strong>
              {' • '}
              ชาเลนจ์ 21 วัน:{' '}
              <strong className="text-emerald-700">
                {completedCount} / 21 วัน ({c21Pct}%)
              </strong>
            </span>
            <span className="text-ink-muted">
              {cycleComplete
                ? '🎉 ครบ 21 วันและครบทั้ง 3 สัปดาห์แล้ว!'
                : `สัปดาห์ปัจจุบัน: สัปดาห์ที่ ${currentWeek} (${currentWeekDone ? 'ผ่านแล้ว' : 'รอเล่น 1 เกม'}) • ข้าม ${skippedCount} วัน`}
            </span>
          </div>
          <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#5CC9A7] via-[#60B5FF] to-[#FF8FB1] transition-all duration-500"
              style={{ width: `${c21Pct}%` }}
            />
          </div>
        </div>

        {/* 21-Day Grid (mobile-safe spacing) */}
        <div className="grid grid-cols-7 gap-1 sm:gap-2 w-full min-w-0">
          {Array.from({ length: 21 }, (_, idx) => idx + 1).map((day) => {
            const info = daysStatus[day];
            const isDone = info?.status === 'completed';
            const isSkipped = info?.status === 'skipped';
            const isLockedFuture = day > maxAllowedDay && !isDone && !isSkipped;
            const isSelected = day === selectedDay;
            const ringClass = isSelected ? 'ring-2 ring-sky-500 ring-offset-1 scale-[1.03]' : '';

            return (
              <button
                key={day}
                type="button"
                onClick={() => onSelect21Day(day)}
                className={
                  isDone
                    ? `flex flex-col items-center justify-center w-full rounded-xl p-1 sm:p-2 text-center border bg-gradient-to-br from-[#FF8FB1] to-[#60B5FF] text-white border-white shadow-2xs transition cursor-pointer min-w-0 ${ringClass}`
                    : isSkipped
                      ? `flex flex-col items-center justify-center w-full rounded-xl p-1 sm:p-2 text-center border border-amber-300 bg-amber-100/90 text-amber-900 transition cursor-pointer min-w-0 ${ringClass}`
                      : isLockedFuture
                        ? `flex flex-col items-center justify-center w-full rounded-xl p-1 sm:p-2 text-center border bg-slate-100/90 text-slate-400 border-slate-200 cursor-pointer min-w-0 ${ringClass}`
                        : `flex flex-col items-center justify-center w-full rounded-xl p-1 sm:p-2 text-center border bg-white/85 text-ink-muted border-slate-200 hover:border-sky-300 transition cursor-pointer min-w-0 ${ringClass}`
                }
              >
                <div className="font-display font-bold text-[10px] sm:text-xs truncate w-full">
                  {day}
                </div>
                <div className="text-xs sm:text-sm mt-0.5 leading-none">
                  {isDone ? '💖' : isSkipped ? '⏭️' : isLockedFuture ? '🔒' : '⬜'}
                </div>
                <div className="text-[9px] font-display font-bold truncate w-full hidden sm:block mt-0.5">
                  {isDone ? 'สำเร็จ' : isSkipped ? 'ข้าม' : isLockedFuture ? 'รอวัน' : 'รอทำ'}
                </div>
              </button>
            );
          })}
        </div>

        {/* 21-Day Completion Goal Summary */}
        <div className="rounded-3xl bg-white p-5 sm:p-6 border border-amber-200 text-center space-y-2.5">
          <div className="text-3xl">{cycleComplete ? '🏆' : '🌱'}</div>
          <h4 className="font-display font-bold text-lg text-ink">
            {cycleComplete
              ? 'ยอดเยี่ยม! คุณทำ Mind Quest ครบทั้ง 3 สัปดาห์ และชาเลนจ์ครบ 21 วันแล้ว 🎉'
              : `สะสมภารกิจต่อเนื่อง: Mind Quest ${completedWeeksCount}/3 สัปดาห์ • ชาเลนจ์ ${completedCount}/21 วัน`}
          </h4>
          <p className="text-xs sm:text-sm text-ink-muted max-w-xl mx-auto leading-relaxed">
            การดูแลสุขภาพจิตอย่างสม่ำเสมอวันละเล็กน้อย พร้อมฝึก Mind Quest อย่างน้อยสัปดาห์ละ 1 ครั้ง ช่วยเสริมความยืดหยุ่นทางจิตใจและป้องกันความเครียดสะสมในระยะยาวค่ะ
          </p>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => onCopySummary('assessment')}
              className="min-h-[42px] px-5 py-2.5 rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-display font-semibold text-xs sm:text-sm transition inline-flex items-center gap-2"
            >
              <span>📋</span>
              <span>คัดลอกผลประเมินส่งทางแชต (LINE)</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
