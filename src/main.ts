import './styles.css';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { METABOLIC_STAGES, PROTOCOLS } from './data/protocols.ts';
import { t } from './i18n.ts';
import {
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
  kgToDisplay,
  localYmd,
  pad2
} from './logic/fasting.ts';
import {
  buyPro,
  checkProEntitlement,
  DEFAULT_PRICE_DISPLAY,
  fetchProProduct,
  listenEntitlementUpdates,
  restorePro
} from './services/iap.ts';
import { loadAppState, saveAppState } from './storage.ts';
import type { AppState, Protocol } from './types.ts';

type Tab = 'timer' | 'plans' | 'progress' | 'history';

let state: AppState;
let activeTab: Tab = 'timer';
let proPriceDisplay = DEFAULT_PRICE_DISPLAY;
let tickHandle: number | null = null;

const appEl = document.getElementById('app')!;
const sheetRoot = document.getElementById('sheet-root')!;
const toastRoot = document.getElementById('toast-root')!;

function esc(v: string | number): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(msg: string): void {
  toastRoot.innerHTML = `<div class="toast">${esc(msg)}</div>`;
  window.setTimeout(() => {
    toastRoot.innerHTML = '';
  }, 2400);
}

function closeSheet(): void {
  sheetRoot.innerHTML = '';
}

function persist(): void {
  void saveAppState(state);
}

function downloadTextFile(filename: string, mime: string, text: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function currentProtocol(): Protocol {
  const found = PROTOCOLS.find((p) => p.id === state.selectedProtocolId) || PROTOCOLS[2];
  if (found.id === 'custom') {
    return { ...found, fastHours: state.customHours, eatHours: Math.max(0, 24 - Math.min(24, state.customHours)) };
  }
  return found;
}

function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function openProModal(reason?: string): void {
  const L = t(state.lang);
  sheetRoot.innerHTML = `
    <div class="sheet-backdrop" id="sheet-bg">
      <div class="sheet-panel">
        <div class="pro-hero">
          <div class="pro-price-badge">${esc(proPriceDisplay)} · ${state.lang === 'zh' ? '一次性买断' : 'One-Time Unlock'}</div>
          <h2 style="margin:0 0 4px;font-size:21px;">${esc(L.proTitle)}</h2>
          <div style="font-size:13px;opacity:0.92;">${esc(reason || L.proSubtitle)}</div>
        </div>
        <ul class="benefit-list">
          ${L.proBenefits.map((b: string) => `<li>✓ &nbsp;${esc(b)}</li>`).join('')}
        </ul>
        <button id="btn-buy-pro" class="btn btn-primary" style="width:100%;margin-bottom:8px;">
          ${esc(L.buyPro)} (${esc(proPriceDisplay)})
        </button>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button id="btn-restore-pro" class="btn btn-soft">${esc(L.restorePro)}</button>
          <button id="btn-close-sheet" class="btn btn-soft">${esc(L.cancel)}</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('sheet-bg')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSheet();
  });
  document.getElementById('btn-close-sheet')?.addEventListener('click', closeSheet);
  document.getElementById('btn-buy-pro')?.addEventListener('click', async () => {
    const res = await buyPro();
    if (res.status === 'purchased') {
      state.isPro = true;
      persist();
      closeSheet();
      render();
      toast(L.unlockedToast);
    } else if (res.status !== 'cancelled') {
      toast(res.error || 'StoreKit unavailable in preview');
    }
  });
  document.getElementById('btn-restore-pro')?.addEventListener('click', async () => {
    const res = await restorePro();
    if (res.restored) {
      state.isPro = true;
      persist();
      closeSheet();
      render();
      toast(L.restoredToast);
    } else {
      toast(res.error || (state.lang === 'zh' ? '未找到购买记录' : 'No previous Pro purchase found'));
    }
  });
}

function openZonesModal(elapsedHours: number): void {
  const L = t(state.lang);
  const current = getMetabolicStage(elapsedHours);
  sheetRoot.innerHTML = `
    <div class="sheet-backdrop" id="sheet-bg">
      <div class="sheet-panel">
        <h2 class="sheet-title">${state.lang === 'zh' ? '6 个代谢阶段与生理节律' : '6 Metabolic Fasting Zones'}</h2>
        ${METABOLIC_STAGES.map((st) => {
          const isCur = st.id === current.id && Boolean(state.activeFast);
          const title = state.lang === 'zh' ? st.titleZh : st.titleEn;
          const desc = state.lang === 'zh' ? st.descZh : st.descEn;
          const tip = state.lang === 'zh' ? st.tipZh : st.tipEn;
          return `
            <div class="zone-list-item ${isCur ? 'active' : ''}" style="border-left:4px solid ${st.color};">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
                <strong>${esc(title)}</strong>
                <span class="tag" style="background:#f5efe6;color:#57534e;">${st.minHours}h${st.maxHours < 100 ? `–${st.maxHours}h` : '+'}</span>
              </div>
              <div style="font-size:12.5px;color:var(--ink-soft);margin-bottom:3px;">${esc(desc)}</div>
              <div style="font-size:11.5px;color:${st.color};font-weight:700;">💡 ${esc(tip)}</div>
            </div>
          `;
        }).join('')}
        <button id="btn-close-sheet" class="btn btn-soft" style="width:100%;margin-top:6px;">${esc(L.cancel)}</button>
      </div>
    </div>
  `;
  document.getElementById('sheet-bg')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSheet();
  });
  document.getElementById('btn-close-sheet')?.addEventListener('click', closeSheet);
}

function openEditStartModal(): void {
  const L = t(state.lang);
  if (!state.activeFast) return;
  sheetRoot.innerHTML = `
    <div class="sheet-backdrop" id="sheet-bg">
      <div class="sheet-panel">
        <h2 class="sheet-title">${esc(L.editStart)}</h2>
        <div class="field">
          <label>${state.lang === 'zh' ? '开始断食日期与时间' : 'Fast Start Date & Time'}</label>
          <input id="inp-start-dt" type="datetime-local" value="${esc(toLocalInputValue(state.activeFast.startedAtIso))}" />
        </div>
        <div style="display:flex;gap:8px;margin-top:8px;">
          <button id="btn-save-start" class="btn btn-primary" style="flex:1;">${esc(L.save)}</button>
          <button id="btn-close-sheet" class="btn btn-soft">${esc(L.cancel)}</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('sheet-bg')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSheet();
  });
  document.getElementById('btn-close-sheet')?.addEventListener('click', closeSheet);
  document.getElementById('btn-save-start')?.addEventListener('click', () => {
    const val = (document.getElementById('inp-start-dt') as HTMLInputElement).value;
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime()) && state.activeFast) {
      state.activeFast.startedAtIso = parsed.toISOString();
      persist();
      closeSheet();
      render();
    }
  });
}

