import { loadImageElement, reanalyzeWithCustomCup, renderAnnotatedOverlay } from '../core/analyzer.js';
import { getPatternById } from '../core/constants.js';
import { voiceCoach, VoiceMemoRecorder } from '../core/voice.js';
import { ICONS, escapeHtml, formatDateTime } from './icons.js';

function barClass(val) {
  if (val >= 82) return 'high';
  if (val >= 70) return 'mid';
  return '';
}

function renderVideoCurveSvg(timeline = []) {
  if (!timeline || timeline.length < 2) return '';
  const w = 420;
  const h = 115;
  const padL = 30;
  const padR = 14;
  const padT = 16;
  const padB = 24;
  const maxFoam = Math.max(25, ...timeline.map((t) => t.foamPct));
  const maxTime = Math.max(1, timeline[timeline.length - 1].time);

  const pts = timeline.map((pt) => {
    const x = padL + (pt.time / maxTime) * (w - padL - padR);
    const y = h - padB - (pt.foamPct / maxFoam) * (h - padT - padB);
    return { x, y, ...pt };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${h - padB} L${pts[0].x.toFixed(1)},${h - padB} Z`;

  return `
    <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto;" aria-label="拉花出白进度曲线">
      <defs>
        <linearGradient id="foamGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#A84B28" stop-opacity="0.32" />
          <stop offset="100%" stop-color="#A84B28" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <line x1="${padL}" y1="${h - padB}" x2="${w - padR}" y2="${h - padB}" stroke="rgba(74,48,30,0.18)" stroke-width="1"/>
      <path d="${areaPath}" fill="url(#foamGrad)" />
      <path d="${linePath}" fill="none" stroke="#A84B28" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
      ${pts
        .filter((_, idx) => idx % 3 === 0 || idx === pts.length - 1)
        .map(
          (p) => `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="#A84B28" stroke="#FFFDF9" stroke-width="1.5" />
          <text x="${p.x.toFixed(1)}" y="${h - 7}" text-anchor="middle" font-size="11" fill="#866E5E">${p.time}s</text>
        `
        )
        .join('')}
      <text x="4" y="${padT + 4}" font-size="10.5" fill="#866E5E">出白</text>
    </svg>
  `;
}

/**
 * Renders the full interactive Analysis Report (works for fresh photo/video analysis AND saved history items).
 */
export function mountReportView(container, options) {
  const {
    record,
    videoPlaybackUrl = null,
    isSaved = false,
    avgBaseline = null,
    onSave,
    onDelete,
    onBack,
    onPracticeNext,
    onUpdateVoiceMemo,
    autoSpeak = false
  } = options;

  const pat = getPatternById(record.pattern);
  const { metrics, coaching, geometry, videoStats } = record;
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(100, Math.max(0, metrics.total)) / 100);
  const ringColor = metrics.total >= 85 ? '#386B4A' : metrics.total >= 74 ? '#B87A24' : '#A84B28';
  const deltaVsAvg = avgBaseline ? metrics.total - avgBaseline : null;

  let showOverlay = true;
  let calibrateMode = false;
  let draftCup = geometry?.cup ? { ...geometry.cup } : { cx: 0.5, cy: 0.5, r: 0.36 };
  let stageMode = videoPlaybackUrl ? 'video' : 'cup';
  let isSpeaking = false;
  let activeKeyframeIdx = -1;
  const recorder = new VoiceMemoRecorder();

  const metricCards = [
    { label: '左右对称', value: metrics.symmetry },
    { label: '居中占比', value: metrics.centering },
    { label: '黑白对比', value: metrics.contrast },
    { label: '奶泡细腻', value: metrics.texture }
  ];
  if (record.type === 'video' && metrics.stability != null) {
    metricCards.push(
      { label: '动作稳定', value: metrics.stability },
      { label: '出白节奏', value: metrics.pace }
    );
  }

  container.innerHTML = `
    <div class="stack-md" id="report-root">
      <div class="row-between">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-report-back">
          ← 返回
        </button>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${record.isSample ? `<span class="verdict-tag verdict-good">示例记录</span>` : ''}
          ${
            record.engine && record.engine.includes('china-ai')
              ? `<span class="verdict-tag verdict-great">国内视觉大模型增强</span>`
              : `<span class="verdict-tag verdict-steady">本地视觉分析</span>`
          }
          <span style="font-size:var(--text-xs);color:var(--ink-muted);">${formatDateTime(record.createdAt)}</span>
        </div>
      </div>

      <div class="report-layout">
        <!-- Left column: Visual Cup / Video Stage -->
        <div class="stack-sm">
          <div class="card" style="padding:14px;">
            <div class="cup-stage" id="report-media-stage">
              <canvas id="report-cup-canvas" style="${stageMode === 'cup' ? '' : 'display:none;'}"></canvas>
              ${
                videoPlaybackUrl
                  ? `<video id="report-video-player" src="${escapeHtml(videoPlaybackUrl)}" controls playsinline muted style="${stageMode === 'video' ? '' : 'display:none;'}"></video>`
                  : ''
              }
            </div>

            <div class="stage-toolbar">
              ${
                videoPlaybackUrl
                  ? `
                <div class="segmented" role="tablist">
                  <button type="button" id="seg-mode-video" class="${stageMode === 'video' ? 'active' : ''}">动作视频</button>
                  <button type="button" id="seg-mode-cup" class="${stageMode === 'cup' ? 'active' : ''}">成品划线</button>
                </div>`
                  : `<span style="font-size:var(--text-xs);color:var(--ink-muted);font-weight:600;">${pat.icon} 目标：${escapeHtml(pat.name)}</span>`
              }
              <div id="overlay-toggle-wrap" style="display:${stageMode === 'cup' ? 'flex' : 'none'};align-items:center;gap:8px;flex-wrap:wrap;">
                <div class="segmented">
                  <button type="button" id="seg-overlay-on" class="${showOverlay ? 'active' : ''}">教练划线</button>
                  <button type="button" id="seg-overlay-off" class="${!showOverlay ? 'active' : ''}">看原图</button>
                </div>
                <button type="button" class="btn btn-outline btn-sm" id="btn-toggle-calibrate" style="min-height:36px;padding:0 12px;font-size:var(--text-xs);">
                  ◎ 微调杯口
                </button>
              </div>
            </div>

            <!-- Optional 1-finger Cup Alignment Bar -->
            <div id="calibrate-controls" style="display:none;margin-top:12px;padding:12px;border-radius:var(--radius-sm);background:var(--bg-warm-tint);border:1px solid var(--border-subtle);" class="stack-sm">
              <div class="row-between" style="font-size:var(--text-xs);color:var(--ink-secondary);">
                <span>手指在照片上拖动移动圆心，滑块调圆圈大小：</span>
                <strong id="cal-radius-val">${Math.round(draftCup.r * 100)}%</strong>
              </div>
              <input type="range" id="cal-radius-slider" min="20" max="48" step="1" value="${Math.round(draftCup.r * 100)}" style="width:100%;accent-color:var(--accent);" />
              <div style="display:flex;gap:8px;">
                <button type="button" class="btn btn-primary btn-sm" id="btn-apply-calibrate" style="flex:1;">按新杯口重算评分</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-cancel-calibrate">取消</button>
              </div>
            </div>
          </div>

          ${
            videoStats?.keyframes?.length
              ? `
            <div class="card stack-sm" style="padding:16px;">
              <div class="row-between">
                <strong style="font-size:var(--text-base);">动作四阶段关键帧</strong>
                <span style="font-size:var(--text-xs);color:var(--ink-muted);">点画面可跳到对应秒数</span>
              </div>
              <div class="keyframe-grid" id="keyframe-grid">
                ${videoStats.keyframes
                  .map(
                    (kf, idx) => `
                  <button type="button" class="keyframe-card" data-kf-idx="${idx}" data-kf-time="${kf.time}">
                    <div class="keyframe-img-wrap">
                      <img src="${kf.thumb}" alt="${escapeHtml(kf.stage)}" />
                      <span class="keyframe-time">${kf.time}s</span>
                    </div>
                    <div class="keyframe-meta">
                      <div class="keyframe-stage">${escapeHtml(kf.stage)}</div>
                      <div class="keyframe-note">${escapeHtml(kf.note)}</div>
                    </div>
                  </button>
                `
                  )
                  .join('')}
              </div>
              <div style="margin-top:4px;">
                <div style="font-size:var(--text-xs);color:var(--ink-muted);margin-bottom:4px;">
                  出白节奏曲线（第 ${videoStats.firstWhiteTime} 秒开始出白 · 全程 ${videoStats.duration} 秒）
                </div>
                ${renderVideoCurveSvg(videoStats.timeline)}
              </div>
            </div>`
              : ''
          }
        </div>

        <!-- Right column: Score, Voice Readout, Coaching -->
        <div class="stack-md">
          <div class="card card-warm stack-md">
            <div class="score-hero">
              <div class="score-ring-wrap">
                <svg viewBox="0 0 108 108" width="108" height="108">
                  <circle cx="54" cy="54" r="${radius}" fill="none" stroke="rgba(74,48,30,0.12)" stroke-width="9"/>
                  <circle cx="54" cy="54" r="${radius}" fill="none" stroke="${ringColor}" stroke-width="9"
                    stroke-linecap="round"
                    stroke-dasharray="${circumference.toFixed(1)}"
                    stroke-dashoffset="${dashOffset.toFixed(1)}"
                    transform="rotate(-90 54 54)" />
                </svg>
                <div class="score-ring-num">
                  <span class="score-big">${metrics.total}</span>
                  <span class="score-unit">综合评分</span>
                </div>
              </div>

              <div style="flex:1;min-width:170px;" class="stack-sm">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <span class="verdict-tag verdict-${coaching.verdict.tone}">${escapeHtml(coaching.verdict.label)}</span>
                  ${
                    deltaVsAvg !== null && deltaVsAvg !== 0
                      ? `<span class="delta-pill" style="${deltaVsAvg < 0 ? 'background:var(--warn-soft);color:var(--warn);' : ''}">
                          ${deltaVsAvg > 0 ? `比平时高 +${deltaVsAvg} 分` : `比平时低 ${Math.abs(deltaVsAvg)} 分`}
                        </span>`
                      : ''
                  }
                </div>
                <p style="margin:0;font-size:var(--text-base);color:var(--ink-primary);font-weight:600;">
                  ${escapeHtml(coaching.verdict.cheer)}
                </p>
                <button type="button" class="btn btn-primary btn-sm" id="btn-speak-report" style="align-self:flex-start;">
                  <span style="width:18px;height:18px;display:inline-flex;">${ICONS.volume}</span>
                  <span id="speak-report-label">听教练语音点评</span>
                </button>
              </div>
            </div>

            <div class="metric-list">
              ${metricCards
                .map(
                  (m) => `
                <div class="metric-item">
                  <div class="metric-head">
                    <span>${m.label}</span>
                    <strong>${m.value} 分</strong>
                  </div>
                  <div class="metric-bar-track">
                    <div class="metric-bar-fill ${barClass(m.value)}" style="width:${m.value}%"></div>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>

          <!-- Highlighted #1 Next Cup Focus -->
          <div class="focus-banner">
            <div class="focus-label">🎯 下一杯只改这 1 件事</div>
            <p class="focus-text">${escapeHtml(coaching.nextCupFocus)}</p>
          </div>

          <!-- Praise -->
          <div class="praise-box">
            <strong>✨ 做得好的地方：</strong>
            ${coaching.strengths.map((s) => `<div style="margin-top:4px;">• ${escapeHtml(s)}</div>`).join('')}
          </div>

          <!-- Detailed Actionable Tips -->
          <div class="card stack-sm">
            <h3 style="margin:0;font-size:var(--text-lg);font-family:var(--font-serif);">具体改进建议</h3>
            ${coaching.tips
              .map(
                (t) => `
              <div class="tip-card">
                <div class="tip-title">${escapeHtml(t.title)}</div>
                <p class="tip-detail">${escapeHtml(t.detail)}</p>
              </div>
            `
              )
              .join('')}
          </div>

          <!-- Voice Memo (No typing!) -->
          <div class="card stack-sm" style="padding:16px;">
            <div class="row-between">
              <strong style="font-size:var(--text-base);">🎙️ 这杯的语音心得（不用打字）</strong>
              <button type="button" class="mic-btn" id="btn-report-voice-memo" style="min-height:40px;padding:0 14px;font-size:var(--text-xs);">
                <span style="width:16px;height:16px;display:inline-flex;">${ICONS.mic}</span>
                <span id="report-mic-label">${record.voiceTranscript || record.audioDataUrl ? '重新说一句' : '点这里说两句'}</span>
              </button>
            </div>
            <div id="report-voice-preview" style="font-size:var(--text-sm);color:var(--ink-secondary);">
              ${
                record.voiceTranscript
                  ? `<p style="margin:4px 0 8px;">“${escapeHtml(record.voiceTranscript)}”</p>`
                  : `<p style="margin:4px 0;color:var(--ink-muted);">比如记录一下牛奶温度、豆子新鲜度，方便下次对照。</p>`
              }
              ${
                record.audioDataUrl
                  ? `<audio controls src="${record.audioDataUrl}" style="width:100%;height:38px;margin-top:6px;"></audio>`
                  : ''
              }
            </div>
          </div>

          <!-- Bottom Primary Action Row -->
          <div style="display:flex;gap:12px;flex-wrap:wrap;">
            ${
              !isSaved
                ? `<button type="button" class="btn btn-sage" id="btn-save-session" style="flex:1;min-width:170px;">
                    <span style="width:20px;height:20px;display:inline-flex;">${ICONS.check}</span>
                    存入成长记录
                  </button>`
                : `<button type="button" class="btn btn-secondary" disabled style="flex:1;min-width:150px;opacity:0.85;">
                    ✓ 已存入成长记录
                  </button>`
            }
            <button type="button" class="btn btn-outline" id="btn-go-voice-coach" style="flex:1;min-width:160px;">
              去语音陪练下一杯
            </button>
            ${
              isSaved && onDelete
                ? `<button type="button" class="btn btn-danger-soft btn-sm" id="btn-delete-session" title="删除此记录">
                    <span style="width:18px;height:18px;display:inline-flex;">${ICONS.trash}</span> 删除
                  </button>`
                : ''
            }
          </div>
        </div>
      </div>
    </div>
  `;

  // Draw cup image + overlay onto canvas
  const cupCanvas = container.querySelector('#report-cup-canvas');
  let loadedImg = null;
  const drawCup = () => {
    if (!loadedImg || !cupCanvas) return;
    const drawGeom = calibrateMode ? { ...geometry, cup: draftCup } : geometry;
    renderAnnotatedOverlay(cupCanvas, loadedImg, drawGeom, metrics, showOverlay || calibrateMode, calibrateMode);
  };

  loadImageElement(record.imageDataUrl)
    .then((img) => {
      loadedImg = img;
      drawCup();
    })
    .catch(() => {});

  // Toggle video vs annotated cup
  const videoEl = container.querySelector('#report-video-player');
  const overlayWrap = container.querySelector('#overlay-toggle-wrap');
  const calibrateBox = container.querySelector('#calibrate-controls');
  const btnModeVideo = container.querySelector('#seg-mode-video');
  const btnModeCup = container.querySelector('#seg-mode-cup');

  if (overlayWrap && stageMode !== 'cup') {
    overlayWrap.style.display = 'none';
  }

  const setStageMode = (mode) => {
    stageMode = mode;
    if (videoEl) videoEl.style.display = mode === 'video' ? '' : 'none';
    if (cupCanvas) cupCanvas.style.display = mode === 'cup' ? '' : 'none';
    if (overlayWrap) overlayWrap.style.display = mode === 'cup' ? 'flex' : 'none';
    if (mode !== 'cup' && calibrateMode) {
      calibrateMode = false;
      if (calibrateBox) calibrateBox.style.display = 'none';
    }
    btnModeVideo?.classList.toggle('active', mode === 'video');
    btnModeCup?.classList.toggle('active', mode === 'cup');
    if (mode === 'cup') drawCup();
  };

  btnModeVideo?.addEventListener('click', () => setStageMode('video'));
  btnModeCup?.addEventListener('click', () => setStageMode('cup'));

  // Overlay on/off toggle
  const btnOverlayOn = container.querySelector('#seg-overlay-on');
  const btnOverlayOff = container.querySelector('#seg-overlay-off');
  btnOverlayOn?.addEventListener('click', () => {
    showOverlay = true;
    btnOverlayOn.classList.add('active');
    btnOverlayOff.classList.remove('active');
    drawCup();
  });
  btnOverlayOff?.addEventListener('click', () => {
    showOverlay = false;
    btnOverlayOff.classList.add('active');
    btnOverlayOn.classList.remove('active');
    drawCup();
  });

  // Manual 1-finger Cup Circle Calibrator
  const btnCalibrate = container.querySelector('#btn-toggle-calibrate');
  const calSlider = container.querySelector('#cal-radius-slider');
  const calRadiusVal = container.querySelector('#cal-radius-val');

  const setCalibrateMode = (enabled) => {
    calibrateMode = enabled;
    if (calibrateBox) calibrateBox.style.display = enabled ? 'flex' : 'none';
    if (cupCanvas) cupCanvas.style.touchAction = enabled ? 'none' : 'auto';
    if (enabled) {
      draftCup = geometry?.cup ? { ...geometry.cup } : { cx: 0.5, cy: 0.5, r: 0.38 };
      if (calSlider) calSlider.value = String(Math.round(draftCup.r * 100));
      if (calRadiusVal) calRadiusVal.textContent = `${Math.round(draftCup.r * 100)}%`;
    }
    drawCup();
  };

  btnCalibrate?.addEventListener('click', () => setCalibrateMode(!calibrateMode));
  container.querySelector('#btn-cancel-calibrate')?.addEventListener('click', () => setCalibrateMode(false));

  calSlider?.addEventListener('input', (e) => {
    const pct = Number(e.target.value);
    draftCup.r = pct / 100;
    if (calRadiusVal) calRadiusVal.textContent = `${pct}%`;
    drawCup();
  });

  let draggingCup = false;
  const moveCenterFromEvent = (ev) => {
    if (!cupCanvas) return;
    const rect = cupCanvas.getBoundingClientRect();
    const nx = (ev.clientX - rect.left) / rect.width;
    const ny = (ev.clientY - rect.top) / rect.height;
    draftCup.cx = Math.max(0.2, Math.min(0.8, nx));
    draftCup.cy = Math.max(0.2, Math.min(0.8, ny));
    drawCup();
  };

  cupCanvas?.addEventListener('pointerdown', (ev) => {
    if (!calibrateMode) return;
    draggingCup = true;
    cupCanvas.setPointerCapture?.(ev.pointerId);
    moveCenterFromEvent(ev);
  });
  cupCanvas?.addEventListener('pointermove', (ev) => {
    if (!calibrateMode || !draggingCup) return;
    moveCenterFromEvent(ev);
  });
  cupCanvas?.addEventListener('pointerup', () => {
    draggingCup = false;
  });
  cupCanvas?.addEventListener('pointercancel', () => {
    draggingCup = false;
  });

  container.querySelector('#btn-apply-calibrate')?.addEventListener('click', async () => {
    const updated = await reanalyzeWithCustomCup(record.imageDataUrl, draftCup, {
      pattern: record.pattern,
      foamFeel: record.foamFeel
    });
    record.geometry = updated.geometry;
    if (record.type === 'video' && record.metrics.stability != null) {
      record.metrics = {
        ...updated.metrics,
        stability: record.metrics.stability,
        pace: record.metrics.pace,
        total: Math.round(updated.metrics.total * 0.68 + record.metrics.stability * 0.17 + record.metrics.pace * 0.15)
      };
    } else {
      record.metrics = updated.metrics;
    }
    record.coaching = updated.coaching;
    if (isSaved) {
      onUpdateVoiceMemo?.(record);
    }
    mountReportView(container, { ...options, record, autoSpeak: false });
  });

  // Keyframe click -> jump video player & read phase tip
  container.querySelectorAll('.keyframe-card').forEach((card) => {
    card.addEventListener('click', () => {
      const idx = Number(card.dataset.kfIdx);
      const t = Number(card.dataset.kfTime);
      activeKeyframeIdx = idx;
      container.querySelectorAll('.keyframe-card').forEach((c, i) => {
        c.classList.toggle('active', i === activeKeyframeIdx);
      });
      if (videoEl) {
        setStageMode('video');
        videoEl.currentTime = t;
        videoEl.pause();
      }
      const kf = videoStats?.keyframes?.[idx];
      if (kf) {
        voiceCoach.speak(`${kf.stage}，${kf.note}`);
      }
    });
  });

  // Voice readout button (plays studio-recorded human MP3 clip queue!)
  const btnSpeak = container.querySelector('#btn-speak-report');
  const speakLabel = container.querySelector('#speak-report-label');
  if (speakLabel) speakLabel.textContent = '听真人教练点评';

  const playReportAudio = () => {
    const clips = Array.isArray(coaching.audioClips) && coaching.audioClips.length > 0 ? coaching.audioClips : null;
    const opts = {
      fallbackText: coaching.speechScript,
      onStart: () => {
        isSpeaking = true;
        if (speakLabel) speakLabel.textContent = '真人播报中… 点此停止';
      },
      onEnd: () => {
        isSpeaking = false;
        if (speakLabel) speakLabel.textContent = '再听一遍真人点评';
      }
    };
    if (clips) {
      voiceCoach.playClips(clips, opts);
    } else {
      voiceCoach.speak(coaching.speechScript, opts);
    }
  };

  const triggerSpeak = () => {
    voiceCoach.unlockAudio();
    if (isSpeaking) {
      voiceCoach.stop();
      isSpeaking = false;
      if (speakLabel) speakLabel.textContent = '听真人教练点评';
      return;
    }
    playReportAudio();
  };
  btnSpeak?.addEventListener('click', triggerSpeak);
  if (autoSpeak) {
    setTimeout(() => {
      playReportAudio();
    }, 300);
  }

  // Inline voice memo recording
  const btnMic = container.querySelector('#btn-report-voice-memo');
  const micLabel = container.querySelector('#report-mic-label');
  const voicePreview = container.querySelector('#report-voice-preview');
  btnMic?.addEventListener('click', async () => {
    if (recorder.recording) {
      const res = await recorder.stop();
      btnMic.classList.remove('recording');
      if (micLabel) micLabel.textContent = '重新说一句';
      record.voiceTranscript = res.transcript || record.voiceTranscript || '（已保存语音备忘）';
      if (res.audioDataUrl) record.audioDataUrl = res.audioDataUrl;
      if (voicePreview) {
        voicePreview.innerHTML = `
          <p style="margin:4px 0 8px;">“${escapeHtml(record.voiceTranscript)}”</p>
          ${record.audioDataUrl ? `<audio controls src="${record.audioDataUrl}" style="width:100%;height:38px;margin-top:6px;"></audio>` : ''}
        `;
      }
      onUpdateVoiceMemo?.(record);
    } else {
      voiceCoach.stop();
      const ok = await recorder.start({
        onTranscript: (text) => {
          if (voicePreview) {
            voicePreview.innerHTML = `<p style="margin:4px 0;color:var(--accent-deep);font-weight:600;">正在听写：${escapeHtml(text || '请说话…')}</p>`;
          }
        },
        onStatus: () => {
          btnMic.classList.add('recording');
          if (micLabel) micLabel.textContent = '说完点此结束';
        },
        onError: (msg) => {
          if (voicePreview) {
            voicePreview.innerHTML = `<p style="margin:4px 0;color:var(--warn);">${escapeHtml(msg)}</p>`;
          }
        }
      });
      if (!ok) btnMic.classList.remove('recording');
    }
  });

  // Back, Save, Delete, Next Practice
  container.querySelector('#btn-report-back')?.addEventListener('click', () => {
    voiceCoach.stop();
    onBack?.();
  });

  const btnSave = container.querySelector('#btn-save-session');
  btnSave?.addEventListener('click', async () => {
    btnSave.disabled = true;
    btnSave.textContent = '正在保存…';
    await onSave?.(record);
    btnSave.textContent = '✓ 已存入成长记录';
    btnSave.className = 'btn btn-secondary';
  });

  container.querySelector('#btn-go-voice-coach')?.addEventListener('click', () => {
    voiceCoach.stop();
    onPracticeNext?.(record.pattern);
  });

  container.querySelector('#btn-delete-session')?.addEventListener('click', () => {
    voiceCoach.stop();
    onDelete?.(record.id);
  });
}
