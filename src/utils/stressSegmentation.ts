import type {
  AppState,
  FollowUpOutcome,
  GameTab,
  HealingTab,
  StressTestRecord,
  StressTier,
  ViewName,
} from '../types/app';
import { get21DayStats } from './helpers';

export interface StressTierMeta {
  tier: StressTier;
  thaiLabel: string;
  badgeText: string;
  scoreRangeText: string;
  careRole: string;
  summary: string;
  pathwayTitle: string;
  pathwaySteps: string[];
  cardBorder: string;
  badgeClass: string;
  titleColor: string;
  surfaceBg: string;
  requiresClinicalSafetyNotice: boolean;
}

export const TPSS10_REVERSE_INDICES = new Set<number>([3, 4, 6, 7]);

export function scoreTpss10(answers: number[]): number {
  let total = 0;
  for (let i = 0; i < 10; i++) {
    const raw = Number(answers[i] ?? 0);
    const clamped = Number.isFinite(raw) ? Math.min(4, Math.max(0, Math.round(raw))) : 0;
    total += TPSS10_REVERSE_INDICES.has(i) ? 4 - clamped : clamped;
  }
  return total;
}

export const STRESS_TIER_META: Record<StressTier, StressTierMeta> = {
  normal: {
    tier: 'normal',
    thaiLabel: 'ระดับปกติ',
    badgeText: 'ระดับปกติ (Prevention Path)',
    scoreRangeText: '0–13 คะแนน และไม่มีข้อคัดกรองความปลอดภัย',
    careRole: 'การป้องกันความเครียดและเสริมภูมิคุ้มกันทางใจ (Prevention)',
    summary:
      'สุขภาพใจของคุณอยู่ในเกณฑ์สมดุลดีมาก เหมาะสำหรับกิจกรรมเชิงป้องกันเพื่อเสริมความยืดหยุ่นทางจิตใจ (Resilience) และสะสมนิสัยดูแลใจต่อเนื่อง 21 วัน',
    pathwayTitle: 'เส้นทางแนะนำ: เสริมเกราะป้องกันใจและพัฒนาตนเอง',
    pathwaySteps: [
      '1. ฝึกสังเกตสัญญาณใจและจัดการปัญหาเชิงรุก (Mind Quest เกมที่ 1, 3, 4)',
      '2. เติมพลังบวกและฝึกคิดเชิงสร้างสรรค์ (เกมจับคู่ภาพ, เกมเลือกคำพูดเชิงบวก)',
      '3. เช็กอินอารมณ์ประจำวันและสะสมชาเลนจ์ 21 วันเพื่อรักษาสมดุลต่อเนื่อง',
    ],
    cardBorder: 'border-emerald-300',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    titleColor: 'text-emerald-700',
    surfaceBg: 'bg-emerald-50/70',
    requiresClinicalSafetyNotice: false,
  },
  moderate: {
    tier: 'moderate',
    thaiLabel: 'ระดับปานกลาง',
    badgeText: 'ระดับปานกลาง (Balance & Early Relief)',
    scoreRangeText: '14–26 คะแนน และไม่มีข้อคัดกรองความปลอดภัย',
    careRole: 'การป้องกันควบคู่การเยียวยาความเครียดเบื้องต้น (Prevention & Early Relief)',
    summary:
      'เริ่มมีความตึงเครียดสะสมจากการเรียน การสอบ หรือการขึ้นวอร์ด ซึ่งเป็นภาวะที่จัดการได้ด้วยกิจกรรมลดความตื่นตัวทางกายและปรับมุมมองความคิด',
    pathwayTitle: 'เส้นทางแนะนำ: ลดความตึงเครียดเฉพาะหน้า + ปรับสมดุลความคิด',
    pathwaySteps: [
      '1. เริ่มด้วยกิจกรรมลดความตึงตัวทันที: ฝึกหายใจ พุท-โธ (เกม 2) และคลายล็อกกล้ามเนื้อ (เกม 5)',
      '2. ระบายความตึงเครียดเบา ๆ ด้วยเกมแตะฟองสบู่ หรือเขียนระบายในมุมฮีลใจ',
      '3. ปรับมุมมองสถานการณ์บนวอร์ดด้วยเกมเลือกทางรอด (เกม 3) แล้วกลับมาทำ Post-test เพื่อติดตามผล',
    ],
    cardBorder: 'border-amber-300',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    titleColor: 'text-amber-700',
    surfaceBg: 'bg-amber-50/70',
    requiresClinicalSafetyNotice: false,
  },
  high: {
    tier: 'high',
    thaiLabel: 'ระดับสูง',
    badgeText: 'ระดับสูง (Gentle Relief & Professional Support)',
    scoreRangeText: '27–40 คะแนน หรือมีข้อคัดกรองความปลอดภัย ≥ 1',
    careRole: 'การปลอบประโลมเบื้องต้นและส่งต่อผู้เชี่ยวชาญอย่างปลอดภัย (ไม่ใช้เกมแทนการดูแล)',
    summary:
      'คุณกำลังเผชิญความเครียดระดับสูงหรือมีสัญญาณความเสี่ยงที่ควรได้รับการรับฟังและดูแลอย่างใกล้ชิด แนะนำให้พักจากกิจกรรมที่กดดัน ทำเฉพาะกิจกรรมสงบใจเบา ๆ และติดต่อผู้เชี่ยวชาญหรืออาจารย์ที่ปรึกษาทันที',
    pathwayTitle: 'เส้นทางแนะนำ: พักใจอย่างปลอดภัย + เชื่อมต่อหน่วยให้คำปรึกษา',
    pathwaySteps: [
      '1. แนะนำติดต่อหน่วยให้คำปรึกษาของสถาบัน (BCNB) อาจารย์ที่ปรึกษา หรือสายด่วน 1323 ทันที',
      '2. หากต้องการพักใจระหว่างรอคุย: เลือกเฉพาะกิจกรรมที่อ่อนโยนและไม่เร่งเวลา (ฝึกหายใจ พุท-โธ, เสียงฝนผ่อนคลาย, เขียนระบายปลอดภัย)',
      '3. หลีกเลี่ยงการฝืนทำภารกิจที่มีแรงกดดันเวลา และประเมิน Post-test / ติดตามผลกับอาจารย์ผู้ดูแล',
    ],
    cardBorder: 'border-rose-400',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    titleColor: 'text-rose-700',
    surfaceBg: 'bg-rose-50/80',
    requiresClinicalSafetyNotice: true,
  },
};

