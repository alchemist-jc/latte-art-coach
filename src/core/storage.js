import { analyzePhotoSource } from './analyzer.js';
import { SAMPLE_PHOTOS } from './constants.js';

const DB_NAME = 'LatteArtCoachDB';
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const STORE_META = 'meta';

export const DEFAULT_SETTINGS = {
  autoSpeak: true,
  voicePersona: 'xiaoxiao',
  speechRate: 1.0,
  largeText: false,
  weeklyGoal: 5,
  defaultPattern: 'heart',
  aiEnabled: false,
  aiPreset: 'qwen',
  aiEndpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
  aiModel: 'qwen-vl-plus',
  aiApiKey: ''
};

let dbPromise = null;
let serverOnline = false;
let persistentStorageGranted = false;

export function isPersistentStorageGranted() {
  return persistentStorageGranted;
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      persistentStorageGranted = await navigator.storage.persist();
      return persistentStorageGranted;
    }
  } catch {}
  return false;
}

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        const store = db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGetAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, value) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function fetchJson(url, options = {}, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) throw new Error('NOT_JSON');
    return await res.json();
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

export function isServerConnected() {
  return serverOnline;
}

export async function checkServerHealth() {
  const host = typeof location !== 'undefined' ? location.hostname : '';
  const isLocalOrLan =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    (typeof location !== 'undefined' && location.search.includes('backend=1'));

  if (!isLocalOrLan) {
    serverOnline = false;
    return false;
  }

  try {
    const res = await fetchJson('./api/health', {}, 1500);
    serverOnline = Boolean(res?.ok);
  } catch {
    serverOnline = false;
  }
  return serverOnline;
}

export async function loadSettings() {
  let local = null;
  try {
    const row = await idbGet(STORE_META, 'settings');
    local = row?.value || null;
  } catch {}

  if (serverOnline) {
    try {
      const remote = await fetchJson('./api/settings');
      if (remote && Object.keys(remote).length > 0) {
        const merged = { ...DEFAULT_SETTINGS, ...local, ...remote };
        await idbPut(STORE_META, { key: 'settings', value: merged });
        return merged;
      }
    } catch {}
  }

  return { ...DEFAULT_SETTINGS, ...(local || {}) };
}

export async function saveSettings(partial) {
  const current = await loadSettings();
  const next = { ...current, ...partial };
  await idbPut(STORE_META, { key: 'settings', value: next });
  if (serverOnline) {
    try {
      await fetchJson('./api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next)
      });
    } catch {}
  }
  return next;
}

export async function loadSessions() {
  let localSessions = [];
  try {
    localSessions = await idbGetAll(STORE_SESSIONS);
  } catch {}

  if (serverOnline) {
    try {
      const remoteSessions = await fetchJson('./api/sessions');
      if (Array.isArray(remoteSessions)) {
        const mergedMap = new Map();
        for (const s of localSessions) mergedMap.set(s.id, s);
        for (const s of remoteSessions) mergedMap.set(s.id, s);

        // Push any local-only records up to server
        for (const s of localSessions) {
          if (!remoteSessions.some((r) => r.id === s.id)) {
            fetchJson('./api/sessions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(s)
            }).catch(() => {});
          }
        }
        // Cache remote records locally in IndexedDB
        for (const s of remoteSessions) {
          idbPut(STORE_SESSIONS, s).catch(() => {});
        }
        return Array.from(mergedMap.values()).sort((a, b) => b.createdAt - a.createdAt);
      }
    } catch {}
  }

  return localSessions.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveSession(session) {
  await idbPut(STORE_SESSIONS, session);
  if (serverOnline) {
    try {
      await fetchJson('./api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(session)
      });
    } catch {}
  }
  return session;
}

