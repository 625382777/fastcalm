// Unit tests for FastCalm fasting timer, metabolic zones, streaks, weight units & exports.
// Run: node scripts/selftest.ts
import { METABOLIC_STAGES, PROTOCOLS } from '../src/data/protocols.ts';
import {
  addDaysYmd,
  calc14DaySeries,
  calcElapsedMs,
  calcFastingBadges,
  calcProgressPct,
  calcStreaks,
  calcWeightDelta,
  displayToKg,
  exportEatingWindowIcs,
  exportFastsCsv,
  formatHMS,
  getMetabolicStage,
  getNextStage,
  kgToDisplay
} from '../src/logic/fasting.ts';
import type { FastLog, WeightEntry } from '../src/types.ts';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (cond) console.log('PASS ' + msg);
  else {
    failures++;
    console.log('FAIL ' + msg);
  }
}

check(PROTOCOLS.length === 8, '8 fasting protocols defined');
check(PROTOCOLS.filter((p) => p.tier === 'free').length === 3, '3 free protocols (12:12, 14:10, 16:8)');
check(METABOLIC_STAGES.length === 6, '6 metabolic zones defined');

// Cross-midnight elapsed & HMS formatting
const startIso = '2026-12-09T20:00:00.000Z';
const nowMs = new Date('2026-12-10T10:30:15.000Z').getTime();
const elapsed = calcElapsedMs(startIso, nowMs);
check(formatHMS(elapsed) === '14:30:15', 'cross-midnight elapsed formats as 14:30:15');
check(calcElapsedMs('2026-12-10T12:00:00.000Z', nowMs) === 0, 'future start clamps to 0');
check(Math.abs(calcProgressPct(8 * 3600000, 16) - 50) < 0.01, '8h of 16h = 50% progress');
check(calcProgressPct(20 * 3600000, 16) === 100, 'progress caps at 100%');

// Metabolic zone boundaries
check(getMetabolicStage(0).id === 'digestion', '0h = digestion');
check(getMetabolicStage(4).id === 'glycogen', '4h = glycogen');
check(getMetabolicStage(12).id === 'fat_burn', '12h = fat_burn');
check(getMetabolicStage(18).id === 'ketosis', '18h = ketosis');
check(getMetabolicStage(24).id === 'autophagy', '24h = autophagy');
check(getMetabolicStage(50).id === 'deep_renewal', '50h = deep_renewal');
const nxt = getNextStage(14);
check(Boolean(nxt && nxt.stage.id === 'ketosis' && Math.abs(nxt.hoursLeft - 4) < 0.01), 'next stage after 14h is ketosis in 4h');
check(getNextStage(60) === null, 'no next stage after 48h+');

// Streaks & broken streak
const makeLog = (id: string, endYmd: string, hrs: number, met = true): FastLog => ({
  id,
  protocolId: '16_8',
  targetHours: 16,
  startedAtIso: `${endYmd}T01:00:00`,
  endedAtIso: `${endYmd}T17:00:00`,
  durationHours: hrs,
  goalMet: met,
  maxStageId: 'fat_burn'
});
const logs: FastLog[] = [
  makeLog('1', '2026-12-10', 16.5, true),
  makeLog('2', '2026-12-09', 16.0, true),
  makeLog('3', '2026-12-08', 15.8, true),
  makeLog('4', '2026-12-05', 17.0, true),
  makeLog('5', '2026-12-04', 10.0, false)
];
const st = calcStreaks(logs, '2026-12-10');
check(st.currentStreak === 3, 'current consecutive streak = 3 days');
check(st.longestStreak === 3, 'longest streak = 3 days');
check(st.goalMetCount === 4 && st.completionRate === 80, 'completion rate 4/5 = 80%');
check(st.totalFasts === 5, 'totalFasts = 5');

// 14-day chart bucketing
const s14 = calc14DaySeries(logs, '2026-12-10');
check(s14.length === 14 && s14[13].ymd === '2026-12-10' && s14[13].hours === 16.5, '14-day series ends on today with 16.5h');

// Weight lb/kg conversions & delta
check(Math.abs(kgToDisplay(75, 'lb') - 165.3) < 0.2, '75 kg -> ~165.3 lb');
check(Math.abs(displayToKg(165.3, 'lb') - 75) < 0.2, '165.3 lb -> ~75 kg');
const wt: WeightEntry[] = [
  { id: 'w1', date: '2026-12-01', kg: 76.0 },
  { id: 'w2', date: '2026-12-10', kg: 74.0 }
];
check(calcWeightDelta(wt, 'kg') === -2.0, 'weight delta in kg = -2.0');

// Exports
const csv = exportFastsCsv(logs);
check(csv.includes('Protocol,TargetHours,StartedAt') && csv.includes('16.50'), 'CSV includes header and fast hours');
const ics = exportEatingWindowIcs(PROTOCOLS[2], 20);
check(ics.includes('RRULE:FREQ=DAILY') && ics.includes('BEGIN:VALARM') && ics.includes('16:8'), 'ICS includes recurring daily window & alarm');
check(addDaysYmd('2026-12-31', 1) === '2027-01-01', 'addDaysYmd crosses year cleanly');

// v1.1 Milestone badges
const bEmpty = calcFastingBadges([], calcStreaks([], '2026-12-10'));
check(bEmpty.filter((b) => b.unlocked).length === 0, 'empty history unlocks 0/4 badges');
const one16 = [makeLog('a', '2026-12-10', 16.5, true)];
const bOne = calcFastingBadges(one16, calcStreaks(one16, '2026-12-10'));
check(bOne.filter((b) => b.unlocked).length === 2, 'single 16.5h fast unlocks First Fast & 16h Fat Burner (2/4)');
const weekLogs = Array.from({ length: 7 }, (_, i) => makeLog(`w${i}`, addDaysYmd('2026-12-04', i), 16.0, true));
const bAll = calcFastingBadges(weekLogs, calcStreaks(weekLogs, '2026-12-10'));
check(bAll.filter((b) => b.unlocked).length === 4 && bAll.every((b) => b.unlocked), '7 consecutive 16h fasts (112h) unlocks all 4 badges');

if (failures > 0) {
  console.log(`FAILED: ${failures}`);
  process.exit(1);
}
console.log('ALL_SELFTESTS_PASSED');