function openCustomHoursModal(): void {
  const L = t(state.lang);
  if (!state.isPro) {
    openProModal(L.proGateProtocol);
    return;
  }
  sheetRoot.innerHTML = `
    <div class="sheet-backdrop" id="sheet-bg">
      <div class="sheet-panel">
        <h2 class="sheet-title">${state.lang === 'zh' ? '自定义断食目标时长' : 'Custom Fasting Goal'}</h2>
        <div class="field">
          <label>${state.lang === 'zh' ? '目标小时数 (1–72 小时)' : 'Target Hours (1–72h)'}</label>
          <input id="inp-custom-hrs" type="number" min="1" max="72" value="${state.customHours}" />
        </div>
        <div style="display:flex;gap:8px;">
          <button id="btn-save-custom" class="btn btn-primary" style="flex:1;">${esc(L.save)}</button>
          <button id="btn-close-sheet" class="btn btn-soft">${esc(L.cancel)}</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('sheet-bg')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSheet();
  });
  document.getElementById('btn-close-sheet')?.addEventListener('click', closeSheet);
  document.getElementById('btn-save-custom')?.addEventListener('click', () => {
    const hrs = Math.min(72, Math.max(1, Math.round(Number((document.getElementById('inp-custom-hrs') as HTMLInputElement).value) || 16)));
    state.customHours = hrs;
    state.selectedProtocolId = 'custom';
    if (state.activeFast && state.activeFast.protocolId === 'custom') {
      state.activeFast.targetHours = hrs;
    }
    persist();
    closeSheet();
    render();
  });
}

function openWeightModal(): void {
  const L = t(state.lang);
  const latest = state.weights[state.weights.length - 1]?.kg ?? 72;
  const val = kgToDisplay(latest, state.weightUnit);
  sheetRoot.innerHTML = `
    <div class="sheet-backdrop" id="sheet-bg">
      <div class="sheet-panel">
        <h2 class="sheet-title">${esc(L.logWeight)} (${state.weightUnit})</h2>
        <div class="field">
          <label>${state.lang === 'zh' ? '日期' : 'Date'}</label>
          <input id="wt-date" type="date" value="${localYmd()}" />
        </div>
        <div class="field">
          <label>${state.lang === 'zh' ? '体重数值' : 'Weight'} (${state.weightUnit})</label>
          <input id="wt-val" type="number" step="0.1" min="25" max="450" value="${val}" />
        </div>
        <div style="display:flex;gap:8px;">
          <button id="btn-save-wt" class="btn btn-primary" style="flex:1;">${esc(L.save)}</button>
          <button id="btn-close-sheet" class="btn btn-soft">${esc(L.cancel)}</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('sheet-bg')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeSheet();
  });
  document.getElementById('btn-close-sheet')?.addEventListener('click', closeSheet);
  document.getElementById('btn-save-wt')?.addEventListener('click', () => {
    const date = (document.getElementById('wt-date') as HTMLInputElement).value || localYmd();
    const num = Number((document.getElementById('wt-val') as HTMLInputElement).value);
    if (!Number.isNaN(num) && num > 20) {
      const kg = displayToKg(num, state.weightUnit);
      const existing = state.weights.find((w) => w.date === date);
      if (existing) existing.kg = kg;
      else state.weights.push({ id: `w_${Date.now()}`, date, kg });
      persist();
      closeSheet();
      render();
    }
  });
}