export interface UserNeedOption {
  id: string;
  label: string;
  shortLabel: string;
}

export const USER_NEED_OPTIONS: UserNeedOption[] = [
  { id: 'sleep', label: '😴 นอนหลับยาก / เพลียหลังลงเวร', shortLabel: 'ช่วยการนอนหลับ' },
  { id: 'ward_exam', label: '🏥 กดดันเรื่องขึ้นวอร์ด / สอบ OSCE / รายงาน', shortLabel: 'คลายกดดันวอร์ด/สอบ' },
  { id: 'vent', label: '☁️ อยากระบายความรู้สึก / อยากได้กำลังใจ', shortLabel: 'ระบาย & กำลังใจ' },
  { id: 'quick_break', label: '🫧 อยากพักสมองสั้น ๆ 1–3 นาที', shortLabel: 'พักสมองสั้นๆ' },
  { id: 'counsel', label: '🤝 ต้องการคำแนะนำหรือพูดคุยกับผู้เชี่ยวชาญ', shortLabel: 'ปรึกษาผู้เชี่ยวชาญ' },
];

export interface MindQuestGameMetadata {
  gameNum: number;
  stage: 1 | 2 | 3;
  stageName: string;
  title: string;
  suitableTiers: StressTier[];
  suitableTierText: string;
  targetAge: string;
  objective: string;
  duration: string;
  cautionForHigh?: string;
}

