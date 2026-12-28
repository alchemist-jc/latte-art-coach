import { PATTERNS, getPatternById } from '../core/constants.js';
import { voiceCoach } from '../core/voice.js';
import { ICONS, escapeHtml } from '../components/icons.js';

function renderPitcherDiagramSvg(visual = 'fuse') {
  // Clean artisanal line-art diagram showing pitcher height & cup tilt for each phase
  const cupTilt = visual === 'cut' ? 0 : visual === 'push' ? -14 : -28;
  const pitcherY = visual === 'fuse' ? 14 : visual === 'cut' ? 10 : 42;
  const streamW = visual === 'bloom' || visual === 'push' ? 6 : 3;

  return `
    <svg viewBox="0 0 220 130" style="width:200px;height:118px;margin:0 auto;" aria-hidden="true">
      <!-- Espresso cup tilted -->
      <g transform="translate(88 86) rotate(${cupTilt})">
        <path d="M-38,-22 L38,-22 L29,22 C27,29 -27,29 -29,22 Z" fill="#FFFDF9" stroke="#3C291E" stroke-width="3"/>
        <path d="M36,-14 C50,-14 50,8 33,10" fill="none" stroke="#3C291E" stroke-width="3" stroke-linecap="round"/>
        <ellipse cx="0" cy="-16" rx="34" ry="8" fill="#B6763C"/>
        ${
          visual !== 'fuse'
            ? `<ellipse cx="0" cy="-16" rx="${visual === 'bloom' ? 14 : 21}" ry="5" fill="#FFFDF9"/>`
            : ''
        }
      </g>
      <!-- Stainless Milk Pitcher -->
      <g transform="translate(148 ${pitcherY}) rotate(-26)">
        <path d="M-24,0 L16,0 L22,34 L-18,34 Z" fill="#E8E1D6" stroke="#3C291E" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M-24,0 L-34,4 L-22,12" fill="#E8E1D6" stroke="#3C291E" stroke-width="2.5" stroke-linejoin="round"/>
      </g>
      <!-- Milk Stream -->
      <path d="M118,${pitcherY + 14} Q102,${(pitcherY + 72) / 2} 90,72" fill="none" stroke="#FFFDF9" stroke-width="${streamW + 2}" stroke-linecap="round"/>
      <path d="M118,${pitcherY + 14} Q102,${(pitcherY + 72) / 2} 90,72" fill="none" stroke="#E8C69A" stroke-width="${streamW}" stroke-linecap="round" stroke-dasharray="${visual === 'cut' ? '6 4' : 'none'}"/>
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
  let pace = 'slow'; // 'slow' (beginner dad friendly) or 'std'
  let running = false;
  let finished = false;
  let countdown = 0;
  let elapsed = 0;
  let activeStepIdx = -1;
  let tickTimer = null;

  const stopSession = () => {
    running = false;
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    voiceCoach.stop();
  };

  const getStepSchedule = (pat) => {
    const totalSec = pace === 'slow' ? pat.guideDurationSlow : pat.guideDurationStd;
    let acc = 0;
    const steps = pat.steps.map((s) => {
      const dur = Math.max(2, Math.round(totalSec * s.ratio));
      const start = acc;
      acc += dur;
      return { ...s, start, end: acc, dur };
    });
    return { totalSec: acc, steps };
  };

  const render = () => {
    const pat = getPatternById(selectedPatternId);
    const { totalSec, steps } = getStepSchedule(pat);
    const currentStep = activeStepIdx >= 0 ? steps[activeStepIdx] : steps[0];
    const pct = running && countdown === 0 ? Math.min(1, elapsed / totalSec) : finished ? 1 : 0;
    const dialR = 96;
    const dialCirc = 2 * Math.PI * dialR;
    const dialOffset = dialCirc * (1 - pct);

    let phaseTitle = '准备就绪';
    let timerDisplay = `${totalSec}s`;
    let cueText = `手机放咖啡机旁边，双手拿好杯子和奶缸，点下面大按钮，教练一步步喊口令带你拉出${pat.name}！`;

    if (running && countdown > 0) {
      phaseTitle = '准备倾斜杯子';
      timerDisplay = `${countdown}`;
      cueText = '左手端起咖啡杯倾斜四十五度，右手拿好拉花缸，马上开始！';
    } else if (running && currentStep) {
      phaseTitle = currentStep.title;
      timerDisplay = `${Math.max(0, totalSec - elapsed)}s`;
      cueText = currentStep.cue;
    } else if (finished) {
      phaseTitle = '拉花完成！';
      timerDisplay = '✓';
      cueText = '太棒了！趁热赶紧拍张照片，让教练给你打分看看哪里又进步啦！';
    }

    container.innerHTML = `
      <div class="stack-lg" id="voice-coach-root">
        <section class="card card-warm stack-sm">
          <div class="row-between">
            <div>
              <h1 class="section-heading">免提语音陪练</h1>
              <p class="section-sub">拉花时双手没空看屏幕？放下手机，听教练口令一步一步倒</p>
            </div>
            <div class="segmented" role="group" aria-label="选择语速节奏">
              <button type="button" id="btn-pace-slow" class="${pace === 'slow' ? 'active' : ''}">新手慢速</button>
              <button type="button" id="btn-pace-std" class="${pace === 'std' ? 'active' : ''}">标准节奏</button>
            </div>
          </div>

          <div class="chip-row" style="margin-top:6px;">
            ${coachPatterns
              .map(
                (p) => `
              <button type="button" class="choice-chip ${p.id === selectedPatternId ? 'selected' : ''}" data-coach-pattern="${p.id}" id="coach-pat-${p.id}">
                <span>${p.icon}</span>
                <span>第${p.stage}关 · ${p.name}</span>
              </button>
            `
              )
              .join('')}
          </div>
        </section>

        <!-- Center Stage Dial + Animated Diagram -->
        <section class="card coach-stage-card">
          ${renderPitcherDiagramSvg(currentStep?.visual || 'fuse')}

          <div class="pour-dial">
            <svg viewBox="0 0 224 224" width="224" height="224">
              <circle cx="112" cy="112" r="${dialR}" fill="none" stroke="rgba(74,48,30,0.12)" stroke-width="12" />
              <circle cx="112" cy="112" r="${dialR}" fill="none"
                stroke="${finished ? '#386B4A' : '#A84B28'}"
                stroke-width="12"
                stroke-linecap="round"
                stroke-dasharray="${dialCirc.toFixed(1)}"
                stroke-dashoffset="${dialOffset.toFixed(1)}"
                transform="rotate(-90 112 112)"
                style="transition:stroke-dashoffset 0.35s linear;" />
            </svg>
            <div class="pour-dial-center">
              <div class="pour-phase-name" id="coach-phase-title">${escapeHtml(phaseTitle)}</div>
              <div class="pour-timer" id="coach-timer">${timerDisplay}</div>
            </div>
          </div>

          <div class="pour-cue-banner" id="coach-cue-text">
            ${escapeHtml(cueText)}
          </div>

          <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;max-width:440px;margin:0 auto 22px;">
            ${
              !running
                ? `<button type="button" class="btn btn-primary btn-block" id="btn-start-coach" style="min-height:58px;font-size:var(--text-lg);">
                    <span style="width:22px;height:22px;display:inline-flex;">${ICONS.play}</span>
                    ${finished ? '再练一遍' : `开始语音陪练（${pat.name}）`}
                  </button>`
                : `<button type="button" class="btn btn-danger-soft btn-block" id="btn-stop-coach" style="min-height:58px;font-size:var(--text-lg);">
                    <span style="width:20px;height:20px;display:inline-flex;">${ICONS.stop}</span>
                    停止陪练
                  </button>`
            }
            ${
              finished
                ? `<button type="button" class="btn btn-sage btn-block" id="btn-after-coach-photo" style="min-height:56px;">
                    <span style="width:20px;height:20px;display:inline-flex;">${ICONS.camera}</span>
                    刚拉完！马上拍这一杯打分
                  </button>`
                : ''
            }
          </div>

          <!-- Visual Step Breakdown -->
          <div class="step-timeline">
            ${steps
              .map((s, idx) => {
                const cls =
                  finished || (running && countdown === 0 && idx < activeStepIdx)
                    ? 'done'
                    : running && countdown === 0 && idx === activeStepIdx
                    ? 'active'
                    : '';
                return `
                <div class="step-pill ${cls}">
                  <div style="font-size:var(--text-xs);color:var(--accent-deep);font-weight:700;">
                    第 ${idx + 1} 步 · ${s.dur} 秒
                  </div>
                  <div style="font-weight:700;margin-top:2px;">${escapeHtml(s.title)}</div>
                  <div style="font-size:var(--text-xs);color:var(--ink-secondary);margin-top:4px;line-height:1.4;">
                    ${escapeHtml(s.cue)}
                  </div>
                </div>
              `;
              })
              .join('')}
          </div>
        </section>
      </div>
    `;

    bindEvents();
  };

  const startGuide = () => {
    stopSession();
    const pat = getPatternById(selectedPatternId);
    const { totalSec, steps } = getStepSchedule(pat);

    running = true;
    finished = false;
    countdown = 3;
    elapsed = 0;
    activeStepIdx = -1;
    render();

    voiceCoach.unlockAudio();
    voiceCoach.playChime('tick');
    voiceCoach.playClip(`coach_prep_${pat.id}`, {
      fallbackText: `好，咱们来练${pat.name}。请倾斜咖啡杯，三、二、一！`
    });

    tickTimer = setInterval(() => {
      if (!running) return;
      if (countdown > 1) {
        countdown--;
        voiceCoach.playChime('tick');
        render();
        return;
      }
      if (countdown === 1) {
        countdown = 0;
        elapsed = 0;
        activeStepIdx = 0;
        voiceCoach.playChime('phase');
        voiceCoach.playClip(`coach_${pat.id}_0`, { fallbackText: `开始！${steps[0].cue}` });
        render();
        return;
      }

      elapsed++;
      if (elapsed >= totalSec) {
        stopSession();
        finished = true;
        activeStepIdx = steps.length - 1;
        voiceCoach.playChime('done');
        voiceCoach.playClip('coach_done', {
          fallbackText: '完成啦！这杯拉得真稳，快拍张照片让教练给你打分吧！'
        });
        render();
        return;
      }

      const nextIdx = steps.findIndex((s) => elapsed >= s.start && elapsed < s.end);
      if (nextIdx !== -1 && nextIdx !== activeStepIdx) {
        activeStepIdx = nextIdx;
        voiceCoach.playChime('phase');
        voiceCoach.playClip(`coach_${pat.id}_${nextIdx}`, { fallbackText: steps[nextIdx].cue });
      }
      render();
    }, 1000);
  };

  const bindEvents = () => {
    container.querySelectorAll('[data-coach-pattern]').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopSession();
        finished = false;
        selectedPatternId = btn.dataset.coachPattern;
        state.draftPattern = selectedPatternId;
        render();
      });
    });

    container.querySelector('#btn-pace-slow')?.addEventListener('click', () => {
      stopSession();
      pace = 'slow';
      render();
    });

    container.querySelector('#btn-pace-std')?.addEventListener('click', () => {
      stopSession();
      pace = 'std';
      render();
    });

    container.querySelector('#btn-start-coach')?.addEventListener('click', startGuide);
    container.querySelector('#btn-stop-coach')?.addEventListener('click', () => {
      stopSession();
      render();
    });

    container.querySelector('#btn-after-coach-photo')?.addEventListener('click', () => {
      stopSession();
      onNavigate('capture', { pattern: selectedPatternId });
    });
  };

  render();

  return () => {
    stopSession();
  };
}
