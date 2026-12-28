import { PATTERNS, getPatternById } from '../core/constants.js';
import { voiceCoach } from '../core/voice.js';
import { ICONS, escapeHtml } from '../components/icons.js';

function renderMiniPostureSvg(visual = 'fuse', large = false) {
  const cupTilt = visual === 'cut' ? 0 : visual === 'push' ? -14 : -32;
  const pitcherY = visual === 'fuse' ? 12 : visual === 'cut' ? 9 : 40;
  const streamW = visual === 'bloom' || visual === 'push' ? 6 : 3;
  const styleAttr = large ? 'width:190px;height:112px;' : 'width:92px;height:58px;';

  return `
    <svg viewBox="0 0 220 130" style="${styleAttr}display:block;" aria-hidden="true">
      <g transform="translate(86 88) rotate(${cupTilt})">
        <path d="M-38,-22 L38,-22 L29,22 C27,29 -27,29 -29,22 Z" fill="#FFFDF9" stroke="#3C291E" stroke-width="3.5"/>
        <path d="M36,-14 C50,-14 50,8 33,10" fill="none" stroke="#3C291E" stroke-width="3.5" stroke-linecap="round"/>
        <ellipse cx="0" cy="-16" rx="34" ry="8" fill="#B6763C"/>
        ${
          visual !== 'fuse'
            ? `<ellipse cx="0" cy="-16" rx="${visual === 'bloom' ? 14 : 21}" ry="5" fill="#FFFDF9"/>`
            : ''
        }
      </g>
      <g transform="translate(148 ${pitcherY}) rotate(-26)">
        <path d="M-24,0 L16,0 L22,34 L-18,34 Z" fill="#E8E1D6" stroke="#3C291E" stroke-width="3" stroke-linejoin="round"/>
        <path d="M-24,0 L-34,4 L-22,12" fill="#E8E1D6" stroke="#3C291E" stroke-width="3" stroke-linejoin="round"/>
      </g>
      <path d="M118,${pitcherY + 14} Q102,${(pitcherY + 74) / 2} 88,74" fill="none" stroke="#FFFDF9" stroke-width="${streamW + 2.5}" stroke-linecap="round"/>
      <path d="M118,${pitcherY + 14} Q102,${(pitcherY + 74) / 2} 88,74" fill="none" stroke="#D9985A" stroke-width="${streamW}" stroke-linecap="round" stroke-dasharray="${visual === 'cut' ? '6 4' : 'none'}"/>
    </svg>
  `;
}