export const MIND_QUEST_GAMES_META: MindQuestGameMetadata[] = [
  {
    gameNum: 1,
    stage: 1,
    stageName: 'Calm Mind – สงบใจ',
    title: 'เกมที่ 1: จับสัญญาณความเครียด',
    suitableTiers: ['normal', 'moderate'],
    suitableTierText: 'ระดับปกติ – ปานกลาง',
    targetAge: 'อายุ 18–25 ปี (นักศึกษาพยาบาล/วัยอุดมศึกษา)',
    objective: 'ฝึกตระหนักรู้สัญญาณเตือนความเครียดทางกาย อารมณ์ และความคิดก่อนสะสมรุนแรง',
    duration: '~2 นาที',
  },
  {
    gameNum: 2,
    stage: 1,
    stageName: 'Calm Mind – สงบใจ',
    title: 'เกมที่ 2: พุทโธพิชิตความเครียด (4 วิ/รอบ)',
    suitableTiers: ['normal', 'moderate', 'high'],
    suitableTierText: 'ทุกระดับ (แนะนำเป็นพิเศษสำหรับระดับปานกลาง–สูง)',
    targetAge: 'อายุ 18–25 ปี ขึ้นไป (เหมาะกับทุกช่วงวัย)',
    objective: 'กระตุ้นระบบประสาทพาราซิมพาเทติกผ่านจังหวะหายใจช้า ลดชีพจรเต้นเร็วและความตื่นตระหนก',
    duration: '~3 นาที',
  },
  {
    gameNum: 3,
    stage: 2,
    stageName: 'Strong Mind – เข้มแข็งจากภายใน',
    title: 'เกมที่ 3: เลือกทางรอด',
    suitableTiers: ['normal', 'moderate'],
    suitableTierText: 'ระดับปกติ – ปานกลาง',
    targetAge: 'อายุ 18–25 ปี (นักศึกษาพยาบาล/วัยเริ่มทำงาน)',
    objective: 'พัฒนาทักษะการแก้ปัญหาเชิงรุก (Problem-Focused Coping) ในสถานการณ์ขึ้นวอร์ดและสอบ',
    duration: '~3 นาที',
    cautionForHigh: 'หากรู้สึกอ่อนล้ามาก แนะนำเริ่มจากเกมที่ 2 หรือพักฟังเสียงผ่อนคลายก่อนค่ะ',
  },
  {
    gameNum: 4,
    stage: 2,
    stageName: 'Strong Mind – เข้มแข็งจากภายใน',
    title: 'เกมที่ 4: เปิดหีบพลังใจ (I Have, I Am, I Can)',
    suitableTiers: ['normal', 'moderate', 'high'],
    suitableTierText: 'ระดับปกติ – ปานกลาง – สูง (ระยะฟื้นฟู)',
    targetAge: 'อายุ 18–25 ปี (วัยอุดมศึกษา)',
    objective: 'เสริมสร้างความยืดหยุ่นทางจิตใจ (Resilience) ตามกรอบของ Grotberg ให้เห็นคุณค่าและแรงสนับสนุนรอบตัว',
    duration: '~3 นาที',
  },
  {
    gameNum: 5,
    stage: 3,
    stageName: 'Happy Mind – เติมพลังใจ',
    title: 'เกมที่ 5: คลายล็อกกล้ามเนื้อ',
    suitableTiers: ['moderate', 'high', 'normal'],
    suitableTierText: 'ทุกระดับ (เด่นด้านคลายปวดตึงระดับปานกลาง–สูง)',
    targetAge: 'อายุ 18–25 ปี ขึ้นไป (วัยเรียนและทำงาน)',
    objective: 'ฝึกผ่อนคลายกล้ามเนื้อเป็นลำดับ (Progressive Muscle Relaxation) ลดอาการตึงคอ บ่า ไหล่หลังเลิกเวร',
    duration: '~4 นาที',
  },
  {
    gameNum: 6,
    stage: 3,
    stageName: 'Happy Mind – เติมพลังใจ',
    title: 'เกมที่ 6: เติมพลังใจให้ตัวเอง',
    suitableTiers: ['normal', 'moderate', 'high'],
    suitableTierText: 'ทุกระดับ (เน้นเมตตาต่อตนเอง)',
    targetAge: 'อายุ 18–25 ปี (นักศึกษาพยาบาล)',
    objective: 'เสริมความภาคภูมิใจในตนเอง (Self-Esteem) และวางแผนดูแลตนเองเชิงบวกที่ทำได้จริงในชีวิตประจำวัน',
    duration: '~3 นาที',
  },
];

export interface RelaxingGameMetadata {
  tab: GameTab;
  title: string;
  suitableTiers: StressTier[];
  suitableTierText: string;
  targetAge: string;
  objective: string;
  duration: string;
}

