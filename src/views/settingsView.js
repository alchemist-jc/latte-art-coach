import {
  CALIBRATION_SAMPLES,
  CHINA_LLM_PRESETS,
  SAMPLE_PHOTOS,
  SAMPLE_VIDEO,
  VOICE_PERSONAS
} from '../core/constants.js';
import { detectEnvironment } from '../core/env.js';
import {
  exportBackupData,
  importBackupData,
  isPersistentStorageGranted,
  isServerConnected
} from '../core/storage.js';
import { voiceCoach } from '../core/voice.js';
import { ICONS, escapeHtml } from '../components/icons.js';

const DEBUG_STORAGE_KEY = 'latte_coach_debug_open';

export function renderSettingsView(container, ctx) {
  const {
    state,
    onUpdateSettings,
    onRefreshSessions,
    onClearAllSessions,
    onNavigate,
    showToast,
    pwaInstallPrompt
  } = ctx;

  let debugOpen = false;
  try {
    debugOpen = sessionStorage.getItem(DEBUG_STORAGE_KEY) === '1';
  } catch {}

  let tapCount = 0;
  let tapResetTimer = null;
  let clearAllArmed = false;
  let clearAllTimer = null;

  const setDebugOpen = (open) => {
    debugOpen = Boolean(open);
    try {
      sessionStorage.setItem(DEBUG_STORAGE_KEY, debugOpen ? '1' : '0');
    } catch {}
  };

  const renderDebugPanel = () => {
    if (!debugOpen) return '';
    const s = state.settings;
    const persisted = isPersistentStorageGranted();
    const env = detectEnvironment();

    const checkRows = [
      { label: '当前运行环境', value: env.envName, ok: !env.isIframe && !env.isWeChat },
      { label: '安全连接 (HTTPS)', value: env.isSecureContext ? '已开启（支持相机/录音/装桌面）' : '普通 HTTP（部分网页硬件受限）', ok: env.isSecureContext },
      { label: '拍照 / 相册选图与视频', value: env.isIframe ? '预览框可能受限，手机正式链接可用' : '可用', ok: !env.isIframe },
      { label: '网页实时框线相机', value: env.hasGetUserMedia && !env.isIframe ? '支持' : '需手机 HTTPS 独立浏览器打开', ok: env.hasGetUserMedia && !env.isIframe },
      { label: '真人离线语音包', value: '已内置晓晓 / 云希两套自然人声', ok: true },
      { label: '免登录离线永久存储', value: env.hasIndexedDB ? (persisted ? 'IndexedDB 已锁定永久存储' : 'IndexedDB 离线存储已就绪') : '不支持', ok: env.hasIndexedDB }
    ];

    return `
      <div class="debug-panel stack-lg" id="debug-panel">
        <div class="row-between">
          <div>
            <span class="verdict-tag verdict-steady">DEVELOPER DEBUG</span>
            <h2 class="section-heading" style="font-size:var(--text-lg);margin-top:6px;">开发者隐藏调试菜单</h2>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-close-debug">收起菜单</button>
        </div>

        <!-- 1. Device Environment Self-Check -->
        <section class="card stack-sm" id="env-self-check-card">
          <h3 class="section-heading" style="font-size:var(--text-base);">📱 当前设备环境自检</h3>
          <div style="margin-top:4px;">
            ${checkRows
              .map(
                (row) => `
              <div class="setting-row" style="padding:9px 0;">
                <span style="font-size:var(--text-sm);font-weight:600;">${row.label}</span>
                <span style="font-size:var(--text-xs);font-weight:700;color:${row.ok ? 'var(--sage)' : 'var(--warn)'};text-align:right;">
                  ${row.ok ? '✓ ' : '⚠ '}${escapeHtml(row.value)}
                </span>
              </div>
            `
              )
              .join('')}
          </div>
        </section>

        <!-- 2. Vision Engine / China LLM Config -->
        <section class="card stack-md" id="debug-ai-card">
          <div class="row-between">
            <div>
              <h3 class="section-heading" style="font-size:var(--text-base);">🤖 智能视觉分析引擎（国内直连）</h3>
              <p class="section-sub">默认本地离线视觉算法，调试期可配国内多模态大模型 Key</p>
            </div>
            <button type="button" class="switch" role="switch" id="sw-ai-enabled" aria-checked="${s.aiEnabled}" aria-label="启用国内视觉大模型增强">
              <span class="switch-knob"></span>
            </button>
          </div>

          <div id="ai-config-box" style="${s.aiEnabled ? '' : 'opacity:0.62;'}">
            <div class="stack-sm">
              <div class="chip-row">
                ${CHINA_LLM_PRESETS.map(
                  (p) => `
                  <button type="button" class="choice-chip ${s.aiPreset === p.id ? 'selected' : ''}" data-preset="${p.id}" style="min-height:36px;padding:4px 12px;font-size:var(--text-xs);">
                    ${p.name}
                  </button>
                `
                ).join('')}
              </div>

              <label style="display:block;margin-top:4px;">
                <span style="font-size:var(--text-xs);color:var(--ink-muted);display:block;margin-bottom:4px;">接口地址（OpenAI 兼容格式）</span>
                <input type="text" class="field-input" id="input-ai-endpoint" value="${escapeHtml(s.aiEndpoint)}" />
              </label>

              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <label style="display:block;">
                  <span style="font-size:var(--text-xs);color:var(--ink-muted);display:block;margin-bottom:4px;">视觉模型名称</span>
                  <input type="text" class="field-input" id="input-ai-model" value="${escapeHtml(s.aiModel)}" />
                </label>
                <label style="display:block;">
                  <span style="font-size:var(--text-xs);color:var(--ink-muted);display:block;margin-bottom:4px;">API Key（仅存本机）</span>
                  <input type="password" class="field-input" id="input-ai-key" value="${escapeHtml(s.aiApiKey)}" placeholder="本地 Ollama 可留空" />
                </label>
              </div>

              <button type="button" class="btn btn-primary btn-sm" id="btn-save-ai" style="align-self:flex-start;">
                保存大模型配置
              </button>
            </div>
          </div>
        </section>

        <!-- 3. PWA Install Instructions -->
        <section class="card stack-sm" id="debug-install-card">
          <h3 class="section-heading" style="font-size:var(--text-base);">📲 安装到手机桌面指引</h3>
          ${
            pwaInstallPrompt?.current
              ? `<button type="button" class="btn btn-primary btn-sm" id="btn-install-pwa" style="align-self:flex-start;margin:4px 0;">
                  一键安装「拉花教练」到桌面
                </button>`
              : ''
          }
          <ol style="margin:4px 0 0;padding-left:20px;font-size:var(--text-xs);color:var(--ink-secondary);line-height:1.7;">
            <li><strong>安卓手机</strong>：微信打开时点右上角「···」→「在浏览器中打开」，再点菜单 → 「添加到主屏幕 / 安装应用」。</li>
            <li><strong>iPhone</strong>：Safari 打开 → 点底部分享按钮「↑」→ 选「添加到主屏幕」。</li>
          </ol>
        </section>

        <!-- 4. Calibration & Test Sample Launcher (moved out of Dad's Home screen!) -->
        <section class="card stack-sm" id="debug-samples-card">
          <h3 class="section-heading" style="font-size:var(--text-base);">🧪 调试与算法校准测试样本</h3>
          <p class="section-sub">点击任一样本可直接跑完整自动识别 + 打分 + 划线 + 真人点评流程：</p>
          <div class="sample-strip" style="margin-top:6px;">
            ${SAMPLE_PHOTOS.map(
              (sp) => `
              <button type="button" class="sample-card" data-debug-photo="${sp.id}" id="debug-btn-${sp.id}">
                <img class="sample-thumb" src="${sp.url}" alt="${escapeHtml(sp.title)}" />
                <div>
                  <div class="sample-title">${escapeHtml(sp.title)}</div>
                  <div class="sample-sub">${escapeHtml(sp.subtitle)}</div>
                </div>
              </button>
            `
            ).join('')}
            <button type="button" class="sample-card" id="debug-btn-sample-video">
              <div class="sample-video-badge">
                <span style="width:18px;height:18px;display:inline-flex;">${ICONS.play}</span>
                <span>9秒视频</span>
              </div>
              <div>
                <div class="sample-title">${escapeHtml(SAMPLE_VIDEO.title)}</div>
                <div class="sample-sub">${escapeHtml(SAMPLE_VIDEO.subtitle)}</div>
              </div>
            </button>
          </div>
          <div class="sample-strip" style="margin-top:8px;">
            ${CALIBRATION_SAMPLES.map(
              (cs) => `
              <button type="button" class="sample-card" data-debug-cal="${cs.id}" id="debug-btn-${cs.id}">
                <img class="sample-thumb" src="${cs.url}" alt="${escapeHtml(cs.title)}" />
                <div>
                  <div class="sample-title">${escapeHtml(cs.title)}</div>
                  <div class="sample-sub">${escapeHtml(cs.subtitle)}</div>
                </div>
              </button>
            `
            ).join('')}
          </div>
        </section>

        <!-- 5. Reset Local Test Data -->
        <section class="card stack-sm">
          <div class="row-between">
            <div>
              <strong style="font-size:var(--text-sm);">清空本机所有记录（当前 ${state.sessions.length} 条）</strong>
              <div style="font-size:var(--text-xs);color:var(--ink-muted);">仅用于开发调试重置空白初始状态</div>
            </div>
            <button type="button" class="btn btn-danger-soft btn-sm" id="btn-debug-clear-all">
              ${clearAllArmed ? '再点确认清空' : '清空全部'}
            </button>
          </div>
        </section>
      </div>
    `;
  };

  const render = () => {
    const s = state.settings;
    const serverUp = isServerConnected();

    container.innerHTML = `
      <div class="stack-lg" id="settings-root">
        <div>
          <h1 class="section-heading">教练与显示设置</h1>
          <p class="section-sub">调好声音、字号与打卡目标，日常练习更顺手</p>
        </div>

        <!-- 1. Voice & Readability (Dad's primary controls) -->
        <section class="card">
          <h2 class="section-heading" style="font-size:var(--text-lg);margin-bottom:6px;">真人教练声音与护眼显示</h2>

          <div class="setting-row" style="flex-direction:column;align-items:stretch;gap:10px;">
            <div class="row-between">
              <div>
                <strong>真人教练声线</strong>
                <div style="font-size:var(--text-xs);color:var(--ink-muted);">内置自然人声，断网也能听清晰点评</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="btn-test-voice">🔊 试听声音</button>
            </div>
            <div class="chip-row" id="persona-chip-row">
              ${VOICE_PERSONAS.map(
                (vp) => `
                <button type="button" class="choice-chip ${(s.voicePersona || 'xiaoxiao') === vp.id ? 'selected' : ''}" data-persona="${vp.id}" id="btn-persona-${vp.id}">
                  ${vp.name}
                </button>
              `
              ).join('')}
            </div>
          </div>

          <div class="setting-row">
            <div>
              <strong>分析完自动语音播报点评</strong>
              <div style="font-size:var(--text-xs);color:var(--ink-muted);">拍完照片不用盯小字，教练直接念给你听</div>
            </div>
            <button type="button" class="switch" role="switch" id="sw-auto-speak" aria-checked="${s.autoSpeak}" aria-label="自动语音播报">
              <span class="switch-knob"></span>
            </button>
          </div>

          <div class="setting-row">
            <div>
              <strong>大字护眼模式</strong>
              <div style="font-size:var(--text-xs);color:var(--ink-muted);">整体字号和按钮再放大一档，老花眼也轻松看清</div>
            </div>
            <button type="button" class="switch" role="switch" id="sw-large-text" aria-checked="${s.largeText}" aria-label="大字模式">
              <span class="switch-knob"></span>
            </button>
          </div>

          <div class="setting-row" style="flex-wrap:wrap;">
            <div>
              <strong>语音语速</strong>
              <div style="font-size:var(--text-xs);color:var(--ink-muted);">听不清楚可以调慢一点</div>
            </div>
            <div class="segmented" id="rate-seg">
              <button type="button" data-rate="0.88" class="${s.speechRate <= 0.9 ? 'active' : ''}">慢速</button>
              <button type="button" data-rate="1.0" class="${s.speechRate > 0.9 && s.speechRate <= 1.05 ? 'active' : ''}">适中</button>
              <button type="button" data-rate="1.12" class="${s.speechRate > 1.05 ? 'active' : ''}">稍快</button>
            </div>
          </div>

          <div class="setting-row" style="flex-wrap:wrap;">
            <div>
              <strong>每周打卡目标</strong>
              <div style="font-size:var(--text-xs);color:var(--ink-muted);">温和督促自己保持练习频率</div>
            </div>
            <div class="segmented" id="goal-seg">
              ${[3, 5, 7]
                .map(
                  (g) => `<button type="button" data-goal="${g}" class="${s.weeklyGoal === g ? 'active' : ''}">每周 ${g} 杯</button>`
                )
                .join('')}
            </div>
          </div>
        </section>

        <!-- 2. Backup & Restore (No Login Needed) -->
        <section class="card stack-md">
          <div>
            <h2 class="section-heading" style="font-size:var(--text-lg);">成长记录备份</h2>
            <p class="section-sub">
              <strong style="color:var(--sage);">✓ 已自动保存在本机（无需登录，断网也能看）</strong>${serverUp ? ' · 本地同步中' : ''}
            </p>
          </div>

          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-backup">
              <span style="width:17px;height:17px;display:inline-flex;">${ICONS.download}</span>
              导出成长备份 (.json)
            </button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-import-backup">
              <span style="width:17px;height:17px;display:inline-flex;">${ICONS.upload}</span>
              导入历史备份
            </button>
            <input type="file" id="input-import-file" accept="application/json,.json" class="sr-only" />
          </div>
        </section>

        <!-- Hidden Debug Panel (only rendered after 5 taps on version footer) -->
        ${renderDebugPanel()}

        <!-- Discreet Version Footer (5 taps unlocks Debug Menu) -->
        <div style="text-align:center;padding:8px 0 4px;">
          <button type="button" class="version-debug-btn" id="btn-version-debug">
            拉花教练 · v1.5
          </button>
        </div>
      </div>
    `;

    bindEvents();
  };

  const bindEvents = () => {
    container.querySelector('#sw-auto-speak')?.addEventListener('click', async () => {
      const next = !state.settings.autoSpeak;
      await onUpdateSettings({ autoSpeak: next });
      showToast(next ? '已开启自动语音点评' : '已关闭自动语音点评');
      render();
    });

    container.querySelector('#sw-large-text')?.addEventListener('click', async () => {
      const next = !state.settings.largeText;
      await onUpdateSettings({ largeText: next });
      showToast(next ? '已切换大字护眼模式' : '已恢复标准字号');
      render();
    });

    container.querySelectorAll('#persona-chip-row [data-persona]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const voicePersona = btn.dataset.persona;
        voiceCoach.unlockAudio();
        await onUpdateSettings({ voicePersona });
        voiceCoach.setPersona(voicePersona);
        voiceCoach.playClip('test_voice', { persona: voicePersona });
        showToast(voicePersona === 'yunxi' ? '已切换：阳光男教练 · 云希' : '已切换：温柔女教练 · 晓晓');
        render();
      });
    });

    container.querySelectorAll('#rate-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const rate = Number(btn.dataset.rate);
        voiceCoach.unlockAudio();
        await onUpdateSettings({ speechRate: rate });
        voiceCoach.setRate(rate);
        voiceCoach.playClip('test_voice', { rate });
        render();
      });
    });

    container.querySelector('#btn-test-voice')?.addEventListener('click', () => {
      voiceCoach.unlockAudio();
      voiceCoach.playClip('test_voice');
    });

    container.querySelectorAll('#goal-seg button').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const weeklyGoal = Number(btn.dataset.goal);
        await onUpdateSettings({ weeklyGoal });
        showToast(`每周目标已设为 ${weeklyGoal} 杯`);
        render();
      });
    });

    container.querySelector('#btn-export-backup')?.addEventListener('click', async () => {
      const data = await exportBackupData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `拉花教练备份-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`已导出 ${data.sessions.length} 条成长记录备份`);
    });

    const importInput = container.querySelector('#input-import-file');
    container.querySelector('#btn-import-backup')?.addEventListener('click', () => {
      importInput.value = '';
      importInput.click();
    });

    importInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const count = await importBackupData(json);
        await onRefreshSessions();
        showToast(`成功恢复了 ${count} 条拉花记录！`);
        render();
      } catch (err) {
        showToast(err.message || '导入失败，请检查备份文件');
      }
    });

    // 5-tap hidden debug trigger
    container.querySelector('#btn-version-debug')?.addEventListener('click', () => {
      tapCount++;
      if (tapResetTimer) clearTimeout(tapResetTimer);
      tapResetTimer = setTimeout(() => {
        tapCount = 0;
      }, 3000);

      if (tapCount >= 5) {
        tapCount = 0;
        clearTimeout(tapResetTimer);
        setDebugOpen(!debugOpen);
        showToast(debugOpen ? '已展开开发者调试菜单' : '已收起开发者调试菜单');
        render();
      }
    });

    // Debug panel event handlers (only present when debugOpen is true)
    if (debugOpen) {
      container.querySelector('#btn-close-debug')?.addEventListener('click', () => {
        setDebugOpen(false);
        render();
      });

      container.querySelector('#sw-ai-enabled')?.addEventListener('click', async () => {
        const next = !state.settings.aiEnabled;
        await onUpdateSettings({ aiEnabled: next });
        render();
      });

      container.querySelectorAll('[data-preset]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const preset = CHINA_LLM_PRESETS.find((p) => p.id === btn.dataset.preset);
          if (!preset) return;
          await onUpdateSettings({
            aiPreset: preset.id,
            aiEndpoint: preset.endpoint,
            aiModel: preset.model
          });
          showToast(`已填入 ${preset.name} 节点`);
          render();
        });
      });

      container.querySelector('#btn-save-ai')?.addEventListener('click', async () => {
        const aiEndpoint = container.querySelector('#input-ai-endpoint').value.trim();
        const aiModel = container.querySelector('#input-ai-model').value.trim();
        const aiApiKey = container.querySelector('#input-ai-key').value.trim();
        await onUpdateSettings({ aiEndpoint, aiModel, aiApiKey, aiEnabled: true });
        showToast('国内大模型配置已保存在本机');
        render();
      });

      container.querySelector('#btn-install-pwa')?.addEventListener('click', async () => {
        const ev = pwaInstallPrompt?.current;
        if (!ev) return;
        ev.prompt();
        await ev.userChoice;
        pwaInstallPrompt.current = null;
        render();
      });

      container.querySelectorAll('[data-debug-photo]').forEach((btn) => {
        btn.addEventListener('click', () => {
          voiceCoach.unlockAudio();
          const sample = SAMPLE_PHOTOS.find((s) => s.id === btn.dataset.debugPhoto);
          if (!sample) return;
          onNavigate('capture', { debugSample: { kind: 'photo', ...sample } });
        });
      });

      container.querySelectorAll('[data-debug-cal]').forEach((btn) => {
        btn.addEventListener('click', () => {
          voiceCoach.unlockAudio();
          const sample = CALIBRATION_SAMPLES.find((s) => s.id === btn.dataset.debugCal);
          if (!sample) return;
          onNavigate('capture', { debugSample: { kind: 'photo', ...sample } });
        });
      });

      container.querySelector('#debug-btn-sample-video')?.addEventListener('click', () => {
        voiceCoach.unlockAudio();
        onNavigate('capture', { debugSample: { kind: 'video', ...SAMPLE_VIDEO } });
      });

      container.querySelector('#btn-debug-clear-all')?.addEventListener('click', async () => {
        if (!clearAllArmed) {
          clearAllArmed = true;
          render();
          clearAllTimer = setTimeout(() => {
            clearAllArmed = false;
            render();
          }, 4000);
          return;
        }
        if (clearAllTimer) clearTimeout(clearAllTimer);
        clearAllArmed = false;
        await onClearAllSessions?.();
        showToast('已清空本机所有练习记录');
        render();
      });
    }
  };

  render();
  return () => {
    if (tapResetTimer) clearTimeout(tapResetTimer);
    if (clearAllTimer) clearTimeout(clearAllTimer);
  };
}
