import { METABOLIC_STAGES } from '../data/protocols.ts';
import type { FastLog, MetabolicStage, Protocol, WeightEntry, WeightUnit } from '../types.ts';

export function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

export function localYmd(dt = new Date()): string {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

export function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map((x) => Number(x));
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDaysYmd(ymd: string, delta: number): string {
  const dt = parseYmd(ymd);
  dt.setDate(dt.getDate() + delta);
  return localYmd(dt);
}

export function calcElapsedMs(startedAtIso: string, nowMs = Date.now()): number {
  const startMs = new Date(startedAtIso).getTime();
  if (Number.isNaN(startMs)) return 0;
  return Math.max(0, nowMs - startMs);
}

export function formatHMS(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function calcProgressPct(elapsedMs: number, targetHours: number): number {
  if (targetHours <= 0) return 0;
  return Math.min(100, Math.max(0, (elapsedMs / (targetHours * 3600000)) * 100));
}

export function getMetabolicStage(elapsedHours: number): MetabolicStage {
  const h = Math.max(0, elapsedHours);
  for (let i = METABOLIC_STAGES.length - 1; i >= 0; i--) {
    if (h >= METABOLIC_STAGES[i].minHours) return METABOLIC_STAGES[i];
  }
  return METABOLIC_STAGES[0];
}

export function getNextStage(elapsedHours: number): { stage: MetabolicStage; hoursLeft: number } | null {
  const h = Math.max(0, elapsedHours);
  for (const st of METABOLIC_STAGES) {
    if (h < st.minHours) {
      return { stage: st, hoursLeft: st.minHours - h };
    }
  }
  return null;
}

export interface StreakStats {
  currentStreak: number;
  longestStreak: number;
  totalFasts: number;
  totalHours: number;
  avgHours: number;
  goalMetCount: number;
  completionRate: number;
}

export function calcStreaks(history: FastLog[], todayYmd = localYmd()): StreakStats {
  if (history.length === 0) {
    return { currentStreak: 0, longestStreak: 0, totalFasts: 0, totalHours: 0, avgHours: 0, goalMetCount: 0, completionRate: 0 };
  }
  const totalHours = history.reduce((acc, f) => acc + Math.max(0, f.durationHours), 0);
  const goalMetCount = history.filter((f) => f.goalMet).length;
  const daySet = new Set(history.filter((f) => f.goalMet).map((f) => localYmd(new Date(f.endedAtIso))));

  let currentStreak = 0;
  let cursor = daySet.has(todayYmd) ? todayYmd : addDaysYmd(todayYmd, -1);
  while (daySet.has(cursor)) {
    currentStreak++;
    cursor = addDaysYmd(cursor, -1);
  }

  const sortedDays = [...daySet].sort();
  let longestStreak = 0;
  let run = 0;
  for (let i = 0; i < sortedDays.length; i++) {
    if (i === 0 || addDaysYmd(sortedDays[i - 1], 1) === sortedDays[i]) {
      run++;
    } else {
      run = 1;
    }
    if (run > longestStreak) longestStreak = run;
  }

  return {
    currentStreak,
    longestStreak,
    totalFasts: history.length,
    totalHours,
    avgHours: totalHours / history.length,
    goalMetCount,
    completionRate: Math.round((goalMetCount / history.length) * 100)
  };
}

export function calc14DaySeries(
  history: FastLog[],
  todayYmd = localYmd()
): { ymd: string; label: string; hours: number; goalMet: boolean }[] {
  const byDay = new Map<string, { hours: number; goalMet: boolean }>();
  for (const log of history) {
    const ymd = localYmd(new Date(log.endedAtIso));
    const prev = byDay.get(ymd) || { hours: 0, goalMet: false };
    prev.hours += log.durationHours;
    prev.goalMet = prev.goalMet || log.goalMet;
    byDay.set(ymd, prev);
  }
  const rows: { ymd: string; label: string; hours: number; goalMet: boolean }[] = [];
  for (let i = 13; i >= 0; i--) {
    const ymd = addDaysYmd(todayYmd, -i);
    const val = byDay.get(ymd) || { hours: 0, goalMet: false };
    rows.push({
      ymd,
      label: ymd.slice(8),
      hours: Number(val.hours.toFixed(1)),
      goalMet: val.goalMet
    });
  }
  return rows;
}

export function kgToDisplay(kg: number, unit: WeightUnit): number {
  return unit === 'lb' ? Number((kg * 2.2046226).toFixed(1)) : Number(kg.toFixed(1));
}

export function displayToKg(val: number, unit: WeightUnit): number {
  return unit === 'lb' ? Number((val / 2.2046226).toFixed(2)) : Number(val.toFixed(2));
}

export function calcWeightDelta(weights: WeightEntry[], unit: WeightUnit): number | null {
  if (weights.length < 2) return null;
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const first = kgToDisplay(sorted[0].kg, unit);
  const last = kgToDisplay(sorted[sorted.length - 1].kg, unit);
  return Number((last - first).toFixed(1));
}

function csvCell(v: string | number): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportFastsCsv(history: FastLog[]): string {
  const header = ['Protocol', 'TargetHours', 'StartedAt', 'EndedAt', 'DurationHours', 'GoalMet', 'MaxStage', 'Mood'];
  const sorted = [...history].sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso));
  const lines = [header.join(',')];
  for (const f of sorted) {
    lines.push(
      [
        f.protocolId,
        f.targetHours,
        f.startedAtIso,
        f.endedAtIso,
        f.durationHours.toFixed(2),
        f.goalMet ? 'YES' : 'NO',
        f.maxStageId,
        f.mood || ''
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

export function exportEatingWindowIcs(protocol: Protocol, startHourLocal = 20): string {
  const today = parseYmd(localYmd());
  const ymd = localYmd(today).replace(/-/g, '');
  const startH = pad2(((startHourLocal % 24) + 24) % 24);
  const eatStartH = pad2((startHourLocal + Math.min(23, Math.round(protocol.fastHours))) % 24);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LuckStone Interactive//FastCalm//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:fastcalm-start-${protocol.id}@fastcalm.luckstone`,
    `DTSTART:${ymd}T${startH}0000`,
    `DTEND:${ymd}T${startH}1500`,
    `RRULE:FREQ=DAILY`,
    `SUMMARY:Begin ${protocol.label} Fast (FastCalm)`,
    'DESCRIPTION:Start your daily fasting window offline with FastCalm.',
    'BEGIN:VALARM',
    'TRIGGER:-PT10M',
    'ACTION:DISPLAY',
    `DESCRIPTION:Finish final sips before ${protocol.label} fast starts!`,
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    `UID:fastcalm-open-${protocol.id}@fastcalm.luckstone`,
    `DTSTART:${ymd}T${eatStartH}0000`,
    `DTEND:${ymd}T${eatStartH}3000`,
    `RRULE:FREQ=DAILY`,
    `SUMMARY:Eating Window Opens (${protocol.label} - FastCalm)`,
    'DESCRIPTION:Break your fast gently with balanced whole foods.',
    'END:VEVENT',
    'END:VCALENDAR'
  ];
  return lines.join('\r\n');
}

export interface FastingBadge {
  id: string;
  icon: string;
  titleEn: string;
  titleZh: string;
  descEn: string;
  descZh: string;
  unlocked: boolean;
}

export function calcFastingBadges(history: FastLog[], streaks: StreakStats): FastingBadge[] {
  return [
    {
      id: 'first_fast',
      icon: '🌱',
      titleEn: 'First Fast',
      titleZh: '首次完成',
      descEn: 'Complete 1 fast session',
      descZh: '完成第 1 次断食记录',
      unlocked: streaks.totalFasts >= 1
    },
    {
      id: 'club_16h',
      icon: '🔥',
      titleEn: '16h Fat Burner',
      titleZh: '16 小时燃脂派',
      descEn: 'Reach a 16h+ fast',
      descZh: '单次坚持满 16 小时',
      unlocked: history.some((f) => f.durationHours >= 16)
    },
    {
      id: 'streak_7d',
      icon: '🏅',
      titleEn: '7-Day Rhythm',
      titleZh: '7 天自律达人',
      descEn: '7 consecutive goal days',
      descZh: '连续 7 天完成断食目标',
      unlocked: streaks.longestStreak >= 7
    },
    {
      id: 'hours_100',
      icon: '💎',
      titleEn: '100h Milestone',
      titleZh: '百小时里程碑',
      descEn: 'Log 100+ total fasting hrs',
      descZh: '累计完成 100+ 小时',
      unlocked: streaks.totalHours >= 100
    }
  ];
}
