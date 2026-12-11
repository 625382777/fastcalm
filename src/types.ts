export type Lang = 'en' | 'zh';
export type WeightUnit = 'lb' | 'kg';

export interface Protocol {
  id: string;
  label: string;
  fastHours: number;
  eatHours: number;
  tier: 'free' | 'pro';
  level: 'beginner' | 'classic' | 'advanced';
  descEn: string;
  descZh: string;
}

export interface MetabolicStage {
  id: string;
  minHours: number;
  maxHours: number;
  titleEn: string;
  titleZh: string;
  descEn: string;
  descZh: string;
  tipEn: string;
  tipZh: string;
  color: string;
}

export interface ActiveFast {
  id: string;
  protocolId: string;
  targetHours: number;
  startedAtIso: string;
  mood?: 'calm' | 'focused' | 'hungry' | 'energized';
  note?: string;
}

export interface FastLog {
  id: string;
  protocolId: string;
  targetHours: number;
  startedAtIso: string;
  endedAtIso: string;
  durationHours: number;
  goalMet: boolean;
  maxStageId: string;
  mood?: string;
}

export interface WeightEntry {
  id: string;
  date: string; // YYYY-MM-DD
  kg: number;
}

export interface AppState {
  activeFast: ActiveFast | null;
  selectedProtocolId: string;
  customHours: number;
  history: FastLog[];
  weights: WeightEntry[];
  waterByDate: Record<string, number>;
  electrolytesByDate?: Record<string, number>;
  waterGoal: number;
  weightUnit: WeightUnit;
  isPro: boolean;
  lang: Lang;
}
