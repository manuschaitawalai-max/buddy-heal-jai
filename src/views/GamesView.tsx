import { useCallback, useEffect, useRef, useState } from 'react';
import { StressPreTestGate } from '../components/StressPreTestGate';
import {
  BUBBLE_LABELS,
  MEMORY_PAIRS_BASE,
  QUIZ_QUESTIONS,
} from '../data/content';
import type { AppState, GameTab, ViewName } from '../types/app';
import { soundEngine } from '../utils/audio';
import {
  getPersonalizedPlan,
  RELAXING_GAMES_META,
  STRESS_TIER_META,
} from '../utils/stressSegmentation';

interface GamesViewProps {
  state: AppState;
  onSavePreStress: (score: number, safety: number, answers: number[], needs: string[]) => void;
  onNavigate: (view: ViewName) => void;
  onGameReward: (points: number, reason: string, activityLabel: string) => void;
  onToast: (emoji: string, text: string) => void;
}

interface BubbleItem {
  id: number;
  label: string;
  size: number;
  x: number;
  y: number;
  speed: number;
  gradient: string;
  popping: boolean;
}

interface MemoryCard {
  uid: number;
  id: string;
  emoji: string;
  label: string;
  flipped: boolean;
  matched: boolean;
}

interface FallingItem {
  x: number;
  y: number;
  vy: number;
  type: 'heart' | 'star' | 'storm';
  emoji: string;
  pts: number;
  size: number;
}

const BUBBLE_COLORS = [
  'linear-gradient(135deg, rgba(224,244,255,0.92), rgba(96,181,255,0.45))',
  'linear-gradient(135deg, rgba(255,232,240,0.92), rgba(255,143,177,0.45))',
  'linear-gradient(135deg, rgba(226,248,240,0.92), rgba(92,201,167,0.45))',
  'linear-gradient(135deg, rgba(255,246,229,0.92), rgba(245,228,195,0.65))',
];