export function renderVoiceCoachView(container, ctx) {
  const { state, initialPattern, onNavigate } = ctx;
  const coachPatterns = PATTERNS.filter((p) => p.stage > 0);

  let selectedPatternId =
    initialPattern && coachPatterns.some((p) => p.id === initialPattern)
      ? initialPattern
      : state.draftPattern && coachPatterns.some((p) => p.id === state.draftPattern)
      ? state.draftPattern
      : 'heart';

  // Dual mode: 'learn' (分步慢学：播完自动停住等对照) | 'live' (实战跟倒：3-2-1后 1.18x 连播 + 实操缓冲，绝不截断)
  let mode = 'learn';
  let activeStepIdx = 0;
  let phase = 'idle'; // 'idle' | 'countdown' | 'speaking' | 'hold' | 'awaiting_next' | 'finished'
  let paused = false;
  let countdownNum = 0;
  let stepProgressFrac = 0;
  let statusText = '点下方按钮听本步讲解';
  let completedSteps = new Set();

  let runToken = 0;
  let activeModal = null;
  let pauseResolvers = [];

  const getBaseRate = () => Math.min(1.25, Math.max(0.8, Number(state.settings?.speechRate || 1.0)));
  const getLiveRate = () => Math.min(1.32, Math.max(1.08, Number((getBaseRate() * 1.18).toFixed(2))));

  const getStepDisplaySec = (step) => {
    const rawAudio = step.audioSec || 5.8;
    if (mode === 'live') {
      const rate = getLiveRate();
      return Number((rawAudio / rate + (step.holdSecLive || 1.0)).toFixed(1));
    }
    return Number((rawAudio / getBaseRate()).toFixed(1));
  };

  const getTotalLiveSec = (pat) => {
    const rate = getLiveRate();
    const sum = pat.steps.reduce((acc, s) => acc + (s.audioSec || 5.8) / rate + (s.holdSecLive || 1.0), 0);
    return Math.round(sum);
  };

  const wakePauseWaiters = () => {
    const list = pauseResolvers;
    pauseResolvers = [];
    for (const fn of list) fn();
  };

  const closeZoomModal = () => {
    if (activeModal) {
      activeModal.remove();
      activeModal = null;
    }
  };

  const stopSession = ({ resetProgress = true } = {}) => {
    runToken++;
    paused = false;
    wakePauseWaiters();
    voiceCoach.stop();
    if (resetProgress) {
      phase = 'idle';
      countdownNum = 0;
      stepProgressFrac = 0;
      statusText = mode === 'learn' ? '点下方按钮听本步讲解' : '就绪 · 3-2-1 滴答起手';
    }
  };

  /**
   * Pause-aware timer used for both 3-2-1 ready countdown and post-speech live hold buffers.
   * Freezes accurately whenever the user taps "暂停对照" and resumes with remaining time intact!
   */
  const sleepPauseAware = async (totalMs, token, onTick) => {
    let elapsedMs = 0;
    let lastTs = performance.now();
    while (elapsedMs < totalMs) {
      if (token !== runToken) return false;
      if (paused) {
        await new Promise((resolve) => pauseResolvers.push(resolve));
        if (token !== runToken) return false;
        lastTs = performance.now();
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
      if (token !== runToken) return false;
      const now = performance.now();
      if (!paused) {
        elapsedMs = Math.min(totalMs, elapsedMs + (now - lastTs));
        onTick?.(elapsedMs / totalMs, Math.max(0, (totalMs - elapsedMs) / 1000));
      }
      lastTs = now;
    }
    return token === runToken;
  };

  /**
   * Zero-flicker live progress update (mutates only progress bar + status pill, keeping hero photo rock steady!).
   */
  const syncLiveProgressDom = (frac, pillLabel, pillTone = null) => {
    stepProgressFrac = frac;
    const fill = container.querySelector(`#coach-seg-fill-${activeStepIdx}`);
    if (fill) fill.style.width = `${Math.round(Math.min(1, Math.max(0, frac)) * 100)}%`;
    const pill = container.querySelector('#coach-status-pill');
    if (pill) {
      if (pillLabel) pill.textContent = pillLabel;
      if (pillTone) pill.className = `coach-status-pill ${pillTone}`;
    }
  };

  const pauseActivePlayback = () => {
    if (phase !== 'speaking' && phase !== 'hold' && phase !== 'countdown') return;
    if (paused) return;
    paused = true;
    voiceCoach.pause();
    statusText = '⏸️ 已暂停 · 对照上方参考图';
    render();
  };

  const resumeActivePlayback = () => {
    if (!paused) return;
    paused = false;
    if (phase === 'speaking') {
      voiceCoach.resume();
      statusText = '🔊 教练继续播报中…';
    } else if (phase === 'hold') {
      statusText = '⏳ 继续保持当前动作…';
    }
    wakePauseWaiters();
    render();
  };

  /**
   * Play a single step in "分步慢学" (Learn) mode:
   * Plays full natural voice clip to `onended`, then stops cleanly on this step so Dad can compare visually.
   */
  const playLearnStep = async (idx) => {
    const pat = getPatternById(selectedPatternId);
    const clampedIdx = Math.max(0, Math.min(pat.steps.length - 1, idx));
    stopSession({ resetProgress: false });
    const token = ++runToken;

    activeStepIdx = clampedIdx;
    phase = 'speaking';
    paused = false;
    countdownNum = 0;
    stepProgressFrac = 0;
    const step = pat.steps[clampedIdx];
    const rate = getBaseRate();
    const estSec = (step.audioSec || 5.8) / rate;
    statusText = `🔊 教练讲解中 0.0s / ${estSec.toFixed(1)}s`;
    render();

    voiceCoach.unlockAudio();
    voiceCoach.playChime('phase');

    const res = await voiceCoach.playGuidedClip(`coach_${pat.id}_${clampedIdx}`, {
      rate,
      estimatedSec: step.audioSec || 5.8,
      fallbackText: step.cue,
      onProgress: (cur, dur, frac) => {
        if (token !== runToken || paused) return;
        syncLiveProgressDom(frac, `🔊 教练讲解中 ${cur.toFixed(1)}s / ${dur.toFixed(1)}s`, 'speaking');
      }
    });

    if (token !== runToken) return;
    completedSteps.add(clampedIdx);
    stepProgressFrac = 1;

    if (res.status === 'blocked') {
      phase = 'idle';
      statusText = '点下方按钮播放本步语音';
      render();
      return;
    }

    if (clampedIdx >= pat.steps.length - 1) {
      phase = 'finished';
      statusText = '✓ 全部步骤学完啦！随时可回看任意一步';
      voiceCoach.playChime('done');
    } else {
      phase = 'awaiting_next';
      statusText = '✓ 本步讲完 · 对照好杯面点「下一步」';
    }
    render();
  };

  /**
   * Run hands-free "实战跟倒" (Live Pour) flow starting from `startIdx`:
   * 1) If starting from step 0 with countdown, runs crisp 3-2-1 chimes (skips 8s long prep essay!).
   * 2) For each step: strictly awaits `playGuidedClip` `onended` (at 1.18x pitch-preserved natural voice),
   *    then glides through `holdSecLive` practice buffer before advancing — ZERO cutoffs!
   */
  const startLivePour = async (startIdx = 0, withCountdown = true) => {
    const pat = getPatternById(selectedPatternId);
    stopSession({ resetProgress: false });
    const token = ++runToken;

    if (startIdx === 0) completedSteps = new Set();
    activeStepIdx = Math.max(0, Math.min(pat.steps.length - 1, startIdx));
    paused = false;
    stepProgressFrac = 0;

    voiceCoach.unlockAudio();

    if (withCountdown) {
      phase = 'countdown';
      for (let c = 3; c >= 1; c--) {
        if (token !== runToken) return;
        countdownNum = c;
        statusText = `准备倾斜杯子 · ${c}`;
        voiceCoach.playChime('tick');
        render();
        const ok = await sleepPauseAware(850, token);
        if (!ok) return;
      }
      countdownNum = 0;
    }

    const liveRate = getLiveRate();

    for (let idx = activeStepIdx; idx < pat.steps.length; idx++) {
      if (token !== runToken) return;
      activeStepIdx = idx;
      phase = 'speaking';
      stepProgressFrac = 0;
      const step = pat.steps[idx];
      const estSpeech = (step.audioSec || 5.8) / liveRate;
      const holdSec = step.holdSecLive || 1.0;
      statusText = `🔊 实战口令中 0.0s / ${estSpeech.toFixed(1)}s`;
      render();

      voiceCoach.playChime('phase');

      const res = await voiceCoach.playGuidedClip(`coach_${pat.id}_${idx}`, {
        rate: liveRate,
        estimatedSec: step.audioSec || 5.8,
        fallbackText: step.cue,
        onProgress: (cur, dur, frac) => {
          if (token !== runToken || paused) return;
          const total = dur + holdSec;
          const overallFrac = total > 0 ? (cur / total) : frac * 0.8;
          syncLiveProgressDom(overallFrac, `🔊 实战口令 ${cur.toFixed(1)}s / ${dur.toFixed(1)}s`, 'speaking');
        }
      });

      if (token !== runToken) return;
      if (res.status === 'blocked') {
        phase = 'idle';
        statusText = '请点按钮开始实战跟倒';
        render();
        return;
      }

      // Post-speech practice buffer (strictly AFTER audio onended!)
      phase = 'hold';
      const speechDur = res.durationSec || estSpeech;
      const totalStepDur = speechDur + holdSec;
      const speechShare = speechDur / Math.max(0.1, totalStepDur);
      syncLiveProgressDom(speechShare, `⏳ 保持当前动作 ${holdSec.toFixed(1)}s`, 'hold');
      render();

      const okHold = await sleepPauseAware(holdSec * 1000, token, (holdFrac, remSec) => {
        if (token !== runToken || paused) return;
        const comb = speechShare + (1 - speechShare) * holdFrac;
        syncLiveProgressDom(comb, `⏳ 保持动作 ${remSec.toFixed(1)}s`, 'hold');
      });
      if (!okHold) return;

      completedSteps.add(idx);
      stepProgressFrac = 1;
    }

    if (token !== runToken) return;
    phase = 'finished';
    paused = false;
    statusText = '🎉 完成啦！趁热拍一张打分';
    render();

    voiceCoach.playChime('done');
    await voiceCoach.playGuidedClip('coach_done', {
      rate: getBaseRate(),
      estimatedSec: 7.7,
      fallbackText: '完成啦！这杯拉得真稳，快拍张照片让教练给你打分吧！'
    });
  };

  /**
   * Tap-to-Zoom Fullscreen Visual Reference Modal (auto-pauses active playback so Dad never misses a step!).
   */
  const openGuideZoomModal = () => {
    closeZoomModal();
    if (phase === 'speaking' || phase === 'hold' || phase === 'countdown') {
      pauseActivePlayback();
    }
    const pat = getPatternById(selectedPatternId);
    const step = pat.steps[activeStepIdx] || pat.steps[0];

    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.id = 'guide-zoom-modal';
    backdrop.innerHTML = `
      <div class="modal-panel stack-md" style="max-width:480px;">
        <div class="row-between">
          <div>
            <div style="font-size:var(--text-xs);color:var(--accent-deep);font-weight:700;">
              ${pat.icon} ${escapeHtml(pat.name)} · 第 ${activeStepIdx + 1} / ${pat.steps.length} 步
            </div>
            <strong style="font-size:var(--text-xl);font-family:var(--font-serif);">
              ${escapeHtml(step.title)}
            </strong>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-close-guide-zoom">关闭</button>
        </div>

        <div style="position:relative;border-radius:var(--radius-md);overflow:hidden;background:#261810;aspect-ratio:1/1;">
          <img id="guide-zoom-img" src="${step.guideImg}" alt="${escapeHtml(pat.name + ' - ' + step.title)}" style="width:100%;height:100%;object-fit:cover;display:block;" />
          <div class="coach-posture-pills">
            <span class="coach-glass-pill accent">${escapeHtml(step.cupAngle || '')}</span>
            <span class="coach-glass-pill">${escapeHtml(step.pitcherPos || '')}</span>
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:12px;padding:12px;border-radius:var(--radius-md);background:var(--bg-warm-tint);border:1px solid var(--border-subtle);">
          <div style="flex-shrink:0;background:#fffdf9;border-radius:12px;padding:4px 6px;border:1px solid var(--border-subtle);">
            ${renderMiniPostureSvg(step.visual, false)}
          </div>
          <div style="flex:1;min-width:0;">
            <div style="font-size:var(--text-xs);color:var(--sage);font-weight:700;">👀 对照要点</div>
            <div style="font-size:var(--text-sm);color:var(--ink-primary);font-weight:600;margin-top:2px;line-height:1.45;">
              ${escapeHtml(step.lookFor || step.cue)}
            </div>
          </div>
        </div>

        <p style="margin:0;font-size:var(--text-sm);color:var(--ink-secondary);line-height:1.55;">
          🗣️ 教练口令：“${escapeHtml(step.cue)}”
        </p>

        <div style="display:flex;gap:10px;">
          <button type="button" class="btn btn-primary" id="btn-zoom-replay" style="flex:1;">
            <span style="width:18px;height:18px;display:inline-flex;">${ICONS.volume}</span>
            重听这一步
          </button>
          <button type="button" class="btn btn-secondary" id="btn-zoom-done">看明白了</button>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeZoomModal();
    });
    backdrop.querySelector('#btn-close-guide-zoom')?.addEventListener('click', closeZoomModal);
    backdrop.querySelector('#btn-zoom-done')?.addEventListener('click', closeZoomModal);
    backdrop.querySelector('#btn-zoom-replay')?.addEventListener('click', () => {
      closeZoomModal();
      if (mode === 'learn') {
        playLearnStep(activeStepIdx);
      } else {
        startLivePour(activeStepIdx, false);
      }
    });

    document.body.appendChild(backdrop);
    activeModal = backdrop;
  };

  const render = () => {
    const pat = getPatternById(selectedPatternId);
    const steps = pat.steps;
    const step = steps[activeStepIdx] || steps[0];
    const isLastStep = activeStepIdx >= steps.length - 1;
    const nextStep = !isLastStep ? steps[activeStepIdx + 1] : null;
    const totalLiveSec = getTotalLiveSec(pat);

    let pillTone = '';
    if (paused) pillTone = 'paused';
    else if (phase === 'speaking') pillTone = 'speaking';
    else if (phase === 'hold' || phase === 'countdown') pillTone = 'hold';
    else if (phase === 'finished' || phase === 'awaiting_next') pillTone = 'done';

    const isActiveFlow = phase === 'speaking' || phase === 'hold' || phase === 'countdown';

    // Determine primary hero CTA button cleanly by mode + phase
    let primaryBtnHtml = '';
    if (isActiveFlow && !paused) {
      primaryBtnHtml = `
        <button type="button" class="btn btn-outline btn-block" id="btn-coach-primary" data-action="pause" style="min-height:56px;font-size:var(--text-lg);border-color:var(--warn);color:#8a440d;background:var(--warn-soft);">
          ⏸️ 暂停对照参考图
        </button>`;
    } else if (isActiveFlow && paused) {
      primaryBtnHtml = `
        <button type="button" class="btn btn-primary btn-block" id="btn-coach-primary" data-action="resume" style="min-height:56px;font-size:var(--text-lg);">
          <span style="width:20px;height:20px;display:inline-flex;">${ICONS.play}</span>
          ${mode === 'live' ? '继续跟倒' : '继续播报'}
        </button>`;
    } else if (mode === 'learn' && phase === 'awaiting_next' && nextStep) {
      primaryBtnHtml = `
        <button type="button" class="btn btn-primary btn-block" id="btn-coach-primary" data-action="next" style="min-height:56px;font-size:var(--text-lg);">
          下一步：${escapeHtml(nextStep.title)} →
        </button>`;
    } else if (phase === 'finished') {
      primaryBtnHtml = `
        <button type="button" class="btn btn-sage btn-block" id="btn-coach-primary" data-action="photo" style="min-height:56px;font-size:var(--text-lg);">
          <span style="width:20px;height:20px;display:inline-flex;">${ICONS.camera}</span>
          刚拉完！马上拍这一杯打分
        </button>`;
    } else if (mode === 'learn') {
      primaryBtnHtml = `
        <button type="button" class="btn btn-primary btn-block" id="btn-coach-primary" data-action="play-step" style="min-height:56px;font-size:var(--text-lg);">
          <span style="width:20px;height:20px;display:inline-flex;">${ICONS.volume}</span>
          听第 ${activeStepIdx + 1} 步讲解（${escapeHtml(step.title)}）
        </button>`;
    } else {
      primaryBtnHtml = `
        <button type="button" class="btn btn-primary btn-block" id="btn-coach-primary" data-action="start-live" style="min-height:56px;font-size:var(--text-lg);">
          <span style="width:20px;height:20px;display:inline-flex;">${ICONS.play}</span>
          开始免提实战跟倒（约 ${totalLiveSec} 秒）
        </button>`;
    }

    container.innerHTML = `
      <div class="stack-md" id="voice-coach-root">
        <!-- Header: Dual-Mode Switch + Pattern Picker -->
        <section class="card card-warm stack-sm" style="padding:16px;">
          <div>
            <h1 class="section-heading">语音与图文陪练</h1>
            <p class="section-sub">语音完整播完再切步，随时停下来对照每步杯面参考图</p>
          </div>

          <div class="coach-mode-bar" role="tablist" aria-label="选择陪练模式">
            <button type="button" class="coach-mode-btn ${mode === 'learn' ? 'active' : ''}" id="btn-mode-learn" role="tab" aria-selected="${mode === 'learn'}">
              <strong>📖 分步慢学</strong>
              <span>播完停住 · 随时对照</span>
            </button>
            <button type="button" class="coach-mode-btn ${mode === 'live' ? 'active' : ''}" id="btn-mode-live" role="tab" aria-selected="${mode === 'live'}">
              <strong>⏱️ 实战跟倒</strong>
              <span>3-2-1 起手 · 约 ${totalLiveSec} 秒</span>
            </button>
          </div>

          <div class="chip-row" style="margin-top:2px;">
            ${coachPatterns
              .map(
                (p) => `
              <button type="button" class="choice-chip ${p.id === selectedPatternId ? 'selected' : ''}" data-coach-pattern="${p.id}" id="coach-pat-${p.id}" style="min-height:40px;padding:6px 13px;">
                <span>${p.icon}</span>
                <span>第${p.stage}关 · ${p.shortName}</span>
              </button>
            `
              )
              .join('')}
          </div>
        </section>

        <!-- Hero Reference Stage Card -->
        <section class="card coach-stage-card">
          <!-- Compact Step Header & Segmented Progress Bar -->
          <div class="coach-progress-head">
            <div class="coach-step-badge" id="coach-phase-title">
              第 ${activeStepIdx + 1}/${steps.length} 步 · ${escapeHtml(step.title)}
            </div>
            <span class="coach-status-pill ${pillTone}" id="coach-status-pill">
              ${escapeHtml(statusText)}
            </span>
          </div>

          <div class="coach-step-track" style="grid-template-columns:repeat(${steps.length}, 1fr);" aria-hidden="true">
            ${steps
              .map((_, i) => {
                const isDone = completedSteps.has(i) && i !== activeStepIdx;
                const fillPct = isDone
                  ? 100
                  : i === activeStepIdx
                  ? Math.round(stepProgressFrac * 100)
                  : 0;
                return `
                  <div class="coach-seg ${isDone ? 'done' : ''}">
                    <div class="coach-seg-fill" id="coach-seg-fill-${i}" style="width:${fillPct}%"></div>
                  </div>
                `;
              })
              .join('')}
          </div>

          <!-- Large Photorealistic Top-Down Reference Cup + Corner Posture Overlay -->
          <div class="coach-ref-stage" id="coach-ref-stage" role="button" tabindex="0" aria-label="点击放大查看第 ${activeStepIdx + 1} 步参考图">
            <img id="coach-ref-img" src="${step.guideImg}" alt="${escapeHtml(pat.name + ' - ' + step.title)}" />

            <div class="coach-posture-pills">
              <span class="coach-glass-pill accent">${escapeHtml(step.cupAngle || '')}</span>
              <span class="coach-glass-pill">${escapeHtml(step.pitcherPos || '')}</span>
            </div>

            <span class="coach-zoom-hint">🔍 点图放大细看</span>

            <div class="coach-mini-diagram" title="杯子倾角与奶缸高低示意">
              ${renderMiniPostureSvg(step.visual, false)}
            </div>

            ${
              phase === 'countdown' && countdownNum > 0
                ? `
              <div class="coach-countdown-veil">
                <div style="font-size:var(--text-base);font-weight:700;">双手拿稳杯子和奶缸</div>
                <div class="coach-countdown-num" id="coach-countdown-num">${countdownNum}</div>
              </div>`
                : ''
            }
          </div>

          <!-- Visual Comparison Checklist ("暂停对照要点") -->
          <div class="coach-lookfor-strip" id="coach-lookfor">
            👀 对照要点：${escapeHtml(step.lookFor || step.cue)}
          </div>

          <!-- Synced Spoken Cue Text -->
          <div class="pour-cue-banner" id="coach-cue-text">
            🗣️ ${escapeHtml(step.cue)}
          </div>

          <!-- Big Dad-Friendly Action Controls -->
          <div class="coach-controls-deck">
            ${primaryBtnHtml}

            <div class="coach-sub-controls">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-coach-prev" ${activeStepIdx <= 0 ? 'disabled style="opacity:0.45;"' : ''}>
                ← 上一步
              </button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-coach-replay">
                ↻ 重听本步
              </button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-coach-next" ${isLastStep ? 'disabled style="opacity:0.45;"' : ''}>
                下一步 →
              </button>
            </div>

            ${
              phase === 'finished'
                ? `
              <button type="button" class="btn btn-outline btn-block btn-sm" id="btn-coach-restart">
                ↻ 从第 1 步再练一遍（${escapeHtml(pat.shortName)}）
              </button>`
                : mode === 'live' && isActiveFlow
                ? `
              <button type="button" class="btn btn-danger-soft btn-block btn-sm" id="btn-coach-stop">
                ⏹ 结束本次实战跟倒
              </button>`
                : ''
            }
          </div>

          <!-- Interactive Thumbnail Step Timeline (Tap Any Step to Inspect/Jump!) -->
          <div style="margin-top:18px;">
            <div class="row-between" style="margin-bottom:8px;">
              <strong style="font-size:var(--text-sm);color:var(--ink-primary);">全部 ${steps.length} 个步骤（点任意步直接对照）</strong>
              <span style="font-size:12px;color:var(--ink-muted);">
                ${mode === 'learn' ? '播完自动停住' : '音频播完后留缓冲'}
              </span>
            </div>
            <div class="coach-step-grid">
              ${steps
                .map((s, idx) => {
                  const isCur = idx === activeStepIdx;
                  const isDone = completedSteps.has(idx) && !isCur;
                  const durLabel = getStepDisplaySec(s);
                  return `
                    <button type="button" class="coach-step-card ${isCur ? 'active' : isDone ? 'done' : ''}" data-jump-step="${idx}" id="coach-step-card-${idx}">
                      <img class="coach-step-thumb" src="${s.guideImg}" alt="${escapeHtml(s.title)}" loading="lazy" />
                      <div class="coach-step-meta">
                        <div class="coach-step-head">
                          <span class="coach-step-title">
                            ${isDone ? '✓ ' : ''}第 ${idx + 1} 步 · ${escapeHtml(s.title)}
                          </span>
                          <span class="coach-step-dur">约 ${durLabel}s</span>
                        </div>
                        <div class="coach-step-sub">${escapeHtml(s.lookFor || s.cue)}</div>
                      </div>
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>
        </section>
      </div>
    `;

    bindEvents();
  };

  const bindEvents = () => {
    container.querySelector('#btn-mode-learn')?.addEventListener('click', () => {
      if (mode === 'learn') return;
      mode = 'learn';
      stopSession({ resetProgress: true });
      render();
    });

    container.querySelector('#btn-mode-live')?.addEventListener('click', () => {
      if (mode === 'live') return;
      mode = 'live';
      stopSession({ resetProgress: true });
      render();
    });

    container.querySelectorAll('[data-coach-pattern]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextPat = btn.dataset.coachPattern;
        if (!nextPat || nextPat === selectedPatternId) return;
        stopSession({ resetProgress: true });
        selectedPatternId = nextPat;
        state.draftPattern = selectedPatternId;
        activeStepIdx = 0;
        completedSteps = new Set();
        render();
      });
    });

    const refStage = container.querySelector('#coach-ref-stage');
    refStage?.addEventListener('click', openGuideZoomModal);
    refStage?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openGuideZoomModal();
      }
    });

    container.querySelector('#btn-coach-primary')?.addEventListener('click', (e) => {
      const action = e.currentTarget.dataset.action;
      if (action === 'pause') {
        pauseActivePlayback();
      } else if (action === 'resume') {
        resumeActivePlayback();
      } else if (action === 'play-step') {
        playLearnStep(activeStepIdx);
      } else if (action === 'next') {
        playLearnStep(activeStepIdx + 1);
      } else if (action === 'start-live') {
        startLivePour(0, true);
      } else if (action === 'photo') {
        stopSession({ resetProgress: true });
        onNavigate('capture', { pattern: selectedPatternId });
      }
    });

    container.querySelector('#btn-coach-prev')?.addEventListener('click', () => {
      if (activeStepIdx <= 0) return;
      const target = activeStepIdx - 1;
      if (mode === 'learn') {
        playLearnStep(target);
      } else {
        stopSession({ resetProgress: true });
        activeStepIdx = target;
        statusText = `已切回第 ${target + 1} 步 · 点重听或继续跟倒`;
        render();
      }
    });

    container.querySelector('#btn-coach-next')?.addEventListener('click', () => {
      const pat = getPatternById(selectedPatternId);
      if (activeStepIdx >= pat.steps.length - 1) return;
      const target = activeStepIdx + 1;
      if (mode === 'learn') {
        playLearnStep(target);
      } else {
        stopSession({ resetProgress: true });
        activeStepIdx = target;
        statusText = `已切至第 ${target + 1} 步 · 点重听或开始跟倒`;
        render();
      }
    });

    container.querySelector('#btn-coach-replay')?.addEventListener('click', () => {
      if (mode === 'learn') {
        playLearnStep(activeStepIdx);
      } else {
        startLivePour(activeStepIdx, false);
      }
    });

    container.querySelector('#btn-coach-restart')?.addEventListener('click', () => {
      completedSteps = new Set();
      activeStepIdx = 0;
      if (mode === 'learn') {
        playLearnStep(0);
      } else {
        startLivePour(0, true);
      }
    });

    container.querySelector('#btn-coach-stop')?.addEventListener('click', () => {
      stopSession({ resetProgress: true });
      render();
    });

    container.querySelectorAll('[data-jump-step]').forEach((card) => {
      card.addEventListener('click', () => {
        const idx = Number(card.dataset.jumpStep);
        if (!Number.isFinite(idx)) return;
        if (mode === 'learn') {
          playLearnStep(idx);
        } else {
          stopSession({ resetProgress: true });
          activeStepIdx = idx;
          statusText = `已选第 ${idx + 1} 步对照 · 点重听可从此处跟倒`;
          render();
        }
      });
    });
  };

  render();

  return () => {
    closeZoomModal();
    stopSession({ resetProgress: true });
  };
}
