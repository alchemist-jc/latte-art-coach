import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DB_PATH = path.join(DATA_DIR, 'latte-coach.db');

const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || '0.0.0.0';
const MAX_BODY_BYTES = 20 * 1024 * 1024; // 20MB for cup photos + keyframes + audio memo

fs.mkdirSync(DATA_DIR, { recursive: true });

// Initialize persistent SQLite database using Node 22 built-in node:sqlite
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_created ON sessions(created_at DESC);
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const stmtListSessions = db.prepare('SELECT payload FROM sessions ORDER BY created_at DESC');
const stmtUpsertSession = db.prepare(`
  INSERT INTO sessions (id, created_at, payload) VALUES (?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET created_at = excluded.created_at, payload = excluded.payload
`);
const stmtDeleteSession = db.prepare('DELETE FROM sessions WHERE id = ?');
const stmtCountSessions = db.prepare('SELECT COUNT(*) AS cnt FROM sessions');
const stmtGetSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
const stmtSetSetting = db.prepare(`
  INSERT INTO settings (key, value) VALUES (?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value
`);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg'
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体超过大小限制'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON 格式无效'));
      }
    });
    req.on('error', reject);
  });
}

async function handleChinaAIAnalyze(req, res) {
  try {
    const body = await readJsonBody(req);
    const { endpoint, model, apiKey, patternName, type, metrics, imageDataUrl, keyframes } = body;
    if (!endpoint || !model || !imageDataUrl) {
      return sendJson(res, 400, { error: '缺少必要参数' });
    }

    const content = [
      {
        type: 'text',
        text: `你是一位耐心、温和、擅长教中老年咖啡初学者的拉花私教。学员刚刚练习了「${patternName}」（${
          type === 'video' ? '视频动作分析' : '成品拍照'
        }），本地测量分项得分：综合${metrics.total}、对称${metrics.symmetry}、居中${metrics.centering}、对比${metrics.contrast}、奶泡${metrics.texture}。请结合图片给出严格 JSON 格式回复（不要输出 markdown 代码块），包含字段：
{
  "strengths": ["一句具体夸奖"],
  "nextCupFocus": "下一杯只改这1件事（35字以内，口语亲切）",
  "tips": [
    {"title": "简短标题", "detail": "具体物理动作建议（奶缸高度、杯子倾斜度或打奶技巧）"},
    {"title": "简短标题", "detail": "第二条具体建议"}
  ],
  "speechScript": "一段适合语音念给爸爸听的鼓励和指导，约70字，亲切自然"
}`
      },
      {
        type: 'image_url',
        image_url: { url: imageDataUrl }
      }
    ];

    if (Array.isArray(keyframes) && keyframes.length > 0) {
      for (const kf of keyframes.slice(0, 3)) {
        if (kf.thumb) {
          content.push({ type: 'image_url', image_url: { url: kf.thumb } });
        }
      }
    }

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.4,
        messages: [{ role: 'user', content }]
      })
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      return sendJson(res, 502, { error: `大模型接口返回 ${upstream.status}`, detail: errText.slice(0, 200) });
    }

    const data = await upstream.json();
    const text = data?.choices?.[0]?.message?.content || '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return sendJson(res, 200, { coaching: null });
    }
    const parsed = JSON.parse(jsonMatch[0]);
    if (!parsed.nextCupFocus || !Array.isArray(parsed.tips)) {
      return sendJson(res, 200, { coaching: null });
    }
    return sendJson(res, 200, { coaching: parsed });
  } catch (err) {
    return sendJson(res, 500, { error: err.message || '视觉大模型调用失败' });
  }
}

function serveStaticFile(req, res, filePath) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA fallback to index.html
      const indexFile = path.join(DIST_DIR, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(indexFile).pipe(res);
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('前端尚未构建，请先运行 npm run build');
      }
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const range = req.headers.range;

    // Support HTTP Range requests so MP4/WebM video seeking works smoothly on all browsers & Android
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      if (Number.isNaN(start) || start >= stat.size || end >= stat.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': contentType
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    const cacheControl =
      ext === '.html' || filePath.endsWith('sw.js')
        ? 'no-cache'
        : 'public, max-age=604800';

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': cacheControl
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  // API Routes
  if (pathname === '/api/health' && req.method === 'GET') {
    const row = stmtCountSessions.get();
    return sendJson(res, 200, { ok: true, storage: 'sqlite', sessionsCount: row?.cnt || 0 });
  }

  if (pathname === '/api/sessions' && req.method === 'GET') {
    const rows = stmtListSessions.all();
    const list = rows
      .map((r) => {
        try {
          return JSON.parse(r.payload);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    return sendJson(res, 200, list);
  }

  if (pathname === '/api/sessions' && req.method === 'POST') {
    try {
      const session = await readJsonBody(req);
      if (!session || !session.id) {
        return sendJson(res, 400, { error: '缺少记录 id' });
      }
      const createdAt = Number(session.createdAt) || Date.now();
      stmtUpsertSession.run(String(session.id), createdAt, JSON.stringify(session));
      return sendJson(res, 200, { ok: true, id: session.id });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname.startsWith('/api/sessions/') && req.method === 'DELETE') {
    const id = pathname.slice('/api/sessions/'.length);
    if (!id) return sendJson(res, 400, { error: '缺少 id' });
    stmtDeleteSession.run(id);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/settings' && req.method === 'GET') {
    const row = stmtGetSetting.get('app_settings');
    if (!row) return sendJson(res, 200, {});
    try {
      return sendJson(res, 200, JSON.parse(row.value));
    } catch {
      return sendJson(res, 200, {});
    }
  }

  if (pathname === '/api/settings' && req.method === 'PUT') {
    try {
      const settings = await readJsonBody(req);
      stmtSetSetting.run('app_settings', JSON.stringify(settings));
      return sendJson(res, 200, { ok: true });
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }
  }

  if (pathname === '/api/ai-analyze' && req.method === 'POST') {
    return handleChinaAIAnalyze(req, res);
  }

  if (pathname === '/favicon.ico') {
    return serveStaticFile(req, res, path.join(DIST_DIR, 'icons', 'icon-192.png'));
  }

  // Static Frontend Serving (safe path resolution)
  const cleanRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, cleanRel);
  if (!resolved.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  serveStaticFile(req, res, resolved);
});

server.listen(PORT, HOST, () => {
  console.log(`[拉花教练] 本地服务已启动: http://${HOST}:${PORT}`);
  console.log(`[拉花教练] SQLite 持久化数据库: ${DB_PATH}`);
});
