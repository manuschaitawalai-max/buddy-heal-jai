import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppState, ChartPeriod, UserTestFeedback, ViewName } from '../types/app';
import {
  copyToClipboardSafe,
  DEFAULT_STUDENT_NAME,
  formatThaiDateTime,
  get21DayStats,
  getLocalDateKey,
  getWeeklyQuestStats,
  isDefaultPlaceholderName,
} from '../utils/helpers';
import {
  classifyStressTier,
  computeEngagementSummary,
  evaluatePrePostFollowUp,
  getPersonalizedPlan,
  MIND_QUEST_GAMES_META,
  RELAXING_GAMES_META,
  scoreTpss10,
  STRESS_TIER_META,
} from '../utils/stressSegmentation';

interface ProgressViewProps {
  state: AppState;
  onCopySummary: (type: 'all') => void;
  onSeedDemoData: () => void;
  onConfirmClearAllData: () => void;
  onNavigate: (view: ViewName) => void;
  onSubmitTestFeedback: (fb: UserTestFeedback) => void;
  onDeleteEntireAccount: () => Promise<void>;
  onToast: (emoji: string, text: string) => void;
}

interface SelfTestResult {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

const CHART_HEADINGS: Record<ChartPeriod, string> = {
  day: '📈 กราฟแนวโน้มอารมณ์รายวัน (7 วันล่าสุด)',
  month: '📆 กราฟแนวโน้มอารมณ์รายเดือน (6 เดือนล่าสุด)',
  year: '🗓️ กราฟแนวโน้มอารมณ์รายปี (3 ปีล่าสุด)',
};

const THAI_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const TESTER_ROLES = [
  'นักศึกษาพยาบาล (กลุ่มเป้าหมาย BCNB)',
  'อาจารย์ / ผู้ทรงคุณวุฒิ',
  'เพื่อน / ผู้ทดลองใช้งานทั่วไป',
];

const ISSUE_OPTIONS: { value: UserTestFeedback['issueType']; label: string }[] = [
  { value: 'no_issue', label: '✅ ใช้งานได้ดี ไม่พบข้อผิดพลาด' },
  { value: 'ui_mobile', label: '📱 หน้าจอมือถือ/เลย์เอาต์' },
  { value: 'logic_flow', label: '⚙️ ตรรกะ Pre/Post หรือคำแนะนำ' },
  { value: 'content', label: '📝 เนื้อหาเกม/คำถาม' },
  { value: 'other', label: '💡 ข้อเสนอแนะอื่น ๆ' },
];

export function ProgressView({
  state,
  onCopySummary,
  onSeedDemoData,
  onConfirmClearAllData,
  onNavigate,
  onSubmitTestFeedback,
  onDeleteEntireAccount,
  onToast,
}: ProgressViewProps) {
  const [chartPeriod, setChartPeriod] = useState<ChartPeriod>('day');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [showErasureConfirm, setShowErasureConfirm] = useState(false);
  const [erasureBusy, setErasureBusy] = useState(false);

  // Automated Self-Test State
  const [selfTests, setSelfTests] = useState<SelfTestResult[] | null>(null);
  const [lastSelfTestTime, setLastSelfTestTime] = useState<string>('');

  // UAT Feedback Form State
  const [testerRole, setTesterRole] = useState(TESTER_ROLES[0]);
  const [usabilityScore, setUsabilityScore] = useState(5);
  const [issueType, setIssueType] = useState<UserTestFeedback['issueType']>('no_issue');
  const [uatComment, setUatComment] = useState('');
  const [deviceInfo, setDeviceInfo] = useState(() => {
    if (typeof window === 'undefined') return 'Web Browser';
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    return `${window.innerWidth}x${window.innerHeight} (${touch ? 'Mobile/Touch' : 'Desktop'})`;
  });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const updateDevice = () => {
      const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
      setDeviceInfo(`${window.innerWidth}x${window.innerHeight} (${touch ? 'Mobile/Touch' : 'Desktop'})`);
    };
    window.addEventListener('resize', updateDevice);
    return () => window.removeEventListener('resize', updateDevice);
  }, []);

  const drawMoodChart = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth || 320;
    const height = container.clientHeight || 220;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const pointsData: { label: string; avg: number | null; emoji: string }[] = [];
    const now = new Date();

    if (chartPeriod === 'day') {
      for (let i = 6; i >= 0; i--) {
        const d = new Date();
        d.setDate(now.getDate() - i);
        const dKey = getLocalDateKey(d);
        const dayLogs = state.moodHistory.filter(
          (m) => getLocalDateKey(new Date(m.timestamp)) === dKey
        );
        const avg =
          dayLogs.length > 0
            ? dayLogs.reduce((s, x) => s + x.score, 0) / dayLogs.length
            : null;
        pointsData.push({
          label: `${d.getDate()}/${d.getMonth() + 1}`,
          avg,
          emoji: dayLogs[0] ? dayLogs[0].emoji : '',
        });
      }
    } else if (chartPeriod === 'month') {
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const mLogs = state.moodHistory.filter((m) =>
          getLocalDateKey(new Date(m.timestamp)).startsWith(ym)
        );
        const avg =
          mLogs.length > 0
            ? mLogs.reduce((s, x) => s + x.score, 0) / mLogs.length
            : null;
        pointsData.push({
          label: THAI_MONTHS[d.getMonth()],
          avg,
          emoji: mLogs.length ? '🌸' : '',
        });
      }
    } else {
      for (let i = 2; i >= 0; i--) {
        const yr = now.getFullYear() - i;
        const yLogs = state.moodHistory.filter((m) =>
          getLocalDateKey(new Date(m.timestamp)).startsWith(String(yr))
        );
        const avg =
          yLogs.length > 0
            ? yLogs.reduce((s, x) => s + x.score, 0) / yLogs.length
            : null;
        pointsData.push({
          label: `พ.ศ. ${yr + 543}`,
          avg,
          emoji: yLogs.length ? '⭐' : '',
        });
      }
    }

    const padL = 34;
    const padR = 20;
    const padT = 26;
    const padB = 34;
    const plotW = Math.max(40, width - padL - padR);
    const plotH = Math.max(40, height - padT - padB);

    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.font = '11px Prompt, sans-serif';
    ctx.fillStyle = '#69657D';
    ctx.textAlign = 'right';

    for (let level = 1; level <= 5; level++) {
      const y = padT + plotH - ((level - 1) / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();
      ctx.fillText(String(level), padL - 8, y + 4);
    }

    const denom = Math.max(1, pointsData.length - 1);
    const coords = pointsData.map((pt, idx) => ({
      x: pointsData.length === 1 ? padL + plotW / 2 : padL + (idx / denom) * plotW,
      y: pt.avg !== null ? padT + plotH - ((pt.avg - 1) / 4) * plotH : null,
      ...pt,
    }));

    ctx.textAlign = 'center';
    coords.forEach((c) => {
      ctx.fillStyle = '#69657D';
      ctx.fillText(c.label, c.x, height - 10);
    });

    const validCoords = coords.filter((c): c is typeof c & { y: number } => c.y !== null);
    if (validCoords.length >= 2) {
      const grad = ctx.createLinearGradient(padL, 0, width - padR, 0);
      grad.addColorStop(0, '#60B5FF');
      grad.addColorStop(0.5, '#5CC9A7');
      grad.addColorStop(1, '#FF8FB1');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      validCoords.forEach((c, idx) => {
        if (idx === 0) ctx.moveTo(c.x, c.y);
        else ctx.lineTo(c.x, c.y);
      });
      ctx.stroke();
    }

    coords.forEach((c) => {
      if (c.y !== null) {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#60B5FF';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (c.emoji) {
          ctx.font = '15px serif';
          ctx.fillText(c.emoji, c.x, c.y - 14);
        }
      }
    });

    if (validCoords.length === 0) {
      ctx.fillStyle = '#69657D';
      ctx.font = '12px Prompt, sans-serif';
      ctx.fillText(
        'ยังไม่มีบันทึกอารมณ์ในช่วงเวลานี้ ลองเช็กอินอารมณ์เพื่อดูกราฟนะ 🌤️',
        width / 2,
        padT + plotH / 2
      );
    }
  }, [chartPeriod, state.moodHistory]);

  useEffect(() => {
    drawMoodChart();
    const container = containerRef.current;
    let observer: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => drawMoodChart());
      observer.observe(container);
    }
    window.addEventListener('resize', drawMoodChart);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', drawMoodChart);
    };
  }, [drawMoodChart]);

  const runSelfDiagnostic = () => {
    const tNormal0 = classifyStressTier(0, 0) === 'normal';
    const tNormal13 = classifyStressTier(13, 0) === 'normal';
    const tMod14 = classifyStressTier(14, 0) === 'moderate';
    const tMod26 = classifyStressTier(26, 0) === 'moderate';
    const tHigh27 = classifyStressTier(27, 0) === 'high';
    const tHighSafety = classifyStressTier(5, 1) === 'high';
    const tpssReverseOk = scoreTpss10([2, 2, 2, 2, 2, 2, 2, 2, 2, 2]) === 20 && scoreTpss10([0, 0, 0, 4, 4, 0, 4, 4, 0, 0]) === 0;
    const segPassed = tNormal0 && tNormal13 && tMod14 && tMod26 && tHigh27 && tHighSafety && tpssReverseOk;

    const pNorm = getPersonalizedPlan('normal', []);
    const pMod = getPersonalizedPlan('moderate', ['quick_break']);
    const pHigh = getPersonalizedPlan('high', ['counsel']);
    const recPassed =
      pNorm.highStressWarning === null &&
      pMod.recommendedRelaxTab === 'bubble' &&
      Boolean(pHigh.highStressWarning) &&
      pHigh.actionCards[0]?.priority === 'referral';

    const samplePre = {
      phase: 'pre' as const,
      score: 20,
      safety: 0,
      answers: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
      tier: 'moderate' as const,
      needs: [],
      timestamp: 1,
      dateText: '',
    };
    const samplePostImproved = {
      phase: 'post' as const,
      score: 8,
      safety: 0,
      answers: [1, 1, 1, 3, 3, 1, 3, 3, 1, 1],
      tier: 'normal' as const,
      needs: [],
      timestamp: 2,
      dateText: '',
    };
    const samplePostWorsened = {
      phase: 'post' as const,
      score: 20,
      safety: 0,
      answers: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
      tier: 'moderate' as const,
      needs: [],
      timestamp: 2,
      dateText: '',
    };
    const samplePreLow = { ...samplePre, score: 8, tier: 'normal' as const };
    const samplePostRisk = { ...samplePostImproved, score: 6, safety: 1, tier: 'high' as const };

    const fuImp = evaluatePrePostFollowUp(samplePre, samplePostImproved);
    const fuWor = evaluatePrePostFollowUp(samplePreLow, samplePostWorsened);
    const fuRisk = evaluatePrePostFollowUp(samplePreLow, samplePostRisk);
    const fuPassed =
      fuImp.outcome === 'improved' &&
      !fuImp.needsProfessionalSupport &&
      fuWor.outcome === 'worsened' &&
      fuWor.needsProfessionalSupport &&
      fuRisk.outcome === 'high_risk' &&
      fuRisk.needsProfessionalSupport;

    const mqMetaOk =
      MIND_QUEST_GAMES_META.length === 6 &&
      MIND_QUEST_GAMES_META.every(
        (g) =>
          g.suitableTierText.trim().length > 0 &&
          g.targetAge.trim().length > 0 &&
          g.objective.trim().length > 0
      );
    const relaxMetaOk =
      RELAXING_GAMES_META.length === 4 &&
      RELAXING_GAMES_META.every(
        (g) =>
          g.suitableTierText.trim().length > 0 &&
          g.targetAge.trim().length > 0 &&
          g.objective.trim().length > 0
      );

    const pdpaShapeOk =
      typeof state.pdpaConsent?.accepted === 'boolean' &&
      typeof state.pdpaConsent?.acceptedAt === 'number' &&
      typeof state.pdpaConsent?.version === 'string';

    const results: SelfTestResult[] = [
      {
        id: 'seg',
        label: '1. ระบบแบ่งกลุ่มความเครียด T-PSS-10 (3 ระดับ) & Safety Screening',
        passed: segPassed,
        detail: segPassed
          ? '0–13=ปกติ, 14–26=ปานกลาง, 27–40 หรือ safety>=1=สูง พร้อมกลับคะแนนข้อ 4,5,7,8 (PASS)'
          : 'พบข้อผิดพลาดในเงื่อนไขแบ่งระดับ',
      },
      {
        id: 'rec',
        label: '2. ระบบแนะนำกิจกรรมอัตโนมัติตามระดับความเครียด & ความต้องการ',
        passed: recPassed,
        detail: recPassed
          ? 'แยกเส้นทางปกติ/ปานกลาง/สูง และแสดงคำเตือนส่งต่อผู้เชี่ยวชาญสำหรับระดับสูง (PASS)'
          : 'เส้นทางการแนะนำไม่ครบถ้วน',
      },
      {
        id: 'fu',
        label: '3. ระบบเปรียบเทียบ Pre/Post และส่งต่อหน่วยให้คำปรึกษาเมื่อผลแย่ลง',
        passed: fuPassed,
        detail: fuPassed
          ? 'improved -> กิจกรรมต่อเนื่อง, worsened/high_risk -> ส่งต่อ BCNB & 1323 (PASS)'
          : 'ตรรกะติดตามผลล้มเหลว',
      },
      {
        id: 'games',
        label: '4. ข้อมูลกำกับเกม Mind Quest (6 เกม) & เกมผ่อนคลาย (4 เกม)',
        passed: mqMetaOk && relaxMetaOk,
        detail:
          mqMetaOk && relaxMetaOk
            ? 'ระบุระดับความเครียด ช่วงอายุ 18–25 ปี และวัตถุประสงค์ครบทุกเกม (PASS)'
            : 'พบเกมที่ขาดข้อมูลกำกับ',
      },
      {
        id: 'pdpa',
        label: '5. โครงสร้าง PDPA Consent & สิทธิ์เจ้าของข้อมูล',
        passed: pdpaShapeOk,
        detail: pdpaShapeOk
          ? `เวอร์ชัน ${state.pdpaConsent.version} • สถานะยินยอม: ${state.pdpaConsent.accepted ? 'ยินยอมแล้ว' : 'ยังไม่บันทึก'} (PASS)`
          : 'โครงสร้างข้อมูล PDPA ไม่สมบูรณ์',
      },
    ];

    setSelfTests(results);
    setLastSelfTestTime(formatThaiDateTime(Date.now()));
    const allOk = results.every((r) => r.passed);
    onToast(allOk ? '🧪' : '⚠️', allOk ? 'ทดสอบ Logic ทั้ง 5 ส่วนผ่าน 100%!' : 'พบรายการที่ไม่ผ่านการทดสอบ');
  };

  const handleExportPdpaJson = () => {
    const safeExport = {
      exportedAt: new Date().toISOString(),
      app: 'Buddy Heal Jai & Mind Quest',
      student: {
        displayName: !isDefaultPlaceholderName(state.student.name)
          ? state.student.name
          : state.student.username
            ? state.student.username.split('@')[0]
            : DEFAULT_STUDENT_NAME,
        username: state.student.username,
        authProvider: state.student.authProvider,
      },
      pdpaConsent: state.pdpaConsent,
      userNeeds: state.userNeeds,
      preferredMethod: state.preferredMethod,
      preferredMethodNote: state.preferredMethodNote,
      points: state.points,
      healingActivities: state.healingActivities,
      stressPre: state.stressPre,
      stressPost: state.stressPost,
      stressHistory: state.stressHistory,
      moodHistory: state.moodHistory,
      mindQuest: state.mindQuest,
      challenge21: state.challenge21,
      journalEntries: state.journalEntries,
      favoriteAffirmations: state.favoriteAffirmations,
      referralRequests: state.referralRequests,
      testFeedbacks: state.testFeedbacks,
    };

    const blob = new Blob([JSON.stringify(safeExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `buddy-heal-jai-pdpa-export-${getLocalDateKey(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast('📥', 'ดาวน์โหลดสำเนาข้อมูลส่วนบุคคล (JSON) ตามสิทธิ์ PDPA แล้ว');
  };

  const handleSubmitUat = (e: React.FormEvent) => {
    e.preventDefault();
    const fb: UserTestFeedback = {
      id: `uat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      testerRole,
      usabilityScore,
      issueType,
      comment: uatComment.trim() || 'ทดลองใช้งานครบทุกขั้นตอนแล้ว',
      deviceInfo: deviceInfo.trim() || 'Web',
      timestamp: Date.now(),
    };
    onSubmitTestFeedback(fb);
    setUatComment('');
  };

  const handleCopyUatReport = async () => {
    const rows = state.testFeedbacks.slice(0, 10).map((f, i) => {
      const issueLabel = ISSUE_OPTIONS.find((o) => o.value === f.issueType)?.label || f.issueType;
      return `${i + 1}. [${f.testerRole}] คะแนนความพึงพอใจ ${f.usabilityScore}/5 | ${issueLabel} | อุปกรณ์: ${f.deviceInfo}\n   ความเห็น: ${f.comment}`;
    });
    const text = [
      '🧪 รายงานผลการทดสอบการใช้งานจริง (UAT) • Buddy Heal Jai',
      `จำนวนผู้ทดลองบันทึก: ${state.testFeedbacks.length} รายการ`,
      ...(rows.length ? rows : ['ยังไม่มีรายการบันทึก']),
    ].join('\n');
    await copyToClipboardSafe(text);
    onToast('📋', 'คัดลอกรายงาน UAT สำหรับส่งอาจารย์เรียบร้อยแล้ว');
  };

  const { completedCount } = get21DayStats(state.challenge21);
  const { completedWeeksCount } = getWeeklyQuestStats(state.challenge21);
  const engagement = computeEngagementSummary(state);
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
      {/* Top Praise & Export Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-[#E0F4FF] via-[#E2F8F0] to-[#FFE8F0] p-5 sm:p-6 shadow-soft border border-white flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-16 h-16 rounded-2xl bg-white shadow-sm flex items-center justify-center text-4xl shrink-0">
            🏆
          </div>
          <div className="text-center sm:text-left min-w-0">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span className="text-xs font-display font-semibold text-sky-700 bg-white/80 px-3 py-0.5 rounded-full">
                MY WELLBEING PROGRESS &amp; PDPA
              </span>
              {state.student.loggedIn && (
                <span className="text-xs font-display font-bold text-sky-900 bg-white/95 border border-sky-200 px-3 py-0.5 rounded-full">
                  👤 {displayHandle}
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-ink mt-1">
              สุขภาพใจ Before &amp; After, ความปลอดภัย &amp; การทดสอบระบบ
            </h2>
            <p className="text-sm text-ink mt-1">
              ติดตามการเปลี่ยนแปลงความเครียดก่อน–หลัง สะสมเหรียญรางวัล ตรวจสอบความปลอดภัย PDPA และบันทึกผลทดลองใช้งานจริง
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0 justify-center">
          <button
            type="button"
            onClick={() => onCopySummary('all')}
            className="px-3.5 py-2 min-h-[40px] rounded-2xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 font-display font-semibold text-xs transition"
          >
            📋 คัดลอกสรุปผลส่ง LINE
          </button>
          <button
            type="button"
            onClick={() => onNavigate('assessment')}
            className="px-3.5 py-2 min-h-[40px] rounded-2xl bg-pink-50 hover:bg-pink-100 text-pink-800 border border-pink-200 font-display font-semibold text-xs transition"
          >
            ⭐ เลือกวิธีผ่อนคลายที่ชอบ
          </button>
        </div>
      </div>

      {state.preferredMethod && (
        <div className="rounded-3xl bg-pink-50/75 border border-pink-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <span className="text-xs font-display font-bold text-pink-700">
              ⭐ วิธีการผ่อนคลายที่คุณชอบมากที่สุด
            </span>
            <p className="font-display font-bold text-sm sm:text-base text-ink">
              {state.preferredMethod}
            </p>
            {state.preferredMethodNote && (
              <p className="text-xs text-ink-muted">ความเห็นเพิ่มเติม: {state.preferredMethodNote}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('assessment')}
            className="shrink-0 px-3.5 py-2 min-h-[38px] rounded-xl bg-white hover:bg-pink-100 text-pink-800 border border-pink-200 font-display text-xs font-semibold transition"
          >
            ✏️ แก้ไขคำตอบ
          </button>
        </div>
      )}

      {/* 4 Stats Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-card border border-sky-100 min-w-0">
          <p className="text-xs text-ink-muted font-display">เช็กอินอารมณ์ทั้งหมด</p>
          <p className="text-2xl sm:text-3xl font-display font-bold text-sky-600 mt-1">
            {state.moodHistory.length}{' '}
            <span className="text-sm font-normal text-ink-muted">ครั้ง</span>
          </p>
        </div>
        <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-card border border-amber-100 min-w-0">
          <p className="text-xs text-ink-muted font-display">ชาเลนจ์ 21 วัน • Mind Quest</p>
          <p className="text-2xl sm:text-3xl font-display font-bold text-amber-500 mt-1">
            {completedCount}{' '}
            <span className="text-sm font-normal text-ink-muted">/ 21 วัน</span>
          </p>
          <p className="text-[11px] text-ink-muted mt-0.5 font-display">
            รายสัปดาห์: <strong className="text-emerald-700">{completedWeeksCount} / 3 สัปดาห์</strong>
          </p>
        </div>
        <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-card border border-pink-100 min-w-0">
          <p className="text-xs text-ink-muted font-display">คะแนนพลังใจสะสม</p>
          <p className="text-2xl sm:text-3xl font-display font-bold text-pink-500 mt-1">
            {state.points}{' '}
            <span className="text-sm font-normal text-ink-muted">แต้ม</span>
          </p>
        </div>
        <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-card border border-emerald-100 min-w-0">
          <p className="text-xs text-ink-muted font-display">กิจกรรมฮีลใจสำเร็จ</p>
          <p className="text-2xl sm:text-3xl font-display font-bold text-emerald-600 mt-1">
            {state.healingActivities}{' '}
            <span className="text-sm font-normal text-ink-muted">ครั้ง</span>
          </p>
        </div>
      </div>

      {/* A) Before & After Stress Comparison & History */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-soft border border-sky-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-lg text-ink">
              ⚖️ เปรียบเทียบความเครียดก่อน–หลังทำกิจกรรม (Pre-test vs Post-test)
            </h3>
            <p className="text-xs text-ink-muted">
              วัดผลการเปลี่ยนแปลงระดับความเครียด T-PSS-10 (0–40 คะแนน) พร้อมระบบติดตามผลและส่งต่อผู้เชี่ยวชาญอัตโนมัติ
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('assessment')}
            className="px-3.5 py-2 min-h-[40px] rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-display text-xs font-semibold transition"
          >
            📝 ทำ Pre/Post ในหน้าประเมิน
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-pastelCream/70 border border-amber-100 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-display font-bold text-ink">
                1️⃣ ก่อนเริ่มกิจกรรม (Pre-test)
              </span>
              {state.stressPre && (
                <span
                  className={`text-[11px] font-display font-semibold px-2.5 py-0.5 rounded-full border ${STRESS_TIER_META[state.stressPre.tier].badgeClass}`}
                >
                  {STRESS_TIER_META[state.stressPre.tier].thaiLabel}
                </span>
              )}
            </div>
            {state.stressPre ? (
              <>
                <div className="flex items-end justify-between">
                  <p className="text-2xl font-display font-bold text-ink">
                    {state.stressPre.score} <span className="text-xs font-normal text-ink-muted">/ 40 คะแนน</span>
                  </p>
                  <span className="text-[11px] text-ink-muted">{state.stressPre.dateText}</span>
                </div>
                <div className="w-full h-3 rounded-full bg-white border border-amber-100 overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all"
                    style={{ width: `${Math.min(100, Math.round((state.stressPre.score / 40) * 100))}%` }}
                  />
                </div>
              </>
            ) : (
              <p className="text-xs text-ink-muted py-2">
                ยังไม่มีผล Pre-test — กดเข้ากิจกรรมหรือไปที่หน้า “Pre/Post ประเมิน” เพื่อคัดกรองก่อนเริ่มค่ะ
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-pastelMint/35 border border-emerald-100 p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-display font-bold text-ink">
                2️⃣ หลังทำกิจกรรม (Post-test)
              </span>
              {state.stressPost && (
                <span
                  className={`text-[11px] font-display font-semibold px-2.5 py-0.5 rounded-full border ${STRESS_TIER_META[state.stressPost.tier].badgeClass}`}
                >
                  {STRESS_TIER_META[state.stressPost.tier].thaiLabel}
                </span>
              )}
            </div>
            {state.stressPost ? (
              <>
                <div className="flex items-end justify-between">
                  <p className="text-2xl font-display font-bold text-ink">
                    {state.stressPost.score} <span className="text-xs font-normal text-ink-muted">/ 40 คะแนน</span>
                  </p>
                  <span className="text-[11px] text-ink-muted">{state.stressPost.dateText}</span>
                </div>
                <div className="w-full h-3 rounded-full bg-white border border-emerald-100 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      state.stressPost.tier === 'high'
                        ? 'bg-rose-500'
                        : state.stressPost.tier === 'moderate'
                          ? 'bg-amber-400'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.round((state.stressPost.score / 40) * 100))}%` }}
                  />
                </div>
              </>
            ) : (
              <p className="text-xs text-ink-muted py-2">
                ยังไม่มีผล Post-test — หลังทำกิจกรรมแล้วอย่าลืมประเมินซ้ำเพื่อเทียบผล Before &amp; After นะคะ
              </p>
            )}
          </div>
        </div>

        {followUp && (
          <div
            className={`rounded-2xl p-4 border-2 space-y-2 ${
              followUp.needsProfessionalSupport
                ? 'bg-rose-50/90 border-rose-300 text-rose-950'
                : 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
            }`}
          >
            <p className="font-display font-bold text-sm">{followUp.headline}</p>
            <p className="text-xs leading-relaxed">{followUp.summary}</p>
            <p className="text-xs font-semibold pt-1">{followUp.nextStepTitle}</p>
            <p className="text-xs leading-relaxed">{followUp.nextStepDesc}</p>
            <div className="pt-1 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate(followUp.recommendedView)}
                className={`px-4 py-2 min-h-[40px] rounded-xl font-display font-semibold text-xs shadow-xs transition ${
                  followUp.needsProfessionalSupport
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {followUp.recommendedActionLabel}
              </button>
              {followUp.needsProfessionalSupport && (
                <a
                  href="tel:1323"
                  className="px-4 py-2 min-h-[40px] rounded-xl bg-white text-rose-700 border border-rose-300 font-display font-semibold text-xs flex items-center"
                >
                  📞 โทรสายด่วน 1323
                </a>
              )}
            </div>
          </div>
        )}

        {state.stressHistory.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-xs font-display font-semibold text-ink-muted">
              📜 ประวัติการคัดกรอง Pre/Post ล่าสุด ({state.stressHistory.length} รายการ)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {state.stressHistory.slice(0, 6).map((item, idx) => (
                <div
                  key={`${item.phase}_${item.timestamp}_${idx}`}
                  className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-display font-bold text-ink">
                      {item.phase === 'pre' ? 'Pre-test' : 'Post-test'} • {item.score}/40 คะแนน
                    </span>
                    <p className="text-[11px] text-ink-muted truncate">{item.dateText}</p>
                  </div>
                  <span
                    className={`text-[11px] font-display font-semibold px-2 py-0.5 rounded-full border shrink-0 ${STRESS_TIER_META[item.tier].badgeClass}`}
                  >
                    {STRESS_TIER_META[item.tier].thaiLabel}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* B) User Engagement & Milestones Card */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-card border border-amber-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-lg text-ink">
              🎖️ เหรียญรางวัลความมุ่งมั่น &amp; แรงจูงใจ (Engagement &amp; Rewards)
            </h3>
            <p className="text-xs text-ink-muted">
              สะสมความต่อเนื่องของการดูแลใจ เพื่อให้การป้องกันความเครียดเป็นนิสัยระยะยาว
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-xs font-display font-bold text-amber-800">
              🔥 ดูแลใจแล้ว {engagement.activeDaysCount} วัน
            </span>
            <span className="px-3 py-1 rounded-full bg-sky-50 border border-sky-200 text-xs font-display font-bold text-sky-800">
              🏅 ปลดล็อก {engagement.unlockedCount} / {engagement.badges.length} เหรียญ
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {engagement.badges.map((badge) => (
            <div
              key={badge.id}
              className={`rounded-2xl p-3.5 border flex items-start gap-3 transition ${
                badge.unlocked
                  ? 'bg-gradient-to-br from-amber-50/90 to-white border-amber-300 shadow-xs'
                  : 'bg-slate-50/70 border-slate-200 opacity-75'
              }`}
            >
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center text-2xl shrink-0 ${
                  badge.unlocked ? 'bg-white shadow-xs' : 'bg-slate-100 grayscale'
                }`}
              >
                {badge.emoji}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="font-display font-bold text-xs text-ink">{badge.title}</p>
                  {badge.unlocked ? (
                    <span className="text-[10px] font-display font-semibold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full">
                      ปลดล็อกแล้ว
                    </span>
                  ) : (
                    <span className="text-[10px] font-display text-slate-500">ยังไม่ปลดล็อก</span>
                  )}
                </div>
                <p className="text-[11px] text-ink-muted mt-0.5 leading-relaxed">{badge.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Mood Trend Chart (Daily / Monthly / Yearly Switcher) */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-soft border border-sky-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-lg text-ink">
              {CHART_HEADINGS[chartPeriod]}
            </h3>
            <p className="text-xs text-ink-muted">
              ระดับความสดใสของหัวใจจากบันทึกการเช็กอินจริง (1–5)
            </p>
          </div>
          <div className="inline-flex bg-sky-50 p-1 rounded-2xl border border-sky-100">
            {(
              [
                { id: 'day', label: 'รายวัน' },
                { id: 'month', label: 'รายเดือน' },
                { id: 'year', label: 'รายปี' },
              ] as { id: ChartPeriod; label: string }[]
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setChartPeriod(btn.id)}
                className={
                  chartPeriod === btn.id
                    ? 'px-3.5 py-1.5 rounded-xl text-xs font-display font-semibold bg-white text-sky-700 shadow-xs transition'
                    : 'px-3.5 py-1.5 rounded-xl text-xs font-display font-semibold text-ink-muted transition'
                }
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
        <div ref={containerRef} className="w-full h-60 relative overflow-hidden">
          <canvas ref={canvasRef} className="w-full h-full block" />
        </div>
      </div>

      {/* C) PDPA & Data Governance Center */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-soft border border-emerald-200 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-display font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
              🔒 DATA SECURITY &amp; PDPA COMPLIANCE
            </span>
            <h3 className="font-display font-bold text-lg text-ink mt-1.5">
              ศูนย์ความเป็นส่วนตัว ความปลอดภัยของฐานข้อมูล และสิทธิ์ตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล (PDPA)
            </h3>
          </div>
          <span className="text-xs font-display font-semibold px-3 py-1 rounded-full bg-slate-100 text-ink">
            สถานะความยินยอม:{' '}
            {state.pdpaConsent?.accepted
              ? `✅ ยินยอมแล้ว (v.${state.pdpaConsent.version})`
              : 'ℹ️ โหมดผู้เยี่ยมชมในเครื่อง'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-2xl bg-sky-50/70 border border-sky-100 p-4 space-y-1">
            <p className="font-display font-bold text-sky-900">1. สถานที่จัดเก็บข้อมูล</p>
            <p className="text-ink leading-relaxed">
              ข้อมูลโปรไฟล์ ผลประเมิน Pre/Post และบันทึกอารมณ์ถูกจัดเก็บอย่างเข้ารหัสบน{' '}
              <strong>Firebase Authentication &amp; Cloud Firestore</strong> (คอลเลกชันเฉพาะผู้ใช้{' '}
              <code>users/&#123;uid&#125;/...</code>) ร่วมกับแคชในอุปกรณ์ (<code>localStorage / IndexedDB</code>) เพื่อใช้งานต่อเนื่องเมื่อไม่มีสัญญาณ
            </p>
          </div>
          <div className="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-4 space-y-1">
            <p className="font-display font-bold text-emerald-900">2. การจำกัดสิทธิ์การเข้าถึง</p>
            <p className="text-ink leading-relaxed">
              ฐานข้อมูลบังคับใช้ <strong>Firestore Security Rules</strong> แบบ Strict Owner-Only (
              <code>request.auth.uid == ownerId</code>) อ่าน/เขียน/ลบได้เฉพาะเจ้าของบัญชีที่เข้าสู่ระบบแล้วเท่านั้น ผู้อื่นหรือบุคคลภายนอกไม่สามารถค้นหาหรืออ่านข้อมูลข้ามบัญชีได้
            </p>
          </div>
          <div className="rounded-2xl bg-purple-50/70 border border-purple-100 p-4 space-y-1">
            <p className="font-display font-bold text-purple-900">3. สิทธิ์เจ้าของข้อมูลตาม PDPA</p>
            <p className="text-ink leading-relaxed">
              จัดเก็บเฉพาะข้อมูลที่จำเป็นต่อการดูแลใจและงานวิจัยทางการพยาบาล ใช้เพื่อประเมินผลและให้คำแนะนำเท่านั้น คุณมีสิทธิ์ขอรับสำเนาข้อมูล (Export) และขอลบข้อมูลทั้งหมดถาวร (Right to Erasure) ได้ตลอดเวลา
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleExportPdpaJson}
            className="px-4 py-2.5 min-h-[42px] rounded-2xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-display font-semibold text-xs transition"
          >
            📥 ดาวน์โหลดข้อมูลของฉัน (JSON Export)
          </button>
          <button
            type="button"
            onClick={() => setShowErasureConfirm(true)}
            className="px-4 py-2.5 min-h-[42px] rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-display font-semibold text-xs transition"
          >
            🗑️ ลบบัญชีและข้อมูลทั้งหมดถาวร (PDPA Erasure)
          </button>
        </div>

        {showErasureConfirm && (
          <div className="rounded-2xl bg-rose-50 border-2 border-rose-300 p-4 space-y-3">
            <p className="text-xs sm:text-sm text-rose-950 font-display font-semibold">
              ⚠️ ยืนยันการใช้สิทธิ์ลบข้อมูลถาวร (Right to Erasure)?
            </p>
            <p className="text-xs text-rose-900 leading-relaxed">
              ระบบจะลบข้อมูลใน Cloud Firestore ทุกคอลเลกชัน, ลบบัญชีเข้าสู่ระบบ (หากยืนยันตัวตนล่าสุดอยู่) และล้างข้อมูลในอุปกรณ์นี้ทั้งหมดโดยไม่สามารถกู้คืนได้
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={erasureBusy}
                onClick={async () => {
                  setErasureBusy(true);
                  try {
                    await onDeleteEntireAccount();
                    setShowErasureConfirm(false);
                  } finally {
                    setErasureBusy(false);
                  }
                }}
                className="px-4 py-2 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-display text-xs font-semibold"
              >
                {erasureBusy ? '⏳ กำลังลบข้อมูลถาวร...' : 'ยืนยันลบบัญชีและข้อมูลถาวร'}
              </button>
              <button
                type="button"
                onClick={() => setShowErasureConfirm(false)}
                className="px-4 py-2 min-h-[40px] rounded-xl bg-white text-ink border border-slate-200 font-display text-xs font-semibold"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        )}
      </div>

      {/* D) System Testing & Real-User UAT Bug Report Panel */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-soft border border-indigo-100 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-display font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
              🧪 SYSTEM TESTING &amp; USER ACCEPTANCE TEST (UAT)
            </span>
            <h3 className="font-display font-bold text-lg text-ink mt-1.5">
              ระบบทดสอบความถูกต้องของ Logic และแบบบันทึกการทดลองใช้งานจริง
            </h3>
            <p className="text-xs text-ink-muted">
              ตรวจสอบฟังก์ชันคัดกรอง แนะนำกิจกรรม Pre/Post และเปิดให้ผู้ทดลองใช้งานจริงรายงานข้อผิดพลาด
            </p>
          </div>
          <button
            type="button"
            onClick={runSelfDiagnostic}
            className="px-4 py-2.5 min-h-[42px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-display font-semibold text-xs shadow-sm transition"
          >
            🧪 รันการทดสอบ Logic และฟังก์ชันทั้งหมดอัตโนมัติ
          </button>
        </div>

        {selfTests && (
          <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-display font-bold text-xs text-ink">
                ผลการทดสอบอัตโนมัติในเบราว์เซอร์ ({selfTests.filter((t) => t.passed).length}/{selfTests.length} ผ่าน)
              </p>
              <span className="text-[11px] text-ink-muted">เวลา: {lastSelfTestTime}</span>
            </div>
            <div className="space-y-2">
              {selfTests.map((t) => (
                <div
                  key={t.id}
                  className={`rounded-xl px-3 py-2 border text-xs ${
                    t.passed
                      ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                      : 'bg-rose-50 border-rose-200 text-rose-950'
                  }`}
                >
                  <p className="font-display font-bold">
                    {t.passed ? '✅' : '❌'} {t.label}
                  </p>
                  <p className="text-[11px] mt-0.5 opacity-90">{t.detail}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Real-User UAT & Bug Report Form */}
        <form
          onSubmit={handleSubmitUat}
          className="rounded-2xl bg-pastelCream/60 border border-amber-200 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-display font-bold text-sm text-ink">
              📋 บันทึกผลการทดลองใช้งานจริง / รายงานข้อผิดพลาด (UAT Log)
            </h4>
            {state.testFeedbacks.length > 0 && (
              <button
                type="button"
                onClick={() => void handleCopyUatReport()}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 font-display text-xs font-semibold"
              >
                📋 คัดลอกรายงาน UAT
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-display font-semibold text-ink mb-1">
                บทบาทผู้ทดลองใช้
              </label>
              <select
                value={testerRole}
                onChange={(e) => setTesterRole(e.target.value)}
                className="w-full max-w-full min-w-0 px-3 py-2.5 rounded-xl border border-amber-200 bg-white text-xs text-ink outline-none focus:border-sky-400"
              >
                {TESTER_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-display font-semibold text-ink mb-1">
                ประเภทปัญหาที่พบ / ผลการทดสอบ
              </label>
              <select
                value={issueType}
                onChange={(e) => setIssueType(e.target.value as UserTestFeedback['issueType'])}
                className="w-full max-w-full min-w-0 px-3 py-2.5 rounded-xl border border-amber-200 bg-white text-xs text-ink outline-none focus:border-sky-400"
              >
                {ISSUE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <span className="block text-xs font-display font-semibold text-ink mb-1">
                ความพึงพอใจและความง่ายในการใช้งาน (1–5)
              </span>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((score) => (
                  <button
                    key={score}
                    type="button"
                    onClick={() => setUsabilityScore(score)}
                    className={`w-9 h-9 rounded-xl font-display font-bold text-xs border transition ${
                      usabilityScore === score
                        ? 'bg-amber-400 border-amber-500 text-white shadow-xs'
                        : 'bg-white border-amber-200 text-ink hover:bg-amber-50'
                    }`}
                  >
                    {score}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-display font-semibold text-ink mb-1">
                ขนาดหน้าจอ / อุปกรณ์ที่ทดสอบ
              </label>
              <input
                type="text"
                value={deviceInfo}
                onChange={(e) => setDeviceInfo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs text-ink outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-display font-semibold text-ink mb-1">
              รายละเอียดข้อผิดพลาด หรือข้อเสนอแนะจากผู้ทดลองใช้
            </label>
            <textarea
              rows={2}
              value={uatComment}
              onChange={(e) => setUatComment(e.target.value)}
              placeholder="เช่น ลองใช้งานบนมือถือ ปุ่มกดง่าย แสดงผลแนะนำชัดเจน ไม่พบหน้าจอเอียง..."
              className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs sm:text-sm text-ink outline-none focus:border-sky-400"
            />
          </div>

          <button
            type="submit"
            className="px-4 py-2.5 min-h-[42px] rounded-2xl bg-sky-500 hover:bg-sky-600 text-white font-display font-semibold text-xs transition"
          >
            💾 บันทึกผลการทดลองใช้งานจริง
          </button>
        </form>

        {state.testFeedbacks.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-display font-bold text-ink">
              รายการบันทึกผล UAT ({state.testFeedbacks.length} รายการ)
            </p>
            <div className="space-y-2">
              {state.testFeedbacks.slice(0, 8).map((fb) => {
                const issueLabel =
                  ISSUE_OPTIONS.find((o) => o.value === fb.issueType)?.label || fb.issueType;
                return (
                  <div
                    key={fb.id}
                    className="rounded-2xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display font-bold text-ink">
                        {fb.testerRole} • ⭐ {fb.usabilityScore}/5
                      </span>
                      <span className="text-[11px] text-ink-muted">
                        {formatThaiDateTime(fb.timestamp)}
                      </span>
                    </div>
                    <p className="text-[11px] text-indigo-700 font-semibold">
                      {issueLabel} • อุปกรณ์: {fb.deviceInfo}
                    </p>
                    <p className="text-xs text-ink">{fb.comment}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Full Mood History List */}
      <div className="bg-white rounded-3xl p-5 sm:p-6 shadow-card border border-slate-100 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-bold text-lg text-ink">
            🗂️ บันทึกประวัติอารมณ์ทั้งหมด
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSeedDemoData}
              className="px-3.5 py-2 min-h-[40px] rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 font-display text-xs font-semibold transition"
            >
              ✨ เติมข้อมูลตัวอย่าง
            </button>
            <button
              type="button"
              onClick={() => setShowClearConfirm(true)}
              className="px-3.5 py-2 min-h-[40px] rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-display text-xs font-semibold transition"
            >
              🗑️ ล้างข้อมูลในบัญชีนี้
            </button>
          </div>
        </div>

        {showClearConfirm && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-rose-900 font-display">
              ยืนยันการลบประวัติอารมณ์ คะแนน และบันทึกทั้งหมดในบัญชีนี้ใช่ไหม?
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowClearConfirm(false);
                  onConfirmClearAllData();
                }}
                className="px-4 py-1.5 rounded-xl bg-rose-600 text-white font-display text-xs font-semibold"
              >
                ยืนยันลบข้อมูล
              </button>
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="px-4 py-1.5 rounded-xl bg-white text-ink border border-slate-200 font-display text-xs font-semibold"
              >
                ยกเลิก
              </button>
            </div>
          </div>
        )}

        {state.moodHistory.length === 0 ? (
          <div className="rounded-2xl bg-pastelCream/70 p-4 text-center text-sm text-ink-muted">
            ยังไม่มีประวัติการเช็กอินอารมณ์ ลองบันทึกความรู้สึกแรกของวันหรือกด “เติมข้อมูลตัวอย่าง” ด้านบนดูนะ 🌤️
          </div>
        ) : (
          <div className="space-y-2.5">
            {state.moodHistory.map((m) => (
              <div
                key={m.id}
                className="rounded-2xl bg-pastelCream/60 border border-amber-100/80 p-3.5 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="text-3xl leading-none mt-0.5 shrink-0">{m.emoji}</span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-bold text-sm text-ink">{m.label}</span>
                      <span className="text-xs text-ink-muted">
                        {formatThaiDateTime(m.timestamp)}
                      </span>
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
                    {m.note && (
                      <p className="text-xs sm:text-sm text-ink mt-1.5 break-words">“{m.note}”</p>
                    )}
                  </div>
                </div>
                <span className="text-xs font-display font-bold text-sky-700 bg-white px-2.5 py-1 rounded-full border border-sky-100 shrink-0">
                  ระดับ {m.score}/5
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