export const RELAXING_GAMES_META: RelaxingGameMetadata[] = [
  {
    tab: 'bubble',
    title: '1. แตะฟองสบู่คลายเครียด (Bubble Pop Calm)',
    suitableTiers: ['moderate', 'normal'],
    suitableTierText: 'ระดับปกติ – ปานกลาง',
    targetAge: 'อายุ 18–25 ปี (นักศึกษา/วัยรุ่น–ผู้ใหญ่ตอนต้น)',
    objective: 'ระบายความตึงเครียดเฉพาะหน้าและเบี่ยงเบนความกังวลระยะสั้นผ่านการตอบสนองทางสายตาและเสียงที่นุ่มนวล',
    duration: '30 วินาที/รอบ',
  },
  {
    tab: 'memory',
    title: '2. จับคู่ภาพฝึกสมาธิ (Mindful Memory Match)',
    suitableTiers: ['normal', 'moderate'],
    suitableTierText: 'ระดับปกติ – ปานกลาง',
    targetAge: 'อายุ 18–25 ปี ขึ้นไป',
    objective: 'ฝึกความจดจ่ออยู่กับปัจจุบัน (Mindful Focus) ลดความคิดฟุ้งซ่านหลังอ่านหนังสือหรือทำงาน',
    duration: '1–2 นาที',
  },
  {
    tab: 'catch',
    title: '3. เก็บหัวใจกำลังใจ (Catch the Hearts)',
    suitableTiers: ['normal'],
    suitableTierText: 'ระดับปกติ (เสริมความสดชื่น)',
    targetAge: 'อายุ 18–25 ปี (นักศึกษา)',
    objective: 'สร้างอารมณ์เชิงบวกและความสนุกสนานเบาสมอง เพื่อป้องกันความเบื่อหน่ายจากการเรียนหนัก',
    duration: '30 วินาที/รอบ',
  },
  {
    tab: 'quiz',
    title: '4. เลือกคำพูดเชิงบวก (Positive Self-Talk)',
    suitableTiers: ['normal', 'moderate'],
    suitableTierText: 'ระดับปกติ – ปานกลาง',
    targetAge: 'อายุ 18–25 ปี (นักศึกษาพยาบาล)',
    objective: 'ฝึกปรับกรอบความคิดเชิงบวก (Cognitive Reframing) และเมตตาต่อตนเองเมื่อเจอข้อผิดพลาดบนวอร์ด',
    duration: '2–3 นาที',
  },
];

export interface PersonalizedRecommendation {
  tier: StressTier;
  tierMeta: StressTierMeta;
  primaryView: ViewName;
  primaryLabel: string;
  recommendedMqGames: number[];
  recommendedRelaxTab: GameTab;
  recommendedHealingTab: HealingTab;
  actionCards: {
    id: string;
    icon: string;
    title: string;
    reason: string;
    view: ViewName;
    badge: string;
    priority: 'primary' | 'secondary' | 'referral';
  }[];
  highStressWarning: string | null;
}

export function classifyStressTier(score: number, safety: number): StressTier {
  const cleanScore = Number.isFinite(score) ? score : 0;
  const cleanSafety = Number.isFinite(safety) ? safety : 0;
  if (cleanSafety >= 1 || cleanScore >= 27) return 'high';
  if (cleanScore >= 14) return 'moderate';
  return 'normal';
}

