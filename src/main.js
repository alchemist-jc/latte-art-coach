import './styles/main.css';
import { ICONS } from './components/icons.js';
import {
  DEFAULT_SETTINGS,
  checkServerHealth,
  clearAllSessions,
  deleteSession,
  loadSessions,
  loadSettings,
  requestPersistentStorage,
  saveSession,
  saveSettings
} from './core/storage.js';
import { voiceCoach } from './core/voice.js';
import { renderCaptureView } from './views/captureView.js';
import { renderVoiceCoachView } from './views/voiceCoachView.js';
import { renderProgressView } from './views/progressView.js';
import { renderSettingsView } from './views/settingsView.js';

const TABS = [
  { id: 'capture', label: '拍一杯', icon: ICONS.camera },
  { id: 'coach', label: '语音陪练', icon: ICONS.headphones },
  { id: 'progress', label: '看进步', icon: ICONS.trend },
  { id: 'settings', label: '设置', icon: ICONS.settings }
];

const state = {
  activeTab: 'capture',
  draftPattern: 'heart',
  settings: { ...DEFAULT_SETTINGS },
  sessions: []
};

const pwaInstallPrompt = { current: null };
let cleanupCurrentView = null;
let toastTimer = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  pwaInstallPrompt.current = e;
});

function showToast(message) {
  const existing = document.querySelector('.toast');
  if (existing) existing.remove();
  if (toastTimer) clearTimeout(toastTimer);

  const el = document.createElement('div');
  el.className = 'toast';
  el.role = 'status';
  el.textContent = message;
  document.body.appendChild(el);
  toastTimer = setTimeout(() => el.remove(), 3200);
}

function applyAppearanceSettings() {
  document.body.classList.toggle('large-text', Boolean(state.settings.largeText));
  voiceCoach.setPersona(state.settings.voicePersona || 'xiaoxiao');
  voiceCoach.setRate(state.settings.speechRate || 1.0);
  const bigBtn = document.querySelector('#btn-header-bigtext');
  if (bigBtn) {
    bigBtn.classList.toggle('active', Boolean(state.settings.largeText));
    bigBtn.textContent = state.settings.largeText ? '大字 · 开' : '大字模式';
  }
}

function renderShell() {
  const app = document.querySelector('#app');
  app.innerHTML = `
    <div class="app-shell">
      <header class="top-header">
        <div class="top-header-inner">
          <div class="brand">
            <img src="./icons/icon-192.png" alt="拉花教练" class="brand-icon" />
            <div class="brand-text">
              <span class="brand-name">拉花教练</span>
              <span class="brand-sub">每日一杯 · 看得见的进步</span>
            </div>
          </div>

          <nav class="desktop-nav" aria-label="主导航">
            ${TABS.map(
              (t) => `
              <button type="button" class="desktop-nav-btn ${t.id === state.activeTab ? 'active' : ''}" data-tab="${t.id}" id="desk-tab-${t.id}">
                <span style="width:18px;height:18px;display:inline-flex;">${t.icon}</span>
                <span>${t.label}</span>
              </button>
            `
            ).join('')}
          </nav>

          <div class="header-actions">
            <button type="button" class="header-chip" id="btn-header-bigtext" title="切换大字护眼模式">
              大字模式
            </button>
          </div>
        </div>
      </header>

      <main class="main-content" id="main-view"></main>

      <nav class="bottom-nav" aria-label="底部导航">
        ${TABS.map(
          (t) => `
          <button type="button" class="nav-btn ${t.id === state.activeTab ? 'active' : ''}" data-tab="${t.id}" id="mob-tab-${t.id}">
            ${t.icon}
            <span>${t.label}</span>
          </button>
        `
        ).join('')}
      </nav>
    </div>
  `;

  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.tab));
  });

  document.querySelector('#btn-header-bigtext')?.addEventListener('click', async () => {
    const next = !state.settings.largeText;
    state.settings = await saveSettings({ largeText: next });
    applyAppearanceSettings();
    showToast(next ? '已放大字体，看着更轻松' : '已切回标准字号');
  });
}

function updateNavActive() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });
}

function navigate(tabId, opts = {}) {
  if (cleanupCurrentView) {
    cleanupCurrentView();
    cleanupCurrentView = null;
  }
  state.activeTab = tabId;
  if (opts.pattern) state.draftPattern = opts.pattern;
  updateNavActive();
  window.scrollTo({ top: 0, behavior: 'instant' });

  const viewHost = document.querySelector('#main-view');
  const sharedCtx = {
    state,
    pwaInstallPrompt,
    showToast,
    onNavigate: navigate,
    onSaveSession: async (record) => {
      await saveSession(record);
      state.sessions = await loadSessions();
    },
    onDeleteSession: async (id) => {
      await deleteSession(id);
      state.sessions = await loadSessions();
    },
    onClearAllSessions: async () => {
      await clearAllSessions();
      state.sessions = await loadSessions();
    },
    onRefreshSessions: async () => {
      state.sessions = await loadSessions();
    },
    onUpdateSettings: async (partial) => {
      state.settings = await saveSettings(partial);
      applyAppearanceSettings();
    }
  };

  if (tabId === 'capture') {
    cleanupCurrentView = renderCaptureView(viewHost, {
      ...sharedCtx,
      pendingDebugSample: opts.debugSample || null
    });
  } else if (tabId === 'coach') {
    cleanupCurrentView = renderVoiceCoachView(viewHost, { ...sharedCtx, initialPattern: opts.pattern });
  } else if (tabId === 'progress') {
    cleanupCurrentView = renderProgressView(viewHost, sharedCtx);
  } else if (tabId === 'settings') {
    cleanupCurrentView = renderSettingsView(viewHost, sharedCtx);
  }
}

async function bootstrap() {
  renderShell();
  const viewHost = document.querySelector('#main-view');
  viewHost.innerHTML = `<div class="card loading-bar-wrap"><div style="font-size:34px;">☕</div><p class="section-sub">正在准备拉花教练…</p></div>`;

  await Promise.all([checkServerHealth(), requestPersistentStorage()]);
  state.settings = await loadSettings();
  applyAppearanceSettings();
  // Clean fresh start: load real user sessions directly (no pre-seeded demo cups)
  state.sessions = await loadSessions();

  navigate('capture');

  // Register scope-relative Service Worker with updateViaCache:'none' so mobile PWAs auto-update cleanly
  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadedForUpdate = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloadedForUpdate) {
        reloadedForUpdate = true;
        window.location.reload();
      }
    });
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  }
}

bootstrap();
