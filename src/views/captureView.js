import { analyzePhotoSource, analyzeVideoSource } from '../core/analyzer.js';
import {
  FOAM_FEELS,
  PATTERNS,
  SAMPLE_PHOTOS,
  SAMPLE_VIDEO,
  getPatternById
} from '../core/constants.js';
import { detectEnvironment } from '../core/env.js';
import { computeStats, enhanceWithChinaAI } from '../core/storage.js';
import { VoiceMemoRecorder, voiceCoach } from '../core/voice.js';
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
  const { state, onSaveSession, onNavigate, showToast } = ctx;
  const stats = computeStats(state.sessions);
  const env = detectEnvironment();

  let selectedPattern = state.draftPattern || state.settings.defaultPattern || 'heart';
  let selectedFoam = 'unknown';
  let draftVoiceText = '';
  let draftAudioUrl = null;
  let activeReport = null;
  let activeVideoUrl = null;
  let activeSaved = false;
  const voiceRecorder = new VoiceMemoRecorder();

  const cleanupActiveVideoUrl = () => {
    if (activeVideoUrl && activeVideoUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(activeVideoUrl);
      } catch {}
    }
    activeVideoUrl = null;
  };

  const renderHome = () => {
    cleanupActiveVideoUrl();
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
                  : `今天还没打卡哦，做好咖啡后<strong>拍张照片或录段视频</strong>，教练立刻给你打分提建议。`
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

        <!-- Two Big Native-Label Hero Capture Tiles (100% genuine user gesture across Android/iOS/WeChat/Desktop) -->
        <section class="stack-sm capture-dropzone" id="capture-dropzone">
          <div class="capture-grid">
            <label class="action-tile action-tile-primary file-tile-label" id="btn-pick-photo" for="input-photo-file">
              <input
                type="file"
                id="input-photo-file"
                accept="image/*"
                class="file-overlay-input"
                aria-label="拍拉花成品或从相册选照片"
              />
              <div class="action-tile-icon">${ICONS.camera}</div>
              <div>
                <div class="action-tile-title">拍照片 / 选图</div>
                <div class="action-tile-desc">拍照或相册选图 · 自动划线评分</div>
              </div>
            </label>

            <label class="action-tile action-tile-secondary file-tile-label" id="btn-pick-video" for="input-video-file">
              <input
                type="file"
                id="input-video-file"
                accept="video/*"
                class="file-overlay-input"
                aria-label="拍拉花视频或从相册选视频"
              />
              <div class="action-tile-icon">${ICONS.video}</div>
              <div>
                <div class="action-tile-title">拍视频 / 选视频</div>
                <div class="action-tile-desc">拆解融合出白 · 看手腕稳不稳</div>
              </div>
            </label>
          </div>

          <!-- Direct Rear Camera Shortcuts (Android/iOS 1-tap camera) + WebRTC Viewfinder + Voice Coach -->
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <label class="btn btn-outline btn-sm file-btn-label" id="btn-direct-cam-photo" style="flex:1;min-width:130px;">
              <input type="file" id="input-direct-photo" accept="image/*" capture="environment" class="file-overlay-input" />
              <span>📷 直开后置拍照</span>
            </label>
            <label class="btn btn-outline btn-sm file-btn-label" id="btn-direct-cam-video" style="flex:1;min-width:130px;">
              <input type="file" id="input-direct-video" accept="video/*" capture="environment" class="file-overlay-input" />
              <span>🎬 直开后置录像</span>
            </label>
            <button type="button" class="btn btn-outline btn-sm" id="btn-live-cam-photo" style="flex:1;min-width:125px;">
              ◎ 框线相机
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="btn-jump-voice-coach" style="flex:1;min-width:130px;">
              🎧 语音陪练
            </button>
          </div>
        </section>

        <!-- Zero-Typing Tap Controls + Voice Note -->
        <section class="card stack-md">
          <div class="stack-sm">
            <div class="row-between">
              <strong style="font-size:var(--text-base);">这杯准备拉什么图案？（点一下就行）</strong>
              <span style="font-size:var(--text-xs);color:var(--ink-muted);">免打字选择</span>
            </div>
            <div class="chip-row" id="pattern-chip-row">
              ${PATTERNS.map(
                (p) => `
                <button type="button" class="choice-chip ${p.id === selectedPattern ? 'selected' : ''}" data-pattern="${p.id}" id="chip-pattern-${p.id}">
                  <span>${p.icon}</span>
                  <span>${p.shortName}</span>
                </button>
              `
              ).join('')}
            </div>
          </div>

          <div class="stack-sm">
            <strong style="font-size:var(--text-sm);color:var(--ink-secondary);">刚才奶泡手感怎么样？（可选）</strong>
            <div class="chip-row" id="foam-chip-row">
              ${FOAM_FEELS.map(
                (f) => `
                <button type="button" class="choice-chip ${f.id === selectedFoam ? 'selected' : ''}" data-foam="${f.id}" id="chip-foam-${f.id}">
                  ${f.label}
                </button>
              `
              ).join('')}
            </div>
          </div>

          <div class="voice-memo-bar">
            <button type="button" class="mic-btn" id="btn-draft-mic">
              <span style="width:18px;height:18px;display:inline-flex;">${ICONS.mic}</span>
              <span id="draft-mic-label">按一下说心得</span>
            </button>
            <div class="voice-memo-text" id="draft-voice-text">
              ${
                draftVoiceText
                  ? `已记录语音：“${escapeHtml(draftVoiceText)}”`
                  : '不想打字？直接说一句，比如“今天奶泡打得偏厚”'
              }
            </div>
          </div>
        </section>

        <!-- Instant Real Sample Cups & Demo Video Strip -->
        <section class="card stack-sm">
          <div class="row-between">
            <div>
              <h2 class="section-heading" style="font-size:var(--text-lg);">手边没咖啡？先用示范杯试试</h2>
              <p class="section-sub">点击任意示范图或动作视频，直接体验真实视觉划线与语音点评</p>
            </div>
          </div>
          <div class="sample-strip">
            ${SAMPLE_PHOTOS.map(
              (sp) => `
              <button type="button" class="sample-card" data-sample-photo="${sp.id}" id="btn-${sp.id}">
                <img class="sample-thumb" src="${sp.url}" alt="${escapeHtml(sp.title)}" />
                <div>
                  <div class="sample-title">${escapeHtml(sp.title)}</div>
                  <div class="sample-sub">${escapeHtml(sp.subtitle)}</div>
                </div>
              </button>
            `
            ).join('')}
            <button type="button" class="sample-card" id="btn-sample-video">
              <div class="sample-video-badge">
                <span style="width:20px;height:20px;display:inline-flex;">${ICONS.play}</span>
                <span>9秒视频</span>
              </div>
              <div>
                <div class="sample-title">${escapeHtml(SAMPLE_VIDEO.title)}</div>
                <div class="sample-sub">${escapeHtml(SAMPLE_VIDEO.subtitle)}</div>
              </div>
            </button>
          </div>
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
        <p class="section-sub" id="analyzing-sub">正在检测杯口圆心、图案对称度、黑白对比和奶泡细腻度…</p>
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

  const showReport = (record, videoPlaybackUrl = null) => {
    cleanupActiveVideoUrl();
    activeReport = record;
    activeVideoUrl = videoPlaybackUrl;
    activeSaved = false;

    const existingAvg = state.sessions.length
      ? Math.round(state.sessions.reduce((a, s) => a + (s.metrics?.total || 0), 0) / state.sessions.length)
      : null;

    mountReportView(container, {
      record: activeReport,
      videoPlaybackUrl: activeVideoUrl,
      isSaved: activeSaved,
      avgBaseline: existingAvg,
      autoSpeak: state.settings.autoSpeak,
      onSave: async (rec) => {
        await onSaveSession(rec);
        activeSaved = true;
        showToast('已保存到成长记录！继续保持好手感 ☕');
      },
      onUpdateVoiceMemo: async (rec) => {
        if (activeSaved) {
          await onSaveSession(rec);
          showToast('语音心得已更新保存');
        }
      },
      onBack: () => {
        activeReport = null;
        renderHome();
      },
      onPracticeNext: (patternId) => {
        onNavigate('coach', { pattern: patternId });
      }
    });
  };

  const runPhotoAnalysis = async (srcOrFile, overridePattern, overrideFoam) => {
    const pattern = overridePattern || selectedPattern;
    const foamFeel = overrideFoam || selectedFoam;
    renderLoading('教练正在仔细看这杯拉花…', 35);
    try {
      const result = await analyzePhotoSource(srcOrFile, { pattern, foamFeel });
      updateLoading(82, state.settings.aiEnabled ? '正在连接国内视觉大模型补充点评…' : '正在生成专属改进方案…');

      const record = {
        id: `cup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        pattern,
        foamFeel,
        type: 'photo',
        engine: result.engine,
        metrics: result.metrics,
        geometry: result.geometry,
        coaching: result.coaching,
        imageDataUrl: result.imageDataUrl,
        thumbDataUrl: result.thumbDataUrl,
        voiceTranscript: draftVoiceText,
        audioDataUrl: draftAudioUrl,
        isSample: false
      };

      const aiUpgrade = await enhanceWithChinaAI(record, state.settings, getPatternById(pattern).name);
      if (aiUpgrade?.coaching) {
        record.engine = `china-ai:${state.settings.aiModel}`;
        record.coaching = {
          ...record.coaching,
          ...aiUpgrade.coaching,
          verdict: record.coaching.verdict
        };
      }

      draftVoiceText = '';
      draftAudioUrl = null;
      showReport(record, null);
    } catch (err) {
      showToast(err.message || '照片分析遇到小问题，请再试一次');
      renderHome();
    }
  };

  const runVideoAnalysis = async (videoUrlOrFile, overridePattern, overrideFoam) => {
    const pattern = overridePattern || selectedPattern;
    const foamFeel = overrideFoam || selectedFoam;
    renderLoading('教练正在逐帧拆解拉花动作视频…', 10);
    try {
      const result = await analyzeVideoSource(
        videoUrlOrFile,
        { pattern, foamFeel },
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
        pattern,
        foamFeel,
        type: 'video',
        engine: result.engine,
        metrics: result.metrics,
        geometry: result.geometry,
        videoStats: result.videoStats,
        coaching: result.coaching,
        imageDataUrl: result.imageDataUrl,
        thumbDataUrl: result.thumbDataUrl,
        voiceTranscript: draftVoiceText,
        audioDataUrl: draftAudioUrl,
        isSample: false
      };

      const aiUpgrade = await enhanceWithChinaAI(record, state.settings, getPatternById(pattern).name);
      if (aiUpgrade?.coaching) {
        record.engine = `china-ai:${state.settings.aiModel}`;
        record.coaching = {
          ...record.coaching,
          ...aiUpgrade.coaching,
          verdict: record.coaching.verdict
        };
      }

      draftVoiceText = '';
      draftAudioUrl = null;
      showReport(record, result.playableUrl || (typeof videoUrlOrFile === 'string' ? videoUrlOrFile : null));
    } catch (err) {
      showToast(err.message || '视频分析失败，请换一段较短的 MP4 视频试试');
      renderHome();
    }
  };

  const handleSelectedFile = (file, kind) => {
    if (!file) return;
    const isVideo = kind === 'video' || (file.type && file.type.startsWith('video/')) || /\.(mp4|mov|webm|m4v|3gp)$/i.test(file.name || '');
    if (isVideo) {
      runVideoAnalysis(file);
    } else {
      runPhotoAnalysis(file);
    }
  };

  const bindHomeEvents = () => {
    const wireFileInput = (selector, kind) => {
      const input = container.querySelector(selector);
      if (!input) return;
      input.addEventListener('click', () => {
        input.value = '';
      });
      input.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) handleSelectedFile(file, kind);
      });
    };

    wireFileInput('#input-photo-file', 'photo');
    wireFileInput('#input-direct-photo', 'photo');
    wireFileInput('#input-video-file', 'video');
    wireFileInput('#input-direct-video', 'video');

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

    container.querySelector('#btn-live-cam-photo')?.addEventListener('click', () => {
      openLiveCameraModal({
        mode: 'photo',
        onCapturePhoto: (srcOrFile) => runPhotoAnalysis(srcOrFile),
        onFallbackDemo: () => runPhotoAnalysis(SAMPLE_PHOTOS[1].url, SAMPLE_PHOTOS[1].pattern, SAMPLE_PHOTOS[1].foamFeel)
      });
    });

    container.querySelector('#btn-jump-voice-coach')?.addEventListener('click', () => {
      onNavigate('coach', { pattern: selectedPattern });
    });

    // Pattern selection
    container.querySelectorAll('#pattern-chip-row .choice-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedPattern = btn.dataset.pattern;
        state.draftPattern = selectedPattern;
        container.querySelectorAll('#pattern-chip-row .choice-chip').forEach((b) => {
          b.classList.toggle('selected', b.dataset.pattern === selectedPattern);
        });
      });
    });

    // Foam feel selection
    container.querySelectorAll('#foam-chip-row .choice-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedFoam = btn.dataset.foam;
        container.querySelectorAll('#foam-chip-row .choice-chip').forEach((b) => {
          b.classList.toggle('selected', b.dataset.foam === selectedFoam);
        });
      });
    });

    // Draft voice memo recorder
    const btnMic = container.querySelector('#btn-draft-mic');
    const micLabel = container.querySelector('#draft-mic-label');
    const voiceTextEl = container.querySelector('#draft-voice-text');
    btnMic?.addEventListener('click', async () => {
      if (voiceRecorder.recording) {
        const res = await voiceRecorder.stop();
        btnMic.classList.remove('recording');
        micLabel.textContent = '重新说一句';
        draftVoiceText = res.transcript || '（已录好语音备忘）';
        draftAudioUrl = res.audioDataUrl;
        voiceTextEl.textContent = `已记录语音：“${draftVoiceText}”`;
      } else {
        voiceCoach.stop();
        if (!env.isSecureContext || env.isIframe) {
          showToast('当前环境限制麦克风权限，在正式 HTTPS 手机网页中即可一键语音记心得');
          return;
        }
        const ok = await voiceRecorder.start({
          onTranscript: (text) => {
            voiceTextEl.textContent = `正在听写：${text || '请直接说话…'}`;
          },
          onStatus: () => {
            btnMic.classList.add('recording');
            micLabel.textContent = '说完点此结束';
          },
          onError: (msg) => {
            showToast(msg);
          }
        });
        if (!ok) btnMic.classList.remove('recording');
      }
    });

    // Built-in real sample photos
    container.querySelectorAll('[data-sample-photo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sample = SAMPLE_PHOTOS.find((s) => s.id === btn.dataset.samplePhoto);
        if (!sample) return;
        selectedPattern = sample.pattern;
        selectedFoam = sample.foamFeel;
        runPhotoAnalysis(sample.url, sample.pattern, sample.foamFeel);
      });
    });

    // Built-in real 9-second pouring video
    container.querySelector('#btn-sample-video')?.addEventListener('click', () => {
      selectedPattern = SAMPLE_VIDEO.pattern;
      selectedFoam = SAMPLE_VIDEO.foamFeel;
      runVideoAnalysis(SAMPLE_VIDEO.url, SAMPLE_VIDEO.pattern, SAMPLE_VIDEO.foamFeel);
    });
  };

  renderHome();

  return () => {
    voiceCoach.stop();
    cleanupActiveVideoUrl();
  };
}