export function getPersonalizedPlan(
  tier: StressTier,
  needs: string[] = []
): PersonalizedRecommendation {
  const tierMeta = STRESS_TIER_META[tier];
  const hasSleepNeed = needs.includes('sleep');
  const hasVentNeed = needs.includes('vent');
  const hasQuickBreak = needs.includes('quick_break');
  const hasCounselNeed = needs.includes('counsel');

  if (tier === 'high') {
    return {
      tier,
      tierMeta,
      primaryView: hasCounselNeed ? 'assessment' : 'mindquest',
      primaryLabel: hasCounselNeed ? 'ติดต่อผู้เชี่ยวชาญ / ขอคำปรึกษา' : 'เริ่มฝึกหายใจ พุท-โธ สงบใจ',
      recommendedMqGames: [2, 5, 4],
      recommendedRelaxTab: 'bubble',
      recommendedHealingTab: hasSleepNeed ? 'sleepmusic' : 'journal',
      actionCards: [
        {
          id: 'referral',
          icon: '🆘',
          title: 'ติดต่ออาจารย์ที่ปรึกษา / หน่วยให้คำปรึกษาสถาบัน / 1323',
          reason:
            'ผลคัดกรองอยู่ในระดับสูง เกมไม่สามารถใช้ทดแทนการดูแลจากผู้เชี่ยวชาญได้ แนะนำพูดคุยกับผู้เชี่ยวชาญทันที',
          view: 'assessment',
          badge: 'สำคัญที่สุด',
          priority: 'referral',
        },
        {
          id: 'putho',
          icon: '🪷',
          title: 'Mind Quest เกมที่ 2: ฝึกหายใจ พุท-โธ (ไม่มีแรงกดดัน)',
          reason: 'ช่วยชะลอจังหวะการเต้นของหัวใจและลดความกระสับกระส่ายใน 3 นาที',
          view: 'mindquest',
          badge: 'กิจกรรมสงบใจ',
          priority: 'primary',
        },
        {
          id: 'healing',
          icon: hasSleepNeed ? '🌙' : '☁️',
          title: hasSleepNeed
            ? 'มุมฮีลใจ: เสียงฝน & เพลงช่วยการนอนหลับ'
            : 'มุมฮีลใจ: พื้นที่ปลอดภัยเขียนระบายความรู้สึก',
          reason: hasSleepNeed
            ? 'ตรงกับความต้องการช่วยการนอนหลับ ลดสิ่งเร้าก่อนพักผ่อน'
            : 'ช่วยให้ได้ระบายความอึดอัดใจอย่างปลอดภัยเป็นส่วนตัว',
          view: 'healing',
          badge: 'อ่อนโยนต่อใจ',
          priority: 'secondary',
        },
      ],
      highStressWarning:
        '⚠️ ข้อควรคำนึงด้านความปลอดภัย: เนื่องจากความเครียดอยู่ในระดับสูง กิจกรรมในแอปใช้เพื่อช่วยให้ผ่อนคลายเบื้องต้นเท่านั้น ไม่สามารถทดแทนการประเมินหรือการดูแลจากนักจิตวิทยา แพทย์ หรืออาจารย์ที่ปรึกษาได้',
    };
  }

  if (tier === 'moderate') {
    return {
      tier,
      tierMeta,
      primaryView: hasQuickBreak ? 'games' : 'mindquest',
      primaryLabel: hasQuickBreak
        ? 'เริ่มพักสมองด้วยเกมแตะฟองสบู่'
        : 'เริ่มภารกิจ Calm & Strong Mind',
      recommendedMqGames: [2, 5, 3, 6],
      recommendedRelaxTab: hasQuickBreak ? 'bubble' : 'quiz',
      recommendedHealingTab: hasSleepNeed
        ? 'sleepmusic'
        : hasVentNeed
          ? 'journal'
          : 'affirmations',
      actionCards: [
        {
          id: 'mq_breath_pmr',
          icon: '💪',
          title: 'Mind Quest: หายใจ พุท-โธ (เกม 2) & คลายล็อกกล้ามเนื้อ (เกม 5)',
          reason: 'ลดความตึงเครียดทางร่างกายและปรับสมดุลระบบประสาทอย่างเป็นขั้นตอน',
          view: 'mindquest',
          badge: 'แนะนำอันดับ 1',
          priority: 'primary',
        },
        {
          id: 'relax_bubble',
          icon: '🫧',
          title: hasQuickBreak
            ? 'เกมผ่อนคลาย: แตะฟองสบู่คลายเครียด'
            : 'เกมผ่อนคลาย: เลือกคำพูดเชิงบวก (Positive Self-Talk)',
          reason: hasQuickBreak
            ? 'ช่วยเบี่ยงเบนความกังวลระยะสั้นใน 30 วินาทีระหว่างพักอ่านหนังสือ'
            : 'ช่วยปรับมุมมองความกดดันจากการขึ้นวอร์ดหรือการสอบให้ผ่อนคลายขึ้น',
          view: 'games',
          badge: 'ปรับอารมณ์เร็ว',
          priority: 'secondary',
        },
        {
          id: 'healing_custom',
          icon: hasSleepNeed ? '🌙' : '💌',
          title: hasSleepNeed
            ? 'มุมฮีลใจ: เพลงผ่อนคลาย & สุขอนามัยการนอน'
            : 'มุมฮีลใจ: การ์ดกำลังใจ & เขียนระบาย',
          reason: 'เสริมพลังใจและลดการคิดวนซ้ำก่อนเข้านอนหรือหลังเลิกเวร',
          view: 'healing',
          badge: 'ดูแลต่อเนื่อง',
          priority: 'secondary',
        },
      ],
      highStressWarning: null,
    };
  }

  // Normal tier -> Prevention & growth
  return {
    tier,
    tierMeta,
    primaryView: 'mindquest',
    primaryLabel: 'เริ่มเส้นทางป้องกันความเครียด (Mind Quest)',
    recommendedMqGames: [1, 3, 4, 6],
    recommendedRelaxTab: hasQuickBreak ? 'catch' : 'memory',
    recommendedHealingTab: hasSleepNeed ? 'sleepmusic' : 'affirmations',
    actionCards: [
      {
        id: 'mq_prevention',
        icon: '🏅',
        title: 'Mind Quest: จับสัญญาณความเครียด (เกม 1) & หีบพลังใจ (เกม 4)',
        reason: 'เสริมภูมิคุ้มกันทางจิตใจ (Prevention) และสะสมภารกิจครบ 21 วัน',
        view: 'mindquest',
        badge: 'ป้องกันความเครียด',
        priority: 'primary',
      },
      {
        id: 'games_focus',
        icon: '🃏',
        title: 'เกมผ่อนคลาย: จับคู่ภาพฝึกสมาธิ & เก็บหัวใจกำลังใจ',
        reason: 'ช่วยฝึกโฟกัสและความสดชื่นระหว่างเตรียมสอบหรืออ่านตำรา',
        view: 'games',
        badge: 'เสริมสมาธิ',
        priority: 'secondary',
      },
      {
        id: 'mood_track',
        icon: '😊',
        title: 'เช็กอินอารมณ์ & มุมฮีลใจประจำวัน',
        reason: 'บันทึกความรู้สึกสม่ำเสมอเพื่อให้รู้ทันความเปลี่ยนแปลงของใจทุกวัน',
        view: hasSleepNeed ? 'healing' : 'mood',
        badge: 'รักษาสมดุล',
        priority: 'secondary',
      },
    ],
    highStressWarning: null,
  };
}