export async function deleteSession(id) {
  await idbDelete(STORE_SESSIONS, id);
  if (serverOnline) {
    try {
      await fetchJson(`./api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {}
  }
}

export async function clearSampleSessions() {
  const all = await loadSessions();
  for (const s of all) {
    if (s.isSample) {
      await deleteSession(s.id);
    }
  }
  await idbPut(STORE_META, { key: 'samplesDismissed', value: true });
}

export async function clearAllSessions() {
  const all = await loadSessions();
  for (const s of all) {
    await deleteSession(s.id);
  }
}

/**
 * On very first launch, seed 3 real-analyzed sample cups spanning the past 6 days
 * so the user can immediately experience trends, before/after comparison, and overlays.
 */
export async function ensureInitialDemoData() {
  const existing = await loadSessions();
  if (existing.length > 0) return existing;

  const dismissed = await idbGet(STORE_META, 'samplesDismissed').catch(() => null);
  if (dismissed?.value) return existing;

  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const offsets = [6, 3, 1];
  const voiceNotes = [
    '第一周刚开始练，奶泡稍微有点厚，倒的时候手有点紧张偏右了。',
    '按教练说的提前压低拉花缸，今天这杯爱心一下子居中饱满了！',
    '第一次试着推三层郁金香，分层居然出来了，特别有成就感！'
  ];

  const seeded = [];
  for (let i = 0; i < SAMPLE_PHOTOS.length; i++) {
    const sample = SAMPLE_PHOTOS[i];
    try {
      const analysis = await analyzePhotoSource(sample.url, {
        pattern: sample.pattern,
        foamFeel: sample.foamFeel
      });
      const record = {
        id: `demo-${sample.id}`,
        createdAt: now - offsets[i] * dayMs + 9 * 3600 * 1000,
        pattern: sample.pattern,
        foamFeel: sample.foamFeel,
        type: 'photo',
        engine: analysis.engine,
        metrics: analysis.metrics,
        geometry: analysis.geometry,
        coaching: analysis.coaching,
        imageDataUrl: analysis.imageDataUrl,
        thumbDataUrl: analysis.thumbDataUrl,
        voiceTranscript: voiceNotes[i],
        audioDataUrl: null,
        isSample: true
      };
      await saveSession(record);
      seeded.push(record);
    } catch (err) {
      console.warn('Demo seed skipped for', sample.id, err);
    }
  }

  return seeded.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Optional Mainland China Multimodal LLM Enhancement.
 * Uses local backend proxy when available, OR calls China OpenAI-compatible endpoints directly
 * from the browser when hosted as a pure-static PWA (zero server needed!).
 */
export async function enhanceWithChinaAI(analysis, settings, patternName) {
  if (!settings.aiEnabled || !settings.aiEndpoint || !settings.aiModel) {
    return null;
  }
  const needsKey = !settings.aiEndpoint.includes('127.0.0.1') && !settings.aiEndpoint.includes('localhost');
  if (needsKey && !settings.aiApiKey) return null;

  if (serverOnline) {
    try {
      const payload = {
        endpoint: settings.aiEndpoint,
        model: settings.aiModel,
        apiKey: settings.aiApiKey,
        patternName,
        type: analysis.type,
        metrics: analysis.metrics,
        imageDataUrl: analysis.imageDataUrl,
        keyframes: analysis.videoStats?.keyframes?.map((k) => ({ stage: k.stage, time: k.time, thumb: k.thumb })) || []
      };
      const res = await fetch('./api/ai-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.coaching) return data;
      }
    } catch {}
  }

  // Pure-static direct browser call (works on EdgeOne Pages / GitHub Pages / Android PWA)
  try {
    const content = [
      {
        type: 'text',
        text: `你是一位耐心温和的咖啡拉花私教，学员刚练了「${patternName}」（综合${analysis.metrics.total}、对称${analysis.metrics.symmetry}、居中${analysis.metrics.centering}、对比${analysis.metrics.contrast}、奶泡${analysis.metrics.texture}）。请直接返回严格 JSON（无 markdown）：{"strengths":["一句夸奖"],"nextCupFocus":"下一杯只改这1件事(35字内)","tips":[{"title":"标题","detail":"具体动作建议"},{"title":"标题","detail":"建议2"}],"speechScript":"约70字口语鼓励点评"}`
      },
      { type: 'image_url', image_url: { url: analysis.imageDataUrl } }
    ];
    const headers = { 'Content-Type': 'application/json' };
    if (settings.aiApiKey) headers.Authorization = `Bearer ${settings.aiApiKey}`;
    const res = await fetch(settings.aiEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: settings.aiModel, temperature: 0.4, messages: [{ role: 'user', content }] })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content || '';
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const parsed = JSON.parse(m[0]);
    return parsed.nextCupFocus && Array.isArray(parsed.tips) ? { coaching: parsed } : null;
  } catch {
    return null;
  }
}

/**
 * Export & import full JSON backup (no login needed, works across Android phones).
 */
export async function exportBackupData() {
  const sessions = await loadSessions();
  const settings = await loadSettings();
  return {
    app: 'latte-art-coach',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: { ...settings, aiApiKey: '' },
    sessions
  };
}

export async function importBackupData(json) {
  if (!json || !Array.isArray(json.sessions)) {
    throw new Error('备份文件格式不对，请选择本应用导出的 .json 备份文件');
  }
  let count = 0;
  for (const s of json.sessions) {
    if (s && s.id && s.metrics) {
      await saveSession(s);
      count++;
    }
  }
  if (json.settings && typeof json.settings === 'object') {
    await saveSettings(json.settings);
  }
  return count;
}

export function computeStats(sessions) {
  if (!sessions || sessions.length === 0) {
    return {
      totalCups: 0,
      avgScore: 0,
      bestScore: 0,
      streakDays: 0,
      thisWeekCount: 0,
      practicedToday: false,
      todayCount: 0,
      improvementDelta: 0
    };
  }

  const totalCups = sessions.length;
  const avgScore = Math.round(
    sessions.reduce((acc, s) => acc + (s.metrics?.total || 0), 0) / totalCups
  );
  const bestScore = Math.max(...sessions.map((s) => s.metrics?.total || 0));

  const dayKey = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const todayKey = dayKey(Date.now());
  const todayCount = sessions.filter((s) => dayKey(s.createdAt) === todayKey).length;
  const practicedToday = todayCount > 0;

  const uniqueDays = new Set(sessions.map((s) => dayKey(s.createdAt)));
  let streakDays = 0;
  let cursor = new Date();
  if (!uniqueDays.has(dayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (uniqueDays.has(dayKey(cursor.getTime()))) {
    streakDays++;
    cursor.setDate(cursor.getDate() - 1);
  }

  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const thisWeekCount = sessions.filter((s) => s.createdAt >= weekAgo).length;

  const chronological = [...sessions].sort((a, b) => a.createdAt - b.createdAt);
  const firstScore = chronological[0]?.metrics?.total || 0;
  const latestScore = chronological[chronological.length - 1]?.metrics?.total || 0;
  const improvementDelta = latestScore - firstScore;

  return {
    totalCups,
    avgScore,
    bestScore,
    streakDays,
    thisWeekCount,
    practicedToday,
    todayCount,
    improvementDelta
  };
}
