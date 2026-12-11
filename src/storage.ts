import { Preferences } from '@capacitor/preferences';
import { addDaysYmd, localYmd } from './logic/fasting.ts';
import type { AppState, FastLog, WeightEntry } from './types.ts';

const STORAGE_KEY = 'fastcalm_state_v1';

function buildSeedState(shot: string | null, langParam: string | null): AppState {
  const today = localYmd();
  const sampleHistory: FastLog[] = [0, 1, 2, 3, 5, 6, 8, 9, 10, 12].map((daysAgo, i) => {
    const endDt = new Date();
    endDt.setDate(endDt.getDate() - daysAgo);
    endDt.setHours(12, 15, 0, 0);
    const hrs = daysAgo % 3 === 0 ? 18.4 : daysAgo % 2 === 0 ? 16.5 : 14.2;
    const startDt = new Date(endDt.getTime() - hrs * 3600000);
    return {
      id: `fl_${i}`,
      protocolId: hrs >= 18 ? '18_6' : '16_8',
      targetHours: hrs >= 18 ? 18 : 16,
      startedAtIso: startDt.toISOString(),
      endedAtIso: endDt.toISOString(),
      durationHours: hrs,
      goalMet: true,
      maxStageId: hrs >= 18 ? 'ketosis' : 'fat_burn',
      mood: i % 2 === 0 ? 'focused' : 'calm'
    };
  });

  const sampleWeights: WeightEntry[] = [
    { id: 'w1', date: addDaysYmd(today, -12), kg: 76.4 },
    { id: 'w2', date: addDaysYmd(today, -9), kg: 75.8 },
    { id: 'w3', date: addDaysYmd(today, -6), kg: 75.2 },
    { id: 'w4', date: addDaysYmd(today, -3), kg: 74.6 },
    { id: 'w5', date: today, kg: 74.1 }
  ];

  if (shot) {
    return {
      activeFast: {
        id: 'af_demo',
        protocolId: '16_8',
        targetHours: 16,
        startedAtIso: new Date(Date.now() - (13 * 3600 + 42 * 60 + 18) * 1000).toISOString(),
        mood: 'focused'
      },
      selectedProtocolId: '16_8',
      customHours: 15,
      history: sampleHistory,
      weights: sampleWeights,
      waterByDate: { [today]: 5 },
      electrolytesByDate: { [today]: 1 },
      waterGoal: 8,
      weightUnit: 'lb',
      isPro: shot !== 'pro',
      lang: langParam === 'zh' ? 'zh' : 'en'
    };
  }

  return {
    activeFast: null,
    selectedProtocolId: '16_8',
    customHours: 15,
    history: [sampleHistory[1], sampleHistory[2]],
    weights: [sampleWeights[3], sampleWeights[4]],
    waterByDate: { [today]: 2 },
    electrolytesByDate: { [today]: 1 },
    waterGoal: 8,
    weightUnit: 'lb',
    isPro: false,
    lang: langParam === 'zh' ? 'zh' : 'en'
  };
}

export async function loadAppState(): Promise<AppState> {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const shot = params.get('shot');
  const langParam = params.get('lang');
  const qa = params.get('qa') === '1';

  if (shot || qa) return buildSeedState(shot, langParam);

  try {
    const res = await Preferences.get({ key: STORAGE_KEY });
    if (res.value) {
      const parsed = JSON.parse(res.value) as AppState;
      if (parsed && Array.isArray(parsed.history)) {
        return {
          ...parsed,
          waterByDate: parsed.waterByDate || {},
          electrolytesByDate: parsed.electrolytesByDate || {}
        };
      }
    }
  } catch {
    // ignore
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed && Array.isArray(parsed.history)) {
        return {
          ...parsed,
          waterByDate: parsed.waterByDate || {},
          electrolytesByDate: parsed.electrolytesByDate || {}
        };
      }
    }
  } catch {
    // ignore
  }
  return buildSeedState(null, langParam);
}

export async function saveAppState(state: AppState): Promise<void> {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  if (params.get('shot')) return;
  const payload = JSON.stringify(state);
  try {
    localStorage.setItem(STORAGE_KEY, payload);
  } catch {
    // ignore
  }
  try {
    await Preferences.set({ key: STORAGE_KEY, value: payload });
  } catch {
    // ignore
  }
}