function renderProgressRing(pct: number, color: string): string {
  const R = 94;
  const C = 2 * Math.PI * R;
  const dashOffset = C * (1 - pct / 100);
  return `
    <svg width="224" height="224" viewBox="0 0 224 224">
      <circle cx="112" cy="112" r="${R}" fill="none" stroke="#f3e9dc" stroke-width="16" />
      <circle id="ring-arc" cx="112" cy="112" r="${R}" fill="none" stroke="${color}" stroke-width="16"
        stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}"
        stroke-linecap="round" transform="rotate(-90 112 112)" />
    </svg>
  `;
}

function renderTimerTab(): string {
  const L = t(state.lang);
  const proto = currentProtocol();
  const isFasting = Boolean(state.activeFast);
  const targetH = state.activeFast ? state.activeFast.targetHours : proto.fastHours;
  const elapsedMs = state.activeFast ? calcElapsedMs(state.activeFast.startedAtIso) : 0;
  const elapsedH = elapsedMs / 3600000;
  const pct = isFasting ? calcProgressPct(elapsedMs, targetH) : 0;
  const stage = getMetabolicStage(elapsedH);
  const next = getNextStage(elapsedH);
  const streaks = calcStreaks(state.history);
  const today = localYmd();
  const waterCount = state.waterByDate[today] || 0;
  const elecCount = (state.electrolytesByDate || {})[today] || 0;

  const endAt = state.activeFast ? new Date(new Date(state.activeFast.startedAtIso).getTime() + targetH * 3600000) : null;
  const endLabel = endAt ? `${pad2(endAt.getHours())}:${pad2(endAt.getMinutes())}` : '--:--';
  const stageTitle = state.lang === 'zh' ? stage.titleZh : stage.titleEn;
  const stageDesc = state.lang === 'zh' ? stage.descZh : stage.descEn;

  return `
    <div class="card hero-timer-card">
      <div class="hero-chip-row">
        <span class="zone-pill">${esc(proto.label)} · ${targetH}h</span>
        <button id="btn-open-zones" class="pill-btn" style="color:${stage.color};">${esc(L.tapAllZones)}</button>
      </div>
      <div class="ring-wrap">
        ${renderProgressRing(pct, isFasting ? stage.color : '#ea580c')}
        <div class="ring-center">
          <div class="ring-status">${esc(isFasting ? L.fastingActive : L.readyToFast)}</div>
          <div id="fast-hms" class="ring-clock">${isFasting ? formatHMS(elapsedMs) : '00:00:00'}</div>
          <div id="fast-pct" class="ring-sub">${isFasting ? `${pct.toFixed(0)}% · ${L.goalEnds} ${endLabel}` : `${proto.fastHours}h : ${proto.eatHours}h`}</div>
        </div>
      </div>
      ${
        isFasting
          ? `<div class="controls-row">
              <button id="btn-edit-start" class="btn btn-soft">${esc(L.editStart)}</button>
              <button id="btn-end-fast" class="btn btn-sage">${esc(L.endFast)}</button>
             </div>`
          : `<button id="btn-start-fast" class="btn btn-primary" style="width:100%;">▶ &nbsp;${esc(L.startFast)} (${esc(proto.label)})</button>`
      }
    </div>

    <div class="card zone-card" id="card-metabolic-zone" style="border-left-color:${stage.color};">
      <div class="section-head" style="margin-bottom:4px;">
        <span style="font-size:12px;font-weight:700;color:${stage.color};text-transform:uppercase;">${esc(L.currentZone)}</span>
        ${next ? `<span style="font-size:11.5px;color:var(--ink-muted);">${esc(L.nextZoneIn)} ${next.hoursLeft.toFixed(1)}h</span>` : ''}
      </div>
      <div style="font-size:16px;font-weight:800;margin-bottom:3px;" id="zone-title">${esc(stageTitle)}</div>
      <div style="font-size:13px;color:var(--ink-soft);">${esc(stageDesc)}</div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">${esc(L.streakDays)}</div>
        <div class="kpi-val" style="color:var(--amber);">${streaks.currentStreak}d</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${esc(L.totalFasts)}</div>
        <div class="kpi-val">${streaks.totalFasts}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${esc(L.totalHours)}</div>
        <div class="kpi-val" style="color:var(--sage);">${streaks.totalHours.toFixed(0)}h</div>
      </div>
    </div>

    <div class="card">
      <div class="water-bar">
        <div>
          <div style="font-size:13.5px;font-weight:800;">💧 ${esc(L.waterLabel)} · <span id="water-val">${waterCount}</span>/${state.waterGoal}</div>
          <div class="water-cups">
            ${Array.from({ length: state.waterGoal }, (_, i) => `<span class="cup-dot ${i < waterCount ? 'filled' : ''}"></span>`).join('')}
          </div>
        </div>
        <button id="btn-add-water" class="btn btn-soft" style="padding:9px 14px;font-size:13px;">${esc(L.addWater)}</button>
      </div>
      <div class="electrolyte-row">
        <div style="font-size:13px;font-weight:700;">🧂 ${esc(L.electrolytesLabel)} · <span id="electrolyte-val">${elecCount}</span></div>
        <button id="btn-add-electrolyte" class="pill-btn" style="font-size:12.5px;padding:6px 12px;">${esc(L.addElectrolyte)}</button>
      </div>
    </div>
    <div class="disclaimer">${esc(L.disclaimer)}</div>
  `;
}

