import type { MetabolicStage, Protocol } from '../types.ts';

export const PROTOCOLS: Protocol[] = [
  {
    id: '12_12',
    label: '12:12',
    fastHours: 12,
    eatHours: 12,
    tier: 'free',
    level: 'beginner',
    descEn: 'Gentle 12h overnight rest — ideal first step.',
    descZh: '温和 12 小时夜间轻断食，新手友好入门。'
  },
  {
    id: '14_10',
    label: '14:10',
    fastHours: 14,
    eatHours: 10,
    tier: 'free',
    level: 'beginner',
    descEn: '14h fasting window with relaxed 10h dining schedule.',
    descZh: '14 小时禁食 + 10 小时进食窗口，轻松可持续。'
  },
  {
    id: '16_8',
    label: '16:8',
    fastHours: 16,
    eatHours: 8,
    tier: 'free',
    level: 'classic',
    descEn: 'Gold standard Leangains rhythm — skip late snacks & early breakfast.',
    descZh: '最经典 16:8 轻断食，跳过夜宵即可稳稳达标。'
  },
  {
    id: '18_6',
    label: '18:6',
    fastHours: 18,
    eatHours: 6,
    tier: 'pro',
    level: 'classic',
    descEn: 'Extended fat-burning zone with two balanced meals.',
    descZh: '进阶 18 小时燃脂节奏，每日两餐高效饮食。'
  },
  {
    id: '20_4',
    label: '20:4',
    fastHours: 20,
    eatHours: 4,
    tier: 'pro',
    level: 'advanced',
    descEn: 'Warrior style 4-hour evening window for deeper ketosis.',
    descZh: '20:4 战士方案，深入酮体清晰期。'
  },
  {
    id: '23_1_omad',
    label: 'OMAD 23:1',
    fastHours: 23,
    eatHours: 1,
    tier: 'pro',
    level: 'advanced',
    descEn: 'One meal a day — 23h fast for experienced fasters.',
    descZh: '一日一餐方案，适合有经验的高阶用户。'
  },
  {
    id: '36_monk',
    label: '36h Reset',
    fastHours: 36,
    eatHours: 12,
    tier: 'pro',
    level: 'advanced',
    descEn: 'Full-day restorative fast reaching deep autophagy.',
    descZh: '36 小时深度重启禁食，触达细胞自噬阶段。'
  },
  {
    id: 'custom',
    label: 'Custom',
    fastHours: 15,
    eatHours: 9,
    tier: 'pro',
    level: 'classic',
    descEn: 'Set your own flexible fasting goal between 1h and 72h.',
    descZh: '自由设定 1–72 小时个性化断食目标。'
  }
];

export const METABOLIC_STAGES: MetabolicStage[] = [
  {
    id: 'digestion',
    minHours: 0,
    maxHours: 4,
    titleEn: 'Blood Sugar Settling',
    titleZh: '餐后消化吸收期',
    descEn: 'Body processes your recent meal; insulin slowly begins drifting toward baseline.',
    descZh: '身体正在消化上一餐营养，血糖与胰岛素水平逐步回落。',
    tipEn: 'Sip plain water or unsweetened herbal tea.',
    tipZh: '建议饮用温开水或无糖花茶。',
    color: '#d97706'
  },
  {
    id: 'glycogen',
    minHours: 4,
    maxHours: 12,
    titleEn: 'Glycogen Transition',
    titleZh: '糖原消耗过渡期',
    descEn: 'Insulin drops noticeably as liver glycogen fuels brain and muscle activity.',
    descZh: '胰岛素降至低位，身体逐步消耗肝糖原供能。',
    tipEn: 'Light walking pairs well with this phase.',
    tipZh: '搭配轻松散步，饥饿感更平稳。',
    color: '#ea580c'
  },
  {
    id: 'fat_burn',
    minHours: 12,
    maxHours: 18,
    titleEn: 'Fat Burning Zone',
    titleZh: '脂肪氧化燃脂期',
    descEn: 'Stored lipids become a primary fuel source and early ketone production begins.',
    descZh: '开始动员储备脂肪供能，并产生温和酮体。',
    tipEn: 'Add a pinch of sea salt or black coffee if sluggish.',
    tipZh: '如感微乏，可喝黑咖啡或加少许海盐的温水。',
    color: '#15803d'
  },
  {
    id: 'ketosis',
    minHours: 18,
    maxHours: 24,
    titleEn: 'Ketosis & Mental Clarity',
    titleZh: '生酮专注清晰期',
    descEn: 'Steady ketones support calm focus while hunger waves often subside naturally.',
    descZh: '酮体平稳上升支持大脑清晰专注，饥饿波逐渐平缓。',
    tipEn: 'Stay hydrated with plain sparkling water & electrolytes.',
    tipZh: '注意补充无糖气泡水或电解质水。',
    color: '#0d9488'
  },
  {
    id: 'autophagy',
    minHours: 24,
    maxHours: 48,
    titleEn: 'Cellular Renewal Window',
    titleZh: '细胞自噬修复期',
    descEn: 'Prolonged nutrient rest activates cellular housekeeping pathways.',
    descZh: '长时间空腹休息促进细胞内部老化蛋白清理更新。',
    tipEn: 'Listen closely to your body; prioritize rest and electrolytes.',
    tipZh: '请留意身体信号，保证充足睡眠与补水。',
    color: '#7c3aed'
  },
  {
    id: 'deep_renewal',
    minHours: 48,
    maxHours: 120,
    titleEn: 'Deep Restorative State',
    titleZh: '深度休整状态',
    descEn: 'Extended fasting zone. Break gently with light broth or soft whole foods.',
    descZh: '超长轻断食阶段，复食时建议先喝清汤再循序渐进。',
    tipEn: 'Avoid heavy sugar spikes when reopening your eating window.',
    tipZh: '开食第一口尽量避免高糖精制食物。',
    color: '#6d28d9'
  }
];
