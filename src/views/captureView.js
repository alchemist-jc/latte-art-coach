import { analyzePhotoSource, analyzeVideoSource } from '../core/analyzer.js';
import { getPatternById } from '../core/constants.js';
import { detectEnvironment } from '../core/env.js';
import { computeStats, enhanceWithChinaAI } from '../core/storage.js';
import { voiceCoach } from '../core/voice.js';
import { openLiveCameraModal } from '../components/cameraModal.js';
import { ICONS, escapeHtml } from '../components/icons.js';
import { mountReportView } from '../components/reportView.js';

function getGreetingText() {
  const h = new Date().getHours();
  if (h < 11) return '早上好，来一杯热拿铁吧';
  if (h < 14) return '中午好，午后拉花练练手';
  if (h < 18) return '下午好，适合来杯下午茶拉花';
  return '晚上好，复盘一下今天的拉花';
}

export function renderCaptureView(container, ctx) {
  const { state, onSaveSession, onDeleteSession, onNavigate, showToast, pendingDebugSample } = ctx;
  const env = detectEnvironment();

  let activeReport = null;
  let activeVideoUrl = null;
  let activeSheet = null;

  const closeActionSheet = () => {
    if (activeSheet) {
      activeSheet.remove();
      activeSheet = null;
    }
  };

  const cleanupActiveVideoUrl = () => {
    if (activeVideoUrl && activeVideoUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(activeVideoUrl);
      } catch {}
    }
    activeVideoUrl = null;
  };

  /**
   * Clean Dad-friendly Bottom Action Sheet letting the user explicitly pick
   * direct rear camera OR phone gallery (fixes Android Photo Picker skipping camera).
   */
  const openCaptureSheet = (kind) => {
    closeActionSheet();
    const isPhoto = kind === 'photo';
    const sheet = document.createElement('div');
    sheet.className = 'sheet-backdrop';
    sheet.id = 'capture-action-sheet';

    sheet.innerHTML = `
      <div class="sheet-panel" role="dialog" aria-modal="true" aria-label="${isPhoto ? '选择拍照或选图' : '选择录像或选视频'}">
        <div class="sheet-handle"></div>
        <div class="row-between" style="margin-bottom:2px;">
          <strong style="font-size:var(--text-xl);font-family:var(--font-serif);">
            ${isPhoto ? '拍照片还是从相册选？' : '直接录像还是选视频？'}
          </strong>
          <button type="button" class="btn btn-secondary btn-sm" id="sheet-close-btn">关闭</button>
        </div>

        <!-- Option 1: Direct Rear Camera (native label + capture="environment") -->
        <label class="sheet-choice sheet-choice-primary" id="sheet-opt-camera">
          <input
            type="file"
            id="input-sheet-camera"
            accept="${isPhoto ? 'image/*' : 'video/*'}"
            capture="environment"
            class="file-overlay-input"
          />
          <div class="sheet-choice-icon">${isPhoto ? '📷' : '🎬'}</div>
          <div>
            <div class="sheet-choice-title">${isPhoto ? '打开相机直接拍照' : '打开相机直接录像'}</div>
            <div class="sheet-choice-sub">${isPhoto ? '直接唤起手机后置镜头，正上方俯拍最准' : '直接录下 8~20 秒拉花全过程'}</div>
          </div>
        </label>

        <!-- Option 2: Phone Gallery / File Picker (native label WITHOUT capture) -->
        <label class="sheet-choice" id="sheet-opt-album">
          <input
            type="file"
            id="input-sheet-album"
            accept="${isPhoto ? 'image/*' : 'video/*'}"
            class="file-overlay-input"
          />
          <div class="sheet-choice-icon">${isPhoto ? '🖼️' : '🎞️'}</div>
          <div>
            <div class="sheet-choice-title">${isPhoto ? '从手机相册选照片' : '从手机相册选视频'}</div>
            <div class="sheet-choice-sub">${isPhoto ? '挑选刚刚拍好的拉花成品照片' : '挑选已拍好的拉花动作视频'}</div>
          </div>
        </label>

        ${
          isPhoto && env.hasGetUserMedia && !env.isIframe
            ? `
          <button type="button" class="sheet-choice" id="sheet-opt-guide-cam" style="min-height:56px;">
            <div class="sheet-choice-icon">◎</div>
            <div>
              <div class="sheet-choice-title" style="font-size:var(--text-base);">使用带圆圈框线的网页相机</div>
              <div class="sheet-choice-sub">屏幕上显示杯口虚线圆，方便对正居中</div>
            </div>
          </button>`
            : ''
        }

        <button type="button" class="btn btn-secondary btn-block" id="sheet-cancel-btn" style="margin-top:4px;">
          取消
        </button>
      </div>
    `;

    document.body.appendChild(sheet);
    activeSheet = sheet;

    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) closeActionSheet();
    });
    sheet.querySelector('#sheet-close-btn')?.addEventListener('click', closeActionSheet);
    sheet.querySelector('#sheet-cancel-btn')?.addEventListener('click', closeActionSheet);

    const wireSheetInput = (selector) => {
      const inp = sheet.querySelector(selector);
      if (!inp) return;
      inp.addEventListener('click', () => {
        voiceCoach.unlockAudio();
        inp.value = '';
      });
      inp.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        closeActionSheet();
        handleSelectedFile(file, kind);
      });
    };

    wireSheetInput('#input-sheet-camera');
    wireSheetInput('#input-sheet-album');

    sheet.querySelector('#sheet-opt-guide-cam')?.addEventListener('click', () => {
      closeActionSheet();
      openLiveCameraModal({
        mode: 'photo',
        onCapturePhoto: (srcOrFile) => runPhotoAnalysis(srcOrFile),
        onFallbackDemo: () => runPhotoAnalysis('./samples/three-tulip.jpg')
      });
    });
  };

  const renderHome = () => {
    cleanupActiveVideoUrl();
    closeActionSheet();
    const stats = computeStats(state.sessions);

    container.innerHTML = `
      <div class="stack-lg" id="capture-home">
        <!-- Warm Daily Greeting & Gentle Nudge -->
        <section class="card card-warm hero-greeting">
          <div style="flex:1;min-width:220px;">
            <h1 class="greeting-title">${getGreetingText()}</h1>
            <p class="greeting-note">
              ${
                stats.practicedToday
                  ? `今天已经练了 <strong>${stats.todayCount}</strong> 杯，坚持得真不错！再来一杯看看能不能破最高分？`
                  : `做好咖啡后<strong>拍张照片或录段视频</strong>，教练自动识图案、打分并给你提改进建议。`
              }
            </p>
          </div>
          <div class="streak-badge" aria-label="打卡进度">
            <span class="streak-num">${stats.streakDays}</span>
            <div class="streak-meta">
              <strong>天连续练习</strong><br />
              本周 ${stats.thisWeekCount} / ${state.settings.weeklyGoal} 杯
            </div>
          </div>
        </section>

        ${
          env.warnings.length > 0
            ? env.warnings
                .map(
                  (w) => `
                <section class="env-banner env-banner-${w.level}" id="env-warning-banner">
                  <strong>提示 · ${escapeHtml(w.title)}</strong>
                  <span>${escapeHtml(w.detail)}</span>
                </section>`
                )
                .join('')
            : ''
        }

        <!-- Clean Two-Tile Capture Hero -->
        <section class="stack-md capture-dropzone" id="capture-dropzone">
          <div class="capture-grid">
            <button type="button" class="action-tile action-tile-primary" id="btn-pick-photo">
              <div class="action-tile-icon">${ICONS.camera}</div>
              <div>
                <div class="action-tile-title">拍照片 / 选图</div>
                <div class="action-tile-desc">点此选直接拍照或从相册选图</div>
              </div>
            </button>

            <button type="button" class="action-tile action-tile-secondary" id="btn-pick-video">
              <div class="action-tile-icon">${ICONS.video}</div>
              <div>
                <div class="action-tile-title">拍视频 / 选视频</div>
                <div class="action-tile-desc">点此选直接录像或从相册选视频</div>
              </div>
            </button>
          </div>

          <button type="button" class="btn btn-secondary btn-block" id="btn-jump-voice-coach" style="min-height:50px;font-size:var(--text-sm);">
            🎧 拉花时双手没空看屏幕？点这里开启免提语音陪练
          </button>
        </section>
      </div>
    `;

    bindHomeEvents();
  };

  const renderLoading = (title, pct = 20) => {
    container.innerHTML = `
      <div class="card loading-bar-wrap" id="analyzing-panel">
        <div style="font-size:38px;margin-bottom:8px;">☕</div>
        <h2 class="section-heading" id="analyzing-title">${escapeHtml(title)}</h2>
        <p class="section-sub" id="analyzing-sub">正在精准定位杯口圆心、自动识别图案、计算对称度与奶泡细腻度…</p>
        <div class="progress-track">
          <div class="progress-fill" id="analyzing-fill" style="width:${pct}%"></div>
        </div>
      </div>
    `;
  };

  const updateLoading = (pct, subText) => {
    const fill = container.querySelector('#analyzing-fill');
    const sub = container.querySelector('#analyzing-sub');
    if (fill) fill.style.width = `${pct}%`;
    if (sub && subText) sub.textContent = subText;
  };

  const showReport = (record, videoPlaybackUrl = null, existingAvg = null) => {
    cleanupActiveVideoUrl();
    activeReport = record;
    activeVideoUrl = videoPlaybackUrl;

    mountReportView(container, {
      record: activeReport,
      allSessions: state.sessions,
      videoPlaybackUrl: activeVideoUrl,
      fromHistory: false,
      avgBaseline: existingAvg,
      autoSpeak: state.settings.autoSpeak,
      onUpdateRecord: async (rec) => {
        await onSaveSession(rec);
      },
      onDelete: async (id) => {
        await onDeleteSession(id);
        activeReport = null;
        showToast('已删除这杯记录');
        renderHome();
      },
      onBack: () => {
        activeReport = null;
        renderHome();
      },
      showToast
    });
  };

  const runPhotoAnalysis = async (srcOrFile, overridePattern = 'auto', overrideFoam = 'unknown') => {
    // Capture baseline average BEFORE saving this new cup
    const existingAvg = state.sessions.length
      ? Math.round(state.sessions.reduce((a, s) => a + (s.metrics?.total || 0), 0) / state.sessions.length)
      : null;

    renderLoading('教练正在仔细看这杯拉花…', 35);
    try {
      const result = await analyzePhotoSource(srcOrFile, {
        pattern: overridePattern,
        foamFeel: overrideFoam
      });
      updateLoading(82, state.settings.aiEnabled ? '正在连接国内视觉大模型补充点评…' : '正在生成专属改进方案…');

      const record = {
        id: `cup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        pattern: result.pattern,
        detectedPattern: result.detectedPattern,
        patternSource: result.patternSource || 'auto',
        foamFeel: overrideFoam,
        type: 'photo',
        engine: result.engine,
        metrics: result.metrics,
        geometry: result.geometry,
        coaching: result.coaching,
        imageDataUrl: result.imageDataUrl,
        thumbDataUrl: result.thumbDataUrl,
        voiceTranscript: '',
        audioDataUrl: null,
        audioMime: null,
        voiceDurationSec: 0,
        isSample: false
      };

      const aiUpgrade = await enhanceWithChinaAI(record, state.settings, getPatternById(record.pattern).name);
      if (aiUpgrade?.coaching) {
        record.engine = `china-ai:${state.settings.aiModel}`;
        record.coaching = {
          ...record.coaching,
          ...aiUpgrade.coaching,
          verdict: record.coaching.verdict
        };
      }

      // Auto-save immediately so Dad never has to worry about forgetting to save
      await onSaveSession(record);
      showReport(record, null, existingAvg);
    } catch (err) {
      showToast(err.message || '照片分析遇到小问题，请再试一次');
      renderHome();
    }
  };

  const runVideoAnalysis = async (videoUrlOrFile, overridePattern = 'auto', overrideFoam = 'unknown') => {
    const existingAvg = state.sessions.length
      ? Math.round(state.sessions.reduce((a, s) => a + (s.metrics?.total || 0), 0) / state.sessions.length)
      : null;

    renderLoading('教练正在逐帧拆解拉花动作视频…', 10);
    try {
      const result = await analyzeVideoSource(
        videoUrlOrFile,
        { pattern: overridePattern, foamFeel: overrideFoam },
        (pct) => {
          const msg =
            pct < 40
              ? '正在提取融合阶段画面…'
              : pct < 75
              ? '正在分析出白时机与手腕稳定度…'
              : '正在评估收尾成品图案…';
          updateLoading(Math.max(12, pct), msg);
        }
      );

      const record = {
        id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        pattern: result.pattern,
        detectedPattern: result.detectedPattern,
        patternSource: result.patternSource || 'auto',
        foamFeel: overrideFoam,
        type: 'video',
        engine: result.engine,
        metrics: result.metrics,
        geometry: result.geometry,
        videoStats: result.videoStats,
        coaching: result.coaching,
        imageDataUrl: result.imageDataUrl,
        thumbDataUrl: result.thumbDataUrl,
        voiceTranscript: '',
        audioDataUrl: null,
        audioMime: null,
        voiceDurationSec: 0,
        isSample: false
      };

      const aiUpgrade = await enhanceWithChinaAI(record, state.settings, getPatternById(record.pattern).name);
      if (aiUpgrade?.coaching) {
        record.engine = `china-ai:${state.settings.aiModel}`;
        record.coaching = {
          ...record.coaching,
          ...aiUpgrade.coaching,
          verdict: record.coaching.verdict
        };
      }

      // Auto-save immediately
      await onSaveSession(record);
      showReport(
        record,
        result.playableUrl || (typeof videoUrlOrFile === 'string' ? videoUrlOrFile : null),
        existingAvg
      );
    } catch (err) {
      showToast(err.message || '视频分析失败，请换一段较短的 MP4 视频试试');
      renderHome();
    }
  };

  const handleSelectedFile = (file, kind) => {
    if (!file) return;
    const isVideo =
      kind === 'video' ||
      (file.type && file.type.startsWith('video/')) ||
      /\.(mp4|mov|webm|m4v|3gp)$/i.test(file.name || '');
    if (isVideo) {
      runVideoAnalysis(file, 'auto');
    } else {
      runPhotoAnalysis(file, 'auto');
    }
  };

  const bindHomeEvents = () => {
    container.querySelector('#btn-pick-photo')?.addEventListener('click', () => openCaptureSheet('photo'));
    container.querySelector('#btn-pick-video')?.addEventListener('click', () => openCaptureSheet('video'));

    // Desktop drag & drop support on capture area
    const dropzone = container.querySelector('#capture-dropzone');
    if (dropzone) {
      ['dragenter', 'dragover'].forEach((ev) => {
        dropzone.addEventListener(ev, (e) => {
          e.preventDefault();
          dropzone.classList.add('drop-active');
        });
      });
      ['dragleave', 'drop'].forEach((ev) => {
        dropzone.addEventListener(ev, (e) => {
          e.preventDefault();
          dropzone.classList.remove('drop-active');
        });
      });
      dropzone.addEventListener('drop', (e) => {
        const file = e.dataTransfer?.files?.[0];
        if (file) handleSelectedFile(file, 'auto');
      });
    }

    container.querySelector('#btn-jump-voice-coach')?.addEventListener('click', () => {
      onNavigate('coach');
    });
  };

  if (pendingDebugSample) {
    // Launched from the hidden Developer Debug Menu in Settings
    if (pendingDebugSample.kind === 'video') {
      runVideoAnalysis(pendingDebugSample.url, 'auto', pendingDebugSample.foamFeel || 'unknown');
    } else {
      runPhotoAnalysis(pendingDebugSample.url, 'auto', pendingDebugSample.foamFeel || 'unknown');
    }
  } else {
    renderHome();
  }

  return () => {
    voiceCoach.stop();
    cleanupActiveVideoUrl();
    closeActionSheet();
  };
}