function renderPlansTab(): string {
  const L = t(state.lang);
  const proto = currentProtocol();
  return `
    <div class="card">
      <div class="section-head">
        <h3 class="section-title">${esc(L.plansTitle)}</h3>
        <button id="btn-export-ics" class="pill-btn">📅 .ics ${state.isPro ? '' : '🔒'}</button>
      </div>
      <div class="plan-grid">
        ${PROTOCOLS.map((p) => {
          const selected = p.id === state.selectedProtocolId;
          const desc = state.lang === 'zh' ? p.descZh : p.descEn;
          const hrsLabel = p.id === 'custom' ? `${state.customHours}h` : `${p.fastHours}h : ${p.eatHours}h`;
          return `
            <button type="button" data-protocol="${esc(p.id)}" class="plan-card ${selected ? 'selected' : ''}">
              <div>
                <div class="plan-title">
                  <span>${esc(p.label)}</span>
                  <span class="tag ${p.tier === 'free' ? 'tag-free' : 'tag-pro'}">${p.tier === 'free' ? 'Free' : state.isPro ? 'Pro ✓' : 'Pro 🔒'}</span>
                </div>
                <div style="font-size:12px;font-weight:700;color:var(--ink-muted);margin:3px 0 6px;">${esc(hrsLabel)}</div>
                <div style="font-size:12px;color:var(--ink-soft);">${esc(desc)}</div>
              </div>
              <div style="font-size:12px;font-weight:800;color:${selected ? 'var(--amber)' : 'var(--ink-muted)'};margin-top:4px;">
                ${selected ? `✓ ${esc(L.activePlan)}` : esc(L.switchPlan)}
              </div>
            </button>
          `;
        }).join('')}
      </div>
      <button id="btn-export-ics-full" class="btn btn-soft" style="width:100%;margin-top:12px;">📅 ${esc(L.exportWindowIcs)} (${esc(proto.label)}) ${state.isPro ? '' : '🔒'}</button>
    </div>
  `;
}

function renderBars14Svg(series: { label: string; hours: number; goalMet: boolean }[]): string {
  const W = 540;
  const H = 160;
  const bw = (W - 20) / series.length;
  const maxH = Math.max(16, ...series.map((s) => s.hours));
  const bars = series
    .map((s, i) => {
      const cx = 10 + i * bw + bw / 2;
      const bh = s.hours > 0 ? Math.max(8, Math.round((s.hours / maxH) * 98)) : 4;
      const by = 122 - bh;
      const fill = s.hours === 0 ? '#ede6dc' : s.goalMet ? '#15803d' : '#f59e0b';
      return `
        <rect x="${(cx - 10).toFixed(1)}" y="${by}" width="20" height="${bh}" rx="5" fill="${fill}" />
        ${s.hours > 0 ? `<text x="${cx.toFixed(1)}" y="${by - 4}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#57534e">${s.hours.toFixed(0)}</text>` : ''}
        <text x="${cx.toFixed(1)}" y="142" text-anchor="middle" font-size="10" font-weight="700" fill="#78716c">${esc(s.label)}</text>
      `;
    })
    .join('');
  return `<svg id="fast-14d-svg" viewBox="0 0 ${W} ${H}" width="100%" height="160">${bars}</svg>`;
}