export function GamesView({
  state,
  onSavePreStress,
  onNavigate,
  onGameReward,
  onToast,
}: GamesViewProps) {
  const preRecord = state.stressPre;
  const activeTier = preRecord ? preRecord.tier : 'normal';
  const plan = getPersonalizedPlan(activeTier, state.userNeeds);
  const tierMeta = STRESS_TIER_META[activeTier];

  const [activeTab, setActiveTab] = useState<GameTab>(() => plan.recommendedRelaxTab || 'bubble');

  // --- GAME 1: BUBBLE POP ---
  const [bubbleRunning, setBubbleRunning] = useState(false);
  const [bubbleTime, setBubbleTime] = useState(30);
  const [bubbleScore, setBubbleScore] = useState(0);
  const [bubbleFinishedScore, setBubbleFinishedScore] = useState<number | null>(null);
  const [bubbles, setBubbles] = useState<BubbleItem[]>([]);
  const bubbleArenaRef = useRef<HTMLDivElement>(null);
  const bubblesRef = useRef<BubbleItem[]>([]);
  const bubbleScoreRef = useRef(0);
  const bubbleRunningRef = useRef(false);
  const bubbleIdCounter = useRef(1);

  // --- GAME 2: MEMORY MATCH ---
  const [memoryCards, setMemoryCards] = useState<MemoryCard[]>([]);
  const [memoryMoves, setMemoryMoves] = useState(0);
  const [memorySec, setMemorySec] = useState(0);
  const [memoryLocked, setMemoryLocked] = useState(false);
  const [memoryWon, setMemoryWon] = useState(false);

  // --- GAME 3: CATCH THE HEARTS (CANVAS) ---
  const [catchRunning, setCatchRunning] = useState(false);
  const [catchTime, setCatchTime] = useState(30);
  const [catchScore, setCatchScore] = useState(0);
  const [catchFinalScore, setCatchFinalScore] = useState<number | null>(null);
  const catchCanvasRef = useRef<HTMLCanvasElement>(null);
  const catchWrapperRef = useRef<HTMLDivElement>(null);
  const catchRunningRef = useRef(false);
  const catchScoreRef = useRef(0);
  const catchMoveDirRef = useRef<-1 | 0 | 1>(0);
  const playerXRef = useRef(180);
  const fallingItemsRef = useRef<FallingItem[]>([]);

  // --- GAME 4: POSITIVE SELF-TALK QUIZ ---
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizScore, setQuizScore] = useState(0);
  const [quizAnswered, setQuizAnswered] = useState<number | null>(null);
  const [quizDone, setQuizDone] = useState(false);

  // Initialize Memory Game
  const initMemoryGame = useCallback(() => {
    const deck = [...MEMORY_PAIRS_BASE, ...MEMORY_PAIRS_BASE]
      .sort(() => Math.random() - 0.5)
      .map((item, idx) => ({
        uid: idx,
        id: item.id,
        emoji: item.emoji,
        label: item.label,
        flipped: false,
        matched: false,
      }));
    setMemoryCards(deck);
    setMemoryMoves(0);
    setMemorySec(0);
    setMemoryLocked(false);
    setMemoryWon(false);
  }, []);

  useEffect(() => {
    initMemoryGame();
  }, [initMemoryGame]);

  // Memory Timer
  useEffect(() => {
    if (activeTab !== 'memory' || memoryWon || !preRecord) return;
    const id = window.setInterval(() => {
      setMemorySec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeTab, memoryWon, preRecord]);

  // --- BUBBLE GAME LOOP ---
  const spawnBubble = useCallback(() => {
    const arena = bubbleArenaRef.current;
    if (!arena) return;
    const w = arena.clientWidth || 320;
    const h = arena.clientHeight || 320;
    const size = 68 + Math.floor(Math.random() * 20);
    const maxOffset = Math.max(40, w - size - 16);
    const x = Math.max(8, Math.random() * maxOffset);
    const item: BubbleItem = {
      id: bubbleIdCounter.current++,
      label: BUBBLE_LABELS[Math.floor(Math.random() * BUBBLE_LABELS.length)],
      size,
      x,
      y: h + 10,
      speed: 1.05 + Math.random() * 1.1,
      gradient: BUBBLE_COLORS[Math.floor(Math.random() * BUBBLE_COLORS.length)],
      popping: false,
    };
    bubblesRef.current = [...bubblesRef.current, item];
  }, []);

  const stopBubbleGame = useCallback(
    (award: boolean) => {
      bubbleRunningRef.current = false;
      setBubbleRunning(false);
      bubblesRef.current = [];
      setBubbles([]);
      if (award) {
        const finalScore = bubbleScoreRef.current;
        setBubbleFinishedScore(finalScore);
        onGameReward(
          finalScore > 0 ? Math.max(10, Math.round(finalScore / 5)) : 0,
          finalScore > 0 ? 'ผ่อนคลายกับเกมแตะฟองสบู่' : '',
          'เล่นเกมแตะฟองสบู่คลายเครียด'
        );
      }
    },
    [onGameReward]
  );

  const startBubbleGame = () => {
    bubbleScoreRef.current = 0;
    bubblesRef.current = [];
    bubbleRunningRef.current = true;
    setBubbleScore(0);
    setBubbleTime(30);
    setBubbleFinishedScore(null);
    setBubbleRunning(true);
    spawnBubble();
    spawnBubble();
  };

  useEffect(() => {
    if (!bubbleRunning) return;

    const timerId = window.setInterval(() => {
      setBubbleTime((t) => {
        if (t <= 1) {
          stopBubbleGame(true);
          return 0;
        }
        return t - 1;
      });
    }, 1000);

    const spawnerId = window.setInterval(() => {
      if (bubbleRunningRef.current) spawnBubble();
    }, 650);

    let animId = 0;
    const step = () => {
      if (!bubbleRunningRef.current) return;
      bubblesRef.current = bubblesRef.current
        .map((b) => (b.popping ? b : { ...b, y: b.y - b.speed }))
        .filter((b) => b.y > -b.size - 20);
      setBubbles([...bubblesRef.current]);
      animId = window.requestAnimationFrame(step);
    };
    animId = window.requestAnimationFrame(step);

    return () => {
      window.clearInterval(timerId);
      window.clearInterval(spawnerId);
      window.cancelAnimationFrame(animId);
    };
  }, [bubbleRunning, spawnBubble, stopBubbleGame]);

  const handlePopBubble = (id: number) => {
    const target = bubblesRef.current.find((b) => b.id === id);
    if (!target || target.popping) return;
    target.popping = true;
    bubbleScoreRef.current += 10;
    setBubbleScore(bubbleScoreRef.current);
    soundEngine.playTone(state.soundEnabled, 660 + Math.random() * 140, 'sine', 0.11, 0.07);
    window.setTimeout(() => {
      bubblesRef.current = bubblesRef.current.filter((b) => b.id !== id);
    }, 220);
  };

  // --- MEMORY MATCH HANDLER ---
  const handleFlipMemory = (uid: number) => {
    if (memoryLocked || memoryWon) return;
    const target = memoryCards.find((c) => c.uid === uid);
    if (!target || target.flipped || target.matched) return;

    const updated = memoryCards.map((c) => (c.uid === uid ? { ...c, flipped: true } : c));
    setMemoryCards(updated);
    soundEngine.playTone(state.soundEnabled, 520, 'sine', 0.08, 0.05);

    const openUnmatched = updated.filter((c) => c.flipped && !c.matched);
    if (openUnmatched.length === 2) {
      setMemoryLocked(true);
      const nextMoves = memoryMoves + 1;
      setMemoryMoves(nextMoves);
      const [a, b] = openUnmatched;

      if (a.id === b.id) {
        soundEngine.playTone(state.soundEnabled, 740, 'triangle', 0.14, 0.08);
        const afterMatch = updated.map((c) =>
          c.uid === a.uid || c.uid === b.uid ? { ...c, matched: true } : c
        );
        setMemoryCards(afterMatch);
        setMemoryLocked(false);

        if (afterMatch.every((c) => c.matched)) {
          setMemoryWon(true);
          onGameReward(20, 'จับคู่ภาพฝึกสมาธิสำเร็จ', 'เล่นเกมจับคู่ภาพฝึกสมาธิ');
        }
      } else {
        window.setTimeout(() => {
          setMemoryCards((curr) =>
            curr.map((c) =>
              c.uid === a.uid || c.uid === b.uid ? { ...c, flipped: false } : c
            )
          );
          setMemoryLocked(false);
        }, 650);
      }
    }
  };

  // --- CATCH THE HEARTS CANVAS GAME ---
  const resizeCatchCanvas = useCallback(() => {
    const canvas = catchCanvasRef.current;
    const wrapper = catchWrapperRef.current;
    if (!canvas || !wrapper) return;
    canvas.width = wrapper.clientWidth || 320;
    canvas.height = wrapper.clientHeight || 320;
    playerXRef.current = Math.min(
      Math.max(playerXRef.current, 32),
      Math.max(32, canvas.width - 32)
    );
  }, []);

  useEffect(() => {
    if (activeTab !== 'catch' || !preRecord) return;
    resizeCatchCanvas();
    window.addEventListener('resize', resizeCatchCanvas);
    return () => window.removeEventListener('resize', resizeCatchCanvas);
  }, [activeTab, resizeCatchCanvas, preRecord]);

  const stopCatchGame = useCallback(
    (award: boolean) => {
      catchRunningRef.current = false;
      setCatchRunning(false);
      if (award) {
        const final = catchScoreRef.current;
        setCatchFinalScore(final);
        onGameReward(
          final > 0 ? Math.max(10, Math.round(final / 6)) : 0,
          final > 0 ? 'เก็บหัวใจกำลังใจครบเวลา' : '',
          'เล่นเกมเก็บหัวใจกำลังใจ'
        );
      }
    },
    [onGameReward]
  );

  const startCatchGame = () => {
    resizeCatchCanvas();
    const canvas = catchCanvasRef.current;
    if (canvas) playerXRef.current = canvas.width / 2;
    fallingItemsRef.current = [];
    catchScoreRef.current = 0;
    catchRunningRef.current = true;
    setCatchScore(0);
    setCatchTime(30);
    setCatchFinalScore(null);
    setCatchRunning(true);
  };

  useEffect(() => {
    if (!catchRunning) return;

    const timerId = window.setInterval(() => {
      setCatchTime((t) => {
        if (t <= 1) {
          stopCatchGame(true);
          return 0;
        }
        return t - 1;
      });
    }, 1000);

    const spawnerId = window.setInterval(() => {
      const canvas = catchCanvasRef.current;
      if (!canvas || !catchRunningRef.current) return;
      const roll = Math.random();
      const spawnWidth = Math.max(40, canvas.width - 48);
      const item: FallingItem =
        roll < 0.65
          ? {
              x: 24 + Math.random() * spawnWidth,
              y: -20,
              vy: 2.4 + Math.random() * 1.8,
              type: 'heart',
              emoji: '💖',
              pts: 10,
              size: 26,
            }
          : roll < 0.84
            ? {
                x: 24 + Math.random() * spawnWidth,
                y: -20,
                vy: 2.8 + Math.random() * 1.8,
                type: 'star',
                emoji: '⭐',
                pts: 20,
                size: 28,
              }
            : {
                x: 24 + Math.random() * spawnWidth,
                y: -20,
                vy: 2.5 + Math.random() * 1.8,
                type: 'storm',
                emoji: '⛈️',
                pts: -10,
                size: 28,
              };
      fallingItemsRef.current.push(item);
    }, 520);

    let animId = 0;
    const drawFrame = () => {
      if (!catchRunningRef.current) return;
      const canvas = catchCanvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      if (catchMoveDirRef.current !== 0) {
        playerXRef.current = Math.max(
          34,
          Math.min(w - 34, playerXRef.current + catchMoveDirRef.current * 6.5)
        );
      }

      const py = h - 42;
      const px = playerXRef.current;

      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#60B5FF';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(px - 34, py - 20, 68, 36, 18);
      ctx.fill();
      ctx.stroke();
      ctx.font = '18px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#353244';
      ctx.fillText('☁️🩺', px, py - 1);
      ctx.restore();

      const nextItems: FallingItem[] = [];
      for (const it of fallingItemsRef.current) {
        it.y += it.vy;
        ctx.font = `${it.size}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(it.emoji, it.x, it.y);

        const hitX = Math.abs(it.x - px) < 38;
        const hitY = Math.abs(it.y - py) < 28;
        if (hitX && hitY) {
          catchScoreRef.current = Math.max(0, catchScoreRef.current + it.pts);
          setCatchScore(catchScoreRef.current);
          if (it.pts > 0) {
            soundEngine.playTone(state.soundEnabled, it.type === 'star' ? 880 : 660, 'sine', 0.1, 0.06);
          } else {
            soundEngine.playTone(state.soundEnabled, 220, 'sawtooth', 0.14, 0.05);
          }
          continue;
        }
        if (it.y < h + 30) nextItems.push(it);
      }
      fallingItemsRef.current = nextItems;
      animId = window.requestAnimationFrame(drawFrame);
    };
    animId = window.requestAnimationFrame(drawFrame);

    return () => {
      window.clearInterval(timerId);
      window.clearInterval(spawnerId);
      window.cancelAnimationFrame(animId);
    };
  }, [catchRunning, state.soundEnabled, stopCatchGame]);

  const handleCanvasPointer = (clientX: number) => {
    const canvas = catchCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    playerXRef.current = Math.max(34, Math.min(canvas.width - 34, x));
  };

  // --- TAB SWITCH HANDLER ---
  const switchTab = (tab: GameTab) => {
    if (tab !== 'bubble' && bubbleRunningRef.current) stopBubbleGame(false);
    if (tab !== 'catch' && catchRunningRef.current) stopCatchGame(false);
    setActiveTab(tab);
  };

  // --- QUIZ HANDLERS ---
  const currentQuiz = QUIZ_QUESTIONS[quizIdx];
  const initQuizGame = () => {
    setQuizIdx(0);
    setQuizScore(0);
    setQuizAnswered(null);
    setQuizDone(false);
  };

  const handleQuizAnswer = (optIdx: number) => {
    if (quizAnswered !== null) return;
    setQuizAnswered(optIdx);
    const chosen = currentQuiz.options[optIdx];
    if (chosen.good) {
      setQuizScore((s) => s + 10);
      soundEngine.playTone(state.soundEnabled, 740, 'triangle', 0.15, 0.08);
    } else {
      soundEngine.playTone(state.soundEnabled, 340, 'sine', 0.12, 0.05);
    }
  };

  const handleQuizNext = () => {
    if (quizIdx + 1 < QUIZ_QUESTIONS.length) {
      setQuizIdx((i) => i + 1);
      setQuizAnswered(null);
    } else {
      setQuizDone(true);
      onGameReward(
        Math.max(15, Math.round(quizScore / 2)),
        'ฝึกคิดเชิงบวกครบ 8 สถานการณ์',
        'เล่นเกมเลือกคำพูดเชิงบวก'
      );
      onToast('🌟', 'ยอดเยี่ยมมาก! เติมพลังบวกให้ตัวเองครบทุกข้อแล้ว');
    }
  };

  if (!preRecord) {
    return (
      <StressPreTestGate
        activityTitle="เกมผ่อนคลาย (Relaxing Games)"
        initialNeeds={state.userNeeds}
        onSavePreStress={(score, safety, answers, needs) => {
          onSavePreStress(score, safety, answers, needs);
        }}
        onNavigateAssessment={onNavigate}
        onToast={onToast}
      />
    );
  }

  const activeMeta =
    RELAXING_GAMES_META.find((m) => m.tab === activeTab) || RELAXING_GAMES_META[0];

  const renderPostTestBanner = () => (
    <div className="rounded-2xl bg-sky-50 border border-sky-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
      <div className="text-xs text-sky-950 min-w-0">
        <strong>📈 วัดผลหลังเล่นเกม (Post-test):</strong>{' '}
        พักใจเสร็จแล้ว ลองประเมิน Post-test เพื่อดูการเปลี่ยนแปลงของระดับความเครียด Before &amp; After
      </div>
      <button
        type="button"
        onClick={() => onNavigate('assessment')}
        className="shrink-0 min-h-[40px] px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-xs transition"
      >
        📊 ประเมิน Post-test
      </button>
    </div>
  );

  return (
    <section className="animate-view space-y-6 w-full min-w-0">
      <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-card border border-pink-100 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-display font-semibold text-pink-600 bg-pink-50 px-3 py-1 rounded-full">
              RELAXING GAMES
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-ink mt-1.5">เกมผ่อนคลายเติมพลังใจ</h2>
            <p className="text-xs sm:text-sm text-ink-muted">
              เลือกเกมที่แนะนำตามระดับความเครียด <strong>{tierMeta.thaiLabel}</strong> ({preRecord.score}/40)
            </p>
          </div>
          <div className="bg-pink-50 px-4 py-2 rounded-2xl border border-pink-100 text-sm font-display shrink-0 self-start sm:self-auto">
            คะแนนรวมจากเกม:{' '}
            <span className="font-bold text-pink-600">{state.points}</span> 💖
          </div>
        </div>

        {activeTier === 'high' && (
          <div className="rounded-2xl bg-rose-50 border border-rose-300 p-3.5 text-xs sm:text-sm text-rose-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="leading-relaxed">
              ⚠️ ความเครียดอยู่ในระดับสูง แนะนำเน้นการฝึกหายใจ พุท-โธ ใน Mind Quest หรือฟังเสียงสงบใจในมุมฮีลใจ
              และพูดคุยกับอาจารย์ที่ปรึกษา/หน่วยให้คำปรึกษาแทนการเล่นเกมจับเวลาค่ะ
            </p>
            <button
              type="button"
              onClick={() => onNavigate('assessment')}
              className="shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 text-white font-display font-semibold text-xs"
            >
              🆘 ช่องทางปรึกษา 1323
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[
            { id: 'bubble' as GameTab, emoji: '🫧', label: '1. แตะฟองสบู่คลายเครียด' },
            { id: 'memory' as GameTab, emoji: '🃏', label: '2. จับคู่ภาพฝึกสมาธิ' },
            { id: 'catch' as GameTab, emoji: '💖', label: '3. เก็บหัวใจกำลังใจ' },
            { id: 'quiz' as GameTab, emoji: '💬', label: '4. เลือกคำพูดเชิงบวก' },
          ].map((t) => {
            const active = activeTab === t.id;
            const isRec = plan.recommendedRelaxTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={
                  active
                    ? 'p-3 rounded-2xl border-2 border-sky-400 bg-sky-50 text-sky-900 text-left transition shadow-2xs min-w-0'
                    : 'p-3 rounded-2xl border-2 border-slate-100 bg-pastelCream/40 text-ink-muted hover:bg-white text-left transition min-w-0'
                }
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="text-xl">{t.emoji}</span>
                  {isRec && (
                    <span className="text-[10px] font-display font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                      ⭐ แนะนำ
                    </span>
                  )}
                </div>
                <div className="font-display font-bold text-xs sm:text-sm break-words">{t.label}</div>
              </button>
            );
          })}
        </div>

        {/* Active game suitability metadata strip */}
        <div className="rounded-2xl bg-pastelCream/65 border border-amber-100 p-3 text-xs text-ink-muted leading-relaxed">
          <strong className="text-ink">{activeMeta.title}</strong> •{' '}
          <strong>เหมาะกับ:</strong> {activeMeta.suitableTierText} •{' '}
          <strong>กลุ่มอายุ:</strong> {activeMeta.targetAge} •{' '}
          <strong>วัตถุประสงค์:</strong> {activeMeta.objective}
        </div>
      </div>

      {/* GAME 1: BUBBLE POP CALM */}
      {activeTab === 'bubble' && (
        <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-soft border border-sky-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-lg text-ink">
                🫧 เกมแตะฟองสบู่เพื่อคลายเครียด (Bubble Pop Calm)
              </h3>
              <p className="text-xs sm:text-sm text-ink-muted">
                แตะทำลายฟองสบู่ความกังวลที่ลอยขึ้นมาให้ได้มากที่สุดภายใน 30 วินาที
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-3.5 py-1.5 rounded-xl bg-sky-50 border border-sky-200 font-display font-bold text-sky-800 text-sm">
                ⏱️ {bubbleTime} วิ
              </span>
              <span className="px-3.5 py-1.5 rounded-xl bg-pink-50 border border-pink-200 font-display font-bold text-pink-700 text-sm">
                ✨ {bubbleScore}
              </span>
              <button
                type="button"
                onClick={startBubbleGame}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-sm shadow-sm transition"
              >
                เริ่ม / เริ่มใหม่
              </button>
            </div>
          </div>

          <div
            ref={bubbleArenaRef}
            className="relative w-full h-80 sm:h-96 rounded-3xl bg-gradient-to-b from-[#E0F4FF] via-[#F4FBFF] to-[#E2F8F0] border-2 border-sky-100 overflow-hidden select-none"
          >
            {bubbles.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => handlePopBubble(b.id)}
                style={{
                  width: `${b.size}px`,
                  height: `${b.size}px`,
                  left: `${b.x}px`,
                  top: `${b.y}px`,
                  background: b.gradient,
                }}
                className={`stress-bubble font-display font-semibold text-[11px] text-ink px-2 leading-tight ${
                  b.popping ? 'popping' : ''
                }`}
              >
                {b.label}
              </button>
            ))}

            {!bubbleRunning && (
              <div className="absolute inset-0 bg-white/75 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center z-10">
                <div className="text-5xl mb-2">🫧</div>
                <h4 className="font-display font-bold text-lg text-ink">
                  {bubbleFinishedScore !== null
                    ? `เก่งมาก! ทำลายความเครียดได้ ${bubbleFinishedScore} คะแนน 🎉`
                    : 'พร้อมปล่อยความเครียดลอยไปหรือยัง?'}
                </h4>
                <p className="text-sm text-ink-muted max-w-md mt-1">
                  {bubbleFinishedScore !== null
                    ? 'ใจเบาขึ้นอีกนิดแล้วใช่ไหม? เล่นอีกครั้งได้ทุกเมื่อเลยนะ'
                    : 'แตะที่ฟองสบู่คำว่า “อดนอน”, “สอบ OSCE”, “ส่งเคส” ให้แตกป๊อป! ยิ่งแตะไว ยิ่งได้คะแนนพลังใจเยอะ'}
                </p>
                <button
                  type="button"
                  onClick={startBubbleGame}
                  className="mt-4 min-h-[44px] px-6 py-3 rounded-2xl bg-gradient-to-r from-[#60B5FF] to-[#5CC9A7] text-white font-display font-semibold shadow-md hover:opacity-95 transition"
                >
                  ▶️ เริ่มเล่นเกมแตะฟองสบู่
                </button>
              </div>
            )}
          </div>

          {bubbleFinishedScore !== null && renderPostTestBanner()}
        </div>
      )}

      {/* GAME 2: MINDFUL MEMORY MATCH */}
      {activeTab === 'memory' && (
        <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-soft border border-emerald-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-lg text-ink">
                🃏 เกมจับคู่ภาพเพื่อฝึกสมาธิ (Mindful Memory Match)
              </h3>
              <p className="text-xs sm:text-sm text-ink-muted">
                เปิดการ์ดจับคู่สัญลักษณ์ฮีลใจทั้ง 6 คู่ ฝึกโฟกัสอยู่กับปัจจุบัน
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 font-display font-bold text-amber-800 text-sm">
                🔄 เปิด {memoryMoves} ครั้ง
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 font-display font-bold text-emerald-800 text-sm">
                ⏱️ {memorySec} วิ
              </span>
              <button
                type="button"
                onClick={initMemoryGame}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-display font-semibold text-sm shadow-sm transition"
              >
                เริ่มใหม่
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 sm:gap-3 max-w-xl mx-auto pt-1">
            {memoryCards.map((c) => (
              <button
                key={c.uid}
                type="button"
                onClick={() => handleFlipMemory(c.uid)}
                className={`memory-card h-24 sm:h-28 cursor-pointer ${
                  c.flipped ? 'flipped' : ''
                } ${c.matched ? 'matched' : ''}`}
                aria-label={c.flipped || c.matched ? c.label : 'การ์ดปิดอยู่'}
              >
                <div className="memory-card-inner">
                  <div className="memory-card-front bg-gradient-to-br from-[#E0F4FF] to-[#FFE8F0] border-2 border-white shadow-card text-2xl">
                    ☁️
                  </div>
                  <div className="memory-card-back bg-white border-2 border-emerald-200 shadow-card p-2">
                    <span className="text-3xl">{c.emoji}</span>
                    <span className="text-[11px] font-display font-semibold text-ink mt-1">
                      {c.label}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {memoryWon && (
            <div className="space-y-3">
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-center space-y-2">
                <p className="font-display font-bold text-emerald-800 text-base">
                  🎉 จับคู่ครบ 6 คู่ใน {memoryMoves} ครั้ง ({memorySec} วินาที)! สมาธิดีเยี่ยมเลย
                </p>
                <button
                  type="button"
                  onClick={initMemoryGame}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 text-white font-display text-sm font-semibold"
                >
                  เล่นอีกรอบ
                </button>
              </div>
              {renderPostTestBanner()}
            </div>
          )}
        </div>
      )}

      {/* GAME 3: CATCH THE HEARTS */}
      {activeTab === 'catch' && (
        <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-soft border border-pink-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-lg text-ink">
                💖 เกมเก็บหัวใจเพื่อสะสมคะแนนกำลังใจ (Catch the Hearts)
              </h3>
              <p className="text-xs sm:text-sm text-ink-muted">
                ลากหรือกดปุ่มซ้าย-ขวา พาน้องบัดดี้รับหัวใจ 💖 และดาว ⭐ หลบเมฆฝน ⛈️ (30 วินาที)
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-3.5 py-1.5 rounded-xl bg-sky-50 border border-sky-200 font-display font-bold text-sky-800 text-sm">
                ⏱️ {catchTime} วิ
              </span>
              <span className="px-3.5 py-1.5 rounded-xl bg-pink-50 border border-pink-200 font-display font-bold text-pink-700 text-sm">
                💖 {catchScore}
              </span>
              <button
                type="button"
                onClick={startCatchGame}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-pink-500 hover:bg-pink-600 text-white font-display font-semibold text-sm shadow-sm transition"
              >
                เริ่ม / เริ่มใหม่
              </button>
            </div>
          </div>

          <div
            ref={catchWrapperRef}
            className="relative w-full max-w-2xl mx-auto rounded-3xl overflow-hidden border-2 border-pink-100 bg-gradient-to-b from-[#E0F4FF] to-[#FFF6E5]"
          >
            <canvas
              ref={catchCanvasRef}
              onPointerMove={(e) => catchRunning && handleCanvasPointer(e.clientX)}
              onPointerDown={(e) => catchRunning && handleCanvasPointer(e.clientX)}
              className="block w-full h-80 sm:h-96 touch-none"
            />
            {!catchRunning && (
              <div className="absolute inset-0 bg-white/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center">
                <div className="text-5xl mb-2">☁️💖</div>
                <h4 className="font-display font-bold text-lg text-ink">
                  {catchFinalScore !== null
                    ? `จบเกม! เก็บหัวใจได้ ${catchFinalScore} คะแนน 💖`
                    : 'ช่วยน้องบัดดี้เก็บหัวใจกำลังใจ!'}
                </h4>
                <p className="text-sm text-ink-muted max-w-md mt-1">
                  {catchFinalScore !== null
                    ? 'รับพลังใจไปเต็มกระเป๋าเลยนะคนเก่ง!'
                    : 'ใช้นิ้วแตะลากบนจอ หรือใช้ปุ่มซ้าย-ขวาด้านล่าง เก็บ 💖 (+10) และ ⭐ (+20) ระวังเมฆฝน ⛈️ (-10)'}
                </p>
                <button
                  type="button"
                  onClick={startCatchGame}
                  className="mt-4 min-h-[44px] px-6 py-3 rounded-2xl bg-gradient-to-r from-[#FF8FB1] to-[#60B5FF] text-white font-display font-semibold shadow-md hover:opacity-95 transition"
                >
                  ▶️ เริ่มเก็บหัวใจ
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-3 max-w-md mx-auto">
            <button
              type="button"
              onPointerDown={() => {
                catchMoveDirRef.current = -1;
              }}
              onPointerUp={() => {
                catchMoveDirRef.current = 0;
              }}
              onPointerLeave={() => {
                catchMoveDirRef.current = 0;
              }}
              className="flex-1 min-h-[46px] py-3.5 rounded-2xl bg-sky-100 hover:bg-sky-200 active:bg-sky-300 text-sky-900 font-display font-bold text-sm sm:text-base select-none transition"
            >
              ⬅️ เลื่อนซ้าย
            </button>
            <button
              type="button"
              onPointerDown={() => {
                catchMoveDirRef.current = 1;
              }}
              onPointerUp={() => {
                catchMoveDirRef.current = 0;
              }}
              onPointerLeave={() => {
                catchMoveDirRef.current = 0;
              }}
              className="flex-1 min-h-[46px] py-3.5 rounded-2xl bg-sky-100 hover:bg-sky-200 active:bg-sky-300 text-sky-900 font-display font-bold text-sm sm:text-base select-none transition"
            >
              เลื่อนขวา ➡️
            </button>
          </div>

          {catchFinalScore !== null && renderPostTestBanner()}
        </div>
      )}

      {/* GAME 4: POSITIVE SELF-TALK QUIZ */}
      {activeTab === 'quiz' && (
        <div className="bg-white rounded-3xl p-4 sm:p-6 shadow-soft border border-amber-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="font-display font-bold text-lg text-ink">
                💬 เกมเลือกคำพูดเชิงบวกเพื่อเติมพลังใจ (Positive Self-Talk)
              </h3>
              <p className="text-xs sm:text-sm text-ink-muted">
                ฝึกปรับมุมมองความคิด (Cognitive Reframing) จากสถานการณ์จริงของนักศึกษาพยาบาล
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 font-display font-bold text-amber-800 text-sm">
                ข้อที่ {quizIdx + 1}/{QUIZ_QUESTIONS.length}
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-pink-50 border border-pink-200 font-display font-bold text-pink-700 text-sm">
                ⚡ พลังใจ {quizScore}
              </span>
              <button
                type="button"
                onClick={initQuizGame}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-display font-semibold text-sm transition"
              >
                เริ่มใหม่
              </button>
            </div>
          </div>

          <div className="w-full bg-slate-100 h-3 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#FF8FB1] to-[#5CC9A7] transition-all duration-300"
              style={{ width: `${((quizIdx + 1) / QUIZ_QUESTIONS.length) * 100}%` }}
            />
          </div>

          {!quizDone ? (
            <div className="space-y-4 pt-1">
              <div className="rounded-2xl bg-pastelCream p-5 border border-amber-100">
                <span className="text-xs font-display font-semibold text-amber-700 bg-white px-2.5 py-1 rounded-full">
                  สถานการณ์จำลอง
                </span>
                <p className="font-display font-semibold text-base sm:text-lg text-ink mt-2.5 leading-relaxed">
                  {currentQuiz.scenario}
                </p>
              </div>

              <div className="space-y-2.5">
                {currentQuiz.options.map((opt, idx) => {
                  const chosen = quizAnswered === idx;
                  const answered = quizAnswered !== null;
                  let cls =
                    'w-full min-h-[46px] text-left p-4 rounded-2xl border-2 font-display text-sm sm:text-base transition ';
                  if (!answered) {
                    cls += 'border-slate-100 bg-pastelCream/40 hover:bg-sky-50 hover:border-sky-200';
                  } else if (chosen) {
                    cls += opt.good
                      ? 'border-emerald-400 bg-emerald-50 text-emerald-950 font-semibold'
                      : 'border-rose-300 bg-rose-50 text-rose-950';
                  } else {
                    cls += 'border-slate-100 bg-white opacity-70';
                  }

                  return (
                    <button
                      key={opt.text}
                      type="button"
                      disabled={answered}
                      onClick={() => handleQuizAnswer(idx)}
                      className={cls}
                    >
                      {opt.text}
                    </button>
                  );
                })}
              </div>

              {quizAnswered !== null && (
                <div
                  className={`rounded-2xl p-4 border text-sm leading-relaxed ${
                    currentQuiz.options[quizAnswered].good
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  <strong>
                    {currentQuiz.options[quizAnswered].good
                      ? '💖 เยี่ยมมาก!'
                      : '💡 มุมมองจากน้องบัดดี้:'}
                  </strong>{' '}
                  {currentQuiz.options[quizAnswered].feedback}
                </div>
              )}

              {quizAnswered !== null && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleQuizNext}
                    className="min-h-[42px] px-6 py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-sm transition"
                  >
                    {quizIdx + 1 < QUIZ_QUESTIONS.length ? 'ข้อถัดไป ➡️' : 'ดูสรุปผล 🌟'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-3xl bg-gradient-to-br from-[#FFE8F0] to-[#FFF6E5] p-6 text-center space-y-3 border border-pink-200">
                <div className="text-5xl">🌟</div>
                <h4 className="font-display font-bold text-xl text-ink">
                  เติมพลังใจครบทั้ง {QUIZ_QUESTIONS.length} สถานการณ์แล้ว!
                </h4>
                <p className="text-sm sm:text-base text-ink max-w-lg mx-auto">
                  คุณได้คะแนนพลังใจเชิงบวก {quizScore} / {QUIZ_QUESTIONS.length * 10} คะแนน! อย่าลืมใจดีกับตัวเองในทุกสถานการณ์นะ 💖
                </p>
                <button
                  type="button"
                  onClick={initQuizGame}
                  className="min-h-[44px] px-6 py-3 rounded-2xl bg-pink-500 hover:bg-pink-600 text-white font-display font-semibold text-sm shadow-sm"
                >
                  เล่นใหม่อีกครั้ง
                </button>
              </div>
              {renderPostTestBanner()}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
