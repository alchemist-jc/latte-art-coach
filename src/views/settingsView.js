import { CHINA_LLM_PRESETS, VOICE_PERSONAS } from '../core/constants.js';
import { detectEnvironment } from '../core/env.js';
import {
  exportBackupData,
  importBackupData,
  isPersistentStorageGranted,
  isServerConnected
} from '../core/storage.js';
import { voiceCoach } from '../core/voice.js';
import { ICONS, escapeHtml } from '../components/icons.js';

export function renderSettingsView(container, ctx) {
  const { state, onUpdateSettings, onRefreshSessions, onClearSamples, showToast, pwaInstallPrompt } = ctx;

  const render = () => {
    const s = state.settings;
    const serverUp = isServerConnected();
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

    container.innerHTML = `
      <div class="stack-lg" id="settings-root">
        <div>
          <h1 class="section-heading">教练与数据设置</h1>
          <p class="section-sub">无需注册账号、无需电脑、无需梯子，手机本地永久保存</p>
        </div>

        <!-- Phone Environment Self-Check -->
        <section class="card stack-sm" id="env-self-check-card">
          <h2 class="section-heading" style="font-size:var(--text-lg);">📱 当前设备环境自检</h2>
          <p class="section-sub">在自己和爸爸手机上打开后，一眼确认哪些功能已全部就绪：</p>
          <div style="margin-top:6px;">
            ${checkRows
              .map(
                (row) => `
              <div class="setting-row" style="padding:10px 0;">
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

        <!-- Voice & Readability -->
        <section class="card">
          <h2 class="section-heading" style="font-size:var(--text-lg);margin-bottom:6px;">真人教练声音与护眼显示</h2>

          <div class="setting-row" style="flex-direction:column;align-items:stretch;gap:10px;">
            <div class="row-between">
              <div>
                <strong>真人教练声线（告别机械 AI 音）</strong>
                <div style="font-size:var(--text-xs);color:var(--ink-muted);">内置高拟真自然人声离线包，不依赖手机自带机读音</div>
              </div>
              <button type="button" class="btn btn-primary btn-sm" id="btn-test-voice">🔊 试听真人声</button>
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
              <div style="font-size:var(--text-xs);color:var(--ink-muted);">变速不变调，听不清楚可以调慢一点</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <div class="segmented" id="rate-seg">
                <button type="button" data-rate="0.88" class="${s.speechRate <= 0.9 ? 'active' : ''}">慢速</button>
                <button type="button" data-rate="1.0" class="${s.speechRate > 0.9 && s.speechRate <= 1.05 ? 'active' : ''}">适中</button>
                <button type="button" data-rate="1.12" class="${s.speechRate > 1.05 ? 'active' : ''}">稍快</button>
              </div>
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

        <!-- China Direct AI Vision Optional Upgrade -->
        <section class="card stack-md">
          <div class="row-between">
            <div>
              <h2 class="section-heading" style="font-size:var(--text-lg);">智能视觉分析引擎（国内直连）</h2>
              <p class="section-sub">默认内置「本地视觉引擎」，完全离线免费秒出；后期也可在纯静态手机网页中直接填 Key 接国内大模型</p>
            </div>
            <button type="button" class="switch" role="switch" id="sw-ai-enabled" aria-checked="${s.aiEnabled}" aria-label="启用国内视觉大模型增强">
              <span class="switch-knob"></span>
            </button>
          </div>

          <div id="ai-config-box" style="${s.aiEnabled ? '' : 'opacity:0.62;'}">
            <div class="stack-sm">
              <strong style="font-size:var(--text-sm);">一键选择国内直连服务（无需 VPN）：</strong>
              <div class="chip-row">
                ${CHINA_LLM_PRESETS.map(
                  (p) => `
                  <button type="button" class="choice-chip ${s.aiPreset === p.id ? 'selected' : ''}" data-preset="${p.id}" style="min-height:38px;padding:6px 12px;font-size:var(--text-xs);">
                    ${p.name}
                  </button>
                `
                ).join('')}
              </div>

              <label style="display:block;margin-top:6px;">
                <span style="font-size:var(--text-xs);color:var(--ink-muted);display:block;margin-bottom:4px;">接口地址（OpenAI 兼容格式）</span>
                <input type="text" class="field-input" id="input-ai-endpoint" value="${escapeHtml(s.aiEndpoint)}" />
              </label>

              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
                <label style="display:block;">
                  <span style="font-size:var(--text-xs);color:var(--ink-muted);display:block;margin-bottom:4px;">视觉模型名称</span>
                  <input type="text" class="field-input" id="input-ai-model" value="${escapeHtml(s.aiModel)}" />
                </label>
                <label style="display:block;">
                  <span style="font-size:var(--text-xs);color:var(--ink-muted);display:block;margin-bottom:4px;">API Key（仅保存在手机本地）</span>
                  <input type="password" class="field-input" id="input-ai-key" value="${escapeHtml(s.aiApiKey)}" placeholder="本地 Ollama 可留空" />
                </label>
              </div>

              <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;">
                <button type="button" class="btn btn-primary btn-sm" id="btn-save-ai">保存大模型配置</button>
                <span style="font-size:var(--text-xs);color:var(--ink-muted);align-self:center;">
                  断网或未填 Key 时会自动无感切回本地视觉分析，绝不卡死。
                </span>
              </div>
            </div>
          </div>
        </section>

        <!-- Persistent Storage & Backup (No Login Needed) -->
        <section class="card stack-md">
          <div class="row-between">
            <div>
              <h2 class="section-heading" style="font-size:var(--text-lg);">数据存储与换机备份</h2>
              <p class="section-sub">
                当前状态：<strong style="color:var(--sage);">
                  ${
                    serverUp
                      ? '手机离线存储 (IndexedDB) + 本地 SQLite 数据库（双保险）'
                      : '手机本地永久存储已开启（IndexedDB · 无需服务器 · 断网可用）'
                  }
                </strong>
              </p>
            </div>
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
            <button type="button" class="btn btn-danger-soft btn-sm" id="btn-clear-samples-settings">
              清空演示示例记录
            </button>
            <input type="file" id="input-import-file" accept="application/json,.json" class="sr-only" />
          </div>
        </section>

        <!-- Android & iOS PWA Home Screen Guide -->
        <section class="card card-warm stack-sm">
          <h2 class="section-heading" style="font-size:var(--text-lg);">📲 安装到手机桌面（不用电脑，像原生 App 一样用）</h2>
          <p class="section-sub">不需要应用商店、不用装 APK、不用翻墙，首次打开后即可离线使用：</p>
          ${
            pwaInstallPrompt?.current
              ? `<button type="button" class="btn btn-primary" id="btn-install-pwa" style="align-self:flex-start;margin:6px 0;">
                  一键安装「拉花教练」到桌面
                </button>`
              : ''
          }
          <ol style="margin:6px 0 0;padding-left:20px;font-size:var(--text-sm);color:var(--ink-secondary);line-height:1.75;">
            <li><strong>安卓手机</strong>：如果链接从微信点开，先点右上角「···」→「在浏览器中打开」（华为/小米自带浏览器、Chrome、Edge、夸克均可），再点浏览器菜单 → <strong>「添加到主屏幕 / 安装应用」</strong>。</li>
            <li><strong>iPhone</strong>：用 Safari 浏览器打开网址 → 点底部分享按钮「↑」→ 选 <strong>「添加到主屏幕」</strong>。</li>
            <li>装好后桌面上会出现咖啡图标，点开全屏无地址栏，断网也能拍照打分和记录进步！</li>
          </ol>
        </section>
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
      showToast('国内大模型配置已保存在手机本地');
      render();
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
      } catch (err) {
        showToast(err.message || '导入失败，请检查备份文件');
      }
    });

    container.querySelector('#btn-clear-samples-settings')?.addEventListener('click', async () => {
      await onClearSamples();
      showToast('示例记录已清空');
    });

    container.querySelector('#btn-install-pwa')?.addEventListener('click', async () => {
      const ev = pwaInstallPrompt?.current;
      if (!ev) return;
      ev.prompt();
      await ev.userChoice;
      pwaInstallPrompt.current = null;
      render();
    });
  };

  render();
  return () => {};
}
