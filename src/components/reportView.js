import {
  loadImageElement,
  reanalyzeWithCustomCup,
  rebuildCoachingForPattern,
  renderAnnotatedOverlay
} from '../core/analyzer.js';
import { PATTERNS, getPatternById } from '../core/constants.js';
import { voiceCoach, VoiceMemoRecorder } from '../core/voice.js';
import { ICONS, escapeHtml, formatDateTime } from './icons.js';
import { openShareModal } from './shareModal.js';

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
 * Renders the full interactive Analysis Report (auto-saved immediately on capture, or opened from History).
 */
export function mountReportView(container, options) {
  const {
    record,
    allSessions = [],
    videoPlaybackUrl = null,
    fromHistory = false,
    avgBaseline = null,
    onDelete,
    onBack,
    onUpdateRecord,
    showToast,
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
  let patternPickerOpen = false;
  const makeDraftCup = () => {
    const c = geometry?.cup;
    if (!c) return { cx: 0.5, cy: 0.5, r: 0.36, rx: 0.36, ry: 0.36, phi: 0 };
    const rx = c.rx ?? c.r ?? 0.36;
    const ry = c.ry ?? c.r ?? 0.36;
    return { cx: c.cx, cy: c.cy, r: 0.5 * (rx + ry), rx, ry, phi: c.phi || 0 };
  };
  let draftCup = makeDraftCup();
  let stageMode = videoPlaybackUrl ? 'video' : 'cup';
  let isSpeaking = false;
  let isPlayingMemo = false;
  let activeKeyframeIdx = -1;
  let memoElapsedSec = 0;
  let memoTimer = null;
  let deleteArmed = false;
  let deleteTimer = null;
  const recorder = new VoiceMemoRecorder();

  const stopTimers = () => {
    if (memoTimer) {
      clearInterval(memoTimer);
      memoTimer = null;
    }
    if (deleteTimer) {
      clearTimeout(deleteTimer);
      deleteTimer = null;
    }
  };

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

  const patternSourceTag = record.patternSource === 'manual' ? '已手选' : '自动识别';

  const renderVoiceMemoBody = () => {
    if (recorder.recording) {
      return `
        <div class="stack-sm">
          <button type="button" class="mic-btn recording btn-block" id="btn-report-voice-memo" style="justify-content:center;min-height:52px;">
            <span style="width:18px;height:18px;display:inline-flex;">${ICONS.mic}</span>
            <span id="report-mic-label">正在录音 ${memoElapsedSec} 秒 · 点此结束并保存</span>
          </button>
        </div>
      `;
    }

    if (record.audioDataUrl) {
      const dur = record.voiceDurationSec || 1;
      return `
        <div class="stack-sm">
          <button type="button" class="voice-play-btn ${isPlayingMemo ? 'playing' : ''}" id="btn-play-voice-memo">
            <span style="width:20px;height:20px;display:inline-flex;flex-shrink:0;">${isPlayingMemo ? ICONS.volume : ICONS.play}</span>
            <span id="voice-play-label">${isPlayingMemo ? '正在播放我的语音心得… 点此停止' : `听我录的心得（${dur} 秒）`}</span>
          </button>
          ${
            record.voiceTranscript && record.voiceTranscript !== '（已保存语音备忘）'
              ? `<p style="margin:2px 0 0;font-size:var(--text-xs);color:var(--ink-secondary);">旧文字备注：“${escapeHtml(record.voiceTranscript)}”</p>`
              : ''
          }
          <div style="display:flex;gap:10px;align-items:center;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-report-voice-memo" style="flex:1;">
              <span style="width:15px;height:15px;display:inline-flex;">${ICONS.mic}</span>
              重新录一段
            </button>
            <button type="button" class="btn btn-danger-soft btn-sm" id="btn-clear-voice-memo">
              删录音
            </button>
          </div>
        </div>
      `;
    }

    return `
      <div class="stack-sm">
        ${
          record.voiceTranscript
            ? `<p style="margin:0;font-size:var(--text-sm);color:var(--ink-secondary);">“${escapeHtml(record.voiceTranscript)}”</p>`
            : `<p style="margin:0;font-size:var(--text-sm);color:var(--ink-muted);">不用打字，按一下直接录一句（比如“今天牛奶打得刚好”），下次翻相册随时能听。</p>`
        }
        <button type="button" class="mic-btn btn-block" id="btn-report-voice-memo" style="justify-content:center;min-height:48px;">
          <span style="width:18px;height:18px;display:inline-flex;">${ICONS.mic}</span>
          <span id="report-mic-label">按一下录语音心得</span>
        </button>
      </div>
    `;
  };

  container.innerHTML = `
    <div class="stack-md" id="report-root">
      <div class="row-between">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-report-back">
          ${fromHistory ? '← 返回成长册' : '← 返回首页'}
        </button>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <span class="verdict-tag verdict-great" id="autosave-pill">✓ 已自动记入成长册</span>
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
                  : ''
              }
              <div id="overlay-toggle-wrap" style="display:${stageMode === 'cup' ? 'flex' : 'none'};align-items:center;gap:8px;flex-wrap:wrap;flex:1;justify-content:space-between;">
                <div class="segmented">
                  <button type="button" id="seg-overlay-on" class="${showOverlay ? 'active' : ''}">教练划线</button>
                  <button type="button" id="seg-overlay-off" class="${!showOverlay ? 'active' : ''}">看原图</button>
                </div>
                <button type="button" class="btn btn-outline btn-sm" id="btn-toggle-calibrate" style="min-height:36px;padding:0 12px;font-size:var(--text-xs);">
                  ◎ 微调杯口
                </button>
              </div>
            </div>

            <!-- Auto-Detected Pattern Bar + 1-Tap Manual Override -->
            <div class="pattern-bar" id="pattern-detect-bar">
              <span style="font-size:var(--text-sm);color:var(--ink-secondary);font-weight:600;">
                图案：<strong style="color:var(--ink-primary);">${pat.icon} ${escapeHtml(pat.name)}</strong>
                <span style="font-size:var(--text-xs);color:var(--ink-muted);font-weight:500;">（${patternSourceTag}）</span>
              </span>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-toggle-pattern-picker" style="min-height:34px;padding:0 12px;font-size:var(--text-xs);">
                改图案
              </button>
            </div>

            <div id="pattern-picker-row" class="chip-row" style="display:none;margin-top:10px;padding-top:10px;border-top:1px dashed var(--border-subtle);">
              ${PATTERNS.map(
                (p) => `
                <button type="button" class="choice-chip ${p.id === record.pattern ? 'selected' : ''}" data-override-pattern="${p.id}" style="min-height:36px;padding:4px 12px;font-size:var(--text-xs);">
                  <span>${p.icon}</span>
                  <span>${p.shortName}</span>
                </button>
              `
              ).join('')}
            </div>

            <!-- Optional 1-finger Elliptical Cup Alignment Bar -->
            <div id="calibrate-controls" style="display:none;margin-top:12px;padding:12px;border-radius:var(--radius-sm);background:var(--bg-warm-tint);border:1px solid var(--border-subtle);" class="stack-sm">
              <div class="row-between" style="font-size:var(--text-xs);color:var(--ink-secondary);">
                <span>拖动照片移动圆心 · 杯口宽度：</span>
                <strong id="cal-radius-val">${Math.round(draftCup.rx * 100)}%</strong>
              </div>
              <input type="range" id="cal-radius-slider" min="18" max="49" step="1" value="${Math.round(draftCup.rx * 100)}" style="width:100%;accent-color:var(--accent);" />
              <div class="row-between" style="font-size:var(--text-xs);color:var(--ink-secondary);">
                <span>俯拍扁平度（100% 为正俯拍正圆）：</span>
                <strong id="cal-aspect-val">${Math.round((draftCup.ry / Math.max(0.01, draftCup.rx)) * 100)}%</strong>
              </div>
              <input type="range" id="cal-aspect-slider" min="35" max="100" step="1" value="${Math.round((draftCup.ry / Math.max(0.01, draftCup.rx)) * 100)}" style="width:100%;accent-color:var(--accent);" />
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
                  <span id="speak-report-label">听真人教练点评</span>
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

          <!-- Pure Offline Voice Memo (Works 100% in China + History Playback!) -->
          <div class="card stack-sm" style="padding:16px;" id="report-voice-memo-card">
            <strong style="font-size:var(--text-base);">🎙️ 这杯的语音心得</strong>
            <div id="report-voice-memo-body">
              ${renderVoiceMemoBody()}
            </div>
          </div>

          <!-- Streamlined Bottom Action Bar -->
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary" id="btn-share-cup" style="flex:1;min-width:140px;">
              <span style="width:19px;height:19px;display:inline-flex;">${ICONS.share}</span>
              分享这杯
            </button>
            <button type="button" class="btn btn-outline" id="btn-report-next-cup" style="flex:1;min-width:130px;">
              ${fromHistory ? '返回成长册' : '📸 再拍一杯'}
            </button>
            ${
              onDelete
                ? `<button type="button" class="btn btn-danger-soft btn-sm" id="btn-delete-session" title="删除这杯记录" style="min-height:50px;padding:0 16px;">
                    <span style="width:17px;height:17px;display:inline-flex;">${ICONS.trash}</span>
                    <span id="delete-btn-label">删除</span>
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

  // 1-Tap Manual Pattern Override
  const btnTogglePat = container.querySelector('#btn-toggle-pattern-picker');
  const patPickerRow = container.querySelector('#pattern-picker-row');
  btnTogglePat?.addEventListener('click', () => {
    patternPickerOpen = !patternPickerOpen;
    if (patPickerRow) patPickerRow.style.display = patternPickerOpen ? 'flex' : 'none';
    btnTogglePat.textContent = patternPickerOpen ? '收起' : '改图案';
  });

  container.querySelectorAll('[data-override-pattern]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextPat = btn.dataset.overridePattern;
      if (!nextPat || nextPat === record.pattern) {
        patternPickerOpen = false;
        if (patPickerRow) patPickerRow.style.display = 'none';
        if (btnTogglePat) btnTogglePat.textContent = '改图案';
        return;
      }
      stopTimers();
      voiceCoach.stop();
      record.pattern = nextPat;
      record.patternSource = 'manual';
      record.coaching = rebuildCoachingForPattern(record, nextPat);
      await onUpdateRecord?.(record);
      showToast?.(`已改为「${getPatternById(nextPat).name}」，点评已同步更新`);
      mountReportView(container, { ...options, record, autoSpeak: false });
    });
  });

  // Manual 1-finger Elliptical Cup Calibrator
  const btnCalibrate = container.querySelector('#btn-toggle-calibrate');
  const calSlider = container.querySelector('#cal-radius-slider');
  const calRadiusVal = container.querySelector('#cal-radius-val');
  const calAspectSlider = container.querySelector('#cal-aspect-slider');
  const calAspectVal = container.querySelector('#cal-aspect-val');

  const setCalibrateMode = (enabled) => {
    calibrateMode = enabled;
    if (calibrateBox) calibrateBox.style.display = enabled ? 'flex' : 'none';
    if (cupCanvas) cupCanvas.style.touchAction = enabled ? 'none' : 'auto';
    if (enabled) {
      draftCup = makeDraftCup();
      const arPct = Math.round(Math.min(1, Math.max(0.35, draftCup.ry / Math.max(0.01, draftCup.rx))) * 100);
      if (calSlider) calSlider.value = String(Math.round(draftCup.rx * 100));
      if (calRadiusVal) calRadiusVal.textContent = `${Math.round(draftCup.rx * 100)}%`;
      if (calAspectSlider) calAspectSlider.value = String(arPct);
      if (calAspectVal) calAspectVal.textContent = `${arPct}%`;
    }
    drawCup();
  };

  btnCalibrate?.addEventListener('click', () => setCalibrateMode(!calibrateMode));
  container.querySelector('#btn-cancel-calibrate')?.addEventListener('click', () => setCalibrateMode(false));

  calSlider?.addEventListener('input', (e) => {
    const pct = Number(e.target.value);
    const curAr = Math.min(1, Math.max(0.35, draftCup.ry / Math.max(0.01, draftCup.rx)));
    draftCup.rx = pct / 100;
    draftCup.ry = draftCup.rx * curAr;
    draftCup.r = 0.5 * (draftCup.rx + draftCup.ry);
    if (calRadiusVal) calRadiusVal.textContent = `${pct}%`;
    drawCup();
  });

  calAspectSlider?.addEventListener('input', (e) => {
    const arPct = Number(e.target.value);
    draftCup.ry = draftCup.rx * (arPct / 100);
    draftCup.r = 0.5 * (draftCup.rx + draftCup.ry);
    if (calAspectVal) calAspectVal.textContent = `${arPct}%`;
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
    stopTimers();
    voiceCoach.stop();
    const patternOpt = record.patternSource === 'manual' ? record.pattern : 'auto';
    const updated = await reanalyzeWithCustomCup(record.imageDataUrl, draftCup, {
      pattern: patternOpt,
      foamFeel: record.foamFeel || 'unknown'
    });
    record.geometry = updated.geometry;
    if (record.patternSource !== 'manual') {
      record.pattern = updated.pattern;
      record.detectedPattern = updated.detectedPattern;
    }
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
    await onUpdateRecord?.(record);
    showToast?.('已按新杯口重算并自动更新保存');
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

  const syncMemoUI = () => {
    const body = container.querySelector('#report-voice-memo-body');
    if (!body) return;
    body.innerHTML = renderVoiceMemoBody();
    bindVoiceMemoEvents();
  };

  const playReportAudio = () => {
    isPlayingMemo = false;
    syncMemoUI();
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

  btnSpeak?.addEventListener('click', () => {
    voiceCoach.unlockAudio();
    if (isSpeaking) {
      voiceCoach.stop();
      isSpeaking = false;
      if (speakLabel) speakLabel.textContent = '听真人教练点评';
      return;
    }
    playReportAudio();
  });

  if (autoSpeak) {
    setTimeout(() => {
      playReportAudio();
    }, 300);
  }

  // Offline Local Voice Memo Recorder + Reliable Blob-URL Playback
  const bindVoiceMemoEvents = () => {
    const btnPlay = container.querySelector('#btn-play-voice-memo');
    btnPlay?.addEventListener('click', () => {
      voiceCoach.unlockAudio();
      if (isPlayingMemo) {
        voiceCoach.stop();
        isPlayingMemo = false;
        syncMemoUI();
        return;
      }
      isSpeaking = false;
      if (speakLabel) speakLabel.textContent = '听真人教练点评';
      voiceCoach.playStoredAudio(record.audioDataUrl, {
        onStart: () => {
          isPlayingMemo = true;
          syncMemoUI();
        },
        onEnd: () => {
          isPlayingMemo = false;
          syncMemoUI();
        },
        onError: (msg) => {
          isPlayingMemo = false;
          showToast?.(msg);
          syncMemoUI();
        }
      });
    });

    const btnClear = container.querySelector('#btn-clear-voice-memo');
    btnClear?.addEventListener('click', async () => {
      if (isPlayingMemo) voiceCoach.stop();
      isPlayingMemo = false;
      record.audioDataUrl = null;
      record.audioMime = null;
      record.voiceDurationSec = 0;
      await onUpdateRecord?.(record);
      showToast?.('已删除这条语音心得');
      syncMemoUI();
    });

    const btnMic = container.querySelector('#btn-report-voice-memo');
    btnMic?.addEventListener('click', async () => {
      if (recorder.recording) {
        if (memoTimer) {
          clearInterval(memoTimer);
          memoTimer = null;
        }
        const res = await recorder.stop();
        if (res.audioDataUrl) {
          record.audioDataUrl = res.audioDataUrl;
          record.audioMime = res.audioMime;
          record.voiceDurationSec = res.durationSec;
          await onUpdateRecord?.(record);
          showToast?.(`已录好 ${res.durationSec} 秒语音心得，随时可在相册里回放`);
        } else {
          showToast?.('录音时间太短或未拾取到声音，请靠近手机再试一次');
        }
        syncMemoUI();
      } else {
        voiceCoach.stop();
        isSpeaking = false;
        isPlayingMemo = false;
        if (speakLabel) speakLabel.textContent = '听真人教练点评';

        memoElapsedSec = 0;
        const ok = await recorder.start({
          onStatus: () => {
            memoElapsedSec = 0;
            syncMemoUI();
            memoTimer = setInterval(() => {
              memoElapsedSec++;
              const lbl = container.querySelector('#report-mic-label');
              if (lbl) lbl.textContent = `正在录音 ${memoElapsedSec} 秒 · 点此结束并保存`;
            }, 1000);
          },
          onError: (msg) => {
            showToast?.(msg);
          }
        });
        if (!ok) syncMemoUI();
      }
    });
  };

  bindVoiceMemoEvents();

  // Bottom Actions: Back, Share, Next Cup, Delete (2-tap safe confirm)
  const leaveView = () => {
    stopTimers();
    if (recorder.recording) recorder.stop().catch(() => {});
    voiceCoach.stop();
    onBack?.();
  };

  container.querySelector('#btn-report-back')?.addEventListener('click', leaveView);
  container.querySelector('#btn-report-next-cup')?.addEventListener('click', leaveView);

  container.querySelector('#btn-share-cup')?.addEventListener('click', () => {
    openShareModal({
      initialMode: 'cup',
      record,
      sessions: allSessions,
      showToast
    });
  });

  const btnDelete = container.querySelector('#btn-delete-session');
  const deleteLabel = container.querySelector('#delete-btn-label');
  btnDelete?.addEventListener('click', () => {
    if (!deleteArmed) {
      deleteArmed = true;
      if (deleteLabel) deleteLabel.textContent = '确认删除？';
      btnDelete.style.background = 'var(--danger)';
      btnDelete.style.color = '#fff';
      deleteTimer = setTimeout(() => {
        deleteArmed = false;
        if (deleteLabel) deleteLabel.textContent = '删除';
        btnDelete.style.background = '';
        btnDelete.style.color = '';
      }, 4000);
      return;
    }
    stopTimers();
    if (recorder.recording) recorder.stop().catch(() => {});
    voiceCoach.stop();
    onDelete?.(record.id);
  });
}