export interface FollowUpEvaluation {
  outcome: FollowUpOutcome;
  preScore: number;
  postScore: number;
  scoreDiff: number;
  preTier: StressTier;
  postTier: StressTier;
  headline: string;
  summary: string;
  nextStepTitle: string;
  nextStepDesc: string;
  needsProfessionalSupport: boolean;
  recommendedView: ViewName;
  recommendedActionLabel: string;
}

export function evaluatePrePostFollowUp(
  pre: StressTestRecord,
  post: StressTestRecord
): FollowUpEvaluation {
  const scoreDiff = post.score - pre.score;
  const preTierLabel = STRESS_TIER_META[pre.tier].thaiLabel;
  const postTierLabel = STRESS_TIER_META[post.tier].thaiLabel;

  // High risk or worsened triggers institutional follow-up referral
  if (post.safety >= 1 || post.tier === 'high') {
    return {
      outcome: 'high_risk',
      preScore: pre.score,
      postScore: post.score,
      scoreDiff,
      preTier: pre.tier,
      postTier: post.tier,
      headline: '⚠️ พบระดับความเครียดสูงหรือสัญญาณเสี่ยง • แนะนำพบผู้เชี่ยวชาญ',
      summary: `คะแนน Pre-test ${pre.score}/40 (${preTierLabel}) → Post-test ${post.score}/40 (${postTierLabel}) ${scoreDiff < 0 ? `(ลดลง ${Math.abs(scoreDiff)} คะแนน แต่ยังอยู่ในเกณฑ์สูง)` : scoreDiff > 0 ? `(เพิ่มขึ้น +${scoreDiff} คะแนน)` : '(คงที่ในระดับสูง)'}`,
      nextStepTitle: 'ระบบติดตามผล: ส่งต่อผู้เชี่ยวชาญและหน่วยให้คำปรึกษาของสถาบัน',
      nextStepDesc:
        'ความเครียดยังคงอยู่ในระดับสูง หรือมีข้อคัดกรองความปลอดภัย กรุณาติดต่อหน่วยให้คำปรึกษาของวิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ อาจารย์ที่ปรึกษา หรือสายด่วน 1323 ทันที โดยไม่ใช้เกมทดแทนการดูแลจากผู้เชี่ยวชาญค่ะ',
      needsProfessionalSupport: true,
      recommendedView: 'assessment',
      recommendedActionLabel: '📞 เปิดช่องทางติดต่ออาจารย์ที่ปรึกษา / 1323',
    };
  }

  if (scoreDiff > 0) {
    return {
      outcome: 'worsened',
      preScore: pre.score,
      postScore: post.score,
      scoreDiff,
      preTier: pre.tier,
      postTier: post.tier,
      headline: '🔔 ความเครียดหลังทำกิจกรรมเพิ่มขึ้น (+' + scoreDiff + ' คะแนน)',
      summary: `คะแนน Pre-test ${pre.score}/40 (${preTierLabel}) → Post-test ${post.score}/40 (${postTierLabel}) พบว่าความตึงเครียดเพิ่มขึ้นหลังทำกิจกรรม`,
      nextStepTitle: 'ระบบติดตามผล: หยุดพักจากกิจกรรมที่มีแรงกดดันและขอรับคำปรึกษา',
      nextStepDesc:
        'หากทำกิจกรรมแล้วความเครียดยังเพิ่มขึ้น แสดงว่าปัญหาหรือความเหนื่อยล้าต้องการการรับฟังจากผู้เชี่ยวชาญหรืออาจารย์ที่ปรึกษา แนะนำให้ติดต่อหน่วยให้คำปรึกษาของสถาบันเพื่อดูแลอย่างเหมาะสมโดยไม่ใช้เกมแทนการดูแลค่ะ',
      needsProfessionalSupport: true,
      recommendedView: 'assessment',
      recommendedActionLabel: '📩 ส่งคำขอปรึกษาอาจารย์ที่ปรึกษา / สายด่วน 1323',
    };
  }

  if (scoreDiff < 0) {
    const improvedPoints = Math.abs(scoreDiff);
    return {
      outcome: 'improved',
      preScore: pre.score,
      postScore: post.score,
      scoreDiff,
      preTier: pre.tier,
      postTier: post.tier,
      headline: `📉 ความเครียดลดลงชัดเจน (-${improvedPoints} คะแนน) • ดีขึ้น!`,
      summary: `คะแนน Pre-test ${pre.score}/40 (${preTierLabel}) → Post-test ${post.score}/40 (${postTierLabel}) แสดงให้เห็นว่ากิจกรรมช่วยผ่อนคลายได้จริง`,
      nextStepTitle: 'ระบบติดตามผล: แนะนำกิจกรรมรักษาสมดุลต่อเนื่อง',
      nextStepDesc:
        post.tier === 'normal'
          ? 'ระดับความเครียดลดลงมาอยู่ในระดับปกติแล้ว แนะนำทำภารกิจ Mind Quest ชาเลนจ์ 21 วัน และเช็กอินอารมณ์สม่ำเสมอเพื่อป้องกันความเครียดในระยะยาว'
          : 'ความเครียดลดลงแล้ว แนะนำฝึกหายใจ พุท-โธ หรือเปิดมุมฮีลใจต่อเนื่องอีก 1–2 วันแล้วประเมินซ้ำอีกครั้งค่ะ',
      needsProfessionalSupport: false,
      recommendedView: post.tier === 'normal' ? 'mindquest' : 'healing',
      recommendedActionLabel:
        post.tier === 'normal' ? '🏅 ทำภารกิจป้องกันใจ 21 วันต่อ' : '🌿 ไปมุมฮีลใจเพื่อผ่อนคลายต่อ',
    };
  }

  // Unchanged in normal or moderate tier
  return {
    outcome: 'unchanged',
    preScore: pre.score,
    postScore: post.score,
    scoreDiff: 0,
    preTier: pre.tier,
    postTier: post.tier,
    headline: `➖ ระดับความเครียดคงที่ (${post.score}/40 คะแนน • ${postTierLabel})`,
    summary: `คะแนน Pre-test ${pre.score}/40 (${preTierLabel}) → Post-test ${post.score}/40 (${postTierLabel}) ยังคงอยู่ในระดับเดิม`,
    nextStepTitle:
      post.tier === 'normal'
        ? 'ระบบติดตามผล: รักษาสมดุลด้วยกิจกรรมป้องกันความเครียด'
        : 'ระบบติดตามผล: ลองปรับกิจกรรมที่ตรงกับร่างกายและจิตใจมากขึ้น',
    nextStepDesc:
      post.tier === 'normal'
        ? 'คุณมีสมดุลที่ดีอยู่แล้ว สามารถเลือกเกมฝึกสมาธิ Mind Quest หรือชาเลนจ์ 21 วันเพื่อคงความแข็งแรงทางใจต่อไปได้ค่ะ'
        : 'ความเครียดระดับปานกลางยังทรงตัว แนะนำเปลี่ยนมาลองคลายล็อกกล้ามเนื้อ (เกม 5) หรือฟังเพลงช่วยการนอนหลับ และหากยังเครียดต่อเนื่อง 3–5 วันควรปรึกษาอาจารย์ที่ปรึกษาค่ะ',
    needsProfessionalSupport: false,
    recommendedView: post.tier === 'normal' ? 'mindquest' : 'healing',
    recommendedActionLabel:
      post.tier === 'normal' ? '🏅 ไปต่อที่ Mind Quest 21 วัน' : '🌙 ลองกิจกรรมผ่อนคลายในมุมฮีลใจ',
  };
}