function renderWeightSvg(weights: { date: string; kg: number }[], unit: 'lb' | 'kg'): string {
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date)).slice(-10);
  if (sorted.length < 2) {
    return `<div style="font-size:13px;color:var(--ink-muted);padding:12px 0;">Log at least 2 weigh-ins to view trend line.</div>`;
  }
  const vals = sorted.map((w) => kgToDisplay(w.kg, unit));
  const minV = Math.min(...vals) - 1;
  const maxV = Math.max(...vals) + 1;
  const span = Math.max(1, maxV - minV);
  const W = 520;
  const H = 135;
  const pts = vals.map((v, i) => {
    const x = 30 + (i / (vals.length - 1)) * (W - 60);
    const y = 100 - ((v - minV) / span) * 72;
    return { x, y, v, d: sorted[i].date.slice(5) };
  });
  const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return `
    <svg id="weight-svg" viewBox="0 0 ${W} ${H}" width="100%" height="135">
      <polyline fill="none" stroke="#ea580c" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" points="${poly}" />
      ${pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="5" fill="#fff" stroke="#ea580c" stroke-width="3" /><text x="${p.x.toFixed(1)}" y="${p.y - 10}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#1c1917">${p.v}</text><text x="${p.x.toFixed(1)}" y="124" text-anchor="middle" font-size="10" fill="#78716c">${esc(p.d)}</text>`).join('')}
    </svg>
  `;
}

function renderProgressTab(): string {
  const L = t(state.lang);
  const streaks = calcStreaks(state.history);
  const series = calc14DaySeries(state.history);
  const delta = calcWeightDelta(state.weights, state.weightUnit);
  const latestWt = state.weights.length ? kgToDisplay(state.weights[state.weights.length - 1].kg, state.weightUnit) : null;

  return `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">${esc(L.streakDays)}</div>
        <div class="kpi-val" style="color:var(--amber);">${streaks.currentStreak}d</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${state.lang === 'zh' ? '最长连续' : 'Best Streak'}</div>
        <div class="kpi-val">${streaks.longestStreak}d</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${state.lang === 'zh' ? '平均时长' : 'Avg Fast'}</div>
        <div class="kpi-val" style="color:var(--sage);">${streaks.avgHours.toFixed(1)}h</div>
      </div>
    </div>

    <div class="card">
      <div class="section-head"><h3 class="section-title">${esc(L.progressTitle)}</h3></div>
      ${renderBars14Svg(series)}
    </div>

    <div class="card" id="fasting-badges">
      ${(() => {
        const badges = calcFastingBadges(state.history, streaks);
        const doneCnt = badges.filter((b) => b.unlocked).length;
        return `
          <div class="section-head">
            <h3 class="section-title">🏆 ${esc(L.badgesTitle)}</h3>
            <span class="tag tag-free">${doneCnt}/4</span>
          </div>
          <div class="badge-grid">
            ${badges
              .map(
                (b) => `
              <div class="milestone-card ${b.unlocked ? '' : 'locked'}">
                <div style="font-size:20px;margin-bottom:4px;">${b.icon}</div>
                <div style="font-size:13px;font-weight:800;">${esc(state.lang === 'zh' ? b.titleZh : b.titleEn)}</div>
                <div style="font-size:11.5px;color:var(--ink-soft);margin-top:2px;">${esc(state.lang === 'zh' ? b.descZh : b.descEn)}</div>
              </div>
            `
              )
              .join('')}
          </div>
        `;
      })()}
    </div>

    <div class="card">
      <div class="section-head">
        <h3 class="section-title">${esc(L.weightTitle)} ${latestWt !== null ? `· ${latestWt} ${state.weightUnit}` : ''} ${delta !== null ? `(${delta > 0 ? '+' : ''}${delta})` : ''}</h3>
        <div style="display:flex;gap:6px;">
          <button id="btn-unit-toggle" class="pill-btn">${state.weightUnit.toUpperCase()}</button>
          <button id="btn-log-weight" class="pill-btn" style="border-color:var(--amber);color:var(--amber);">${esc(L.logWeight)}</button>
        </div>
      </div>
      ${
        state.isPro
          ? renderWeightSvg(state.weights, state.weightUnit)
          : `<div style="padding:12px;border-radius:14px;background:#fff7ed;border:1px dashed #fb923c;text-align:center;">
               <div style="font-size:13px;font-weight:700;color:#9a3412;margin-bottom:8px;">🔒 ${esc(L.proGateFeature)}</div>
               <button id="btn-unlock-wt" class="btn btn-primary" style="padding:8px 14px;font-size:13px;">${esc(L.buyPro)}</button>
             </div>`
      }
    </div>
  `;
}

function renderHistoryTab(): string {
  const L = t(state.lang);
  const cutoff = Date.now() - 7 * 86400000;
  const visible = [...state.history]
    .sort((a, b) => b.startedAtIso.localeCompare(a.startedAtIso))
    .filter((f) => state.isPro || new Date(f.endedAtIso).getTime() >= cutoff);

  return `
    <div class="card">
      <div class="section-head">
        <h3 class="section-title">${esc(L.historyTitle)} (${visible.length})</h3>
        <button id="btn-export-csv" class="pill-btn">📄 CSV ${state.isPro ? '' : '🔒'}</button>
      </div>
      ${
        visible.length === 0
          ? `<div style="font-size:13.5px;color:var(--ink-muted);padding:10px 0;">${state.lang === 'zh' ? '暂无已完成的断食记录。' : 'No completed fasts yet. Complete your first timer session!'}</div>`
          : visible
              .map((f) => {
                const startD = new Date(f.startedAtIso);
                const ymd = `${startD.getFullYear()}-${pad2(startD.getMonth() + 1)}-${pad2(startD.getDate())}`;
                const moodText = f.mood && f.mood in L.moodLabels ? L.moodLabels[f.mood as keyof typeof L.moodLabels] : '';
                return `
                  <div class="hist-row">
                    <div>
                      <div style="font-weight:800;font-size:14.5px;">${esc(f.protocolId.replace('_', ':'))} · ${f.durationHours.toFixed(1)}h${moodText ? `<span class="mood-pill">${esc(moodText)}</span>` : ''}</div>
                      <div style="font-size:12px;color:var(--ink-muted);">${esc(ymd)} · Goal ${f.targetHours}h · ${esc(f.maxStageId.replace('_', ' '))}</div>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;">
                      <span class="tag ${f.goalMet ? 'tag-free' : 'tag-pro'}">${f.goalMet ? '✓ Goal' : 'Ended'}</span>
                      <button type="button" data-del-fast="${esc(f.id)}" class="pill-btn" style="padding:4px 8px;color:#be123c;">✕</button>
                    </div>
                  </div>
                `;
              })
              .join('')
      }
    </div>
    <div class="card">
      <div class="section-head"><h3 class="section-title">FastCalm Pro</h3></div>
      <div style="font-size:13px;color:var(--ink-soft);margin-bottom:10px;">
        ${
          state.isPro
            ? state.lang === 'zh'
              ? '已激活 FastCalm Pro 终身版（100% 离线，无年费）。'
              : 'FastCalm Pro is active forever on this device.'
            : state.lang === 'zh'
              ? '一次性买断解锁 18:6 / OMAD / 自定义时长、体重曲线与 CSV/日历导出。'
              : 'Unlock 18:6, 20:4, OMAD, Custom goals, Weight Trend & CSV/Calendar export forever.'
        }
      </div>
      ${
        state.isPro
          ? `<button id="btn-restore-inline" class="btn btn-soft" style="width:100%;">${esc(L.restorePro)}</button>`
          : `<button id="btn-open-pro-card" class="btn btn-primary" style="width:100%;">${esc(L.buyPro)} (${esc(proPriceDisplay)})</button>`
      }
    </div>
    <div class="disclaimer">${esc(L.disclaimer)}<br/>${esc(L.privacyNote)}</div>
  `;
}

function bindEvents(): void {
  const L = t(state.lang);

  document.getElementById('btn-lang')?.addEventListener('click', () => {
    state.lang = state.lang === 'en' ? 'zh' : 'en';
    persist();
    render();
  });
  document.getElementById('btn-pro-pill')?.addEventListener('click', () => openProModal());

  appEl.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      activeTab = b.dataset.tab as Tab;
      render();
    });
  });

  document.getElementById('btn-open-zones')?.addEventListener('click', () => {
    const hrs = state.activeFast ? calcElapsedMs(state.activeFast.startedAtIso) / 3600000 : 0;
    openZonesModal(hrs);
  });
  document.getElementById('card-metabolic-zone')?.addEventListener('click', () => {
    const hrs = state.activeFast ? calcElapsedMs(state.activeFast.startedAtIso) / 3600000 : 0;
    openZonesModal(hrs);
  });

  document.getElementById('btn-start-fast')?.addEventListener('click', () => {
    const proto = currentProtocol();
    state.activeFast = {
      id: `af_${Date.now()}`,
      protocolId: proto.id,
      targetHours: proto.fastHours,
      startedAtIso: new Date().toISOString()
    };
    persist();
    render();
  });

  document.getElementById('btn-edit-start')?.addEventListener('click', () => openEditStartModal());

  document.getElementById('btn-end-fast')?.addEventListener('click', () => {
    if (!state.activeFast) return;
    const durationHours = Number((calcElapsedMs(state.activeFast.startedAtIso) / 3600000).toFixed(2));
    const maxStage = getMetabolicStage(durationHours);
    const stageName = state.lang === 'zh' ? maxStage.titleZh : maxStage.titleEn;
    let selectedMood: 'energized' | 'focused' | 'calm' | 'hungry' = 'calm';
    sheetRoot.innerHTML = `
      <div class="sheet-backdrop" id="sheet-bg">
        <div class="sheet-panel">
          <h2 class="sheet-title">${esc(L.endModalTitle)}</h2>
          <div style="font-size:13px;color:var(--ink-soft);margin-bottom:6px;">
            ${durationHours.toFixed(1)}h · ${esc(stageName)}
          </div>
          <div class="mood-grid">
            ${(['energized', 'focused', 'calm', 'hungry'] as const)
              .map(
                (m) => `
              <button type="button" data-mood="${m}" class="mood-chip ${m === selectedMood ? 'selected' : ''}">
                ${esc(L.moodLabels[m])}
              </button>
            `
              )
              .join('')}
          </div>
          <div style="display:flex;gap:8px;">
            <button id="btn-confirm-end-fast" class="btn btn-primary" style="flex:1;">${esc(L.saveFastBtn)}</button>
            <button id="btn-close-sheet" class="btn btn-soft">${esc(L.cancel)}</button>
          </div>
        </div>
      </div>
    `;
    document.getElementById('sheet-bg')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeSheet();
    });
    document.getElementById('btn-close-sheet')?.addEventListener('click', closeSheet);
    sheetRoot.querySelectorAll<HTMLButtonElement>('[data-mood]').forEach((chip) => {
      chip.addEventListener('click', () => {
        selectedMood = chip.dataset.mood as typeof selectedMood;
        sheetRoot.querySelectorAll<HTMLButtonElement>('[data-mood]').forEach((c) => c.classList.remove('selected'));
        chip.classList.add('selected');
      });
    });
    document.getElementById('btn-confirm-end-fast')?.addEventListener('click', () => {
      if (!state.activeFast) return;
      const endIso = new Date().toISOString();
      const hrs = Number((calcElapsedMs(state.activeFast.startedAtIso) / 3600000).toFixed(2));
      const msObj = getMetabolicStage(hrs);
      state.history.unshift({
        id: `fl_${Date.now()}`,
        protocolId: state.activeFast.protocolId,
        targetHours: state.activeFast.targetHours,
        startedAtIso: state.activeFast.startedAtIso,
        endedAtIso: endIso,
        durationHours: hrs,
        goalMet: hrs >= state.activeFast.targetHours * 0.9,
        maxStageId: msObj.id,
        mood: selectedMood
      });
      state.activeFast = null;
      persist();
      closeSheet();
      render();
      toast(state.lang === 'zh' ? '已记录本次断食与体感' : 'Fast & mood logged to history');
    });
  });

  document.getElementById('btn-add-water')?.addEventListener('click', () => {
    const today = localYmd();
    state.waterByDate[today] = (state.waterByDate[today] || 0) + 1;
    persist();
    render();
  });

  document.getElementById('btn-add-electrolyte')?.addEventListener('click', () => {
    const today = localYmd();
    if (!state.electrolytesByDate) state.electrolytesByDate = {};
    state.electrolytesByDate[today] = (state.electrolytesByDate[today] || 0) + 1;
    persist();
    render();
  });

  appEl.querySelectorAll<HTMLButtonElement>('[data-protocol]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.protocol!;
      const p = PROTOCOLS.find((x) => x.id === id);
      if (!p) return;
      if (p.tier === 'pro' && !state.isPro) {
        openProModal(L.proGateProtocol);
        return;
      }
      if (p.id === 'custom') {
        openCustomHoursModal();
        return;
      }
      state.selectedProtocolId = p.id;
      if (state.activeFast) {
        state.activeFast.protocolId = p.id;
        state.activeFast.targetHours = p.fastHours;
      }
      persist();
      render();
      toast(`${p.label} selected`);
    });
  });

  const doIcs = () => {
    if (!state.isPro) {
      openProModal(L.proGateFeature);
      return;
    }
    const ics = exportEatingWindowIcs(currentProtocol(), 20);
    downloadTextFile('fastcalm-schedule.ics', 'text/calendar;charset=utf-8', ics);
    toast('Calendar .ics ready');
  };
  document.getElementById('btn-export-ics')?.addEventListener('click', doIcs);
  document.getElementById('btn-export-ics-full')?.addEventListener('click', doIcs);

  document.getElementById('btn-unit-toggle')?.addEventListener('click', () => {
    state.weightUnit = state.weightUnit === 'lb' ? 'kg' : 'lb';
    persist();
    render();
  });
  document.getElementById('btn-log-weight')?.addEventListener('click', () => openWeightModal());
  document.getElementById('btn-unlock-wt')?.addEventListener('click', () => openProModal(L.proGateFeature));

  document.getElementById('btn-export-csv')?.addEventListener('click', () => {
    if (!state.isPro) {
      openProModal(L.proGateFeature);
      return;
    }
    const csv = exportFastsCsv(state.history);
    downloadTextFile('fastcalm-history.csv', 'text/csv;charset=utf-8', csv);
    toast('CSV ready');
  });

  appEl.querySelectorAll<HTMLButtonElement>('[data-del-fast]').forEach((b) => {
    b.addEventListener('click', () => {
      state.history = state.history.filter((x) => x.id !== b.dataset.delFast);
      persist();
      render();
    });
  });

  document.getElementById('btn-open-pro-card')?.addEventListener('click', () => openProModal());
  document.getElementById('btn-restore-inline')?.addEventListener('click', async () => {
    const res = await restorePro();
    if (res.restored) {
      state.isPro = true;
      persist();
      render();
      toast(L.restoredToast);
    }
  });
}

function render(): void {
  const L = t(state.lang);
  let body = '';
  if (activeTab === 'timer') body = renderTimerTab();
  else if (activeTab === 'plans') body = renderPlansTab();
  else if (activeTab === 'progress') body = renderProgressTab();
  else body = renderHistoryTab();

  appEl.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand-wrap">
          <div class="brand-badge">🌅</div>
          <div style="min-width:0;">
            <div class="brand-title">${esc(L.brand)}</div>
            <div class="brand-sub">${esc(L.tagline)}</div>
          </div>
        </div>
        <div class="top-actions">
          <button id="btn-pro-pill" class="pill-btn ${state.isPro ? 'pro-active' : 'pro-free'}">${esc(state.isPro ? L.proPillActive : L.proPillFree)}</button>
          <button id="btn-lang" class="pill-btn">${esc(L.langToggle)}</button>
        </div>
      </header>
      <main>${body}</main>
    </div>
    <nav class="bottom-nav">
      <button class="nav-item ${activeTab === 'timer' ? 'active' : ''}" data-tab="timer"><span class="nav-icon">⏳</span><span>${esc(L.tabTimer)}</span></button>
      <button class="nav-item ${activeTab === 'plans' ? 'active' : ''}" data-tab="plans"><span class="nav-icon">📋</span><span>${esc(L.tabPlans)}</span></button>
      <button class="nav-item ${activeTab === 'progress' ? 'active' : ''}" data-tab="progress"><span class="nav-icon">📈</span><span>${esc(L.tabProgress)}</span></button>
      <button class="nav-item ${activeTab === 'history' ? 'active' : ''}" data-tab="history"><span class="nav-icon">📖</span><span>${esc(L.tabHistory)}</span></button>
    </nav>
  `;
  bindEvents();
}