export interface AchievementBadge {
  id: string;
  emoji: string;
  title: string;
  desc: string;
  unlocked: boolean;
}

export function computeEngagementSummary(state: AppState): {
  activeDaysCount: number;
  badges: AchievementBadge[];
  unlockedCount: number;
} {
  const { completedCount } = get21DayStats(state.challenge21);
  const pre = state.stressPre;
  const post = state.stressPost;
  const stressReduced = Boolean(pre && post && post.score < pre.score);

  const uniqueDates = new Set<string>(state.challenge21.completedDates || []);
  state.moodHistory.forEach((m) => {
    const d = new Date(m.timestamp);
    uniqueDates.add(`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
  });

  const badges: AchievementBadge[] = [
    {
      id: 'pre_screen',
      emoji: '🩺',
      title: 'ก้าวแรกดูแลใจ',
      desc: 'ผ่านการคัดกรองความเครียด Pre-test',
      unlocked: Boolean(pre),
    },
    {
      id: 'first_quest',
      emoji: '🪷',
      title: 'นักฝึกสติมือใหม่',
      desc: 'ผ่านกิจกรรม Mind Quest อย่างน้อย 2 เกม',
      unlocked: state.mindQuest.completedGames.length >= 2,
    },
    {
      id: 'pre_post_drop',
      emoji: '📉',
      title: 'ใจเบาลงกว่าเดิม',
      desc: 'ผล Post-test ลดลงเทียบกับ Pre-test',
      unlocked: stressReduced,
    },
    {
      id: 'streak_7',
      emoji: '🔥',
      title: 'วินัยดูแลใจ 7 วัน',
      desc: 'บันทึกภารกิจ 21 วันครบ 7 วันขึ้นไป',
      unlocked: completedCount >= 7,
    },
    {
      id: 'quest_master',
      emoji: '🏅',
      title: 'พิชิตครบ 6 เกม',
      desc: 'ผ่านภารกิจ Mind Quest ครบทั้ง 3 ด่าน',
      unlocked: state.mindQuest.completedGames.length >= 6,
    },
    {
      id: 'cert_21',
      emoji: '🏆',
      title: 'พิชิตภารกิจครบ 21 วัน',
      desc: 'บันทึกครบ 21 วันและผ่าน Mind Quest ครบ 3 สัปดาห์',
      unlocked:
        (completedCount >= 21 && (state.challenge21.weeklyQuestWeeks?.length || 0) >= 3) ||
        state.challenge21.unlockedCert,
    },
  ];

  return {
    activeDaysCount: Math.max(uniqueDates.size, completedCount),
    badges,
    unlockedCount: badges.filter((b) => b.unlocked).length,
  };
}