function ensureTicker(): void {
  if (tickHandle !== null) window.clearInterval(tickHandle);
  tickHandle = window.setInterval(() => {
    if (!state?.activeFast || activeTab !== 'timer') return;
    const hms = document.getElementById('fast-hms');
    const arc = document.getElementById('ring-arc');
    if (hms) {
      const ms = calcElapsedMs(state.activeFast.startedAtIso);
      hms.textContent = formatHMS(ms);
      if (arc) {
        const pct = calcProgressPct(ms, state.activeFast.targetHours);
        const C = 2 * Math.PI * 94;
        arc.setAttribute('stroke-dashoffset', (C * (1 - pct / 100)).toFixed(2));
      }
    }
  }, 1000);
}

async function boot(): Promise<void> {
  state = await loadAppState();
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  if (shot === 'plans') activeTab = 'plans';
  else if (shot === 'progress') activeTab = 'progress';
  else if (shot === 'history') activeTab = 'history';

  render();
  ensureTicker();

  if (shot === 'zones') {
    const hrs = state.activeFast ? calcElapsedMs(state.activeFast.startedAtIso) / 3600000 : 13.7;
    openZonesModal(hrs);
  } else if (shot === 'pro') {
    openProModal();
  }

  void StatusBar.setStyle({ style: Style.Light }).catch(() => undefined);
  void checkProEntitlement().then((entitled) => {
    if (entitled && !state.isPro && !shot) {
      state.isPro = true;
      persist();
      render();
    }
  });
  void fetchProProduct().then((info) => {
    if (info.displayPrice) proPriceDisplay = info.displayPrice;
  });
  listenEntitlementUpdates((isPro) => {
    if (isPro && !state.isPro) {
      state.isPro = true;
      persist();
      render();
    }
  });
  void CapApp.addListener('appStateChange', ({ isActive }) => {
    if (isActive && state.activeFast) render();
  }).catch(() => undefined);
}

void boot();
